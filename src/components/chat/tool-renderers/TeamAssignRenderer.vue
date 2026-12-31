<template>
  <div class="tw-flex tw-flex-col tw-gap-2 tw-rounded-sm tw-border tw-bg-background tw-p-2 tw-text-xs">
    <div class="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
      <span class="tw-shrink-0 tw-rounded tw-bg-secondary tw-px-1.5 tw-py-0.5 tw-font-mono">{{ memberText }}</span>
      <span class="tw-text-muted-foreground">{{ statusText }}</span>
      <span
        v-if="running && elapsedText"
        class="tw-shrink-0 tw-text-gray-400 tw-tabular-nums"
        >{{ elapsedText }}</span
      >
    </div>
    <!-- 正文随成员流式增长，交给 MessageScroller 吸底：新内容出现时钉在最底部，
         用户上翻查看历史时不被强行拉回；scrollbar 的 wrap 用 max-h 封顶（32rem），
         高度自适应而不是固定高度，内容短时不会留空白 -->
    <div class="tw-flex tw-flex-col">
      <MessageScroller
        :show-scroll-buttons="false"
        wrap-class="tw-overflow-x-hidden tw-max-h-32rem"
        view-class="tw-flex tw-flex-col tw-gap-2"
      >
        <div v-if="promptText">
          <div class="tw-text-muted-foreground">任务</div>
          <pre class="tw-rounded tw-border tw-bg-secondary tw-p-2 tw-whitespace-pre-wrap tw-break-all">{{
            promptText
          }}</pre>
        </div>
        <div v-if="subViews.length > 0">
          <div class="tw-text-muted-foreground">成员过程</div>
          <div class="tw-mt-1 tw-flex tw-flex-col tw-gap-2">
            <div
              v-for="view in subViews"
              :key="view.sub.id"
              class="tw-rounded tw-border tw-p-2"
            >
              <div class="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
                <span class="tw-truncate tw-font-mono">{{ view.name }}</span>
                <span class="tw-text-muted-foreground">{{ view.status }}</span>
                <span
                  v-if="view.elapsed"
                  class="tw-text-gray-400 tw-tabular-nums"
                  >{{ view.elapsed }}</span
                >
              </div>
              <div class="tw-mt-1 tw-flex tw-flex-col tw-gap-2">
                <component
                  :is="asBlock"
                  v-for="item in view.blocks"
                  :key="item.key"
                  :block="item.block"
                />
              </div>
            </div>
          </div>
        </div>
        <div v-if="outputText && subViews.length === 0">
          <div class="tw-text-muted-foreground">输出</div>
          <pre class="tw-rounded tw-border tw-bg-secondary tw-p-2 tw-whitespace-pre-wrap tw-break-all">{{
            outputText
          }}</pre>
        </div>
        <div
          v-else-if="running && subViews.length === 0"
          class="tw-text-muted-foreground"
        >
          成员执行中，暂无输出…
        </div>
        <div
          v-else-if="!result && !promptText"
          class="tw-text-muted-foreground"
        >
          参数生成中…
        </div>
      </MessageScroller>
    </div>
  </div>
</template>

<script>
import { defineComponent, ref, computed, watch, onMounted } from '@/composables/vue';
import { useIntervalFn } from '@/composables/useIntervalFn';
import { parseInput, getResultText, formatDuration } from '../tool-utils';
import * as ASBlockModule from '../ASBlock.vue';
import MessageScroller from '../MessageScroller.vue';
import { groupMessageBlocks, messageBlockKey } from '../message-blocks';

/**
 * 团队派发（TeamAssign）渲染器。
 *
 * 与 DefaultRenderer 只展示「Input / Output」不同，这里按流式数据逐步上屏：
 * - 参数还在生成时 `call.input` 是半截 JSON，用正则取出已流出的 member / prompt 前缀；
 * - 成员（子会话）的事件经 store 归集到 `call.metadata.subagentReplies`，
 *   这里按 reply_id 逐条渲染成二级时间线（思考 / 工具调用 / 文本都随事件流增长）；
 * - 成员的最终输出走 `result.output`，随 TOOL_RESULT_TEXT_DELTA 增长，自动滚到最新一行；
 * - 顶部徽标展示成员名、状态与执行耗时（运行中每秒刷新）。
 */
function pickString(raw, key) {
  if (typeof raw !== 'string') return '';
  const matched = raw.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"?`));
  if (!matched) return '';
  try {
    return JSON.parse(`"${matched[1]}"`);
  } catch {
    // 末尾可能停在转义序列中间，直接给出未解码的前缀
    return matched[1];
  }
}

function toMs(value) {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

export default defineComponent({
  name: 'TeamAssignRenderer',
  components: { MessageScroller },
  props: {
    pair: { type: Object, required: true },
  },
  setup(props) {
    // ASBlock 与本文件处在同一条循环依赖链上（ASBlock → ToolCallGroup → ToolCallRow →
    // tool-renderers/index → 本文件），模块求值时它的 default 可能还没赋值，
    // 因此不在 components 里静态注册，挂载后再解析。
    const asBlock = ref(null);
    onMounted(() => {
      asBlock.value = ASBlockModule.default;
    });
    const now = ref(Date.now());

    const result = computed(() => props.pair.result);
    /** 参数生成阶段：还没有结果块，prompt 正在随 TOOL_CALL_DELTA 增长。 */
    const preparing = computed(() => !result.value);
    /** 成员执行中。 */
    const running = computed(() => result.value?.state === 'running');
    const input = computed(() => parseInput(props.pair.call.input));

    // 参数流式生成时 JSON 可能不完整，parseInput 失败就退回正则取前缀
    const memberText = computed(() => input.value.member || pickString(props.pair.call.input, 'member') || '成员');
    const promptText = computed(() => input.value.prompt || pickString(props.pair.call.input, 'prompt') || '');
    const outputText = computed(() => (result.value ? getResultText(result.value) : ''));

    const statusText = computed(() => {
      const state = result.value?.state;
      if (!result.value) return '准备中';
      if (state === 'running') return '运行中';
      if (state === 'success') return '完成';
      if (state === 'denied') return '已拒绝';
      if (state === 'interrupted') return '已中断';
      if (state === 'error') return '失败';
      return '';
    });

    // 执行耗时：结果块创建时间（即成员开始执行）→ 结束时间；运行中每秒刷新
    const startMs = computed(
      () => toMs(result.value?.created_at) ?? toMs(props.pair.call.finished_at) ?? toMs(props.pair.call.created_at),
    );
    const elapsedText = computed(() => {
      if (startMs.value === null) return '';
      const endMs = toMs(result.value?.finished_at) ?? now.value;
      return formatDuration(Math.max(endMs - startMs.value, 0));
    });

    // 只有运行中才需要每秒刷新耗时，结束后停表
    const { resume, pause } = useIntervalFn(
      () => {
        now.value = Date.now();
      },
      1000,
      { immediate: false },
    );
    watch(
      () => running.value,
      (active) => (active ? resume() : pause()),
      { immediate: true },
    );

    // 成员子消息由 store 按 reply_id 归集到 call.metadata.subagentReplies，
    // 每个子消息和主消息同构，直接按消息块规则渲染成二级时间线
    const subViews = computed(() =>
      (props.pair.call.metadata?.subagentReplies || []).map((sub) => {
        const startMsSub = toMs(sub.created_at);
        const endMsSub = toMs(sub.finished_at) ?? now.value;
        return {
          sub,
          name: sub.name || sub.id.slice(0, 8),
          status: sub.finished_at ? '完成' : '运行中',
          elapsed: startMsSub === null ? '' : formatDuration(Math.max(endMsSub - startMsSub, 0)),
          blocks: groupMessageBlocks(sub).map((block, index) => ({ block, key: messageBlockKey(block, index) })),
        };
      }),
    );

    return {
      asBlock,
      result,
      preparing,
      running,
      memberText,
      promptText,
      outputText,
      statusText,
      elapsedText,
      subViews,
    };
  },
});
</script>
