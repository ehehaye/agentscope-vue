<template>
  <MentionPicker
    :value="value"
    :disabled="disabled"
    v-on="$listeners"
  >
    <template #default="{ select }">
      <el-tree
        class="mention-tree"
        :data="MENTION_TREE"
        node-key="label"
        default-expand-all
        highlight-current
        @node-click="(data) => onNodeClick(data, select)"
      />
    </template>
  </MentionPicker>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import MentionPicker from '@/components/chat/MentionPicker.vue';

const MENTION_TREE = [
  {
    label: '篇幅与语气',
    children: [
      {
        label: '简短回答',
        content: '【回答要求】请用不超过 5 句话回答，直接给结论；确需展开时先用一行结论，再补充关键理由。',
      },
      {
        label: '详细解答',
        content: '【回答要求】请给出详细解答：先给结论，再分点展开推理过程与依据，最后总结注意事项；不省略关键步骤。',
      },
      {
        label: '面向初学者',
        content:
          '【回答要求】请面向初学者解释：避免未解释的术语，必要处用类比说明；每个概念第一次出现时给出一句话定义。',
      },
    ],
  },
];

/** 组装 text block：getter 形式，内容与时间戳在发送时求值。 */
function textBlock(text) {
  return {
    id: crypto.randomUUID(),
    type: 'text',
    get text() {
      return text;
    },
    get created_at() {
      return new Date().toISOString();
    },
    get finished_at() {
      return new Date().toISOString();
    },
  };
}

export default defineComponent({
  name: 'FormatMention',
  components: { MentionPicker },
  props: {
    value: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false },
  },
  setup() {
    function onNodeClick(data, select) {
      if (data.children?.length > 0) return;
      select({ name: data.label, token: data.label, block: textBlock(data.content || data.label) });
    }

    return { MENTION_TREE, onNodeClick };
  },
});
</script>

<style lang="less" scoped>
.mention-tree {
  font-size: 13px;

  ::v-deep .el-tree-node__content {
    height: 28px;
    border-radius: 8px;
  }
}
</style>
