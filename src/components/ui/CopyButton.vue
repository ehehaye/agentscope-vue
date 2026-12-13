<template>
  <el-button
    type="text"
    size="mini"
    :title="copied ? '已复制' : '复制到剪贴板'"
    @click="onClick"
  >
    <Icon
      :icon="copied ? 'lucide:check' : 'lucide:copy'"
      class="tw-h-3 tw-w-3"
    />
  </el-button>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { copyToClipboard } from '@/utils/common';

export default defineComponent({
  name: 'CopyButton',
  components: { Icon },
  props: {
    /**
     * 待复制文本：传 String 直接复制；传 Function 在点击时求值（getter），
     * 供流式消息等文本持续变化的场景延迟取值，避免父级随增量重渲染。
     */
    text: {
      type: [String, Function],
      default: '',
    },
  },
  data() {
    return {
      copied: false,
      timer: null,
    };
  },
  beforeDestroy() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  },
  methods: {
    async onClick() {
      const value = typeof this.text === 'function' ? this.text() : this.text;
      if (!value) return;
      if (!(await copyToClipboard(value))) return;
      this.copied = true;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.copied = false;
        this.timer = null;
      }, 2000);
    },
  },
});
</script>
