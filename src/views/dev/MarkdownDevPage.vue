<template>
  <div class="tw-flex tw-h-full tw-flex-col">
    <!-- 工具栏 -->
    <header
      class="tw-flex tw-flex-wrap tw-items-center tw-gap-3 tw-border-b tw-border-border tw-bg-card tw-px-6 tw-py-3"
    >
      <h1 class="tw-text-sm tw-font-semibold tw-text-foreground">Markdown 渲染验证</h1>
      <div class="tw-flex-1"></div>
      <el-button
        size="small"
        @click="onToggleDark"
      >
        {{ dark ? '切换浅色' : '切换深色' }}
      </el-button>
      <el-button
        size="small"
        :loading="exporting"
        @click="onExportWord"
        >导出 Word</el-button
      >
      <el-button
        size="small"
        type="primary"
        :loading="streaming"
        @click="startStream"
      >
        {{ streaming ? '流式输出中…' : '模拟流式输出' }}
      </el-button>
      <el-button
        size="small"
        @click="reset"
        >重置</el-button
      >
    </header>

    <!-- 内容区：静态样例 + 流式样例 -->
    <div class="tw-flex-1 tw-overflow-auto tw-bg-canvas tw-px-6 tw-py-6">
      <div class="tw-mx-auto tw-max-w-3xl tw-space-y-8">
        <section class="tw-rounded-lg tw-border tw-border-border tw-bg-card tw-p-6">
          <h2 class="tw-mb-4 tw-text-sm tw-font-medium tw-text-muted-foreground">
            静态样例（标题/表格/代码块/引用/列表）
          </h2>
          <MarkdownRenderer :content="staticSample" />
        </section>

        <section class="tw-rounded-lg tw-border tw-border-border tw-bg-card tw-p-6">
          <h2 class="tw-mb-4 tw-text-sm tw-font-medium tw-text-muted-foreground">流式样例（remend 自愈，分块追加）</h2>
          <MarkdownRenderer
            :content="streamContent"
            :streaming="streaming"
          />
        </section>

        <section class="tw-rounded-lg tw-border tw-border-border tw-bg-card tw-p-6">
          <div class="tw-mb-4 tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-2">
            <h2 class="tw-text-sm tw-font-medium tw-text-muted-foreground">
              ECharts 复杂示例（{{ echartsOptions.length }} 类，按 option 推导高度与主题）
            </h2>
            <el-select
              v-model="echartsType"
              size="small"
              filterable
              class="tw-w-72"
            >
              <el-option
                v-for="item in echartsOptions"
                :key="item.type"
                :label="`${item.type} · ${item.title}`"
                :value="item.type"
              />
            </el-select>
          </div>
          <MarkdownRenderer
            :key="echartsType"
            :content="echartsMarkdown"
          />
        </section>

        <section class="tw-rounded-lg tw-border tw-border-border tw-bg-card tw-p-6">
          <h2 class="tw-mb-4 tw-text-sm tw-font-medium tw-text-muted-foreground">
            XSS 过滤验证（应只显示文本，不弹窗）
          </h2>
          <MarkdownRenderer :content="xssSample" />
        </section>
      </div>
    </div>
  </div>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import MarkdownRenderer from '@/components/md/MarkdownRenderer.vue';
import { downloadDocxFromMarkdown } from '@/utils/word';
import echartsOptions from './echarts-options.json';

/**
 * 生成「代码块长文本测试」的规范样例数据（一段 JavaScript 代码块），覆盖三类场景：
 *  1. 纵向滚动——常规行数超出限高，验证行号与代码同步滚动；
 *  2. 横向滚动——ASCII / CJK 超长行长度逐级递增，验证横向滚动条与行号列 sticky；
 *  3. 特殊字符——HTML 敏感字符的转义显示。
 */
function buildLongCodeBlock() {
  const lines = ['// 代码块长文本测试样例（按下方分段生成）'];

  // 1. 常规行 ×80：验证行号对齐与纵向滚动
  for (let i = 1; i <= 80; i++) {
    lines.push(`const item${i} = { id: ${i}, name: 'item-${i}', enabled: ${i % 2 === 0} };`);
  }

  // 2. 超长行：长度逐级递增，验证横向滚动
  [120, 240, 480].forEach((width) => {
    lines.push(`const longAscii${width} = '${'x'.repeat(width)}'; // ASCII 超长行（${width} 字符）`);
    lines.push(`const longCjk${width} = '${'测'.repeat(width / 2)}'; // CJK 宽字符行（约 ${width} 列宽）`);
  });

  // 3. 特殊字符：验证 HTML 转义
  lines.push(`const escaped = '<div class="demo">alert & "quotes"</div>';`);

  return ['```javascript', ...lines, '```'].join('\n');
}

const LONG_CODE_BLOCK = buildLongCodeBlock();

const STATIC_SAMPLE = `# AgentScope 渲染验证

## 文本样式
支持 **加粗**、*斜体*、~~删除线~~、\`行内代码\` 以及[链接](https://agentscope.io)。

> 引用块：这是一段引用文字，用于验证 md-blockquote 样式。

## 代码高亮
\`\`\`javascript
function greet(name) {
  // 验证 highlight.js 主题随 .dark 切换
  return \`你好，\${name}！\`;
}
console.log(greet('AgentScope'));
\`\`\`

\`\`\`python
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)
\`\`\`

## 无语言代码块（语言栏回退 plaintext）
\`\`\`
const noLang = '裸围栏代码块，验证语言栏始终渲染';
const veryLongLine = '${'x'.repeat(160)}'; // 超长行横向滚动到右上角不应被操作按钮遮挡
\`\`\`

## 代码块自定义渲染
\`\`\`echarts
{"xAxis":{"type":"category","data":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]},"yAxis":{"type":"value"},"series":[{"data":[150,230,224,218,135,147,260],"type":"line"}]}
\`\`\`

## 代码块长文本测试
${LONG_CODE_BLOCK}

## 表格
| 事件类型 | 说明 | 数量 |
| --- | --- | --- |
| TEXT_BLOCK_DELTA | 文本增量 | 27 |
| THINKING_BLOCK_DELTA | 思考增量 | 25 |
| TOOL_CALL_START | 工具调用开始 | 1 |

## 列表
1. 有序项一
2. 有序项二
   - 无序子项
   - 无序子项
3. 有序项三

---

分割线以下为结束。
`;

const STREAM_SAMPLE = `## 正在分析任务

我将分 **三步** 完成：

1. 读取会话配置
2. 调用模型生成回复
3. 渲染流式 Markdown

\`\`\`python
result = await agent.reply(user_msg)
print(result)
\`\`\`

\`\`\`echarts
{"xAxis":{"type":"category","data":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]},"yAxis":{"type":"value"},"series":[{"data":[150,230,224,218,135,147,260],"type":"line"}]}
\`\`\`

> 流式输出过程中，未闭合的 **粗体**、代码块等由 remend 自愈，避免整页闪烁。

输出完成 ✅
`;

const SCRIPT_OPEN = '<' + 'script>';
const SCRIPT_CLOSE = '<' + '/script>';
const XSS_SAMPLE = `安全测试：

${SCRIPT_OPEN}alert('xss1')${SCRIPT_CLOSE}

<img src="x" onerror="alert('xss2')" />

[危险链接](javascript:alert('xss3'))

以上均应被 DOMPurify 过滤，页面不应弹出任何对话框。`;

export default defineComponent({
  name: 'MarkdownDevPage',
  components: { MarkdownRenderer },
  data() {
    return {
      staticSample: STATIC_SAMPLE,
      xssSample: XSS_SAMPLE,
      streamContent: '',
      streaming: false,
      exporting: false,
      timer: null,
      echartsOptions,
      echartsType: echartsOptions[0]?.type || '',
    };
  },
  computed: {
    dark() {
      return this.$store.state.app.dark;
    },
    echartsMarkdown() {
      const item = this.echartsOptions.find((it) => it.type === this.echartsType);
      if (!item) return '';
      const code = JSON.stringify({ ...item.option, animation: false });
      return `\`\`\`echarts\n${code}\n\`\`\``;
    },
  },
  beforeDestroy() {
    this.clearTimer();
  },
  methods: {
    onToggleDark() {
      this.$store.dispatch('app/toggleDark');
    },
    clearTimer() {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    },
    async onExportWord() {
      if (this.exporting) return;
      this.exporting = true;
      try {
        await downloadDocxFromMarkdown(this.staticSample);
      } catch (err) {
        console.error('[MarkdownDevPage] 导出 Word 失败', err);
        this.$message.error('导出 Word 失败，详见控制台');
      } finally {
        this.exporting = false;
      }
    },
    startStream() {
      if (this.streaming) return;
      this.streamContent = '';
      this.streaming = true;
      // 按 2-4 个字符分块追加，模拟 SSE TEXT_BLOCK_DELTA 的真实节奏
      const chars = Array.from(STREAM_SAMPLE);
      let i = 0;
      this.timer = setInterval(() => {
        const step = 2 + Math.floor(Math.random() * 3);
        i = Math.min(i + step, chars.length);
        this.streamContent = chars.slice(0, i).join('');
        if (i >= chars.length) {
          this.clearTimer();
          this.streaming = false;
        }
      }, 60);
    },
    reset() {
      this.clearTimer();
      this.streaming = false;
      this.streamContent = '';
    },
  },
});
</script>
