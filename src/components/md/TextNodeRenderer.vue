<script>
import {
  defineComponent,
  watch,
  onMounted,
  onBeforeUnmount,
  getCurrentInstance,
  createTextVNode,
} from '@/composables/vue';

/**
 * 只替换 prevText / nextText 公共前后缀之间的变化区间，尽量保留选区。
 * 无公共前后缀时退化为整段覆写（setter 由浏览器一次性替换，少一次 replaceData 调用）。
 */
function replaceChangedRange(textNode, prevText, nextText) {
  const max = Math.min(prevText.length, nextText.length);
  let prefix = 0;
  while (prefix < max && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) prefix += 1;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    prevText.charCodeAt(prevText.length - 1 - suffix) === nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  if (prefix === 0 && suffix === 0) {
    textNode.data = nextText;
    return;
  }
  textNode.replaceData(prefix, prevText.length - prefix - suffix, nextText.slice(prefix, nextText.length - suffix));
}

/**
 * markdown 文本节点渲染器。
 *
 * 流式场景下文本几乎每帧都在变，而 Vue 对文本 vnode 的更新是整段覆写 nodeValue，
 * 会引发选中区/光标/滚动位置被重置。这里让 render 恒返回空文本（diff 判定未变、不碰 DOM），
 * 内容交给 syncText：以文本节点当前 data 为旧值，尾部纯追加只 appendData，
 * 否则只替换公共前后缀之间的变化区间（replaceData）。
 */
export default defineComponent({
  name: 'TextNodeRenderer',
  props: {
    data: {
      type: String,
      default: '',
    },
  },
  setup(props) {
    const instance = getCurrentInstance();

    // 闭包内非响应式状态；旧文本直接读 DOM，不额外常驻一份完整字符串
    let rafId = null;
    let textNode = null;

    const syncText = () => {
      if (!textNode) return;

      const nextText = props.data || '';
      const prevText = textNode.data;
      if (nextText === prevText) return;

      if (nextText.length > prevText.length && nextText.startsWith(prevText)) {
        // 尾部追加：仅写增量，保留文本选区/光标位置
        textNode.appendData(nextText.slice(prevText.length));
      } else {
        // 非追加：只替换变化区间
        replaceChangedRange(textNode, prevText, nextText);
      }
    };

    const scheduleSyncText = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncText();
      });
    };

    // render 不依赖 props.data，需显式监听以触发 syncText
    watch(() => props.data, scheduleSyncText);

    onMounted(() => {
      const el = instance.proxy.$el;
      if (el && el.nodeType === Node.TEXT_NODE) textNode = el;
      syncText();
    });

    onBeforeUnmount(() => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      textNode = null;
    });

    // 返回空文本 vnode，让 diff 视为未变化，DOM 内容由 syncText 维护
    return () => {
      return createTextVNode('');
    };
  },
});
</script>
