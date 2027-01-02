<template>
  <div>
    <template v-if="block.type === 'text'">
      <ExpandableText
        v-if="expandable"
        :text="block.text"
      />
      <div
        v-else-if="plain"
        class="as-block-plain tw-whitespace-pre-wrap tw-break-words"
      >
        {{ block.text }}
      </div>
      <BlockMarkdown
        v-else
        :block="block"
        field="text"
      />
    </template>

    <template v-else-if="block.type === 'thinking'">
      <Collapsible
        stretch
        trigger-class="tw-text-muted-foreground"
        :open="thinkingOpen"
        @update:open="onThinkingOpenChange"
      >
        <template #trigger>
          {{ isThinkingRunning ? '思考中' : '思考完成' }}
          <StateMeta
            :state="isThinkingRunning ? 'running' : 'success'"
            :duration="thinkingDuration"
          />
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-muted-foreground">
          <MessageScroller
            :show-scroll-buttons="false"
            wrap-class="tw-overflow-x-hidden tw-max-h-96"
            view-class="tw-flex tw-flex-col"
          >
            <BlockMarkdown
              :block="block"
              field="thinking"
            />
          </MessageScroller>
        </div>
      </Collapsible>
    </template>

    <template v-else-if="block.type === 'hint'">
      <Collapsible
        stretch
        trigger-class="tw-text-muted-foreground"
      >
        <template #trigger>
          <span>{{ hintLabel }}</span>
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-muted-foreground">
          <ASBlock
            v-for="(item, idx) in hintItems"
            :key="idx"
            :block="item"
            plain
          />
        </div>
      </Collapsible>
    </template>

    <template v-else-if="block.type === 'data'">
      <DataBlockView :block="block" />
    </template>

    <template v-else-if="block.type === 'tool_call_group'">
      <ToolCallGroup :calls="block.calls" />
    </template>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import { useAutoOpen } from '@/composables/useAutoOpen';
import { useElapsedText } from '@/composables/useElapsedText';
import MarkdownRenderer from '@/components/md/MarkdownRenderer.vue';
import Collapsible from '@/components/ui/Collapsible.vue';
import ExpandableText from '@/components/ui/ExpandableText.vue';
import DataBlockView from './DataBlockView.vue';
import ToolCallGroup from './ToolCallGroup.vue';
import MessageScroller from './MessageScroller.vue';
import StateMeta from './StateMeta.vue';

/**
 * 流式 Markdown 叶子：在自身渲染里读取 block 的文本字段，让增量只触发本组件更新，
 * 避免 ASBlock 重渲染时连带更新带插槽的 Collapsible / MessageScroller / Scrollbar。
 */
const BlockMarkdown = {
  name: 'BlockMarkdown',
  props: {
    block: { type: Object, required: true },
    field: { type: String, required: true },
  },
  render(h) {
    return h(MarkdownRenderer, {
      props: {
        content: this.block[this.field],
        streaming: !this.block.finished_at,
      },
    });
  },
};

export default defineComponent({
  name: 'ASBlock',
  components: {
    BlockMarkdown,
    Collapsible,
    ExpandableText,
    DataBlockView,
    ToolCallGroup,
    MessageScroller,
    StateMeta,
  },
  props: {
    block: { type: Object, required: true },
    plain: { type: Boolean, default: false },
    /** 文本超过 3 行默认收起，可展开/收起（见 ExpandableText） */
    expandable: { type: Boolean, default: false },
  },
  setup(props) {
    const isThinkingRunning = computed(() => props.block.type === 'thinking' && !props.block.finished_at);
    // 思考中自动展开、结束后自动收起；用户手动展开/收起后以其选择为准
    const { open: thinkingOpen, onOpenChange: onThinkingOpenChange } = useAutoOpen(isThinkingRunning);

    const thinkingDuration = useElapsedText(
      () => (props.block.type === 'thinking' ? props.block.created_at : undefined),
      () => props.block.finished_at,
      () => isThinkingRunning.value,
      { minMs: 1000 },
    );

    const hintLabel = computed(() => {
      if (props.block.type !== 'hint') return '';
      if (!props.block.source) return '消息';
      try {
        const parsed = JSON.parse(props.block.source);
        const label = parsed.label || props.block.source;
        const sublabel = parsed.sublabel || '';
        return sublabel ? `${label} - ${sublabel}` : label;
      } catch {
        return props.block.source;
      }
    });

    const hintItems = computed(() => {
      if (props.block.type !== 'hint') return [];
      return typeof props.block.hint === 'string'
        ? [
            {
              type: 'text',
              id: `${props.block.id}-text`,
              text: props.block.hint,
              created_at: props.block.created_at,
            },
          ]
        : props.block.hint || [];
    });

    return {
      isThinkingRunning,
      thinkingOpen,
      onThinkingOpenChange,
      thinkingDuration,
      hintLabel,
      hintItems,
    };
  },
});
</script>

<style lang="less" scoped>
// 与 MarkdownRenderer 的正文行高（1.8）保持一致，纯文本 hint 与思考内容视觉统一
.as-block-plain {
  line-height: 1.8;
}
</style>
