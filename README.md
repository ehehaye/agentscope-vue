# AgentScope Web UI — Vue 2 迁移版

本项目将 [AgentScope 官方 Web UI 示例](https://github.com/agentscope-ai/agentscope/tree/main/examples/web_ui) 由 React 迁移至 Vue 2，面向国内常见的 Vue 2 老项目技术栈（vue-cli 4，Webpack 4 / 5），在不改变后端协议与交互逻辑的前提下，提供可直接运行、可复用、可二次开发的 Web 控制台。

> 在线预览：<https://as-vue.3mo.me/setup>

## 项目背景

原示例基于 React 实现。为便于已有 Vue 2 业务以较低成本接入 AgentScope 的聊天、知识库、MCP、定时任务、SOP 等能力，本项目将其完整迁移为 Vue 组件体系，并保留原有交互逻辑与后端协议。

`package.json` 中的 `version`（当前为 `2.0.10`）表示本项目所对齐的 AgentScope 版本，而非 UI 自身的版本号；侧边栏的版本标识据此链接到对应版本的官方文档。

## 界面预览

<p align="center">
  <img src="docs/images/screenshot.png" alt="AgentScope Web UI 主界面" width="880" />
</p>

## SOP：多步骤流程编排

SOP（Standard Operating Procedure，标准作业流程）模块支持流程定义、发起运行、步骤进度跟踪以及人工 / 智能体验收。运行详情内嵌只读会话查看器，复用聊天内核的 SSE（Server-Sent Events）与工具授权能力，人在回路（Human-in-the-Loop，HITL）交互均在页面内完成。

- **流程详情**：左侧展示步骤定义，右侧展示运行记录。运行记录支持标题模糊搜索、状态与日期筛选、排序及分页；查询条件同步至 URL，返回页面时自动恢复。
- **运行详情**：顶部步骤条展示各步骤状态并支持切换。「交付」标签页按内容块渲染 Markdown 交付物与验证记录，人工验收时底部提供通过 / 驳回操作，驳回时可填写原因；「会话」标签页实时订阅 SSE，保留工具授权、AskUser 等 HITL 交互。

<p align="center">
  <img src="docs/images/sop-detail.png" alt="SOP 流程详情" width="880" />
</p>

<p align="center">
  <img src="docs/images/sop-run.png" alt="SOP 运行详情与人工验收" width="880" />
</p>

## 导出：Word / PDF

聊天历史与 SOP 交付内容支持一键导出 Word（`.docx`）：

- **按角色分段**：消息按 `用户` / `助手` 分组，连续同角色消息自动合并；只导出文本内容，`thinking`、工具调用、工具结果与数据块会被跳过。
- **内容还原**：用户消息按纯文本保留原始换行（与界面一致），助手消息按 Markdown 渲染；标题、列表、表格、代码块与 ECharts 图表会一并写入，图表以 PNG 图片内嵌。
- **按需加载**：`docx` 依赖只在点击导出时动态加载，不影响首屏体积。

实现上分为两层：[src/utils/export.js](src/utils/export.js) 负责会话语义（角色分段、文本提取），[src/utils/word.js](src/utils/word.js) 是通用的 Markdown → docx 转换器，复用 Markdown 渲染层的消毒 HTML 与自定义节点注册（`registry.js` 的 `toDocx`）。按钮入口在 [src/components/exports/](src/components/exports/)：`ExportButton` 按 `type` 分发，当前入口使用 `word`，同时保留 `pdf`（浏览器打印）分支。完整的端到端数据流向见 [docs/EXPORT_FLOW.md](docs/EXPORT_FLOW.md)。

## 开发期性能基准：SSE 回放

聊天区的渲染成本主要来自 SSE 事件流：一次回复可能拆成数千条增量事件，逐条触发渲染会让耗时和组件更新次数迅速放大。仓库内置基准页 [/dev/benchmark](src/views/dev/benchmark.vue)（侧边栏「回放基准」），用真实抓包日志走真实链路回放，便于做同机、可复现的前后对比。页面提供两条渲染路径：「SSE 拉流回放」按所选节奏送达事件；「Sessions 会话」下拉可选择任意会话样例一次性上屏，其中 `ai-report` 由同一份事件重放生成，可对比两条路径的开销，其余为各类错误场景样例（429、各 ErrorType、中断、发送失败、最大迭代等）与 Markdown 渲染样例，无需后端即可预览。此外可用「选择日志文件回放」直接回放本地抓包日志（例如团队流水线），不依赖 devServer。

### 回放链路

- **数据源**：`mock/sse/ai-report.txt` 是一次真实回复的抓包（约 529 KB），`mock/sse/markdown-stream.txt` 是 Markdown 流式渲染样例的 SSE 抓包；页面下拉选择后由 devServer 中间件按 SSE 帧原样回放（仅 `pnpm dev` 下存在，生产构建不包含）。mock 目录格式、devServer 接口与基准页 URL 参数约定见 [AGENTS.md](AGENTS.md)。
- **客户端**：与 [src/api/session.js](src/api/session.js) 的 `streamEvents` 共用同一段攒批实现 [src/utils/SseBatchStream.js](src/utils/SseBatchStream.js)——`fetch` + `ReadableStream` + 按 `data:` 行解析；分片快于 50 ms（`SSE_RENDER_INTERVAL_MS`）时先进缓冲区，到点放行且单批 ≤ 200 条（`SSE_BATCH_MAX`），每批后 `nextTick`。
- **节奏**：下拉框通过 `?speed=` 控制每秒事件数，预设档位为全速 / 10000 / 1000 / 100 / 10 条/秒（`10` 为模拟低速档，不代表任何抓包的原始节奏）；节拍换算见 [AGENTS.md](AGENTS.md)。
- **收尾**：mock 发完不主动关连接（与真实 SSE 一致），客户端收到 `REPLY_END` 后主动取消响应体（`SseBatchStream` 迭代收尾时释放读取锁）。
- **本地日志回放**：「选择日志文件回放」读取本地 SSE 抓包（如 7 MB 的团队流水线 TeamPipeline.txt），不经过 devServer，解析后按同一节奏与同一消费流程渲染（事件原样交给 `processEvents`，不做额外展开）。
- **会话样例**：「Sessions 会话」下拉选择后按 key 拉取并一次性 `SET_MESSAGES` 上屏，记录拉取 + 渲染耗时与渲染次数：选 `ai-report.json`（由 `mock/sse/ai-report.txt` 经 SDK 重放生成）可对比「事件流回放」与「历史整载」两条路径；其余为错误场景样例与 Markdown 渲染样例（静态 / XSS / 23 类 ECharts 复杂示例），不依赖后端数据库。会话目录格式、接口与 URL 参数约定见 [AGENTS.md](AGENTS.md)。

### 指标口径

| 指标                | 含义                                                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 事件                | 已接收的事件数                                                                                                                                                                    |
| 耗时                | 从发起 `fetch` 到渲染完成                                                                                                                                                         |
| 每条                | 平均每条事件的耗时                                                                                                                                                                |
| 渲染次数            | 全局 mixin 统计的 `updated` 次数，仅统计 `ChatContent` 子树内组件（排除控制区控件的连带更新）；`window.__asRenderProbe` 可查看分组件明细（函数式组件没有 `updated` 钩子，不计入） |
| 块数 / 文本字符     | 从渲染结果读回的内容块数与文本长度                                                                                                                                                |
| 应与日志一致        | 渲染文本长度是否等于所有 `TEXT_BLOCK_DELTA` 的 `delta` 长度之和，用于发现丢事件                                                                                                   |
| DOM 元素 / 文本节点 | TreeWalker 遍历渲染区统计；JS 堆取 `performance.memory`，仅 Chromium 提供，波动大只作参考                                                                                         |

### 回放数据构成

`mock/sse/ai-report.txt` 共 2077 帧 / 2046 条事件（`:heartbeat` 注释帧 31 个不计），约 529 KB：

| 事件类型                                      | 条数         |
| --------------------------------------------- | ------------ |
| `THINKING_BLOCK_DELTA`                        | 782          |
| `TEXT_BLOCK_DELTA`                            | 644          |
| `TOOL_CALL_DELTA`                             | 516          |
| `TOOL_CALL_START` / `TOOL_CALL_END`           | 15 / 15      |
| `TOOL_RESULT_START` / `_TEXT_DELTA` / `_END`  | 15 / 15 / 15 |
| `MODEL_CALL_START` / `MODEL_CALL_END`         | 5 / 5        |
| `TEXT_BLOCK_START` / `TEXT_BLOCK_END`         | 5 / 5        |
| `THINKING_BLOCK_START` / `THINKING_BLOCK_END` | 3 / 3        |
| `REPLY_START` / `REPLY_END`                   | 1 / 1        |
| `HINT_BLOCK`                                  | 1            |

文本增量合计 4971 字，最终渲染为 39 个内容块。

### 实测结果

2026-01-01 在 dev 模式、Chrome（headless，macOS）下重测，渲染探针已收敛为仅统计 `ChatContent` 子树内组件（[`8a478ee`](https://github.com/ehehaye/agentscope-vue/commit/8a478ee)）；全速与 1000 条/秒各跑 3 次取代表值，100 条/秒跑 1 次：

| 节奏       | 耗时    | 每条     | 渲染次数 | 块数 | 文本字符 | 与日志一致 |
| ---------- | ------- | -------- | -------- | ---- | -------- | ---------- |
| 全速（0）  | 0.08 s  | 0.04 ms  | 646      | 39   | 4971     | 是         |
| 1000 条/秒 | 2.18 s  | 1.07 ms  | 1325     | 39   | 4971     | 是         |
| 100 条/秒  | 21.78 s | 10.64 ms | 5810     | 39   | 4971     | 是         |

各节奏回放的渲染结果一致：SSE 回放 DOM 元素 758 个、文本节点 341 个；Sessions 会话页整载 `ai-report` 为 1 条消息、耗时约 46 ms（43–54 ms）、渲染 24 次、DOM 元素 748 个 / 文本节点 341 个。

全速回放的耗时几乎都是渲染成本；节流回放的耗时由等待主导——1000 条/秒下 20 ms 节拍本身约 2.06 s（103 拍），渲染开销只占约 5%。渲染次数由消费节奏决定：攒批把放行频率封顶在 20 次/秒，但持续越久放行批次越多（100 条/秒约 1020 批、1000 条/秒约 103 批），同一时刻活跃的块越多每批更新的组件也越多（1000 条/秒约 13 次/批、100 条/秒约 5.7 次/批），因此这一栏只能同节奏前后对比，不能跨节奏横向比较。

### 优化前后

> 以下历史对比中的渲染次数来自旧口径（统计整页组件，含控制区控件被连带强制更新的噪声），与上文重测数字不可直接混比。

[`d49119f`](https://github.com/ehehaye/agentscope-vue/commit/d49119f)（SSE 事件按批处理并收敛渲染成本）用本页做了全速回放对比：

| 版本   | 组件渲染次数 | 耗时        | 块数 / 文本  |
| ------ | ------------ | ----------- | ------------ |
| 优化前 | 73.1 万      | 11.2 s      | 39 / 7383 字 |
| 优化后 | 约 550       | 0.09–0.13 s | 39 / 7383 字 |

主要手段：按网络分片批处理（200 条/批，同批只触发一次渲染）、只登记本次事件涉及的块、终态块冻结、助手消息原地更新、气泡块列表改用稳定 key 且模板不读取每段文本。

MarkdownRenderer 的 **AST 结构共享**（[src/utils/ast.js](src/utils/ast.js) 的 `sameNode` / `reuseUnchanged`）用本页在同机复测（`NodeRenderer` 尚为普通组件时）：

- 手段：每次重解析后与上一棵 AST 逐块深比较（跳过 domhandler 挂的 `parent`/`prev`/`next` 指针），下标相同且内容一致的节点复用旧对象，未变的块不再产生新节点引用。此前 `parseDocument` 每次产出全新对象树，每 120ms 节流刷新都会全树更新一次，渲染次数随消息长度线性放大。
- 配套优化：[`0e76ab8`](https://github.com/ehehaye/agentscope-vue/commit/0e76ab8) 把 `NodeRenderer` 改为函数式组件，不再为每个元素节点创建组件实例；函数式组件没有 `updated` 钩子，探针的渲染次数口径随之变化，前后数字不可直接混比，当前代码的同机实测见上文「实测结果」。
- 结果（两种节奏下块数 / 文本字符 / 与日志一致均不变）：

| 节奏       | 优化前渲染次数 | 优化后渲染次数 |
| ---------- | -------------- | -------------- |
| 全速       | 690            | 627            |
| 1000 条/秒 | 10939          | 6386           |

全速回放 0.2 s 内 MarkdownRenderer 只重解析一两次，渲染次数主要来自批次处理，故变化不大；节流节奏下每次解析不再全树更新，渲染次数下降约 42%。剩余部分主要来自每个网络 chunk 触发的祖先链更新（1000 条/秒 ≈ 50 批/秒 × 气泡/块组件链），见下文「消费节奏与网络分片解耦」。

以上数字受机器、浏览器与 dev 工具链影响，只适合同机前后对比；渲染次数还受网络分片影响，跨节奏、跨口径不可横向比较。判断是否回归时，先看「块数 / 文本字符 / 与日志一致」有没有变化，再看渲染次数与耗时。

### 消费节奏与网络分片解耦

[`3b8c1c9`](https://github.com/ehehaye/agentscope-vue/commit/3b8c1c9)（SSE 消费改用 `SseBatchStream` 攒批）把消费节奏与网络分片解耦：分片快于 50 ms 时先进缓冲区攒着，到点放行且单批 ≤ 200 条，放行频率封顶 20 次/秒；分片慢于 50 ms 的真实流（约 13 条/秒）每片到达即可放行，行为不变。基准页与生产 `streamEvents` 共用这段实现，统计面板同时新增「组件更新 Top 8」热点明细，热点可以直接在页面上看到：

| 节奏       | 攒批前渲染次数 | 攒批后渲染次数 |
| ---------- | -------------- | -------------- |
| 全速       | 735            | 1013           |
| 1000 条/秒 | 5859           | 3047           |

1000 条/秒下消息本体的更新（ASBlock / Collapsible / transition 等）随放行频率近似减半；全速回放因尾部定时器多出一拍，渲染次数略升，量级不变。Top 8 还暴露了一个与消息渲染无关的开销：页面自身的统计 / 进度 ref 每批刷新时，所有带插槽的子组件（按钮、下拉框内部）会被 Vue 2 连带强制更新——攒批后这类刷新随批频下降，但页面级状态刷新在长会话 + 更高速率下仍值得按节奏节流。该噪声已在 [`8a478ee`](https://github.com/ehehaye/agentscope-vue/commit/8a478ee) 中通过探针只统计 `ChatContent` 子树排除。

### 文本节点渲染与实例收敛

`MarkdownRenderer` 只在流式块上启用 `TextNodeRenderer`，静态内容（历史消息、知识库/技能文档等）直接渲染为文本 vnode；流式结束后会检查当前选区，与当前渲染器无交集则切回文本 vnode 回收实例，落在渲染器内则保留 `TextNodeRenderer` 避免丢失选区。`TextNodeRenderer` 的同步优化（复用 Text 节点、局部 `appendData` / `replaceData` 等）实现约定见 [AGENTS.md](AGENTS.md)。

同机实测（dev 模式、Chromium，回复 A 47 块 / 4296 字，前后 DOM 元素/文本节点与渲染次数一致）：

| 路径         | 指标                | 优化前 | 优化后 |   变化 |
| ------------ | ------------------- | -----: | -----: | -----: |
| SSE 全速回放 | 有状态组件实例总数  |   1114 |    392 | −64.8% |
| SSE 全速回放 | TextNodeRenderer 数 |    722 |      0 |  −100% |
| SSE 全速回放 | 预热后耗时中位数    | 120 ms | 109 ms |    −9% |
| SSE 全速回放 | 首次耗时            | 528 ms | 260 ms |   −51% |
| 历史整载     | 有状态组件实例总数  |   1246 |    517 | −58.5% |
| 历史整载     | TextNodeRenderer 数 |    729 |      0 |  −100% |
| 历史整载     | 耗时中位数          |  61 ms |  47 ms |   −23% |
| 历史整载     | 渲染次数            |     29 |     29 |   不变 |

全速回放时整块文本往往在同一批事件内完成（挂载时已到终态），因此结束态不创建 `TextNodeRenderer`；按真实节奏流式时活跃块仍走 `TextNodeRenderer`，结束后仅在选区落在该块内时保留，其余切回纯文本 vnode。

### 复现方式

```bash
pnpm dev
```

打开 `http://localhost:5173/dev/benchmark`，选择节奏后点击「SSE 拉流回放」；控制台可查看 `window.__asRenderProbe` 的分组件明细。

## 技术栈与兼容策略

| 依赖         | 当前实现                                                | 说明                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vue          | 2.6.14                                                  | 兼容 Vue 2.6 老项目；模板中的 `?.` / `??` 语法由 `vue-template-babel-compiler` 支持                                                                                                       |
| 构建工具     | vue-cli 4.5 + Webpack 4                                 | 当前仓库已直接基于 vue-cli 4 运行                                                                                                                                                         |
| 路由         | vue-router 3.x                                          | —                                                                                                                                                                                         |
| 状态管理     | vuex 3.x                                                | —                                                                                                                                                                                         |
| UI 组件库    | Element UI 2.15.x                                       | —                                                                                                                                                                                         |
| 组合式 API   | `@vue/composition-api`                                  | 由 [src/plugins/composition-api.js](src/plugins/composition-api.js) 统一注册；业务代码统一从 [src/composables/vue.js](src/composables/vue.js) 桥接导入，升级时只需替换桥接层              |
| 样式         | Tailwind CSS v2（`@tailwindcss/postcss7-compat`）+ Less | 类名、CSS 变量与根容器均做了命名空间隔离，见下文                                                                                                                                          |
| 旧浏览器兼容 | `abort-signal-polyfill` + core-js                       | 启动时经 [src/polyfills/index.js](src/polyfills/index.js) 引入，为不支持 `AbortSignal.any / timeout / abort` 的旧浏览器补齐能力；按 CJS 路径引入，以规避老构建工具对 `exports` 字段的限制 |
| 导出         | `docx`（按需加载）+ `vue-print-nb`                      | Word 导出复用 Markdown 渲染层；PDF 走浏览器打印，入口按 `type` 分发                                                                                                                       |

若现有工程同样使用 vue-cli 4 / Vue 2.6，可直接将 `src/` 下的组件与视图迁移过去，替换或补充路由、store 后即可接入，无需升级 Element UI、vue-router 或 vuex。

### 命名空间隔离

为降低接入既有样式体系时的冲突，项目对类名、CSS 变量与根容器统一加前缀：

- **Tailwind 类名**：在 [tailwind.config.js](tailwind.config.js) 中配置 `prefix: 'tw-'`，工具类均以 `tw-` 开头（如 `tw-flex`、`tw-bg-red-500`），不会与业务全局样式或 Element UI 冲突。
- **CSS 变量**：所有设计令牌（design token）统一以 `--as-` 前缀声明（如 `--as-primary`、`--as-border`），集中定义在 [src/styles/index.css](src/styles/index.css) 的 `:root` / `.dark` 中；Tailwind 主题色再映射到这些变量（如 `colors.primary: 'var(--as-primary)'`）。
- **根容器**：应用根节点 id 为 `as-app`（见 [src/App.vue](src/App.vue)）。`@tailwind base` 预检写在 [src/styles/index.css](src/styles/index.css) 的 `:where(#as-app) { @tailwind base; }` 内，展开后每条预检选择器都会带上 `:where(#as-app)` 作用域，仅作用于 `#as-app` 内部，避免影响宿主系统。
  - 面向 `html` / `body` 的预检规则会变成 `:where(#as-app) html` 而永不匹配，因此 `tab-size`、`line-height` 等根级声明不再作用于 `#as-app` 自身；宿主页面的 `html, body { margin: 0 }` 保留在文件顶层，未加作用域。
  - 该写法生成原生 CSS 嵌套，要求浏览器支持 CSS Nesting（Chrome/Edge 112+、Safari 16.5+、Firefox 117+）。
- **原子类**：少量从 Tailwind 任意值语法中抽离出的原子类统一放在 `as-` 前缀的 [src/styles/atomic.css](src/styles/atomic.css) 中。

如需更改或移除上述前缀，只需调整对应配置，并借助代码中统一的 `tw-` / `--as-` 标记做全局查找替换，改造成本较低。

### Tailwind v2 能力边界与兼容做法

项目使用 Tailwind v2（`@tailwindcss/postcss7-compat`），不支持 v3/v4 的任意值语法与部分变体。为兼顾样式完整与可读性，约定如下：

- **配置补齐**（[tailwind.config.js](tailwind.config.js)）：补入 v2 缺失的 `amber` / `emerald` 色板（含 `950`）与 `green` / `red` 的 `950` 色阶；把数字间距刻度接到 `minWidth` / `minHeight` / `maxWidth`，使 `tw-min-w-5`、`tw-min-h-4`、`tw-max-w-64` 等可用；补充 `width.fit`（`tw-w-fit`）；开启 `disabled`（透明度、指针事件、背景色）与 `focus-visible`（边框色、ring 宽度）变体。
- **不支持的语法与替代**：不使用颜色透明度 `/xx`（改用 `--as-*` 设计令牌如 `tw-text-text-tertiary` 或相邻浅色阶）、`size-*`（改用 `tw-w-* tw-h-*`）、`has-[...]` / `data-[...]` / `aria-*` / `peer-*` / `group-data-*` / 命名分组 `group/name` / `before:` / `after:` / 任意选择器 `[&_svg]:` / `[a]:` / `basis-full` / `underline-offset-*` / `text-balance` / `@container` / `nth-last-*`（v2 无对应标准写法，直接删除并接受样式降级）；placeholder 用 `tw-placeholder-<color>` 而非 `placeholder:` 变体；`disabled:` / `focus-visible:` 仅对已启用变体的工具类生效。
- **原子类兜底**：少量从 v4 任意值语法抽离的固定样式（如 `tw-rounded-22px`、`tw-max-h-45vh`、`tw-focus-ring-3px`）集中在 [src/styles/atomic.css](src/styles/atomic.css)，其余不支持的变体已删除或改写为 `atomic.css` 中的组件补丁。

曾对 `src` 全量扫描 class 并用 `purge: []` 全量构建核对，当前所有 `tw-` 类名均能产出 CSS（`InputGroup.js` 中的 `tw-inline-start` 等 4 个为组件映射 key，不是 DOM 类名）。新增 class 后建议用同样方式核对。

### VSCode Tailwind CSS IntelliSense

`package.json` 中的 `"tailwindcss": "npm:@tailwindcss/postcss7-compat@^2.2.17"` 用于让 IntelliSense 插件在 pnpm 严格依赖下解析到 v2，不要移除。`.vscode/settings.json`（仓库已忽略）建议配置：

```json
{
  "tailwindCSS.experimental.configFile": "tailwind.config.js",
  "tailwindCSS.classAttributes": [
    "class",
    "className",
    "ngClass",
    "class:list",
    "wrap-class",
    "view-class",
    "trigger-class",
    "content-class",
    "active-class",
    "row-class-name"
  ]
}
```

前者避免把 `src/styles/index.css` 误判为 Tailwind v4 配置，后者让写在自定义透传属性（如 `wrap-class`）中的类名也能获得补全与悬浮提示。

## 快速开始

包管理器为 pnpm，以下命令均在仓库根目录执行。

```bash
pnpm install       # 安装依赖
pnpm dev           # 启动开发服务（默认端口 5173）
pnpm build         # 生产构建
pnpm preview       # 预览构建产物
pnpm test:unit     # 运行单元测试
pnpm lint          # ESLint：仅检查语法与未使用变量（不做样式检查）
pnpm lint:fix      # ESLint 自动修复（可自动修复的问题）
pnpm format        # 按 Prettier 规则格式化
pnpm format:check  # 检查格式
```

前端支持两种后端接入方式：直连 Python（默认），或经 Java 服务中转。默认直连地址为 `http://localhost:8000`，可在 setup 页修改并持久化到 `AppStorageKeys.SERVER_URL`。

提交前建议执行 `pnpm test:unit` 与 `pnpm build`。

## 接口与后端接入

所有请求由端点映射表驱动：业务代码只调用 `client.request(key, { pathParams, params, body, ... })`，不直接拼接 URL。

- **映射表**：[src/api/mapping.js](src/api/mapping.js) 是端点定义的唯一真源（SSOT）。每个端点对应一个 key，分别声明 `direct`（Python 直连）与可选的 `proxy`（Java 中转）的 `{ method, path }`；路径参数写作 `{xxx}`，由 `resolveEndpoint` 插值并做 URL 编码。
- **模式切换**：由 `AppStorageKeys.API_MODE`（存储键 `api_mode`）控制，取值为 `direct`（默认）或 `proxy`。模式在 setup 页选择，并随连接配置经 Vuex `app/saveConfig` 持久化。

| 模式             | Base URL                                          | Method                      | 说明                                                                      |
| ---------------- | ------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| `direct`（默认） | 直连地址，如 `http://localhost:8000`              | GET / POST / PATCH / DELETE | 直连 Python 后端                                                          |
| `proxy`          | 含中转前缀的地址，如 `http://hostname/proxy/api/` | 仅 GET / POST               | 经 Java 中转：PATCH → `POST {path}/update`，DELETE → `POST {path}/delete` |

> Base URL 取自 `AppStorageKeys.SERVER_URL`（存储键 `as-server_url`）；所有 localStorage 键的单一真源为 [src/constants/app-state.js](src/constants/app-state.js) 的 `AppStorageKeys`。

```js
import { API_MODES } from '@/api';
import { AppStorageKeys } from '@/constants/app-state';

// 绕过 setup 页直接切换时：同时改写模式与中转地址
localStorage.setItem(AppStorageKeys.API_MODE, API_MODES.PROXY);
localStorage.setItem(AppStorageKeys.SERVER_URL, 'http://hostname/proxy/api/');
// 此后全部请求自动使用中转地址与 GET/POST 映射
```

> 所有 localStorage 键的单一真源为 [src/constants/app-state.js](src/constants/app-state.js) 的 `AppStorageKeys`。

- **接口文档**：直连清单见 [docs/API.md](docs/API.md)；Java 中转映射版（含映射后的 URL / Method，以及 SSE、multipart、文件下载等特殊场景说明）见 [docs/API-java-proxy.md](docs/API-java-proxy.md)。
- **特殊响应**：SSE 事件流（`stream: true` 返回原始 `Response`）、multipart 上传（XHR）与带 token 的文件下载同样从映射表取路径。中转层需按文档说明做流式或二进制透传，不能按普通 JSON 处理。

> **Tip：本地代理转发 SSE**
> 本地代理转发 SSE 时，代理服务器可能把响应缓冲住，导致事件无法实时到达页面；此时可通过在 vue.config.js 的 `/proxy` 中开启 `selfHandleResponse`，手动转发并立即 flush 响应头的方式配置，达到 SSE 事件逐条实时推送的效果。
>
> 参见：[vue.config.js](vue.config.js)

## 目录结构

```text
src/
├── api              # 后端接口封装 + 端点映射表（mapping.js：direct 直连 / proxy Java 中转）
├── assets           # 图片、字体等静态资源
├── components       # 业务组件（chat、exports、md、panel、dialog、drawer、form、sop、layout、ui 等）
├── composables      # 组合式逻辑
├── constants        # 常量集中地（app-state.js：App* 枚举 + AppStorageKeys 本地存储键；protocol.js：外部协议）
├── lib              # 工具库 / 第三方适配
├── plugins          # 插件注册（composition-api、element、fonts、styles 各自独立的 setup 函数）
├── polyfills        # 旧浏览器能力补齐（AbortSignal 等）
├── router           # 路由
├── store            # Vuex 状态
├── styles           # 全局样式：index.css（作用域化的 @tailwind base 预检 + Tailwind + CSS 变量）、atomic.css、element-overrides.less、Less 变量
├── utils            # 工具函数（export.js 会话导出分段、word.js Markdown→docx、file.js 下载与文件名清洗等）
└── views            # 页面视图（chat、setup、knowledge、mcp、schedule、skill、sop 等）
```

仓库根目录另有 `docs/`：

- [API.md](docs/API.md)：直连清单，与 `direct` 模式一一对应。
- [API-java-proxy.md](docs/API-java-proxy.md)：Java 中转映射版，含映射后的 URL / Method 与 SSE、multipart、文件下载等特殊场景说明。
- [STRUCTURE.md](docs/STRUCTURE.md)：项目文件结构对照（当前 Vue 项目 ↔ 官方 React 项目）。
- [DATA-FLOW.md](docs/DATA-FLOW.md)：数据流向说明，以 `src/views/chat/index.vue` 发起会话为例做端到端追踪。
- [EXPORT_FLOW.md](docs/EXPORT_FLOW.md)：导出数据流向说明，以 `ExportWordButton.vue` + `utils/word.js` 为例追踪会话 / Markdown → Word（.docx）的完整走向。

## 扩展：监听工具执行结果

聊天 SSE 事件由 [src/store/modules/chat.js](src/store/modules/chat.js) 的 `processEvent` 统一分发。若需在工具（如 `Bash`）执行完成后处理结果，可向 `useMessages` 的 `callbacks.tools` 传入监听表：

```js
useMessages(effectiveAgentId, effectiveSessionId, {
  tools: {
    Bash: (tool) => {
      // tool = { name, input, output, state }
      // input：工具调用参数经流式累积后的完整 JSON 字符串
      // output：ToolResultBlock 的结果块数组
      // state：工具结果状态（取值见 constants/protocol.js 的 SdkToolResultState）
    },
    mcp__github__create_issue: (tool) => {},
    '*': (tool) => {}, // 未命中具体工具时的兜底
  },
});
```

监听时机为 `TOOL_RESULT_END`，此时消息状态已完成更新，回调中的 `input` / `output` 为该次调用的完整数据；`findToolBlocks`（[src/utils/agentscope.js](src/utils/agentscope.js)）负责从消息块中反查对应内容。

## 向后兼容与 Vue 3 升级

本仓库提供两种接入路径：

1. **直接用于 Vue 2.6 老项目**：将 `src/` 源码迁移至 Vue 2.6.14 + vue-cli 4 工程。Element UI 2.x、vue-router 3.x、vuex 3.x 均无需升级，改动成本最低。全局依赖（`@vue/composition-api`、Element UI、字体、样式）已拆分为 `src/plugins` 下各自独立的 setup 函数，入口只需调用 `setupPlugins(Vue)`；旧版浏览器所需的 `AbortSignal` 等能力由 `src/polyfills` 补齐。
2. **升级至 Vue 3**：当前代码已统一使用 Composition API 风格（通过 `src/composables` 桥接层导入）。升级时替换桥接层与 `src/plugins` 中的注册逻辑为 Vue 3 内置 API 即可；Element UI 可替换为 Element Plus，vue-router 与 vuex 分别升级至 4.x，整体迁移量可控。

## 相关链接

- [AgentScope 官方仓库](https://github.com/agentscope-ai/agentscope)
- [原 Web UI 示例](https://github.com/agentscope-ai/agentscope/tree/main/examples/web_ui)
- [AgentScope 官方文档（中文，2.0.10）](https://docs.agentscope.io/zh/versions/2.0.10)

## 开源许可

本项目基于 [Apache License 2.0](LICENSE) 许可开源：

```text
Copyright 2026 hongxin.tang@hotmail.com

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0
```

本项目衍生自 AgentScope 官方 Web UI 示例（上游同样采用 Apache License 2.0），上游版权与衍生关系说明详见 [NOTICE](NOTICE)。
