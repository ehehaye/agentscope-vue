# agentscope-vue

AgentScope 官方 Web UI（原 React + Vite）迁移到 Vue 2 的项目：**Vue 2.6.14 + vue-cli 4 / Webpack 4**，保留原后端协议与交互逻辑。

## Project

- 技术栈：Vue 2.6 + JS（无 TS）+ vue-router 3 + Vuex 3 + Element UI 2.15 + Tailwind v2（`@tailwindcss/postcss7-compat`）+ Less；组合式 API 由 `@vue/composition-api` 提供。
- 包管理器：**pnpm**（`pnpm-lock.yaml` / `pnpm-workspace.yaml`），不要用 npm/yarn 安装。
- 入口：`src/main.js` → `src/App.vue`（根节点 `#as-app`）→ `setupPlugins(Vue)`（`src/plugins/index.js`）。默认 dev 端口 `5173`。
- 模板允许 `?.` / `??`，经 `vue-template-babel-compiler` 编译（见 `vue.config.js`）。
- 命名空间隔离：Tailwind 类名统一 `tw-` 前缀，CSS 变量统一 `--as-`，弹层作用域见 `src/styles/index.css`。

## Commands

```bash
pnpm install
pnpm dev              # vue-cli-service serve（5173）
pnpm build            # 生产构建到 dist/
pnpm preview          # 生产模式本地预览
pnpm test:unit        # jest（tests/unit/**/*.spec.js）
pnpm test:unit:watch
pnpm test:e2e         # Playwright（tests/e2e，假后端 + 独立端口）
pnpm test:e2e:ui
pnpm lint             # ESLint：eslint:recommended + plugin:vue/essential，不做样式检查
pnpm lint:fix
pnpm format           # prettier --write
pnpm format:check
```

- 运行时：`engines.node >= 20`，`.nvmrc` 指向 22 系列（本地验证版本）；包管理器固定用 pnpm。
- 单测：jest 29 + `@vue/vue2-jest`（不走 `@vue/cli-plugin-unit-jest`），配置见 `jest.config.js`；模板编译使用 `vue-template-babel-compiler` 以支持 `?.`，与构建保持一致。当前 50 个 suite / 429 个用例，全部通过；`tests/unit/setup.js` 通过 `setupFiles` 全局安装 Composition API。
- E2E：Playwright（Chromium），配置见 `playwright.config.js`；`tests/e2e/fake-server.js` 在 8900 提供最小 REST + SSE，应用跑在 5174 并通过 `DEV_PROXY_TARGET` 指过去，不占用本机 8000 的真实后端。
- ESLint：`.eslintrc.js` 继承 `eslint:recommended` + `plugin:vue/essential`（JS/Vue 正确性规则），**不启用格式规则**，格式交给 Prettier；`no-unused-vars` 为 error（`^_` 豁免）、`vue/multi-word-component-names` 关闭（内部 UI 原语沿用单词命名）。
- CI：`.github/workflows/ci.yml` 在 PR 上跑 lint / format:check / test:unit / test:e2e；`deploy-pages.yml` 通过 `uses: ./.github/workflows/ci.yml` 复用同一套检查作为部署门禁。
- Prettier：`printWidth 120`、单引号、`singleAttributePerLine`，改完代码跑 `pnpm format:check`。

## Architecture

- `src/api/` — 后端接口层。`mapping.js` 是端点 SSOT：每个 key 声明 `direct`（Python 直连）与可选 `proxy`（Java 中转）的 `{method, path}`；`client.js` 是原生 fetch 封装（统一 `X-User-ID` 头、`ApiError`、超时、SSE/multipart）；各资源模块（`chat/agent/session/knowledgeBase/mcp/skill/...`）由此汇出（见 `index.js`）。业务代码只能 `client.request(key, {...})`，**禁止硬编码 URL**。
- `src/composables/` — 组合式逻辑。`vue.js` 是统一桥接层，所有 API 导入必须走它；`vue-router.js` 同理。`useMessages/useSessions/useChat*` 等封装各业务。
- `src/store/` — Vuex `modules/{app,workspace,chat,upload}`，由 `index.js` 组装；`app/setupComplete` 驱动 `/setup` 路由门禁。
- `src/constants/` — `app-state.js`：`AppStorageKeys`（localStorage 键 SSOT，禁止散落字面量）+ `AppDefaults` + `App*` 前端状态机枚举；`protocol.js`：SDK/后端协议枚举。
- `src/router/index.js` — history 模式；`/setup` 公开页，其余挂在 `components/layout/AppLayout.vue` 下（chat/credential/channel/schedule/sop/knowledge/mcp/skill/dev）。
- `src/components/` — 业务组件（`chat/exports/panel/dialog/drawer/form/md/sop/...`）；`src/views/` — 页面；`src/lib/` — `toast`、工具；`src/utils/` — 纯函数（`ast/html/common/agentscope/sop/streamingAudio/export/word/file`）。
- `src/components/md/` — Markdown 渲染层：`MarkdownRenderer.vue`（`marked` + `highlight.js` + `remend` + `htmlparser2` 生成 AST）→ `NodeRenderer.vue` / `TextNodeRenderer.vue` 递归渲染；`marked.js` 集中 marked renderer/lexer 配置，`render.js` 提供「md → 消毒 HTML」共享入口；`registry.js` 注册代码块/标签自定义组件（`registerCodeBlockComp` / `registerTagComp`，可选 `toDocx` 参与 Word 导出）。`MarkdownRenderer` 的 `streaming` prop 只在流式块上启用 `TextNodeRenderer`（`appendData` / `replaceData` 复用同一 Text 节点保留选区），静态内容文本直接渲染为文本 vnode；流式结束后检查当前选区，与当前渲染器无交集则切回文本 vnode，有交集则保留 `TextNodeRenderer` 避免替换 Text 节点丢失选区。`TextNodeRenderer` 同步路径缓存 Text 节点引用、以 `textNode.data` 为旧值（不常驻完整字符串）、按长度短路后再 `startsWith`，非追加更新用 `replaceData` 只替换公共前后缀之间的变化区间。Markdown 渲染样例以 mock 数据格式存放：静态 / XSS / ECharts 样例为 `mock/sessions/markdown-*.json`，流式样例为 `mock/sse/markdown-stream.txt`。
- `src/components/exports/` — 导出入口：`ExportButton.vue` 按 `type` 分发（默认 `word`，可选 `pdf`）到 `ExportWordButton.vue`（会话消息 → docx）与 `ExportPdfButton.vue`（区域打印/PDF）。Word 管线分两层：`utils/export.js` 负责会话语义（角色标签、用户纯文本），`utils/word.js` 是通用 Markdown/HTML AST → docx 转换器（`docx` 按需懒加载），两者不互相耦合。
- `src/components/chat/` 输入区外部附件能力：`TextInput` 接收 `attachments`（`{ id, name, icon?, block }[]`，chips 展示在输入框顶部；发送时把各 `block` 追加进 contentBlocks，随后冒泡 `clear-attachments`；chip 的 × 冒泡 `remove-attachment`）；`ChatContent` 只做透传（`attachments` prop、`#actions` 插槽、两个附件事件原样向上冒泡）；`MentionPicker.vue` 是纯交互容器（@ 按钮 + 弹层外壳 + 单条限制，选中经默认作用域插槽暴露的 `select(candidate)` 回传，候选渲染、数据与附件 block 的组装完全由插槽决定）。业务侧封装示例 `views/chat/FormatMention.vue`（el-tree 结构的大模型输出格式提示语库，text block 以 getter 形式在发送时求值）。
- `src/components/chat/` 消息内容渲染：`ASBlock.vue` 按块类型分发渲染，流式 Markdown 内容由局部叶子组件 `BlockMarkdown` 读取 `block.text` / `block.thinking` 后交给 `MarkdownRenderer`；不要把这类字段读取放回 `ASBlock` 模板，否则每个增量都会重渲染 ASBlock，并连带强制更新带插槽的 `Collapsible` / `MessageScroller` / `Scrollbar` 插槽链。
- `src/components/chat/` 消息状态与错误提示：`message-view.js#resolveMessageView(message, { isLast, phase })` 纯函数统一派生每条消息的 `{ status, notice, alert }`（用户消息状态行 / 气泡内提示 / 列表尾部提醒）；`ChatErrorNotice.vue` 只渲染模型回复错误（`ErrorInfo` / `finished_reason`：历史错误、429、中断弱提示、尾部最大迭代与可重试 ErrorType 的「继续」），`InputErrorNotice.vue` 只显示输入框交互/连接层错误（store `error` / `ApiError`）；用户发送失败只挂在消息 `error` 上由工具栏状态行显示「消息发送失败」，不写入全局 `error`。
- `src/views/dev/` — 内部验证页（路由与侧边栏入口仅在 `NODE_ENV=development` 注册，生产构建经死分支消除不生成对应 chunk）：`benchmark.vue`（`/dev/benchmark`，SSE 回放基准）。`mock/` 数据按目录区分：`mock/sse/*.txt` 放 SSE 事件流（**`benchmark-test.txt` 为统一基准验证样本**：1.5 MB / 5876 事件 / 7383 字 / 39 块；`ai-report.txt`、`markdown-stream.txt` 与由会话样例生成的 `01-*`~`22-*`、`markdown-*.txt`、`asblock-*.txt` 仅作功能与渲染样例），`mock/sessions/*.json` 放会话消息 `{ title, messages }`（messages 结构与历史接口一致，含错误场景 `01-*`~`22-*`、`ai-report.json`、Markdown 样例 `markdown-*.json` 与覆盖 ASBlock 全渲染分支的 `asblock-01`~`asblock-11` 样例），往目录新增文件会自动出现在基准页下拉中。`vue.config.js` devServer 中间件提供 `/mock/sse`（列表）与 `/mock/sse/:key`（回放；`?speed=` 为 0 时全速每拍 200 帧，大于 0 时按 20 ms 节拍发送 `round(speed / 50)` 帧，预设 全速 / 10000 / 1000 / 100 / 10，`10` 为模拟低速档，不代表抓包原始节奏）、`/mock/sessions`（元数据列表）与 `/mock/sessions/:key`（消息体 `{ key, title, messages, is_running }`）。基准页用 `SegmentedControl` 切换「SSE 回放 / Sessions 会话」，`tab`、`sse`、`session` 与 URL query 同步（`useRouteQueryState` + `router.replace`；`tab` 默认 sse 不写入，`sse` / `session` 缺省或无效时取各列表第一条）；Sessions tab 选中/恢复会话时自动加载并记录拉取 + 渲染耗时、渲染次数与 DOM 统计；SSE 回放通过渲染探针 `window.__asRenderProbe`（全局 mixin 仅在本页挂载期间计数，且只统计 `ChatContent` 子树内的组件）对比同机前后结果；基准验证一律以 `mock/sse/benchmark-test.txt`（下拉「SSE：benchmark-test」）为准，效率按 README「开发期性能基准：SSE 回放」的对数效率分口径记录（`50 × log10(基线渲染密度 ÷ 当前渲染密度)`，基线 `cafab1e` = 114.541 次/事件 记 0 分），不要换样本或混用旧的整页探针口径。
- `src/polyfills/` — 旧浏览器补齐 `AbortSignal` 等，`main.js` 首行引入。

## Conventions

- 组合式 API / router 一律从 `@/composables/vue.js`、`@/composables/vue-router.js` 导入，不直接 import 底层库（便于将来升级 Vue 3 时只改桥接层）。
- 请求一律经 `src/api/client.js` + `mapping.js` 的端点 key，不写死 URL；新增端点只改 `mapping.js`。
- localStorage 键一律用 `AppStorageKeys`（唯一例外：`public/index.html` 首帧脚本里与 `THEME` 同值的字面量，改动需两边同步）。
- 样式：Tailwind 类加 `tw-`，设计令牌用 `--as-` 变量（定义在 `src/styles/index.css`）。
- 深浅色主题：Tailwind v2 在 `prefix: 'tw-'` 下把 `dark:` 编译为 `.tw-dark ...`；切换主题需同时 toggle `dark` 与 `tw-dark`（`public/index.html` 首帧脚本与 `store/modules/app.js#SET_DARK` 两处保持同步）。
- 样式能力边界（Tailwind v2 / `@tailwindcss/postcss7-compat`）：只使用 v2 能编译的标准写法。`tailwind.config.js` 已补齐 `amber` / `emerald` 色板（含 `950`）与 `green` / `red` 的 `950`、`minWidth` / `minHeight` / `maxWidth` 的数字刻度（`tw-min-w-5`、`tw-max-w-64` 等）、`width.fit`，并按需开启 `disabled` / `focus-visible` 变体。**禁止使用 v2 不支持的语法**：颜色透明度 `/xx`、`size-*`、`has-[...]`、`data-[...]`、`aria-*`、`peer-*`、`group-data-*`、命名分组 `group/name`、`before:` / `after:`、任意选择器 `[&_svg]:` / `[a]:`、`basis-full`、`underline-offset-*`、`text-balance`、`@container`、`nth-last-*`；placeholder 用 v2 的 `tw-placeholder-<color>`。透明色改用设计令牌（如 `tw-text-text-tertiary`）或浅色阶，`size-*` 用 `tw-w-* tw-h-*`，确实无法表达的直接删掉（接受降级）。新增/修改 class 后可用 `purge: []` 全量构建核对是否产出 CSS（当前 `src` 全量扫描无未生效类名，仅 `InputGroup.js` 中 `tw-inline-start` 等 4 个是映射 key 非类名）。
- `webpack 4` 限制在 `vue.config.js` 里以 alias / `transpileDependencies` 绕过（`@agentscope-ai/agentscope/event|message`、`htmlparser2`、`remend`）；新增 ESM-only 依赖需同步处理 alias 与 `jest.config.js` 的 `moduleNameMapper`/`transformIgnorePatterns`。
- 工具结果监听：`useMessages(..., { tools: { [toolName]: (tool) => {}, '*': fallback } })`，在 `TOOL_RESULT_END` 后按工具名分发；`tool = { name, input, output }` 由 `src/utils/agentscope.js#findToolBlocks` 反查，分发逻辑在 `store/modules/chat.js#processEvent`。
- SSE 渲染：`src/api/session.js#streamEvents` 按攒批节奏产出事件数组（每批 ≤ `SSE_BATCH_MAX` = 200，时间闸门 `SSE_RENDER_INTERVAL_MS` = 120 ms 与 `MarkdownRenderer` 的 `RENDER_INTERVAL_MS` = 120 ms 保持 1:1 对齐，改动需两处同步），`store/modules/chat.js#processEvents` 整批同步处理，同一批只触发一次渲染；不要退回逐条事件渲染，改动后统一用 `/dev/benchmark` 的「SSE：benchmark-test」（`mock/sse/benchmark-test.txt`）做前后对比，并记录三档（全速 / 1000 / 100 条每秒）渲染次数与对数效率分（见 README「开发期性能基准：SSE 回放」）。
- 导出：Markdown → docx 统一走 `src/utils/word.js`（通用，不含角色/消息语义）；会话级语义（角色标签、用户纯文本、连续同角色合并）放 `src/utils/export.js#buildExportSections`；按钮与排版原语在 `src/components/exports/`。新增可导出的 Markdown 自定义节点时，在 `registry.js` 的注册项里提供 `toDocx(props, ctx)` 即可。
- 输入框扩展：向消息注入外部内容（@ 引用等）一律走 `attachments` 链路，入口按钮/弹层经 `ChatContent` 的 `#actions` 插槽注入；`ChatContent` 与 `TextInput` 不感知具体业务（MentionPicker / FormatMention 即按此分层组合的参考实现）。

## Docs

- 仓库内：`docs/API.md`（直连清单）、`docs/API-java-proxy.md`（Java 中转映射，含 SSE/multipart/下载备注）、`docs/STRUCTURE.md`（↔ 官方 React 结构对照）、`docs/DATA-FLOW.md`（以 chat 会话为例的端到端数据流）、`docs/EXPORT_FLOW.md`（会话 / Markdown → Word 导出的端到端数据流）。
- **AgentScope 官方文档（查阅资料）**：[`https://docs.agentscope.io/llms.txt`](https://docs.agentscope.io/llms.txt) —— LLM 友好的文档总索引，进入后按 `/_llms/*` 索引逐级下钻到具体页面。需确认后端行为、协议语义、SDK API 时优先查它。
  - 版本化入口：`https://docs.agentscope.io/zh/versions/<version>`；该 `<version>` 取自 `package.json` 的 `version`——它代表**本项目实现/对齐到的 AgentScope 版本**（当前 2.0.10），`AppSidebar.vue` 据此链接到对应版本文档。
  - 新项目用 `/stable/`；不要混用 AgentScope 1.x 与 2.x API；引用安装/示例代码时标明版本。

## Notes

- CDN 引入：由 `webpack-cdn-plugin` 接管（清单在 `vue.config.js#CDN_MODULES`），版本从本地 `node_modules` 读取后拼 `registry.npmmirror.com` URL，并自动生成 externals、注入 `index.html`；仅在 `VUE_APP_USE_CDN=true` 的生产构建启用。`highlight.js/lib/common` 的子路径导入需单独补一条 externals 映射。
- Tailwind IntelliSense（VSCode）：`package.json` 的 `tailwindcss` 别名依赖（`npm:@tailwindcss/postcss7-compat@^2.2.17`）用于让插件在 pnpm 严格依赖下解析到 v2，不要移除；本地 `.vscode/settings.json`（已被 `.gitignore` 忽略）需配置 `"tailwindCSS.experimental.configFile": "tailwind.config.js"`（避免 `src/styles/index.css` 被误判为 v4 配置），并把自定义类属性 `wrap-class` / `view-class` / `trigger-class` / `content-class` / `active-class` / `row-class-name` 加入 `"tailwindCSS.classAttributes"`（默认仅识别 `class` / `className` / `ngClass` / `class:list`）。
- 版本号：`package.json` 的 `version` 代表**本项目实现/对齐到的 AgentScope 版本**（非本 UI 自身版本），是唯一来源；`AppSidebar.vue` 直接 import 并链接到 `https://docs.agentscope.io/zh/versions/<version>`（当前 2.0.10），跟进新 AgentScope 版本时同步升级。
- Markdown 渲染：流式消息统一走 `src/components/md/`（见 Architecture）。拼接后的 HTML 必须整体经 DOMPurify 消毒一次（如 `md/render.js`、`src/views/mcp/HubPanel.vue` 的 readme），不要拆分 sanitize。
- Markdown 导出：`utils/word.js` 复用 `md/render.js` 的消毒 HTML 与 `registry.js` 的节点匹配规则（`data-lang` / `tagName`），因此新增自定义节点只需在注册处补 `toDocx`；`docx` 依赖必须保持按需 `import()`，避免进入首屏包。
