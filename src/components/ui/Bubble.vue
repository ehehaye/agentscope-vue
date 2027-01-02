<script>
const BASE = 'tw-rounded-2xl tw-px-4 tw-py-2.5 tw-text-sm tw-max-w-full';
const VARIANTS = {
  muted: 'tw-bg-muted tw-text-foreground',
  ghost: 'tw-bg-card tw-text-foreground tw-shadow-sm',
};

/**
 * 纯展示气泡外壳。函数式组件没有实例：父级 ASMessageBubble 每次重渲染时，
 * 带插槽子节点的有状态组件会被 Vue 2 强制更新（气泡列表 × 消息数），
 * 改为函数式后只做一次 vnode 对比，不产生组件更新。
 */
export default {
  name: 'Bubble',
  functional: true,
  props: {
    variant: { type: String, default: 'ghost' },
  },
  render(h, ctx) {
    return h(
      'div',
      {
        class: [BASE, VARIANTS[ctx.props.variant] || VARIANTS.ghost],
      },
      ctx.children,
    );
  },
};
</script>
