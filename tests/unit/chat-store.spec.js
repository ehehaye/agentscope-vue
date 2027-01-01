import chat from '@/store/modules/chat';
import { sessionApi, chatApi } from '@/api';
import { EventType } from '@agentscope-ai/agentscope/event';
import { AppReplyPhase } from '@/constants/app-state';

jest.mock('@/api', () => ({
  sessionApi: { messages: jest.fn() },
  chatApi: { trigger: jest.fn() },
}));

const user = (id) => ({ id, role: 'user', name: 'sop', content: [] });
const assistant = (id) => ({ id, role: 'assistant', name: 'a', content: [] });

function makeContext(overrides = {}) {
  const state = { ...chat.state(), ...overrides };
  const commit = (type, payload) => chat.mutations[type](state, payload);
  return { state, commit };
}

const ids = (state) => state.messages.map((m) => m.id);

describe('chat/processEvent 并发回复（团队 / TeamPipeline）', () => {
  const evt = (type, replyId, extra = {}) => ({
    id: `${type}-${Math.random()}`,
    created_at: new Date().toISOString(),
    type,
    reply_id: replyId,
    ...extra,
  });

  it('不同 reply_id 的事件落到各自消息，全部结束前保持 streaming', () => {
    const { state, commit } = makeContext();
    const process = (event) => chat.actions.processEvent({ state, commit }, { event });

    process(evt(EventType.REPLY_START, 'leader', { name: 'TeamPipeline' }));
    process(evt(EventType.REPLY_START, 'member', { name: 'Researcher' }));
    expect(ids(state)).toEqual(['leader', 'member']);

    process(evt(EventType.TEXT_BLOCK_START, 'leader', { block_id: 'l1' }));
    process(evt(EventType.TEXT_BLOCK_START, 'member', { block_id: 'm1' }));
    process(evt(EventType.TEXT_BLOCK_DELTA, 'leader', { block_id: 'l1', delta: 'leader says' }));
    process(evt(EventType.TEXT_BLOCK_DELTA, 'member', { block_id: 'm1', delta: 'member says' }));

    const byId = (id) => state.messages.find((m) => m.id === id);
    expect(byId('leader').content[0].text).toBe('leader says');
    expect(byId('member').content[0].text).toBe('member says');

    // 成员先结束：仍有 leader 在回复
    process(evt(EventType.REPLY_END, 'member'));
    expect(state.phase).toBe(AppReplyPhase.STREAMING);
    expect(state.currentReplyId).toBe('leader');

    // leader 结束后才回到 idle
    process(evt(EventType.REPLY_END, 'leader'));
    expect(state.phase).toBe(AppReplyPhase.IDLE);
    expect(state.currentReplyId).toBe(null);
    expect(state.activeReplyIds).toEqual([]);
  });

  it('未开始过的 reply_id 事件不会误写到当前回复上', () => {
    const { state, commit } = makeContext();
    const process = (event) => chat.actions.processEvent({ state, commit }, { event });

    process(evt(EventType.REPLY_START, 'leader', { name: 'TeamPipeline' }));
    process(evt(EventType.TEXT_BLOCK_START, 'leader', { block_id: 'l1' }));
    process(evt(EventType.TEXT_BLOCK_DELTA, 'ghost', { block_id: 'g1', delta: 'x' }));

    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].content).toHaveLength(1);
  });

  it('占位消息的 created_at 取事件的回复起点（进入页面时 SSE 会重放 REPLY_START）', () => {
    const { state, commit } = makeContext();
    const process = (event) => chat.actions.processEvent({ state, commit }, { event });

    process(evt(EventType.REPLY_START, 'r1', { name: 'a', created_at: '2026-01-01T00:00:00Z' }));
    expect(state.messages[0].created_at).toBe('2026-01-01T00:00:00Z');
  });
});

describe('appendEventReactive 终态块冻结', () => {
  const evt = (type, replyId, extra = {}) => ({
    id: `${type}-${Math.random()}`,
    created_at: new Date().toISOString(),
    type,
    reply_id: replyId,
    ...extra,
  });
  const setup = () => {
    const { state, commit } = makeContext();
    const process = (event) => chat.actions.processEvent({ state, commit }, { event });
    process(evt(EventType.REPLY_START, 'r1', { name: 'a' }));
    return { state, process };
  };

  it('文本 / 思考块结束后冻结，未结束的块保持可变', () => {
    const { state, process } = setup();
    process(evt(EventType.TEXT_BLOCK_START, 'r1', { block_id: 't1' }));
    process(evt(EventType.THINKING_BLOCK_START, 'r1', { block_id: 'k1' }));
    const [text, thinking] = state.messages[0].content;
    expect(Object.isFrozen(text)).toBe(false);
    expect(Object.isFrozen(thinking)).toBe(false);

    process(evt(EventType.TEXT_BLOCK_END, 'r1', { block_id: 't1' }));
    expect(Object.isFrozen(text)).toBe(true);
    expect(Object.isFrozen(thinking)).toBe(false);
  });

  it('tool_call 块不冻结（HITL 会改 state）', () => {
    const { state, process } = setup();
    const id = 'c1';
    process(evt(EventType.TOOL_CALL_START, 'r1', { tool_call_id: id, tool_call_name: 'Bash' }));
    process(evt(EventType.TOOL_CALL_END, 'r1', { tool_call_id: id }));
    process(evt(EventType.TOOL_RESULT_START, 'r1', { tool_call_id: id, tool_call_name: 'Bash' }));
    process(evt(EventType.TOOL_RESULT_END, 'r1', { tool_call_id: id, state: 'success' }));

    const call = state.messages[0].content.find((b) => b.type === 'tool_call');
    const result = state.messages[0].content.find((b) => b.type === 'tool_result');
    expect(call.state).toBe('finished');
    expect(Object.isFrozen(call)).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
  });
});

describe('TOOL_RESULT_END 回调透出结果状态', () => {
  const evt = (type, replyId, extra = {}) => ({
    id: `${type}-${Math.random()}`,
    created_at: new Date().toISOString(),
    type,
    reply_id: replyId,
    ...extra,
  });

  it('成功与失败都能从 tool.state 区分', () => {
    const { state, commit } = makeContext();
    const received = [];
    const callbacks = { tools: { Bash: (tool) => received.push(tool) } };
    const process = (event) => chat.actions.processEvent({ state, commit }, { event, callbacks });

    process(evt(EventType.REPLY_START, 'r1', { name: 'a' }));
    for (const [id, resultState] of [
      ['c1', 'success'],
      ['c2', 'error'],
    ]) {
      process(evt(EventType.TOOL_CALL_START, 'r1', { tool_call_id: id, tool_call_name: 'Bash' }));
      process(evt(EventType.TOOL_CALL_END, 'r1', { tool_call_id: id }));
      process(evt(EventType.TOOL_RESULT_START, 'r1', { tool_call_id: id, tool_call_name: 'Bash' }));
      process(evt(EventType.TOOL_RESULT_END, 'r1', { tool_call_id: id, state: resultState }));
    }

    expect(received.map((t) => [t.name, t.state])).toEqual([
      ['Bash', 'success'],
      ['Bash', 'error'],
    ]);
  });
});

describe('chat/send 发送相位', () => {
  // send 在调用 chatApi 前会先 await 动态 import('@/api')，让出一个 macrotask 再放行。
  const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const replyStart = (replyId) => ({
    id: `rs-${replyId}`,
    created_at: new Date().toISOString(),
    type: EventType.REPLY_START,
    reply_id: replyId,
    name: 'a',
  });

  beforeEach(() => {
    chatApi.trigger.mockReset();
  });

  it('POST 在途时进入 sending，返回后转为 streaming', async () => {
    const { state, commit } = makeContext({ currentKey: 'agent-1:session-1' });
    let resolveTrigger;
    chatApi.trigger.mockImplementation(() => new Promise((resolve) => (resolveTrigger = resolve)));

    const sent = chat.actions.send({ state, commit }, [{ type: 'text', text: 'hello' }]);
    expect(state.phase).toBe(AppReplyPhase.SENDING);

    await nextTick();
    resolveTrigger({});
    await sent;
    expect(state.phase).toBe(AppReplyPhase.STREAMING);
  });

  it('REPLY_START 先于 POST 返回时保持 streaming，不被回写', async () => {
    const { state, commit } = makeContext({ currentKey: 'agent-1:session-1' });
    let resolveTrigger;
    chatApi.trigger.mockImplementation(() => new Promise((resolve) => (resolveTrigger = resolve)));

    const sent = chat.actions.send({ state, commit }, [{ type: 'text', text: 'hello' }]);
    expect(state.phase).toBe(AppReplyPhase.SENDING);

    chat.actions.processEvent({ state, commit }, { event: replyStart('r1') });
    expect(state.phase).toBe(AppReplyPhase.STREAMING);

    await nextTick();
    resolveTrigger({});
    await sent;
    expect(state.phase).toBe(AppReplyPhase.STREAMING);
  });

  it('POST 失败时清除标记并回退相位，失败只挂在消息上而不写入全局 error', async () => {
    const { state, commit } = makeContext({ currentKey: 'agent-1:session-1' });
    chatApi.trigger.mockRejectedValue(new Error('network'));

    await chat.actions.send({ state, commit }, [{ type: 'text', text: 'hello' }]);

    expect(state.phase).toBe(AppReplyPhase.IDLE);
    expect(state.messages[0].error).toBeInstanceOf(Error);
    expect(state.error).toBeNull();
  });
});

describe('chat/reloadMessages', () => {
  beforeEach(() => {
    sessionApi.messages.mockReset();
  });

  it('只拉尾部一页，补到的消息插在新回复之前', async () => {
    const streaming = assistant('reply-2');
    const { state, commit } = makeContext({
      currentKey: 'agent-1:session-1',
      messages: [user('user-1'), assistant('reply-1')],
    });
    sessionApi.messages.mockImplementation(async () => {
      // 请求期间新回复已开始并占位。
      state.currentReplyId = 'reply-2';
      state.messages = [...state.messages, streaming];
      return { messages: [user('user-1'), assistant('reply-1'), user('user-2')] };
    });

    await chat.actions.reloadMessages({ state, commit }, { replyId: 'reply-2' });

    expect(sessionApi.messages).toHaveBeenCalledWith('session-1', 'agent-1', { limit: 10 });
    expect(ids(state)).toEqual(['user-1', 'reply-1', 'user-2', 'reply-2']);
    expect(state.messages[3]).toBe(streaming);
  });

  it('limit 可覆盖默认的尾部条数', async () => {
    const local = [user('user-1'), assistant('reply-1')];
    const { state, commit } = makeContext({ currentKey: 'agent-1:session-1', messages: local });
    sessionApi.messages.mockResolvedValue({ messages: local });

    await chat.actions.reloadMessages({ state, commit }, { limit: 3 });

    expect(sessionApi.messages).toHaveBeenCalledWith('session-1', 'agent-1', { limit: 3 });
  });

  it('回复已在本地时视为重放，跳过请求', async () => {
    const { state, commit } = makeContext({
      currentKey: 'agent-1:session-1',
      messages: [user('user-1'), assistant('reply-1')],
    });

    await chat.actions.reloadMessages({ state, commit }, { replyId: 'reply-1' });

    expect(sessionApi.messages).not.toHaveBeenCalled();
  });

  it('本地最后一条已是用户消息时跳过请求', async () => {
    const { state, commit } = makeContext({
      currentKey: 'agent-1:session-1',
      messages: [user('user-1')],
    });

    await chat.actions.reloadMessages({ state, commit });

    expect(sessionApi.messages).not.toHaveBeenCalled();
  });

  it('尾部没有新消息时不改动列表', async () => {
    const local = [user('user-1'), assistant('reply-1')];
    const { state, commit } = makeContext({ currentKey: 'agent-1:session-1', messages: local });
    sessionApi.messages.mockResolvedValue({ messages: local });

    await chat.actions.reloadMessages({ state, commit });

    expect(state.messages).toBe(local);
  });

  it('回复在拉取期间结束时仍按 reply_id 插到它前面', async () => {
    const { state, commit } = makeContext({
      currentKey: 'agent-1:session-1',
      messages: [user('user-1'), assistant('reply-1')],
    });
    sessionApi.messages.mockImplementation(async () => {
      // 请求期间新回复开始并结束，currentReplyId 已被 REPLY_END 清空。
      state.messages = [...state.messages, assistant('reply-2')];
      return { messages: [user('user-1'), assistant('reply-1'), user('user-2')] };
    });

    await chat.actions.reloadMessages({ state, commit }, { replyId: 'reply-2' });

    expect(ids(state)).toEqual(['user-1', 'reply-1', 'user-2', 'reply-2']);
  });

  it('拉取期间会话已切换时丢弃结果', async () => {
    const { state, commit } = makeContext({
      currentKey: 'agent-1:session-1',
      messages: [user('user-1'), assistant('reply-1')],
    });
    sessionApi.messages.mockImplementation(async () => {
      state.currentKey = 'agent-1:session-2';
      return { messages: [user('other')] };
    });

    await chat.actions.reloadMessages({ state, commit });

    expect(ids(state)).toEqual(['user-1', 'reply-1']);
  });
});
