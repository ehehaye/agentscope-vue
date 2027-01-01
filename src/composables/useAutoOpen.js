import { ref, computed, watch } from '@/composables/vue';

/**
 * 折叠面板自动开合：按 auto 值自动展开/收起，用户手动操作后以用户选择为准。
 *
 * @param {import('@/composables/vue').ComputedRef<boolean>} auto
 * @param {{ latch?: boolean }} [options] latch：auto 一旦为真就保持展开，不随 auto 回落
 * @returns {{ open: import('@/composables/vue').ComputedRef<boolean>, onOpenChange: (value: boolean) => void }}
 */
export function useAutoOpen(auto, { latch = false } = {}) {
  const manual = ref(null);
  const latched = ref(false);
  if (latch) {
    watch(
      auto,
      (active) => {
        if (active) latched.value = true;
      },
      { immediate: true },
    );
  }
  const open = computed(() => {
    if (manual.value !== null) return manual.value;
    return latch ? latched.value : auto.value;
  });
  function onOpenChange(value) {
    manual.value = value;
  }
  return { open, onOpenChange };
}
