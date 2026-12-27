import { ref, watch, unref } from '@/composables/vue';
import { sessionApi } from '@/api';
import { BackendSessionOriginType } from '@/constants/protocol';
import store from '@/store';

/**
 * 拉取某个 agent 下的会话列表（含团队信息）。
 *
 * 会话创建相关的方法会顺带驱动 chat 模块里本应用自定义的状态：
 * `chat/startCreating`、`chat/endCreating`（AppConnectionState.CREATING 的进出）
 * 与 `chat/stageInput`（新建会话首发的暂存消息）。SDK 不参与这些状态。
 *
 * @param {import('@/composables/vue').Ref<string|null>|string|null} agentId
 */
export function useSessions(agentId) {
  const sessions = ref([]);
  const loading = ref(false);
  const error = ref(null);
  let reqId = 0;
  /** 同一 agent 的在途列表请求：复用该 Promise，避免事件/交互叠加时重复打接口。 */
  let inflight = null;
  /** 非静默刷新的等待者数量：并发调用时，最后一个结束才收起 loading。 */
  let loadingWaiters = 0;

  /**
   * 发起一次列表请求，并在返回时按 reqId 决定是否落地（旧请求晚返回不覆盖新结果）。
   * @param {string} aid
   * @returns {Promise<any[]>}
   */
  function startRequest(aid) {
    const id = ++reqId;
    error.value = null;
    const request = { agentId: aid, promise: null };
    request.promise = sessionApi
      .list(aid)
      .then((res) => {
        // SOP 运行的会话由 SOP 页面管理，不进聊天侧会话列表（条数随之减少）。
        const list = (res?.sessions ?? res ?? []).filter(
          (v) => v.session?.origin?.type !== BackendSessionOriginType.SOP,
        );
        if (id === reqId) sessions.value = list;
        return list;
      })
      .catch((e) => {
        if (id === reqId) error.value = e;
        return [];
      })
      .finally(() => {
        if (inflight === request) inflight = null;
      });
    inflight = request;
    return request.promise;
  }

  /**
   * 拉取会话列表。同一 agent 已有请求在途时直接复用它，不重复发请求。
   * @param {{ silent?: boolean, force?: boolean }} [options]
   *   silent：后台刷新不切换 loading（首次加载、主动操作仍显示）；
   *   force：忽略在途请求强制重新拉取（创建会话后必须拿到含新会话的列表）。
   */
  async function refetch({ silent = false, force = false } = {}) {
    const aid = unref(agentId);
    if (!aid) {
      sessions.value = [];
      return [];
    }

    if (!silent) {
      loadingWaiters += 1;
      loading.value = true;
    }
    try {
      const reuse = !force && inflight && inflight.agentId === aid;
      return await (reuse ? inflight.promise : startRequest(aid));
    } finally {
      if (!silent) {
        loadingWaiters -= 1;
        if (loadingWaiters === 0) loading.value = false;
      }
    }
  }

  watch(
    () => unref(agentId),
    () => refetch(),
    { immediate: true },
  );

  /**
   * 用创建请求的入参拼一条会话列表项，供创建成功后立即插入。
   * 团队、状态、来源等只有服务端才知道的字段留空，由随后的静默刷新补齐。
   *
   * @param {{ session_id: string }} res 创建接口返回值
   * @param {object} body 创建接口入参
   */
  function insertCreatedSession(res, body) {
    const { agent_id: _agentId, ...config } = body || {};
    const item = {
      session: {
        id: res.session_id,
        config,
        state: {},
        created_at: new Date().toISOString(),
      },
    };
    // 服务端列表按创建时间倒序，新会话排在最前；顺带去重，避免重复创建同一 id
    sessions.value = [item, ...sessions.value.filter((v) => v.session?.id !== res.session_id)];
  }

  async function create(body) {
    // 创建期间路由尚未切换，chat 模块无从感知，需显式标记为 preparing
    await store.dispatch('chat/startCreating');
    try {
      const res = await sessionApi.create(body);
      // 先本地插入，首条消息无需等全量列表刷新即可发出；会话数越多该请求越慢，
      // 故列表改为后台静默补齐，不进入发送的关键路径。
      // force：创建前可能已有在途请求（其快照不含新会话），复用会把它从列表里冲掉。
      insertCreatedSession(res, body);
      refetch({ silent: true, force: true });
      return res;
    } finally {
      await store.dispatch('chat/endCreating');
    }
  }

  /**
   * 创建会话并把首条消息暂存到 chat 模块，待新会话 SSE 就绪后由其自动补发。
   * 视图只需接着跳转到该会话，不用自己等待时序。
   *
   * @param {object} body 会话创建参数。
   * @param {object[]} content 首条消息的内容块。
   * @returns {Promise<string>} 新会话 id。
   */
  async function createWithInput(body, content) {
    const res = await create(body);
    const sessionId = res.session_id;
    await store.dispatch('chat/stageInput', {
      agentId: unref(agentId),
      sessionId,
      content,
    });
    return sessionId;
  }

  async function update(sid, aid, body, options) {
    const res = await sessionApi.update(sid, aid, body, options);
    await refetch();
    return res;
  }

  async function remove(sid, aid) {
    await sessionApi.remove(sid, aid);
    await refetch();
  }

  return { sessions, loading, error, refetch, create, createWithInput, update, remove };
}
