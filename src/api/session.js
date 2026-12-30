/**
 * Sessions API：会话列表 / 创建 / 消息流式读取。
 */
import { client } from './client';
import { SseBatchStream } from '../utils/SseBatchStream';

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
   * @returns {Promise<{ messages: object[], is_running: boolean, eventCursor: string|null }>}
   *   SDK Msg 列表 + 运行标记 + 重放游标。`eventCursor` 是后端在最新页响应里给出的
   *   重放检查点（仅不带 `before` 的那次请求会计算），供订阅 SSE 时作为 `after`
   *   跳过已落库事件的重放——否则流会把这些事件重发一遍，SDK appendEvent 会重复建块
   *   （空白 thinking/text 块）并把 DELTA 重复追加进已有块（内容翻倍）。
   */
  messagesAll: async (sessionId, agentId) => {
    const pages = [];
    let before = null;
    let isRunning = false;
    let eventCursor = null;
    for (;;) {
      const {
        messages = [],
        has_more: hasMore,
        is_running: isRunningPage,
        event_cursor: cursor,
      } = await sessionApi.messages(sessionId, agentId, {
        limit: MESSAGES_PAGE_LIMIT,
        ...(before != null && { before }),
      });
      // 后端只在「不带 before 的最新页」响应里返回 event_cursor
      if (before == null) eventCursor = cursor ?? null;
      if (isRunningPage != null) isRunning = isRunningPage;
      if (messages.length === 0) break;
      pages.unshift(messages);
      const earliest = messages[0]?.id;
      // 没有游标（或游标没有前进）就无法继续向前翻页，直接停下，避免死循环。
      if (!hasMore || earliest == null || earliest === before) break;
      before = earliest;
    }
    return { messages: pages.flat(), is_running: isRunning, eventCursor };
  },

  /**
   * 订阅会话的 SSE 实时事件流，按攒批节奏产出事件（见 `SseBatchStream`）。
   *
   * 一批 = 一次放行的事件切片（≤ `SSE_BATCH_MAX`）。调用方在一个同步循环里处理完一批，
   * 同一批内的状态变更只会触发一次渲染；逐条 yield 会让每条事件各占一个微任务，
   * Vue 的调度器就在每条之间各刷一次。
   *
   * @param {string} sessionId
   * @param {string} agentId
   * @param {AbortSignal} [signal]
   * @param {() => void} [onReady] 连接建立后（响应头到达）回调
   * @param {{ after?: string|null }} [options]
   *   `after`：`messagesAll` 返回的重放游标（`eventCursor`）。传入后后端只重放该
   *   检查点之后的事件；不带历史一起打开时（如刚创建的会话）保持 undefined，
   *   后端会从 run 开头重放，与「未拉历史」的本地状态正好衔接。
   * @returns {AsyncGenerator<import('@agentscope-ai/agentscope/event').AgentEvent[]>}
   */
  streamEvents: async function* (sessionId, agentId, signal, onReady, { after } = {}) {
    const res = await client.request('session.streamEvents', {
      pathParams: { sessionId },
      params: { agent_id: agentId, ...(after != null && { after }) },
      stream: true,
      signal,
    });
    onReady?.();

    yield* new SseBatchStream(res.body);
  },
};
