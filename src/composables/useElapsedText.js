import { computed } from '@/composables/vue';
import { useNow } from '@/composables/useNow';
import { durationMs, formatDuration } from '@/utils/common';

/**
 * 实时耗时文本：进行中跟随共享 now 每秒刷新，结束后读实际结束时间。
 *
 * @param {() => string|undefined} getStart 起始 ISO 时间
 * @param {() => string|undefined} getEnd 结束 ISO 时间
 * @param {() => boolean} isRunning 是否进行中
 * @param {{ minMs?: number }} [options] 耗时不超过 minMs 时不展示
 * @returns {import('@/composables/vue').ComputedRef<string>}
 */
export function useElapsedText(getStart, getEnd, isRunning, { minMs = 0 } = {}) {
  const now = useNow();
  return computed(() => {
    const ms = durationMs(getStart(), isRunning() ? new Date(now.value) : getEnd());
    if (ms === undefined || (minMs > 0 && ms <= minMs)) return '';
    return formatDuration(ms);
  });
}
