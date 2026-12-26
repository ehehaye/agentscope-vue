/**
 * Sessions API：会话列表 / 创建 / 消息流式读取。
 */
import { client } from './client';

/**
 * 新建会话的一次性标记集合。
 *
 * 设计意图：刚通过 `session.create` 创建出来的会话，立即打开时无需调用
 * `session.messages` 拉取历史——因为紧接着会 `POST /chat/` 触发 SSE 流，
 * 首次消息会通过事件流到达，先拉历史会和 POST 抢资源，造成首条消息丢失/重复。
 * 这里用一个 Set 做"消费即失效"的一次性开关，由打开会话的逻辑读取并清除。
 */
const freshlyCreated = new Set();

/** 消息接口单页上限。 */
const MESSAGES_PAGE_LIMIT = 200;
/** SSE 单批事件数上限：限制一次同步处理（进而一次渲染）的事件量。 */
const SSE_BATCH_MAX = 200;

/**
 * 检查并消费"刚创建"标记。
 * @returns {boolean} 若该 sessionId 刚被创建过则返回 true（同时从集合中移除），否则返回 false。
 */
export function takeFreshlyCreated(sessionId) {
  return freshlyCreated.delete(sessionId);
}

/**
 * 把 sessionId 标记为"刚创建"，供后续打开时跳过历史消息拉取。
 */
export function markFreshlyCreated(sessionId) {
  freshlyCreated.add(sessionId);
}

export const sessionApi = {
  list: (agentId) => client.request('session.list', { params: { agent_id: agentId } }),

  create: async (body) => {
    const res = await client.request('session.create', { body });
    // 标记为"刚创建"，下次打开时跳过历史拉取，避免与紧随其后的 POST /chat/ 抢 SSE 流。
    markFreshlyCreated(res.session_id);
    return res;
  },

  update: (sessionId, agentId, body, options) =>
    client.request('session.update', {
      pathParams: { sessionId },
      params: { agent_id: agentId },
      body,
      ...options,
    }),

  remove: (sessionId, agentId) =>
    client.request('session.remove', {
      pathParams: { sessionId },
      params: { agent_id: agentId },
    }),

  interrupt: (sessionId, agentId) =>
    client.request('session.interrupt', {
      pathParams: { sessionId },
      params: { agent_id: agentId },
      body: null,
    }),

  /**
   * 探测会话高层状态（运行锁 + 持久化 context 尾部派生，单值枚举）。
   * @returns {Promise<{ session_id: string, status: string }>} status 取值见 `BackendSessionStatus`
   */
  status: (sessionId, agentId, options) =>
    client.request('session.status', {
      pathParams: { sessionId },
      params: { agent_id: agentId },
      ...options,
    }),

  messages: (sessionId, agentId, params) =>
    client.request('session.messages', {
      pathParams: { sessionId },
      params: {
        agent_id: agentId,
        ...(params?.before != null && { before: params.before }),
        ...(params?.limit != null && { limit: String(params.limit) }),
      },
    }),

  /**
   * 拉取会话的全部消息（按时间升序），返回结构与 `messages` 一致。
   * 接口为游标分页：用当前页最早一条的 id 作为 `before` 继续向前翻，直到 `has_more` 为 false。
   * @param {string} sessionId
   * @param {string} agentId
   * @returns {Promise<{ messages: object[], is_running: boolean }>} SDK Msg 列表
   */
  messagesAll: async (sessionId, agentId) => {
    const pages = [];
    let before = null;
    let isRunning = false;
    for (;;) {
      const {
        messages = [],
        has_more: hasMore,
        is_running: isRunningPage,
      } = await sessionApi.messages(sessionId, agentId, {
        limit: MESSAGES_PAGE_LIMIT,
        ...(before != null && { before }),
      });
      if (isRunningPage != null) isRunning = isRunningPage;
      if (messages.length === 0) break;
      pages.unshift(messages);
      const earliest = messages[0]?.id;
      // 没有游标（或游标没有前进）就无法继续向前翻页，直接停下，避免死循环。
      if (!hasMore || earliest == null || earliest === before) break;
      before = earliest;
    }
    return { messages: pages.flat(), is_running: isRunning };
  },

  /**
   * 订阅会话的 SSE 实时事件流，按网络分片成批产出事件。
   *
   * 一批 = 一个 chunk 解析出的全部事件（超过 `SSE_BATCH_MAX` 时再切片）。调用方在一个
   * 同步循环里处理完一批，同一批内的状态变更只会触发一次渲染；逐条 yield 会让每条事件
   * 各占一个微任务，Vue 的调度器就在每条之间各刷一次。
   *
   * @param {string} sessionId
   * @param {string} agentId
   * @param {AbortSignal} [signal]
   * @param {() => void} [onReady] 连接建立后（响应头到达）回调
   * @returns {AsyncGenerator<import('@agentscope-ai/agentscope/event').AgentEvent[]>}
   */
  streamEvents: async function* (sessionId, agentId, signal, onReady) {
    const res = await client.request('session.streamEvents', {
      pathParams: { sessionId },
      params: { agent_id: agentId },
      stream: true,
      signal,
    });
    onReady?.();

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        const batch = [];
        for (const line of lines) {
          if (line.startsWith('data:')) {
            const json = line.slice(5).trim();
            if (json) batch.push(JSON.parse(json));
          }
        }
        // 单个 chunk 可能包含整段积压（追平回放），切小以限制单次同步处理的时长。
        for (let i = 0; i < batch.length; i += SSE_BATCH_MAX) {
          yield batch.slice(i, i + SSE_BATCH_MAX);
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
