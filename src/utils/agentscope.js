import { set } from '@/composables/vue';
import { appendEvent } from '@agentscope-ai/agentscope/message';
import { SdkBlockType, SdkMessageRole, SdkToolCallState } from '@/constants/protocol';

/**
 * 各类块的终态判定。SDK 在块到达终态后不再写它（见 `appendEvent` 各分支），可以冻结。
 * `tool_call` 例外：`REQUIRE_USER_CONFIRM` / `USER_CONFIRM_RESULT` / `TOOL_RESULT_END`
 * 都会改它的 `state`，且 HITL 续跑会复用同一条消息，不能冻结。
 */
const TERMINAL_BY_TYPE = {
  text: (b) => !!b.finished_at,
  thinking: (b) => !!b.finished_at,
  data: (b) => !!b.finished_at,
  tool_result: (b) => !!b.finished_at,
  hint: () => true,
};

/**
 * tool_call 的等待用户态与已决策态。SDK 的 `REQUIRE_USER_CONFIRM` /
 * `REQUIRE_EXTERNAL_EXECUTION` 会无条件把状态写成等待态；SSE 从头重放时，
 * 已决策（allowed / finished）的调用会被退回，导致已确认过的 HITL 卡片短暂复活。
 */
const WAITING_TOOL_CALL_STATES = new Set([SdkToolCallState.ASKING, SdkToolCallState.SUBMITTED]);
const RESOLVED_TOOL_CALL_STATES = new Set([SdkToolCallState.ALLOWED, SdkToolCallState.FINISHED]);

/** 事件负载里可能出现的块 id；各事件类型字段不同，统一收集一份，避免逐类型枚举。 */
function collectBlockIds(event) {
  const ids = new Set();
  const add = (id) => {
    if (id) ids.add(id);
  };
  add(event.block_id);
  add(event.tool_call_id);
  for (const tc of event.tool_calls || []) add(tc?.id);
  for (const r of event.confirm_results || []) add(r?.tool_call?.id);
  for (const r of event.execution_results || []) add(r?.id);
  return ids;
}

/**
 * 补齐对象上「新增但非响应式」的 own key：没有 getter 说明该键是直接赋值加上的
 * （如 REPLY_END 的 finished_reason），Vue 2 不会观察到它。
 */
function ensureReactiveKeys(obj) {
  for (const key of Object.keys(obj)) {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || desc.get || !desc.configurable) continue;
    const value = obj[key];
    delete obj[key];
    set(obj, key, value);
  }
}

/**
 * 包装 SDK 的 appendEvent，并只对本次事件真正影响到的对象补响应式登记。
 *
 * 为什么只登记「新增的 key」：Vue 2 的 dependArray 让所有读取 content 数组的 computed
 * 依赖**每个块**的 ob.dep，对已有 key 做 delete + Vue.set 会让整条消息重渲染。SDK 的
 * 直接赋值能命中已有 setter（块随 push 被 observe），只有它新加的字段
 * （finished_at / state / metadata / suggested_rules 等）需要登记。
 *
 * 终态块登记完成后被冻结，之后不再参与任何登记；因冻结后写入会抛错，`tool_call`
 * 这类仍可能被写的块不冻结。
 */
export function appendEventReactive(msg, event) {
  const appendedFrom = msg.content.length;
  const ids = collectBlockIds(event);
  // 事件前先记下可能被改到的块：事件后只对这些块补登记。
  const tracked = [];
  if (ids.size > 0) {
    for (const block of msg.content) {
      if (block && ids.has(block.id)) tracked.push(block);
    }
  }

  // 重放守卫：记录事件前已进入终态的 tool_call，事件后若被 `REQUIRE_*` 事件
  // 退回等待态（asking / submitted）则还原，防止重放让已确认的 HITL 卡片复活。
  const resolvedCalls = new Map();
  for (const block of tracked) {
    if (block.type === SdkBlockType.TOOL_CALL && RESOLVED_TOOL_CALL_STATES.has(block.state)) {
      resolvedCalls.set(block, block.state);
    }
  }

  appendEvent(msg, event);

  for (const [block, resolved] of resolvedCalls) {
    if (WAITING_TOOL_CALL_STATES.has(block.state)) block.state = resolved;
  }

  // 新追加的块随 push 已被 observe；仍过一遍，未 observe 时补上。
  const touched = msg.content.slice(appendedFrom).concat(tracked);
  for (const block of touched) ensureReactiveKeys(block);

  for (const block of touched) {
    const isTerminal = block && TERMINAL_BY_TYPE[block.type];
    if (isTerminal && !Object.isFrozen(block) && isTerminal(block)) Object.freeze(block);
  }

  // 消息本身也是原地更新（不再整体替换），新加的字段同样要补登记。
  ensureReactiveKeys(msg);

  return msg;
}

/**
 * 按 tool_call_id 从消息块反查工具名与调用/结果块。
 * TOOL_RESULT_END 事件本身不带 `tool_call_name`，input / output 也只存在于消息块上。
 * @param {object[]} messages 当前会话的 `Msg[]`
 * @param {string} replyId 事件里的 `reply_id`，用于定位消息
 * @param {string} toolCallId 事件里的 `tool_call_id`
 * @returns {{ name: string|null, input: string|null, output: object[]|string|null,
 *   state: import('@agentscope-ai/agentscope/message').ToolResultState|null }}
 *   `state` 取自 tool_result 块，取值见 `SdkToolResultState`。
 */
export function findToolBlocks(messages, replyId, toolCallId) {
  const reply = messages.find((m) => m.id === replyId);
  if (!reply) return { name: null, input: null, output: null, state: null };
  const call = reply.content.find((b) => b.type === SdkBlockType.TOOL_CALL && b.id === toolCallId);
  const result = reply.content.find((b) => b.type === SdkBlockType.TOOL_RESULT && b.id === toolCallId);
  return {
    name: call?.name ?? result?.name ?? null,
    input: call?.input ?? null,
    output: result?.output ?? null,
    state: result?.state ?? null,
  };
}

/** 末尾消息是否停在待用户处理的工具调用上（取值均为 SDK 定义的块类型 / 工具状态）。 */
export function hasPendingToolCall(msg) {
  if (!msg || msg.role !== SdkMessageRole.ASSISTANT) return false;
  for (const block of msg.content) {
    if (block.type !== SdkBlockType.TOOL_CALL) continue;
    if (block.state === SdkToolCallState.ASKING || block.state === SdkToolCallState.SUBMITTED) return true;
  }
  return false;
}

export function hitlKey(e) {
  return `${e.worker_session_id}:${e.reply_id}`;
}

export function replaceMessage(messages, id, updater) {
  const idx = messages.findIndex((m) => m.id === id);
  if (idx === -1) return messages;
  const next = updater(messages[idx]);
  const copy = messages.slice();
  copy[idx] = next;
  return copy;
}
