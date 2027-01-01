<template>
  <span
    v-if="text"
    class="tw-min-w-0 tw-truncate tw-text-red-500 dark:tw-text-red-400"
    :title="text"
    >{{ text }}</span
  >
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';

/**
 * 输入框底部单行错误：交互/连接层错误（chat store 的 error，通常是 HTTP/网络 ApiError）。
 * 只做文案透传与单行截断，不参与模型回复错误（ErrorInfo）的分类与「继续」动作，后者见 ChatErrorNotice。
 */
export default defineComponent({
  name: 'InputErrorNotice',
  props: {
    /** chat store 的 error：ApiError / Error / 字符串 */
    error: { type: [Object, String, Error], default: null },
  },
  setup(props) {
    const text = computed(() => {
      const error = props.error;
      if (!error) return '';
      return error.message || String(error);
    });
    return { text };
  },
});
</script>
