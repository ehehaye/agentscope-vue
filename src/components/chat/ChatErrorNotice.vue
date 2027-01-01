<template>
  <div
    v-if="notice"
    :class="rootClass"
  >
    <div :class="titleClass">
      <Icon
        :icon="notice.icon"
        :class="iconClass"
      />
      <span
        class="tw-shrink-0"
        :title="notice.tooltip || null"
        >{{ notice.title }}</span
      >
      <span
        v-if="notice.badge"
        class="tw-shrink-0 tw-rounded-full tw-px-1.5 tw-py-0.5 tw-font-mono tw-text-10px tw-font-normal tw-leading-none"
        :class="badgeClass"
        >{{ notice.badge }}</span
      >
    </div>
    <p
      v-if="notice.description"
      class="tw-mt-1.5 tw-text-xs tw-leading-relaxed tw-break-words"
    >
      {{ notice.description }}
    </p>
    <button
      v-if="notice.action"
      type="button"
      class="tw-mt-2.5 tw-inline-flex tw-cursor-pointer tw-items-center tw-gap-1 tw-rounded-full tw-border tw-px-3 tw-py-1.5 tw-text-xs tw-font-medium tw-leading-none tw-transition-colors"
      :class="actionClass"
      @click="$emit('continue')"
    >
      <Icon
        icon="lucide:rotate-cw"
        class="tw-h-3 tw-w-3"
      />
      <span>{{ notice.action }}</span>
    </button>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import Icon from '@/components/ui/Icon';

const TONES = {
  warning: {
    card: 'tw-border-amber-200 tw-bg-amber-50 tw-text-amber-900 dark:tw-border-amber-900 dark:tw-bg-amber-950 dark:tw-text-amber-50',
    badge: 'tw-bg-amber-100 tw-text-amber-700 dark:tw-bg-amber-900 dark:tw-text-amber-200',
    action:
      'tw-border-amber-300 tw-bg-amber-100 tw-text-amber-900 hover:tw-bg-amber-200 dark:tw-border-amber-800 dark:tw-bg-amber-900 dark:tw-text-amber-50 dark:hover:tw-bg-amber-800',
  },
  danger: {
    card: 'tw-border-red-200 tw-bg-red-50 tw-text-red-900 dark:tw-border-red-900 dark:tw-bg-red-950 dark:tw-text-red-50',
    badge: 'tw-bg-red-100 tw-text-red-700 dark:tw-bg-red-900 dark:tw-text-red-200',
    action:
      'tw-border-red-300 tw-bg-red-100 tw-text-red-900 hover:tw-bg-red-200 dark:tw-border-red-800 dark:tw-bg-red-900 dark:tw-text-red-50 dark:hover:tw-bg-red-800',
  },
};

/**
 * 聊天错误提示（纯展示）：渲染 message-view.js#resolveMessageView 派生好的 notice 描述。
 * - 卡片：气泡内历史错误 / 列表尾部提醒，按 tone 着色，可带 badge、原始文案 tooltip 与「继续」动作
 * - subtle：回复中断弱提示，灰色单行
 * 不在此处做错误分类、去重或相位判断。
 */
export default defineComponent({
  name: 'ChatErrorNotice',
  components: { Icon },
  props: {
    /** 由 resolveMessageView 派生的 notice；为 null 时不渲染 */
    notice: { type: Object, default: null },
  },
  emits: ['continue'],
  setup(props) {
    const tone = computed(() => TONES[props.notice?.tone || 'warning']);
    const rootClass = computed(() => {
      if (props.notice?.subtle) {
        // 与消息气泡内容左对齐（气泡 px-4）
        return 'tw-flex tw-items-center tw-px-4 tw-text-xs tw-text-muted-foreground';
      }
      return ['tw-rounded-2xl tw-border tw-px-4 tw-py-3 tw-text-sm tw-shadow-sm', tone.value.card];
    });
    const titleClass = computed(() =>
      props.notice?.subtle
        ? 'tw-flex tw-items-center tw-gap-1.5'
        : 'tw-flex tw-flex-wrap tw-items-center tw-gap-1.5 tw-font-medium',
    );
    const iconClass = computed(() =>
      props.notice?.subtle ? 'tw-h-3.5 tw-w-3.5 tw-shrink-0' : 'tw-h-4 tw-w-4 tw-shrink-0',
    );
    const badgeClass = computed(() => tone.value.badge);
    const actionClass = computed(() => tone.value.action);
    return { rootClass, titleClass, iconClass, badgeClass, actionClass };
  },
});
</script>
