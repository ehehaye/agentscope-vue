<template>
  <div>
    <template v-if="block.type === 'text'">
      <ExpandableText
        v-if="expandable"
        :text="block.text"
      />
      <div
        v-else-if="plain"
        class="tw-whitespace-pre-wrap tw-break-words"
      >
        {{ block.text }}
      </div>
      <MarkdownRenderer
        v-else
        :content="block.text"
      />
    </template>

    <template v-else-if="block.type === 'thinking'">
      <Collapsible
        stretch
        trigger-class="tw-text-sm tw-text-muted-foreground"
        :open="thinkingOpen"
        @update:open="onThinkingOpenChange"
      >
        <template #trigger>
          <StateMeta
            :state="isThinkingRunning ? 'running' : 'success'"
            :label="isThinkingRunning ? '思考中' : '思考完成'"
            :duration="thinkingDuration"
          />
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-sm tw-text-muted-foreground">
          <MessageScroller
            :show-scroll-buttons="false"
            wrap-class="tw-overflow-x-hidden tw-max-h-96"
            view-class="tw-flex tw-flex-col"
          >
            <MarkdownRenderer :content="block.thinking" />
          </MessageScroller>
        </div>
      </Collapsible>
    </template>

    <template v-else-if="block.type === 'hint'">
      <Collapsible trigger-class="tw-text-sm tw-text-muted-foreground">
        <template #trigger>
          <span>{{ hintLabel }}</span>
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-sm">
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
import { useNow } from '@/composables/useNow';
import MarkdownRenderer from '@/components/md/MarkdownRenderer.vue';
import Collapsible from '@/components/ui/Collapsible.vue';
import ExpandableText from '@/components/ui/ExpandableText.vue';
import { durationMs, formatDuration } from '@/utils/common';
import DataBlockView from './DataBlockView.vue';
import ToolCallGroup from './ToolCallGroup.vue';
import MessageScroller from './MessageScroller.vue';
import StateMeta from './StateMeta.vue';

export default defineComponent({
  name: 'ASBlock',
  components: {
    MarkdownRenderer,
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

    const now = useNow();

    const thinkingDuration = computed(() => {
      if (props.block.type !== 'thinking') return '';
      // 进行中读 now.value 建立响应式依赖，保证每秒刷新
      const ms = durationMs(
        props.block.created_at,
        isThinkingRunning.value ? new Date(now.value) : props.block.finished_at,
      );
      return ms !== undefined && ms > 1000 ? formatDuration(ms) : '';
    });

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
