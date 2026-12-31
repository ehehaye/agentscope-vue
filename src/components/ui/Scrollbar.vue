<script>
// 基于 ElScrollbar 扩展：额外监听父元素尺寸变化，尺寸改变时重算滚动条
import ElScrollbar from 'element-ui/lib/scrollbar';
import { addResizeListener, removeResizeListener } from 'element-ui/lib/utils/resize-event';

export default {
  name: 'Scrollbar',
  extends: ElScrollbar,
  mounted() {
    if (!this.noresize) {
      addResizeListener(this.$el.parentNode, this.update);
    }
  },
  beforeDestroy() {
    // 移除监听，避免内存泄漏
    if (!this.noresize) {
      removeResizeListener(this.$el.parentNode, this.update);
    }
  },
};
</script>

<style>
/*
 * 原生滚动条宽度 >0 时，Element UI 会给 wrap 内联负 margin 把原生滚动条推到框外隐藏。
 * 在 auto 高度下父级 .el-scrollbar（overflow: hidden）会把这段负 margin 计入自身高度，
 * 导致高度比 wrap 小一个滚动条宽度，把末尾内容（约半行文字）永久裁掉。
 * 改为直接用 CSS 隐藏原生滚动条、去掉负 margin，保证外层裁切盒与 wrap 等高。
 */
.el-scrollbar__wrap {
  margin-bottom: 0 !important;
  margin-right: 0 !important;
  scrollbar-width: none;
}

.el-scrollbar__wrap::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
</style>
