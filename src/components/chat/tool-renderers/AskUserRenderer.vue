<template>
  <div v-if="!result" />
  <div
    v-else-if="isRunning"
    class="tw-flex tw-flex-col tw-rounded-sm tw-border tw-bg-background tw-text-xs"
  >
    <div class="tw-px-2 tw-py-1 tw-whitespace-nowrap tw-overflow-x-auto">等待用户作答</div>
  </div>
  <div
    v-else-if="isInterrupted"
    class="tw-flex tw-flex-col tw-rounded-sm tw-border tw-bg-background tw-text-xs"
  >
    <div class="tw-px-2 tw-py-1 tw-whitespace-nowrap tw-overflow-x-auto">{{ interruptedText }}</div>
  </div>
  <div
    v-else
    class="tw-flex tw-flex-col tw-gap-2 tw-rounded-sm tw-border tw-bg-background tw-p-2 tw-text-xs"
  >
    <div>
      <div class="tw-text-muted-foreground">Questions</div>
      <pre
        class="tw-max-h-200px tw-overflow-auto tw-rounded tw-border tw-bg-secondary tw-p-2 tw-whitespace-pre-wrap tw-break-all"
        >{{ questionsText }}</pre>
    </div>
    <div v-if="answersText">
      <div class="tw-text-muted-foreground">Answers</div>
      <pre
        class="tw-max-h-200px tw-overflow-auto tw-rounded tw-border tw-bg-secondary tw-p-2 tw-whitespace-pre-wrap tw-break-all"
        >{{ answersText }}</pre>
    </div>
    <div v-if="outputText">
      <div class="tw-text-muted-foreground">Output</div>
      <pre
        class="tw-max-h-200px tw-overflow-auto tw-rounded tw-border tw-bg-secondary tw-p-2 tw-whitespace-pre-wrap tw-break-all"
        >{{ outputText }}</pre>
    </div>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import { parseInput, getResultText } from '../tool-utils';

function asText(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * 按 AskUserCard 的数据结构，把 tool_call.input 中的 questions 转成可读文本：
 * header、question、context、multi_select、options(label/description/preview)。
 * preview 只在单选选项上有意义，这里一并展示供回看。
 */
function formatQuestions(questions) {
  return questions
    .map((q, qi) => {
      const lines = [`${qi + 1}. [${asText(q.header)}] ${asText(q.question)}${q.multi_select ? '（可多选）' : ''}`];
      if (q.context) lines.push(`   上下文: ${asText(q.context)}`);
      (Array.isArray(q.options) ? q.options : []).forEach((opt) => {
        let line = `   - ${asText(opt.label)}`;
        if (opt.description) line += ` — ${asText(opt.description)}`;
        lines.push(line);
        if (opt.preview) lines.push(`     preview: ${asText(opt.preview)}`);
      });
      return lines.join('\n');
    })
    .join('\n\n');
}

/** AskUserMetadata.answers: [{ question, selected: string[], other?: string }] */
function formatAnswers(answers) {
  return answers
    .map((answer, i) => {
      const selected = Array.isArray(answer.selected) ? answer.selected.filter((v) => typeof v === 'string') : [];
      const other = asText(answer.other).trim();
      const values = other ? [...selected, `其他: ${other}`] : selected;
      return `${i + 1}. ${asText(answer.question)}\n   ${values.length > 0 ? values.join('；') : '（未作答）'}`;
    })
    .join('\n');
}

/**
 * AskUser 工具的只读渲染器：ToolCallRow 以 :pair="{ call, result }" 传入。
 * 交互态由 AskUserCard 负责，这里只展示已完成的调用及其答案，形态与
 * DefaultRenderer 一致（小卡片 + Input/Output 分栏）。
 */
export default defineComponent({
  name: 'AskUserRenderer',
  props: {
    pair: { type: Object, required: true },
  },
  setup(props) {
    const result = computed(() => props.pair.result);
    const isRunning = computed(
      () =>
        props.pair.call.state === 'asking' ||
        props.pair.call.state === 'submitted' ||
        result.value?.state === 'running',
    );
    const isInterrupted = computed(() => result.value?.state === 'interrupted');
    const interruptedText = computed(() => (result.value ? getResultText(result.value) : ''));

    const questions = computed(() => {
      const parsed = parseInput(props.pair.call.input);
      return Array.isArray(parsed.questions) ? parsed.questions : [];
    });
    const formattedInput = computed(() => {
      try {
        return JSON.stringify(parseInput(props.pair.call.input), null, 2);
      } catch {
        return props.pair.call.input || '{}';
      }
    });
    // 解析不到 questions 时退回原始 JSON，行为与 DefaultRenderer 一致。
    const questionsText = computed(() =>
      questions.value.length > 0 ? formatQuestions(questions.value) : formattedInput.value,
    );

    const answersText = computed(() => {
      const answers = result.value?.metadata?.answers;
      return Array.isArray(answers) && answers.length > 0 ? formatAnswers(answers) : '';
    });
    const outputText = computed(() => (result.value ? getResultText(result.value) : ''));

    return {
      result,
      isRunning,
      isInterrupted,
      interruptedText,
      questionsText,
      answersText,
      outputText,
    };
  },
});
</script>
