<script>
import { resolveRenderer } from './registry';
import TextNodeRenderer from './TextNodeRenderer.vue';
import NodeRenderer from './NodeRenderer.vue';

function resolveBinding(node) {
  const resolved = resolveRenderer(node) || { component: node.tagName, props: node.attribs };
  const { class: cls, style, ...rest } = resolved.props || {};
  return { component: resolved.component, data: { class: cls, style, props: rest, attrs: rest } };
}

function renderChildren(h, node) {
  const list = node.children || [];
  return list.map((child, index) =>
    child.type === 'text'
      ? h(TextNodeRenderer, { key: 'text-' + index, props: { data: child.data } })
      : h(NodeRenderer, { key: 'node-' + index, props: { node: child } }),
  );
}

export default {
  name: 'NodeRenderer',
  functional: true,
  props: {
    node: {
      type: Object,
      required: true,
    },
  },
  render(h, ctx) {
    const node = ctx.props.node;
    const { component, data } = resolveBinding(node);
    return h(component, data, renderChildren(h, node));
  },
};
</script>

<style lang="less"></style>
