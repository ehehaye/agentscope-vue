<template>
  <el-popover
    v-model="visible"
    placement="top"
    width="280"
    trigger="click"
  >
    <!-- 候选内容与数据完全由使用方提供，本组件只负责弹层外壳与选中回传 -->
    <slot :select="select" />
    <el-button
      slot="reference"
      type="text"
      size="small"
      circle
      title="引用内容"
      :disabled="disabled || hasMention"
    >
      <Icon
        icon="lucide:at-sign"
        class="tw-h-4 tw-w-4"
      />
    </el-button>
  </el-popover>
</template>

<script>
import { defineComponent, ref, computed } from '@/composables/vue';
import Icon from '@/components/ui/Icon';

export default defineComponent({
  name: 'MentionPicker',
  components: { Icon },
  props: {
    value: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false },
  },
  emits: ['input'],
  setup(props, { emit }) {
    const visible = ref(false);
    const hasMention = computed(() => props.value.length > 0);

    function select(candidate) {
      emit(
        'input',
        candidate
          ? [
              {
                id: crypto.randomUUID(),
                name: candidate.token || candidate.name,
                icon: candidate.icon || 'lucide:at-sign',
                block: candidate.block,
              },
            ]
          : [],
      );
      visible.value = false;
    }

    return {
      visible,
      hasMention,
      select,
    };
  },
});
</script>
