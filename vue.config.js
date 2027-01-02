const fs = require('fs');
const path = require('path');
const { codeInspectorPlugin } = require('code-inspector-plugin');
const WebpackCdnPlugin = require('webpack-cdn-plugin');

// 部署到子路径（如 GitHub Pages 的 /<repo>/）时用 VUE_APP_PUBLIC_PATH 覆盖；
// 发布产物需与 src/router/index.js 的 base 保持同值。
const publicPath = process.env.VUE_APP_PUBLIC_PATH || (process.env.NODE_ENV === 'production' ? './' : '/');

const useCdn = process.env.VUE_APP_USE_CDN === 'true';

const CDN_MODULES = [
  { name: 'vue', var: 'Vue', path: 'dist/vue.min.js' },
  {
    name: 'element-ui',
    var: 'ELEMENT',
    path: 'lib/index.js',
    style: 'lib/theme-chalk/index.css',
  },
  { name: 'echarts', var: 'echarts', path: 'dist/echarts.min.js' },
  { name: 'lodash', var: '_', path: 'lodash.min.js' },
  // highlight.js 的 npm 包只提供 CJS/ESM 构建，浏览器 UMD 由官方以同版本号发布在 @highlightjs/cdn-assets
  { name: 'highlight.js', cdn: '@highlightjs/cdn-assets', var: 'hljs', path: 'highlight.min.js' },
  { name: 'dompurify', var: 'DOMPurify', path: 'dist/purify.min.js' },
];

// 业务代码引用的是子路径 highlight.js/lib/common，而插件用 name 同时充当包名与 externals 键，
// 无法表达「模块 id ≠ 包名」，故单独补一条 externals；该包的版本与 URL 仍由上面的清单提供。
const cdnExternals = useCdn ? { 'highlight.js/lib/common': 'hljs' } : {};

// 开发代理。http-proxy 默认会在 onProxyRes 之后自行 pipe 上游响应，不给调用方留 flush 时机；
// 因此开启 selfHandleResponse 自己写响应头，再统一转发。
// （http-proxy-middleware 0.19 没有声明这个选项，但会把它原样透传给 http-proxy@1.18。）
const DEV_PROXY = {
  '/proxy': {
    // E2E 通过 DEV_PROXY_TARGET 指向假后端，避免与本机真实 Python 服务（8000）互相干扰
    target: process.env.DEV_PROXY_TARGET || 'http://localhost:8000',
    changeOrigin: true,
    pathRewrite: (url) => url.replace('/proxy', ''),
    selfHandleResponse: true,
    // 上游启用 gzip 时，SSE 的分块会被压缩流攒住，这里直接要求明文传输
    onProxyReq: (proxyReq) => {
      proxyReq.setHeader('Accept-Encoding', 'identity');
    },
    onProxyRes: (proxyRes, req, res) => {
      const contentType = proxyRes.headers['content-type'] || '';
      const isEventStream = contentType.includes('text/event-stream');

      const headers = { ...proxyRes.headers };
      if (isEventStream) {
        // 覆盖掉可能存在的缓存/缓冲语义，普通响应保持上游原样
        headers['Cache-Control'] = 'no-cache, no-transform';
        headers['X-Accel-Buffering'] = 'no';
      }

      res.writeHead(proxyRes.statusCode, headers);
      // SSE 长度未知，先把响应头发出去，浏览器才能立即进入流式读取
      if (isEventStream) res.flushHeaders();
      proxyRes.pipe(res);
    },
  },
};

const MOCK_SESSION_DIR = path.resolve(__dirname, 'mock/sessions');
const MOCK_SSE_DIR = path.resolve(__dirname, 'mock/sse');

/** 读取目录下指定扩展名的文件名（排序）；目录不存在时返回 null。 */
function readMockDir(dir, ext) {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(ext))
      .sort();
  } catch {
    return null;
  }
}

/**
 * 开发期 mock SSE 文件列表：读取 mock/sse/*.txt，文件名（去扩展名）即 key。
 * 往 mock/sse/ 里加抓包文件即可在 /dev/benchmark 中选择回放。
 */
function createMockSseListHandler() {
  return (req, res) => {
    const files = readMockDir(MOCK_SSE_DIR, '.txt');
    if (!files) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: 'mock/sse 目录不存在' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(files.map((file) => ({ key: file.replace(/\.txt$/, ''), title: file }))));
  };
}

/**
 * 开发期 mock SSE：把 mock/sse/{key}.txt 当作真实事件流发出去。
 *
 * 用于 /dev/benchmark 验证「客户端通过 SSE 接收」的整条链路（fetch + 流式读取 + 逐条渲染）。
 * 查询参数 `speed`：每秒事件数；`0`（默认）表示全速分块发送，`13` 接近该日志的真实速率。
 * 发送完保持连接不关闭（与真实 SSE 一致），由客户端 abort。
 */
function createMockSseHandler() {
  return (req, res) => {
    // 只匹配目录内已有文件名，避免路径穿越
    const files = readMockDir(MOCK_SSE_DIR, '.txt');
    const filename = `${req.params.key}.txt`;
    if (!files || !files.includes(filename)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: `mock/sse/${filename} 不存在` }));
      return;
    }
    let text;
    try {
      text = fs.readFileSync(path.join(MOCK_SSE_DIR, filename), 'utf8');
    } catch {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: `mock/sse/${filename} 不存在` }));
      return;
    }

    // 日志可能是 CRLF（Windows 抓包），按空行分帧时要把 \r 一起吃掉，否则整份文件会被当成 1 帧。
    // 帧里还混有 `:heartbeat` 注释帧，只统计事件帧作为总数。
    const frames = text.split(/\r?\n\r?\n/).filter((frame) => frame.trim());
    const total = frames.filter((frame) => frame.trimStart().startsWith('data:')).length;
    const speed = Math.max(0, Number(req.query.speed) || 0);
    // 每条事件挂一个 setTimeout 会受最小定时器粒度影响（实测只有目标的 1/3），
    // 改成固定 20ms 节拍、每拍发 batch 条，速率才和 speed 对得上。
    const batch = speed > 0 ? Math.max(1, Math.round(speed / 50)) : 200;
    const interval = speed > 0 ? Math.max(1, (batch / speed) * 1000) : 0;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      // 客户端用它显示进度分母（真实 SSE 没有这个头，仅用于基准页）
      'X-Total-Events': String(total),
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let index = 0;
    let timer = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const writeNext = () => {
      if (res.writableEnded || res.destroyed) return stop();
      for (const end = Math.min(index + batch, frames.length); index < end; index++) {
        res.write(`${frames[index]}\n\n`);
      }
      if (index < frames.length) {
        timer = setTimeout(writeNext, interval);
      }
    };

    req.on('close', stop);
    writeNext();
  };
}

/**
 * 开发期 mock 会话列表：读取 mock/sessions/*.json 的元数据（不含消息体）。
 * 文件名（去扩展名）即 key（按文件名排序）；往目录里加文件即可在 /dev/benchmark 下拉里选择。
 * 消息体由 /mock/sessions/:key 按需返回，便于基准页把 fetch 耗时一并计入统计。
 */
function createMockSessionsListHandler() {
  return (req, res) => {
    const files = readMockDir(MOCK_SESSION_DIR, '.json');
    if (!files) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: 'mock/sessions 目录不存在' }));
      return;
    }
    try {
      const sessions = files.map((file) => {
        const body = JSON.parse(fs.readFileSync(path.join(MOCK_SESSION_DIR, file), 'utf8'));
        return {
          key: file.replace(/\.json$/, ''),
          title: body.title || file,
        };
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(sessions));
    } catch (e) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: `mock/sessions 解析失败：${e.message}` }));
    }
  };
}

/**
 * 开发期 mock 会话消息：把 mock/sessions/{key}.json 当作 GET /sessions/{id}/messages 的响应体。
 * 文件结构为 `{ title, messages: Msg[], is_running? }`（messages 与真实接口一致）；
 * ai-report.json 由 mock/sse/ai-report.txt 的事件经 SDK（AssistantMsg + appendEvent）重放生成，
 * 用于 /dev/benchmark 对比「SSE 事件流回放」与「历史整载」两条渲染路径。
 */
function createMockSessionHandler() {
  return (req, res) => {
    // 只匹配目录内已有文件名，避免路径穿越
    const files = readMockDir(MOCK_SESSION_DIR, '.json');
    const filename = `${req.params.key}.json`;
    if (!files || !files.includes(filename)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: `mock/sessions/${filename} 不存在` }));
      return;
    }
    try {
      const body = JSON.parse(fs.readFileSync(path.join(MOCK_SESSION_DIR, filename), 'utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          key: req.params.key,
          title: body.title || filename,
          messages: body.messages || [],
          is_running: body.is_running ?? false,
        }),
      );
    } catch (e) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: `mock/sessions/${filename} 解析失败：${e.message}` }));
    }
  };
}

module.exports = {
  publicPath,
  outputDir: 'dist',
  assetsDir: 'static',
  // 由 @vue/cli-plugin-eslint 处理：'warning' 让 lint 结果以 warning 输出；
  // 配合下面 eslint-loader 的 failOnError，error 级规则仍会中断构建。
  lintOnSave: 'warning',
  // 仅转译发布为 ES2020+/ESM 的依赖（webpack 4 默认不转译 node_modules）。
  // 白名单来自 2026-09-07 实测：关闭全量转译后只有这 4 个包触发 module parse 失败，
  // 其余依赖（element-ui/date-fns/dompurify/remend/@iconify/vue2 等）均为 webpack 4 可解析产物。
  transpileDependencies: ['@agentscope-ai/agentscope', 'cron-parser', 'marked', 'mime-types'],
  devServer: {
    port: 5173,
    host: '0.0.0.0',
    proxy: DEV_PROXY,
    before(app) {
      app.get('/mock/sse', createMockSseListHandler());
      app.get('/mock/sse/:key', createMockSseHandler());
      app.get('/mock/sessions', createMockSessionsListHandler());
      app.get('/mock/sessions/:key', createMockSessionHandler());
    },
  },
  chainWebpack(config) {
    config.module
      .rule('vue')
      .use('vue-loader')
      .tap((options) => {
        // 为 2.6.14 版本的 Vue 编译器启用 ?. 语法
        options.compiler = require('vue-template-babel-compiler');
        return options;
      });

    // lintOnSave:'warning' 时 eslint-loader 把所有问题按 warning 输出；
    // 打开 failOnError 让 error 级规则仍然中断构建。
    if (config.module.rules.has('eslint')) {
      config.module
        .rule('eslint')
        .use('eslint-loader')
        .tap((options) => ({ ...options, failOnError: true }));
    }
  },
  configureWebpack: {
    externals: cdnExternals,
    plugins: [
      codeInspectorPlugin({
        bundler: 'webpack',
      }),
      // 仅在 CDN 构建时启用；development / 关闭 CDN 时依赖照常打进 bundle（离线可开发）。
      ...(useCdn
        ? [
            new WebpackCdnPlugin({
              prod: true,
              publicPath,
              pathToNodeModules: __dirname,
              prodUrl: 'https://registry.npmmirror.com/:name/:version/files/:path',
              modules: CDN_MODULES,
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        // webpack 4 不支持 package.json 的 exports 字段，手动映射子路径导出
        '@agentscope-ai/agentscope/event': path.resolve(
          __dirname,
          'node_modules/@agentscope-ai/agentscope/dist/event/index.js',
        ),
        '@agentscope-ai/agentscope/message': path.resolve(
          __dirname,
          'node_modules/@agentscope-ai/agentscope/dist/message/index.js',
        ),
        // htmlparser2 的 ESM 构建含 webpack 4 不支持的 `export * as`，强制走 CommonJS 入口
        htmlparser2: path.resolve(__dirname, 'node_modules/htmlparser2/lib/index.js'),
        // docx 的 ESM 构建含 rolldown 的 `typeof require` 兼容分支，webpack 4 会报
        // Critical dependency，改用 CommonJS 构建（按需 import 时仍会单独分包）
        // 注意 key 里的 $ 是 webpack alias 的「精确匹配」修饰符，不是模块名的一部分：
        // 源码里写的是普通 import('docx')，只有精确匹配才不会前缀匹配到下一行的
        // docx/embedded-files（否则会被改写成 index.cjs/embedded-files 导致解析失败）
        docx$: path.resolve(__dirname, 'node_modules/docx/dist/index.cjs'),
        // embedded-files 子路径（OLE 嵌入非图片附件）同理，webpack 4 不读 exports 字段
        'docx/embedded-files': path.resolve(__dirname, 'node_modules/docx/dist/embedded-files.cjs'),
      },
    },
  },
  css: {
    loaderOptions: {
      less: {
        additionalData: '@import "~@/styles/variables.less";',
      },
    },
  },
};
