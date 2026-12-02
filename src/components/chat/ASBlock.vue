<template>
  <div>
    <template v-if="block.type === 'text'">
      <!-- 用户纯文本：选择模式时在最左侧出现整块勾选框 -->
      <div
        v-if="plain"
        class="tw-flex tw-items-start tw-gap-2"
      >
        <el-checkbox
          v-if="blockSelectable"
          class="tw-mt-0.5"
          :value="isBlockSelected"
          @change="toggleBlockSelection"
        />
        <div class="tw-min-w-0 tw-flex-1 tw-whitespace-pre-wrap tw-break-words">
          {{ block.text }}
        </div>
      </div>
      <!-- 助手 Markdown：勾选粒度由 MarkdownRenderer 内部按 md 顶层块处理 -->
      <MarkdownRenderer
        v-else
        :content="block.text"
        :select-key="selectKey"
      />
    </template>

    <template v-else-if="block.type === 'thinking'">
      <Collapsible
        trigger-class="tw-text-sm tw-text-muted-foreground"
        :default-open="isThinkingRunning"
      >
        <template #trigger>
          <div
            class="tw-flex tw-items-center tw-gap-2"
            :class="{ shimmer: isThinkingRunning }"
          >
            <span>{{ thinkingTitle }}</span>
          </div>
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-sm tw-text-muted-foreground">
          <MarkdownRenderer :content="block.thinking" />
        </div>
      </Collapsible>
    </template>

    <template v-else-if="block.type === 'hint'">
      <Collapsible trigger-class="tw-text-sm tw-text-muted-foreground">
        <template #trigger>
          <div class="tw-flex tw-items-center tw-gap-2">
            <span>{{ hintLabel }}</span>
          </div>
        </template>
        <div class="tw-mt-2 tw-rounded-md tw-bg-muted tw-p-2 tw-text-sm">
          <ASBlock
            v-for="(item, idx) in hintItems"
            :key="idx"
            :block="item"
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
import { defineComponent, ref, computed, watch, onUnmounted, inject } from '@/composables/vue';
import MarkdownRenderer from '@/components/md/MarkdownRenderer.vue';
import Collapsible from '@/components/ui/Collapsible.vue';
import DataBlockView from './DataBlockView.vue';
import ToolCallGroup from './ToolCallGroup.vue';
import { EXPORT_SELECTION_KEY } from '@/components/exports/selection';

export default defineComponent({
  name: 'ASBlock',
  components: { MarkdownRenderer, Collapsible, DataBlockView, ToolCallGroup },
  props: {
    block: { type: Object, required: true },
    plain: { type: Boolean, default: false },
    /** 导出勾选 key（`${msgId}:${blockId}`）；空串表示不参与勾选 */
    selectKey: { type: String, default: '' },
  },
  setup(props) {
    // 会话导出的行内勾选：由 ChatContent provide；SOP 等其它使用方未注入时保持原行为
    const selectionApi = inject(EXPORT_SELECTION_KEY, null);
    const blockSelectable = computed(() => Boolean(selectionApi && props.selectKey && selectionApi.selecting.value));
    const isBlockSelected = computed(() => (blockSelectable.value ? selectionApi.isSelected(props.selectKey) : false));
    function toggleBlockSelection() {
      if (blockSelectable.value) selectionApi.toggleBlock(props.selectKey);
    }

    const isThinkingRunning = computed(() => props.block.type === 'thinking' && !props.block.finished_at);

    const now = ref(Date.now());
    let timer = null;
    watch(
      isThinkingRunning,
      (running) => {
        if (running) {
          now.value = Date.now();
          timer = setInterval(() => {
            now.value = Date.now();
          }, 1000);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      },
      { immediate: true },
    );
    onUnmounted(() => {
      if (timer) clearInterval(timer);
    });

    const thinkingTitle = computed(() => {
      if (props.block.type !== 'thinking') return '';
      const startMs = new Date(props.block.created_at).getTime();
      const endMs = props.block.finished_at ? new Date(props.block.finished_at).getTime() : now.value;
      const seconds = Math.max(0, (endMs - startMs) / 1000);
      const duration = formatTime(seconds);
      const status = isThinkingRunning.value ? '思考中' : '思考完成';
      const durationText = seconds > 1 ? `（用时${duration}）` : '';
      return `${status}${durationText}`;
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
      thinkingTitle,
      hintLabel,
      hintItems,
      blockSelectable,
      isBlockSelected,
      toggleBlockSelection,
    };
  },
});

function formatTime(seconds) {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m ${s}s`;
}
</script>
