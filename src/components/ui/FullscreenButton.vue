<template>
  <el-button
    type="text"
    size="mini"
    :title="fullscreen ? '退出全屏' : '全屏展示'"
    @click="onClick"
  >
    <Icon
      :icon="fullscreen ? 'lucide:minimize-2' : 'lucide:maximize-2'"
      class="tw-h-3 tw-w-3"
    />
  </el-button>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import Icon from '@/components/ui/Icon';

export default defineComponent({
  name: 'FullscreenButton',
  components: { Icon },
  props: {
    /** 点击时求值，返回进入全屏的目标元素；返回空则不响应 */
    target: {
      type: Function,
      default: () => null,
    },
  },
  data() {
    return {
      fullscreen: false,
    };
  },
  mounted() {
    this.onFullscreenChange = () => {
      this.fullscreen = document.fullscreenElement === this.target();
    };
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
  },
  beforeDestroy() {
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
  },
  methods: {
    onClick() {
      const el = this.target();
      if (!el) return;
      if (document.fullscreenElement === el) {
        document.exitFullscreen();
        return;
      }
      // 环境不支持 Fullscreen API 时静默失败
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
      }
    },
  },
});
</script>
