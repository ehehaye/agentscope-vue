import { ref, unref, onBeforeUnmount } from '@/composables/vue';

/**
 * 声明式计时器（对齐 VueUse 的 useIntervalFn）：resume 幂等、pause 同步清定时器、卸载自动清理。
 *
 * @param {Function} cb 周期回调
 * @param {number|import('@/composables/vue').Ref<number>} interval 间隔毫秒数（支持响应式）
 * @param {{ immediate?: boolean, immediateCallback?: boolean }} [options]
 *   immediate：setup 时立即开始（默认 true）；immediateCallback：resume 时先同步执行一次（默认 false）
 * @returns {{ isActive: import('@/composables/vue').Ref<boolean>, pause: () => void, resume: () => void }}
 */
export function useIntervalFn(cb, interval, { immediate = true, immediateCallback = false } = {}) {
  const isActive = ref(false);
  let timer = null;

  function pause() {
    isActive.value = false;
    clearInterval(timer);
    timer = null;
  }
  function resume() {
    if (isActive.value) return;
    isActive.value = true;
    if (immediateCallback) cb();
    clearInterval(timer);
    timer = setInterval(cb, unref(interval));
  }

  if (immediate) resume();
  onBeforeUnmount(pause);

  return { isActive, pause, resume };
}
