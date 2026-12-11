<template>
  <div
    class="md-code-wrapper md-code-block"
    :data-lang="lang"
    :data-complete="complete"
  >
    <div class="md-code-actions">
      <CopyButton :text="code" />
      <FullscreenButton :target="getWrapperEl" />
    </div>
    <slot></slot>
  </div>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import CopyButton from '@/components/ui/CopyButton.vue';
import FullscreenButton from '@/components/ui/FullscreenButton.vue';

export default defineComponent({
  name: 'MdCodeBlock',
  components: { CopyButton, FullscreenButton },
  props: {
    lang: {
      type: String,
      default: '',
    },
    complete: {
      type: String,
      default: '1',
    },
    code: {
      type: String,
      default: '',
    },
  },
  methods: {
    getWrapperEl() {
      return this.$el;
    },
  },
});
</script>

<style lang="less">
// CSS 优先级确保高于 MarkdownRenderer 自带样式
.md-code-wrapper.md-code-block {
  position: relative;

  .md-code-actions {
    position: absolute;
    top: 4px;
    right: @spacing-sm;
    display: flex;
    align-items: center;
    z-index: 2;

    .el-button {
      padding: 4px;
      font-size: 13px;
      color: @text-secondary;
      background-color: @surface-muted;
      border: 1px solid @border-color;
      border-radius: @border-radius-sm;
      transition:
        color 0.2s,
        border-color 0.2s;

      // element 默认给相邻按钮加 margin-left，改为紧凑间距
      + .el-button {
        margin-left: 4px;
      }

      &:hover {
        color: @primary-color;
        border-color: @primary-color;
      }
    }
  }

  // 全屏态：由 FullscreenButton 通过 Fullscreen API 驱动。包裹层纵向铺满且不滚动
  // （语言栏/按钮固定），滚动收敛到 slot 内的 .md-code-scroll 代码区
  &:fullscreen {
    background-color: @code-bg;
    padding: @spacing-md;
    display: flex;
    flex-direction: column;
    overflow: hidden;

    // 包裹层有内边距，操作钮从贴边改为对齐内容区（语言栏）右上角
    .md-code-actions {
      top: @spacing-md;
      right: @spacing-md;
    }

    .md-code-scroll {
      flex: 1;
      // flex 子项默认 min-height 为内容高，不压缩就无法出现内部滚动
      min-height: 0;
      max-height: none;
    }
  }
}
</style>
