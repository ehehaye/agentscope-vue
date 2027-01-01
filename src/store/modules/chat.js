/**
 * Vuex chat 模块。
 *
 * 职责：持有当前会话的消息列表与 SSE 订阅，并把 SDK 事件分发给消息状态机。
 *
 * 常量来源（`src/constants/` 下集中定义）：
 * - SDK 提供：`EventType` 事件类型、`UserMsg / AssistantMsg / appendEvent` 等消息工具，
 *   以及块与工具状态取值（`Sdk*`，见 `constants/protocol.js`）；
 * - 后端约定：`EventType.CUSTOM` 下的事件名（`Backend*`，同上）；
 * - 本应用自定义：回复相位与连接状态（`App*`，见 `constants/app-state.js`），
 *   以及本模块的 `currentKey` / `pendingInput` / `subagentHitl` 等 state 字段。
 */
import { EventType } from '@agentscope-ai/agentscope/event';
import { AssistantMsg, UserMsg } from '@agentscope-ai/agentscope/message';
import { AppConnectionState, AppReplyPhase } from '@/constants/app-state';
import { BackendCustomEventName, SdkBlockType, SdkMessageRole, SdkToolResultState } from '@/constants/protocol';
import { set } from '@/composables/vue';
import { appendEventReactive, findToolBlocks, hasPendingToolCall, hitlKey, replaceMessage } from '@/utils/agentscope';

const INTERRUPT_TIMEOUT_MS = 10000;
/** 补拉条数：覆盖一次回复前服务端追加的消息，远小于接口默认的一页 50 条。 */
const TAIL_SYNC_LIMIT = 10;

/** TeamAssign 参数里的成员名，用来把成员事件归到对应的派发调用上。 */
function teamMemberOf(call) {
  try {
    const input = JSON.parse(call.input || '{}');
    return typeof input.member === 'string' ? input.member : '';
  } catch {
    // 参数还在流式生成，JSON 不完整
    return '';
  }
}

/** 收集仍在执行的 TeamAssign 调用（参数已出、结果未结束）。 */
function activeTeamAssigns(state) {
  const calls = [];
  for (const message of state.messages) {
    const blocks = message.content || [];
    const results = new Map();
    for (const block of blocks) {
      if (block.type === 'tool_result') results.set(block.id, block);
    }
    for (const block of blocks) {
      if (block.type !== 'tool_call' || block.name !== 'TeamAssign') continue;
      const result = results.get(block.id);
      if (result && result.state !== 'running') continue;
      calls.push({ call: block, member: teamMemberOf(block) });
    }
  }
  return calls;
}

/**
 * 把成员事件归到所属的 TeamAssign 调用：
 * 成员会话 id 形如 `<团队id>-attributionsIntentionAgent`，后缀以 member 名开头；
 * 优先按这个前缀匹配，匹配不上退化为「最近开始、且还在跑的派发」。
 */
function ownerTeamAssign(state, event) {
  const candidates = activeTeamAssigns(state);
  if (candidates.length === 0) return null;
  const session = typeof event.session_id === 'string' ? event.session_id : '';
  const suffix = session.includes('-') ? session.slice(session.lastIndexOf('-') + 1) : session;
  const matched = candidates.filter((c) => c.member && suffix.toLowerCase().startsWith(c.member.toLowerCase()));
  const pool = matched.length > 0 ? matched : candidates;
  return pool.reduce((a, b) => ((b.call.created_at || '') > (a.call.created_at || '') ? b : a)).call;
}

/**
 * 团队流水线的成员事件：后端把成员（子会话）的完整事件流包在 `CUSTOM(team_event)`
 * 的 `value.event` 里，与主回复事件同构，但不属于本会话。
 * 这里不并入 messages（否则会干扰 phase / currentReplyId），而是按 reply_id 归集到
 * 所属 TeamAssign 调用的 `metadata.subagentReplies`，由 TeamAssignRenderer 做二级时间线。
 */
function applyTeamEvent(state, event) {
  // 成员自己再派发子团队时信封会再套一层
  if (event.type === EventType.CUSTOM && event.name === BackendCustomEventName.TEAM_EVENT) {
    const nested = event.value?.event;
    if (nested && typeof nested === 'object') applyTeamEvent(state, nested);
    return;
  }
  const owner = ownerTeamAssign(state, event);
  if (!owner) return;
  let list = owner.metadata?.subagentReplies;
  if (!list) {
    list = [];
    // SDK 建 tool_call 块时不带 metadata，新增键必须走 Vue.set 才有响应式
    set(owner, 'metadata', { ...(owner.metadata || {}), subagentReplies: list });
  }
  let sub = list.find((m) => m.id === event.reply_id);
  if (!sub) {
    // 只把「成员回复」本身当子消息：SOP_STEP_* 这类同样挂在成员会话上的事件
    // 没有 REPLY_START，直接跳过，避免时间线里冒出无名卡片
    if (event.type !== EventType.REPLY_START) return;
    sub = AssistantMsg({
      id: event.reply_id,
      name: event.name || '',
      content: [],
      created_at: event.created_at,
    });
    list.push(sub);
  }
  appendEventReactive(sub, event);
}

/** 结果块是否已终态（finished_at 已写）。用于在事件应用前判定 TOOL_RESULT_END 是否为历史重放。 */
function hasFinishedToolResult(msg, toolCallId) {
  const block = msg.content.find((b) => b.type === SdkBlockType.TOOL_RESULT && b.id === toolCallId);
  return !!block?.finished_at;
}

/**
 * TOOL_RESULT_END 回调收到的工具结果摘要。
 * @typedef {object} ToolResultSummary
 * @property {string|null} name 工具名（事件本身不携带，由消息块反查）
 * @property {string|null} input 工具调用参数（流式累积的 JSON 字符串）
 * @property {object[]|string|null} output 工具结果块数组
 * @property {string|null} state 工具结果状态（取值见 SdkToolResultState）
 * @property {boolean} replayed 是否为重放的历史事件（结果块在本事件到达前已终态）；
 *   进入会话时 SSE 会从头重放进行中回复已产生的事件，副作用类监听（toast、刷新等）可据此忽略
 */

/**
 * SSE 事件回调表，由 useMessages 的 callbacks 参数透传到 processEvent。
 * @typedef {object} ChatEventCallbacks
 * @property {Record<string, (tool: ToolResultSummary) => void>} [tools] 按工具名监听 TOOL_RESULT_END，`'*'` 为兜底
 * @property {() => void} [onTeamUpdated] 后端 team_updated 事件
 * @property {(value: object) => void} [onStateUpdated] 后端 state_updated 事件
 * @property {() => void} [onSessionUpdated] 后端 session_updated 事件
 * @property {(blockId: string, mediaType: string) => void} [onAudioStart] 音频 DataBlock 开始
 * @property {(blockId: string, data: string) => void} [onAudioAppend] 音频 DataBlock 增量
 * @property {(blockId: string) => void} [onAudioEnd] 音频 DataBlock 结束
 * @property {() => void} [onAudioStopAll] 停止上一轮音频播放
 * @property {(event: object) => void} [onReplyStart] 新一轮回复开始（服务端可能刚追加过用户消息）
 */

export default {
  namespaced: true,

  state: () => ({
    /** SDK 的 `Msg[]`，由 `appendEvent` 维护块与收尾字段。 */
    messages: [],
    /** 本应用自定义：回复相位，取值见 AppReplyPhase。 */
    phase: AppReplyPhase.IDLE,
    /** 最近一次交互的错误（HTTP / SSE 层抛出的 Error）。 */
    error: null,
    /** 本应用自定义：当前会话 key `${agentId}:${sessionId}`，与 URL Query 对应。 */
    currentKey: null,
    /** 本应用自定义：子代理 HITL 待办，由后端自定义事件 subagent_* 驱动。 */
    subagentHitl: [],
    /** SDK 事件里的 `reply_id`，指向 messages 中最近开始的流式回复。 */
    currentReplyId: null,
    /** 正在流式中的 `reply_id` 集合（团队/流水线会有多个代理并行回复）。 */
    activeReplyIds: [],
    /** 本应用自定义：会话连接状态，取值见 AppConnectionState。 */
    connection: AppConnectionState.IDLE,
    /**
     * 本应用自定义：新建会话首发的暂存消息 `{ key, content }`。
     * trigger 必须晚于 SSE 订阅建立，否则回复事件没有接收方会丢，故先暂存。
     * @type {{ key: string, content: object[] }|null}
     */
    pendingInput: null,
    /** @type {AbortController|null} SSE 订阅的取消句柄。 */
    abortController: null,
    /** 本应用自定义：中断兜底计时器。 */
    interruptTimer: null,
    /**
     * 已分发过 TOOL_RESULT_END 回调的 `${reply_id}:${tool_call_id}` 集合。
     * SSE 从头重放时同一结束事件会再次到达，据此保证 handler 只触发一次。
     * 仅作内部记账，Set 不参与响应式。
     */
    firedToolResults: new Set(),
  }),

  mutations: {
    SET_KEY(state, key) {
      state.currentKey = key;
    },
    SET_MESSAGES(state, messages) {
      state.messages = messages;
    },
    SET_PHASE(state, phase) {
      state.phase = phase;
    },
    SET_CONNECTION(state, connection) {
      state.connection = connection;
    },
    SET_PENDING_INPUT(state, pending) {
      state.pendingInput = pending;
    },
    SET_ERROR(state, error) {
      state.error = error;
    },
    SET_SUBAGENT_HITL(state, list) {
      state.subagentHitl = list;
    },
    SET_CURRENT_REPLY_ID(state, id) {
      state.currentReplyId = id;
    },
    ADD_ACTIVE_REPLY(state, id) {
      if (id && !state.activeReplyIds.includes(id)) state.activeReplyIds.push(id);
    },
    REMOVE_ACTIVE_REPLY(state, id) {
      state.activeReplyIds = state.activeReplyIds.filter((x) => x !== id);
    },
    SET_ABORT_CONTROLLER(state, controller) {
      state.abortController = controller;
    },
    SET_INTERRUPT_TIMER(state, timer) {
      state.interruptTimer = timer;
    },
    CLEAR_INTERRUPT_TIMER(state) {
      if (state.interruptTimer) {
        clearTimeout(state.interruptTimer);
        state.interruptTimer = null;
      }
    },
    RESET(state) {
      state.messages = [];
      state.phase = AppReplyPhase.IDLE;
      state.error = null;
      state.currentKey = null;
      state.subagentHitl = [];
      state.currentReplyId = null;
      state.activeReplyIds = [];
      state.connection = AppConnectionState.IDLE;
      state.pendingInput = null;
      state.firedToolResults.clear();
      if (state.abortController) {
        state.abortController.abort();
        state.abortController = null;
      }
      if (state.interruptTimer) {
        clearTimeout(state.interruptTimer);
        state.interruptTimer = null;
      }
    },
  },

  actions: {
    /**
     * 初始化并打开一个会话：拉历史、开 SSE、处理事件。
     * @param {object} ctx
     * @param {{ agentId: string|null, sessionId: string|null, callbacks?: ChatEventCallbacks }} payload
     */
    async openConversation({ commit, state, dispatch }, { agentId, sessionId, callbacks = {} }) {
      const key = agentId && sessionId ? `${agentId}:${sessionId}` : null;
      // RESET 会清空 pendingInput，先取出暂存消息，待连接就绪后补发
      const pending = state.pendingInput;
      // 清理旧连接与状态
      commit('RESET');
      commit('SET_KEY', key);
      if (!key) return;

      commit('SET_CONNECTION', AppConnectionState.LOADING);
      const controller = new AbortController();
      commit('SET_ABORT_CONTROLLER', controller);

      // 历史快照的重放检查点（见 sessionApi.messagesAll）；未拉历史时保持 null
      let eventCursor = null;
      try {
        const { sessionApi, takeFreshlyCreated } = await import('@/api');

        // 刚创建的会话无需拉历史：紧跟着的 `POST /chat/` 会通过 SSE 流带回首条消息，
        // 此时先拉历史会和 POST 抢资源，导致首条消息丢失/重复。
        // `takeFreshlyCreated` 消费即失效，返回 false 的分支走常规历史加载。
        if (takeFreshlyCreated(sessionId)) {
          commit('SET_CONNECTION', AppConnectionState.CONNECTING);
        } else {
          try {
            const {
              messages,
              is_running: isRunning,
              eventCursor: cursor,
            } = await sessionApi.messagesAll(sessionId, agentId);
            eventCursor = cursor;
            if (state.currentKey !== key) return;
            commit('SET_MESSAGES', messages || []);
            const tail = messages && messages.length > 0 ? messages[messages.length - 1] : null;
            if (isRunning || hasPendingToolCall(tail)) {
              commit('SET_PHASE', AppReplyPhase.STREAMING);
              if (hasPendingToolCall(tail)) {
                commit('SET_CURRENT_REPLY_ID', tail.id);
              }
            }
          } catch (e) {
            if (state.currentKey !== key) return;
            commit('SET_ERROR', e);
          } finally {
            // 历史已处理完，进入建连阶段；带 key 守卫避免覆盖新会话的状态
            if (state.currentKey === key) commit('SET_CONNECTION', AppConnectionState.CONNECTING);
          }
        }

        if (state.currentKey !== key) return;

        for await (const events of sessionApi.streamEvents(
          sessionId,
          agentId,
          controller.signal,
          () => {
            if (state.currentKey !== key) return;
            commit('SET_CONNECTION', AppConnectionState.READY);
            // 订阅已建立，此时才能安全触发首条消息，否则回复事件会丢
            if (pending && pending.key === key) dispatch('send', pending.content);
          },
          // 已拉过历史：从历史快照的重放检查点之后开始订阅，避免流把已落库事件
          // 重放一遍（SDK appendEvent 重复建块 + DELTA 重复追加，产生空白块/内容翻倍）。
          // 刚创建的会话没拉历史，eventCursor 为 null，保持从 run 开头重放。
          { after: eventCursor },
        )) {
          if (state.currentKey !== key) break;
          // 同一网络分片内的事件同步处理完，只触发一次渲染
          dispatch('processEvents', { events, callbacks });
        }
      } catch (e) {
        if (state.currentKey !== key) return;
        // 建连失败：回落到 idle，避免卡在 connecting 导致加载态不消失
        commit('SET_CONNECTION', AppConnectionState.IDLE);
        if (e?.name !== 'AbortError') {
          commit('SET_ERROR', e);
        }
      } finally {
        if (state.abortController === controller) {
          commit('SET_ABORT_CONTROLLER', null);
        }
      }
    },

    /**
     * 关闭当前会话，中止 SSE。
     */
    closeConversation({ commit }) {
      commit('RESET');
    },

    /**
     * 标记「正在创建会话」，覆盖创建 HTTP 往返期间的状态：
     * 此时路由还没切到新会话，openConversation 尚未被触发。
     */
    startCreating({ commit }) {
      commit('SET_CONNECTION', AppConnectionState.CREATING);
    },

    /**
     * 结束创建会话。仅在仍处于 CREATING 时回落，避免覆盖已由
     * openConversation 接管的状态。
     */
    endCreating({ state, commit }) {
      if (state.connection === AppConnectionState.CREATING) {
        commit('SET_CONNECTION', AppConnectionState.IDLE);
      }
    },

    /**
     * 暂存新建会话的首条消息，待该会话 SSE 就绪后由 openConversation 补发。
     * 视图侧只负责「建会话 → 暂存 → 跳转」，不需要再自己等待时序。
     *
     * @param {object} ctx
     * @param {{ agentId: string, sessionId: string, content: object[] }} payload
     */
    stageInput({ commit }, { agentId, sessionId, content }) {
      commit('SET_PENDING_INPUT', { key: `${agentId}:${sessionId}`, content });
    },

    /**
     * 丢弃暂存的首条消息。会话已创建但没能打开（跳转失败/被打断）时调用，
     * 否则该消息会悬空到下一次 openConversation 被 RESET 静默清掉。
     *
     * @param {object} ctx
     * @returns {boolean} 是否确实丢弃了暂存消息。
     */
    discardPendingInput({ state, commit }) {
      if (!state.pendingInput) return false;
      commit('SET_PENDING_INPUT', null);
      return true;
    },

    /**
     * 处理一批 AgentEvent：在同一个同步循环里按序处理完。
     * Vue 的调度器按微任务合并刷新，因此一批事件只渲染一次；逐条 await/yield 则每条各刷一次。
     * @param {object} ctx
     * @param {{ events: import('@agentscope-ai/agentscope/event').AgentEvent[], callbacks?: ChatEventCallbacks }} payload
     */
    processEvents({ dispatch }, { events, callbacks = {} }) {
      for (const event of events) dispatch('processEvent', { event, callbacks });
    },

    /**
     * 处理单个 AgentEvent
     * @param {object} ctx
     * @param {{ event: import('@agentscope-ai/agentscope/event').AgentEvent, callbacks?: ChatEventCallbacks }} payload
     */
    processEvent({ commit, state }, { event, callbacks = {} }) {
      if (event.type === EventType.CUSTOM) {
        const custom = event;
        if (custom.name === BackendCustomEventName.TEAM_UPDATED) {
          callbacks.onTeamUpdated?.();
        } else if (custom.name === BackendCustomEventName.STATE_UPDATED && custom.value) {
          callbacks.onStateUpdated?.(custom.value);
        } else if (custom.name === BackendCustomEventName.SESSION_UPDATED) {
          callbacks.onSessionUpdated?.();
        } else if (custom.name === BackendCustomEventName.SUBAGENT_REQUIRE_USER_CONFIRM) {
          const e = custom.value;
          commit('SET_SUBAGENT_HITL', [...state.subagentHitl.filter((x) => hitlKey(x) !== hitlKey(e)), e]);
        } else if (custom.name === BackendCustomEventName.SUBAGENT_USER_CONFIRM_RESULT) {
          const v = custom.value;
          commit(
            'SET_SUBAGENT_HITL',
            state.subagentHitl.filter((x) => hitlKey(x) !== hitlKey(v)),
          );
        } else if (custom.name === BackendCustomEventName.TEAM_EVENT) {
          const inner = custom.value?.event;
          if (inner && typeof inner === 'object') applyTeamEvent(state, inner);
        }
        return;
      }

      // TOOL_RESULT_END 是否为重放的历史事件，在事件应用前判定（见 hasFinishedToolResult）。
      let toolResultReplayed = false;
      if (event.type === EventType.REPLY_START) {
        // 在追加占位消息前通知，回调可据此判断本轮输入是否已在本地。
        callbacks.onReplyStart?.(event);
        const existing = state.messages.find((m) => m.id === event.reply_id);
        if (existing) {
          commit('SET_CURRENT_REPLY_ID', event.reply_id);
        } else {
          // 新一轮回复开始，停止上一轮的实时音频播放
          callbacks.onAudioStopAll?.();
          // 起点用事件自带的服务端时间：进入页面时 SSE 会重放本轮已产生的
          // REPLY_START，缺省会让占位消息以「进入页面时刻」为起点，耗时统计失真。
          const msg = AssistantMsg({
            id: event.reply_id,
            name: event.name,
            content: [],
            created_at: event.created_at,
          });
          commit('SET_MESSAGES', [...state.messages, msg]);
          commit('SET_CURRENT_REPLY_ID', event.reply_id);
        }
        commit('ADD_ACTIVE_REPLY', event.reply_id);
        commit('CLEAR_INTERRUPT_TIMER');
        commit('SET_PHASE', AppReplyPhase.STREAMING);
      } else {
        // 按事件自身的 reply_id 落到对应消息：团队/流水线场景下 leader 与
        // 成员会并行产出不同 reply_id 的事件，不能只认 currentReplyId。
        const replyId = event.reply_id || state.currentReplyId;
        if (replyId) {
          const reply = state.messages.find((m) => m.id === replyId);
          if (reply) {
            toolResultReplayed =
              event.type === EventType.TOOL_RESULT_END && hasFinishedToolResult(reply, event.tool_call_id);
            // 原地更新：块与消息的响应式通知由 appendEventReactive 精确发出。
            // 不再重建消息对象与内容数组——那样每条事件都会让整条消息的组件子树重渲染。
            appendEventReactive(reply, event);
          }
        }
        if (event.type === EventType.REPLY_END) {
          commit('REMOVE_ACTIVE_REPLY', event.reply_id);
          if (state.activeReplyIds.length === 0) {
            commit('CLEAR_INTERRUPT_TIMER');
            commit('SET_PHASE', AppReplyPhase.IDLE);
            commit('SET_CURRENT_REPLY_ID', null);
          } else {
            // 仍有代理在回复（如成员结束后 leader 继续），切回最近的一个
            commit('SET_CURRENT_REPLY_ID', state.activeReplyIds[state.activeReplyIds.length - 1]);
          }
        }
      }

      // 音频 DataBlock 路由到音频管理器（L2 provide/inject）。
      // appendEvent 仍会把字节累积到 Msg.source.data，MessageBubble
      // 读取管理器的播放状态以显示进度和自动播放。
      if (event.type === EventType.DATA_BLOCK_START) {
        if (event.media_type?.startsWith('audio/')) {
          callbacks.onAudioStart?.(event.block_id, event.media_type);
        }
      } else if (event.type === EventType.DATA_BLOCK_DELTA) {
        if (event.media_type?.startsWith('audio/')) {
          callbacks.onAudioAppend?.(event.block_id, event.data);
        }
      } else if (event.type === EventType.DATA_BLOCK_END) {
        callbacks.onAudioEnd?.(event.block_id);
      }

      // 工具结果结束事件：按工具名分发给 `callbacks.tools` 里对应的处理器，未命中时回落到 `'*'`。
      // 放在消息状态更新之后，回调里可直接读取到对应的 tool_result 块。
      // 同一 tool_call_id 只分发一次：进入会话时 SSE 会从头重放该回复已产生的
      // 结束事件，不去重会让 handler（toast、刷新文件树等副作用）反复触发。
      // `tool.replayed` 标记该事件是否为重放的历史事件，副作用类监听可据此忽略。
      if (event.type === EventType.TOOL_RESULT_END) {
        const firedKey = `${event.reply_id}:${event.tool_call_id}`;
        if (!state.firedToolResults.has(firedKey)) {
          state.firedToolResults.add(firedKey);
          const tool = findToolBlocks(state.messages, event.reply_id, event.tool_call_id);
          const handlers = callbacks.tools;
          const onEnd = handlers && ((tool.name && handlers[tool.name]) || handlers['*']);
          onEnd?.({ ...tool, replayed: toolResultReplayed });
        }
      }
    },

    /**
     * 把会话最新一页里本地还没有的消息补进当前列表。
     *
     * 用于「本轮输入由服务端写入」的场景：这类消息不会出现在 SSE 事件流里，
     * 只存在于历史接口。适合在新回复开始时调用，此时输入一定已落库。
     * 以下情况直接跳过：回复已在本地（SSE 重放）、本轮输入已在本地。
     *
     * @param {{ replyId?: string, limit?: number }} [payload]
     *   replyId：刚开始的回复 ID，用于判断重放，并决定补到的消息插在哪里；
     *   limit：拉取条数，默认 `TAIL_SYNC_LIMIT`。接口自身默认 50 条/页，
     *   不会返回全量，但按需传更小的值可以减少传输。
     */
    async reloadMessages({ commit, state }, { replyId, limit = TAIL_SYNC_LIMIT } = {}) {
      const key = state.currentKey;
      const [agentId, sessionId] = (key || '').split(':');
      if (!agentId || !sessionId) return;

      if (state.messages.some((m) => m.id === replyId)) return;
      const last = state.messages[state.messages.length - 1];
      if (last?.role === SdkMessageRole.USER) return;

      try {
        const { sessionApi } = await import('@/api');
        const { messages: tail } = await sessionApi.messages(sessionId, agentId, { limit });
        if (state.currentKey !== key) return;

        const known = new Set(state.messages.map((m) => m.id));
        const fresh = (tail || []).filter((m) => !known.has(m.id));
        if (fresh.length === 0) return;

        // 这些消息先于这条回复写入服务端，所以插在它前面。
        const index = state.messages.findIndex((m) => m.id === replyId);
        const at = index < 0 ? state.messages.length : index;
        commit('SET_MESSAGES', [...state.messages.slice(0, at), ...fresh, ...state.messages.slice(at)]);
      } catch {
        // 拉取失败保留当前消息，下一次回复开始时还会再试。
      }
    },

    /**
     * 发送用户消息。
     * @param {object} ctx
     * @param {import('@agentscope-ai/agentscope/message').ContentBlock[]} contentBlocks
     */
    async send({ commit, state }, contentBlocks) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      // name 是展示名（Msg.name）；role 由 SDK 的 UserMsg 内部置为 'user'
      const userMsg = UserMsg({ name: 'user', content: contentBlocks });
      commit('SET_MESSAGES', [...state.messages, userMsg]);

      // 消息已上屏，但 POST 尚未返回：进入 sending（输入框锁定，还不能中断回复）。
      // 返回后再进入 streaming，等待 REPLY_START；REPLY_END 到达后回到 idle。
      commit('SET_PHASE', AppReplyPhase.SENDING);
      commit('SET_ERROR', null);

      try {
        const { chatApi } = await import('@/api');
        await chatApi.trigger({
          agent_id: agentId,
          session_id: sessionId,
          input: userMsg,
        });
        // 服务端已受理：仅当末尾仍是这条消息、且相位未被事件/中断/切换会话推进时，
        // 才进入 streaming。末尾已不是它，说明本轮已有回复占位或会话已切换。
        const last = state.messages[state.messages.length - 1];
        if (last?.id === userMsg.id && state.phase === AppReplyPhase.SENDING) {
          commit('SET_PHASE', AppReplyPhase.STREAMING);
        }
      } catch (e) {
        // 触发失败：消息实际未送达。回退状态，失败只标记在该条消息上（由消息状态行展示），
        // 不写入全局 error，避免输入框底部重复提示。
        commit('SET_PHASE', AppReplyPhase.IDLE);
        commit(
          'SET_MESSAGES',
          replaceMessage(state.messages, userMsg.id, (msg) => ({
            ...msg,
            error: e,
          })),
        );
      }
    },

    /**
     * 确认/拒绝工具调用（HITL）。
     * @param {object} ctx
     * @param {{ toolCall: object, confirm: boolean, rules?: object[] }} payload
     */
    async confirm({ commit, state }, { toolCall, confirm, rules }) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      const replyId = state.currentReplyId || state.messages[state.messages.length - 1]?.id;
      if (!replyId) return;

      commit('SET_CURRENT_REPLY_ID', replyId);

      const event = {
        type: EventType.USER_CONFIRM_RESULT,
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        reply_id: replyId,
        confirm_results: [{ confirmed: confirm, tool_call: toolCall, rules: rules ?? null }],
      };

      commit('SET_ERROR', null);

      try {
        const { chatApi } = await import('@/api');
        await chatApi.trigger({
          agent_id: agentId,
          session_id: sessionId,
          input: event,
        });
      } catch (e) {
        commit('SET_ERROR', e);
        throw e;
      }
    },

    /**
     * 回答 AskUser 工具调用（外部执行 HITL）。
     * 构造 ExternalExecutionResultEvent 并通过 chatApi 回传，会话随即恢复。
     * @param {object} ctx
     * @param {{ toolCall: object, replyId: string, answers: object[] }} payload
     */
    async askUserSubmit({ commit, state }, { toolCall, replyId, answers }) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      const targetReplyId = replyId || state.currentReplyId || state.messages[state.messages.length - 1]?.id;
      if (!targetReplyId) return;

      // 恢复 currentReplyId，让续写事件（无 REPLY_START）有目标可落到
      commit('SET_CURRENT_REPLY_ID', targetReplyId);

      // 面向模型的可读输出
      const output = answers
        .map((a) => {
          const picked = a.other ? [...a.selected, a.other] : a.selected;
          return `Q: ${a.question}\nA: ${picked.join(', ')}`;
        })
        .join('\n\n');

      const now = new Date().toISOString();
      const event = {
        type: EventType.EXTERNAL_EXECUTION_RESULT,
        id: crypto.randomUUID(),
        created_at: now,
        reply_id: targetReplyId,
        execution_results: [
          {
            type: SdkBlockType.TOOL_RESULT,
            id: toolCall.id,
            name: toolCall.name,
            output,
            state: SdkToolResultState.SUCCESS,
            metadata: { answers },
            created_at: now,
            finished_at: now,
          },
        ],
      };

      commit('SET_ERROR', null);

      try {
        const { chatApi } = await import('@/api');
        await chatApi.trigger({
          agent_id: agentId,
          session_id: sessionId,
          input: event,
        });
      } catch (e) {
        commit('SET_ERROR', e);
        throw e;
      }
    },

    /**
     * 确认/拒绝子代理 HITL。
     * @param {object} ctx
     * @param {{ entry: object, toolCall: object, confirm: boolean, rules?: object[] }} payload
     */
    async subagentConfirm({ commit, state }, { entry, toolCall, confirm, rules }) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      const event = {
        type: EventType.USER_CONFIRM_RESULT,
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        reply_id: entry.reply_id,
        confirm_results: [{ confirmed: confirm, tool_call: toolCall, rules: rules ?? null }],
      };

      commit('SET_ERROR', null);

      try {
        const { chatApi } = await import('@/api');
        await chatApi.trigger({
          agent_id: agentId,
          session_id: sessionId,
          input: event,
        });
      } catch (e) {
        commit('SET_ERROR', e);
        throw e;
      }

      commit(
        'SET_SUBAGENT_HITL',
        state.subagentHitl.flatMap((x) => {
          if (hitlKey(x) !== hitlKey(entry)) return [x];
          const remaining = (x.event.tool_calls || []).filter((tc) => tc.id !== toolCall.id);
          return remaining.length > 0 ? [{ ...x, event: { ...x.event, tool_calls: remaining } }] : [];
        }),
      );
    },

    /**
     * 回答子代理的 AskUser 工具调用（外部执行 HITL）。
     * 与 confirm 类似，事件发到 leader 前门，后端按 worker 的 reply_id 转发；
     * 区别是回传 ExternalExecutionResultEvent 而非 UserConfirmResultEvent。
     * @param {object} ctx
     * @param {{ entry: object, toolCall: object, answers: object[] }} payload
     */
    async subagentAskUserSubmit({ commit, state }, { entry, toolCall, answers }) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      // 面向模型的可读输出
      const output = answers
        .map((a) => {
          const picked = a.other ? [...a.selected, a.other] : a.selected;
          return `Q: ${a.question}\nA: ${picked.join(', ')}`;
        })
        .join('\n\n');

      const now = new Date().toISOString();
      const event = {
        type: EventType.EXTERNAL_EXECUTION_RESULT,
        id: crypto.randomUUID(),
        created_at: now,
        reply_id: entry.reply_id, // worker 的 reply_id；后端据此转发
        execution_results: [
          {
            type: SdkBlockType.TOOL_RESULT,
            id: toolCall.id,
            name: toolCall.name,
            output,
            state: SdkToolResultState.SUCCESS,
            metadata: { answers },
            created_at: now,
            finished_at: now,
          },
        ],
      };

      commit('SET_ERROR', null);

      try {
        const { chatApi } = await import('@/api');
        await chatApi.trigger({
          agent_id: agentId,
          session_id: sessionId,
          input: event,
        });
      } catch (e) {
        commit('SET_ERROR', e);
        throw e;
      }

      // 只移除刚回答的那个调用；entry 可能还挂着其它待办调用
      commit(
        'SET_SUBAGENT_HITL',
        state.subagentHitl.flatMap((x) => {
          if (hitlKey(x) !== hitlKey(entry)) return [x];
          const remaining = (x.event.tool_calls || []).filter((tc) => tc.id !== toolCall.id);
          return remaining.length > 0 ? [{ ...x, event: { ...x.event, tool_calls: remaining } }] : [];
        }),
      );
    },

    /**
     * 请求中断当前回复。
     */
    async interrupt({ commit, state }) {
      const [agentId, sessionId] = (state.currentKey || '').split(':');
      if (!agentId || !sessionId) return;

      commit('SET_ERROR', null);

      if (state.phase === AppReplyPhase.STREAMING) {
        commit('SET_PHASE', AppReplyPhase.INTERRUPTING);
      }
      commit('CLEAR_INTERRUPT_TIMER');
      const timer = setTimeout(() => {
        if (state.phase === AppReplyPhase.INTERRUPTING) {
          commit('SET_PHASE', AppReplyPhase.IDLE);
        }
      }, INTERRUPT_TIMEOUT_MS);
      commit('SET_INTERRUPT_TIMER', timer);

      try {
        const { sessionApi } = await import('@/api');
        await sessionApi.interrupt(sessionId, agentId);
      } catch (e) {
        commit('CLEAR_INTERRUPT_TIMER');
        if (state.phase === AppReplyPhase.INTERRUPTING) {
          commit('SET_PHASE', AppReplyPhase.IDLE);
        }
        commit('SET_ERROR', e);
      }
    },
  },

  getters: {
    /** 当前会话是否属于该 key（本应用自定义：key 由 URL Query 派生）。 */
    ownsConversation: (state) => (key) => state.currentKey === key,
    lastMessage: (state) => state.messages[state.messages.length - 1] || null,
    /** 会话尚未可用（创建/拉历史/建连中），供 UI 展示加载态；由本应用自定义的 connection 派生。 */
    preparing: (state) =>
      state.connection === AppConnectionState.CREATING ||
      state.connection === AppConnectionState.LOADING ||
      state.connection === AppConnectionState.CONNECTING,
  },
};
