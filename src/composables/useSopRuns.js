import { ref, computed, watch, unref, onUnmounted } from '@/composables/vue';
import { sopApi } from '@/api';
import { isActiveRun } from '@/utils/sop';
import { useSopRunQuery } from '@/composables/useSopRunQuery';

const POLL_INTERVAL_MS = 2500;

/**
 * 某个 SOP 流程下的运行列表：内部拉取全部运行，并按查询条件完成过滤、排序与分页，
 * 对 UI 暴露的接口与服务端分页一致（条件 + 页码 → 当前页数据 + 总数）。
 * 列表里存在未结束（pending / running / awaiting）的运行时会定时静默刷新；
 * 全部结束或拉取异常时自动停止，后续成功的刷新会恢复轮询。
 * @param {import('@/composables/vue').Ref<string|null>|string|null} sopId
 * @param {{ filters?: object, sort?: object, page?: number, pageSize?: number }} [initialQuery]
 */
export function useSopRuns(sopId, initialQuery = {}) {
  const runs = ref([]);
  const loading = ref(false);
  const error = ref(null);
  let reqId = 0;

  const {
    rows,
    total,
    page,
    pageSize,
    pageCount,
    filters,
    sort,
    queryState,
    query: applyQuery,
    resetFilters,
    setPage,
    setPageSize,
    setSort,
  } = useSopRunQuery(runs, {
    pageSize: initialQuery.pageSize,
    initialPage: initialQuery.page,
    initialFilters: initialQuery.filters,
    initialSort: initialQuery.sort,
  });

  async function refetch({ silent = false } = {}) {
    const id = ++reqId;
    const sid = unref(sopId);
    if (!sid) {
      runs.value = [];
      return [];
    }
    if (!silent) loading.value = true;
    error.value = null;
    try {
      const res = await sopApi.listRuns({ sop_id: sid });
      const list = res?.runs ?? [];
      if (id === reqId) runs.value = list;
      // 成功后确保轮询在跑：轮询曾因异常停止时，由这里（查询 / 发起 / 删除等
      // 任意成功的刷新）重新拉起；schedulePoll 自身先清旧定时器，不会重复排队。
      schedulePoll();
      return list;
    } catch (e) {
      if (id === reqId) error.value = e;
      return [];
    } finally {
      if (id === reqId) loading.value = false;
    }
  }

  watch(
    () => unref(sopId),
    () => refetch(),
    { immediate: true },
  );

  // 只在有未结束的运行记录时轮询；静默刷新不触发列表 loading。
  const hasActiveRuns = computed(() => runs.value.some(isActiveRun));
  let pollTimer = null;
  let disposed = false;

  function clearPollTimer() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function poll() {
    if (disposed || !unref(sopId)) return;
    await refetch({ silent: true });
    // 拉取异常（网络断开等）时结束定时器，避免带着错误状态空转；
    // 成功路径由 refetch 里的 schedulePoll 续排，这里只负责失败时刹车。
    if (error.value) clearPollTimer();
  }

  function schedulePoll() {
    clearPollTimer();
    if (disposed || !unref(sopId) || !hasActiveRuns.value) return;
    pollTimer = setTimeout(poll, POLL_INTERVAL_MS);
  }

  watch(hasActiveRuns, (active) => {
    if (active) schedulePoll();
    else clearPollTimer();
  });

  // 卸载时连同在途请求后的续排一起停掉。
  onUnmounted(() => {
    disposed = true;
    clearPollTimer();
  });

  // 查询按钮：先拉取最新运行再套用条件，避免只过滤本地旧数据。
  async function query() {
    await refetch();
    applyQuery();
  }

  async function start(inputs) {
    const res = await sopApi.startRun(unref(sopId), inputs);
    await refetch();
    return res;
  }

  async function remove(runId) {
    await sopApi.removeRun(runId);
    await refetch();
  }

  return {
    runs,
    rows,
    total,
    page,
    pageSize,
    pageCount,
    filters,
    sort,
    queryState,
    loading,
    error,
    refetch,
    query,
    resetFilters,
    setPage,
    setPageSize,
    setSort,
    start,
    remove,
  };
}
