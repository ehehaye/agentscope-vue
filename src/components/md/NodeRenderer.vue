<script>
import { resolveRenderer } from './registry';
import TextNodeRenderer from './TextNodeRenderer.vue';
import NodeRenderer from './NodeRenderer.vue';

function resolveBinding(node) {
  const resolved = resolveRenderer(node) || { component: node.tagName, props: node.attribs };
  const { class: cls, style, ...rest } = resolved.props || {};
  return { component: resolved.component, data: { class: cls, style, props: rest, attrs: rest } };
}

function renderChildren(h, node, streaming) {
  const list = node.children || [];
  return list.map((child, index) =>
    child.type === 'text'
      ? streaming
        ? h(TextNodeRenderer, { key: 'text-' + index, props: { data: child.data } })
        : child.data
      : h(NodeRenderer, { key: 'node-' + index, props: { node: child, streaming } }),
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
    streaming: {
      type: Boolean,
      default: false,
    },
  },
  render(h, ctx) {
    const node = ctx.props.node;
    const { component, data } = resolveBinding(node);
    return h(component, data, renderChildren(h, node, ctx.props.streaming));
  },
};
</script>

<style lang="less"></style>
