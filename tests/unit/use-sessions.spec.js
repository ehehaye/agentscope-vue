/**
 * useSessions 单测：会话列表拉取与写操作编排。
 *
 * 覆盖点：
 * - agentId 变化触发拉取、空 agentId 不发请求
 * - SOP 来源会话过滤、error/loading 状态复位
 * - silent 刷新不切换 loading、旧请求晚返回不覆盖新结果（reqId 竞态守卫）
 * - create/createWithInput/update/remove 与 chat 模块状态、列表刷新的协作
 */
import Vue from 'vue';
import CompositionApi, { ref } from '@vue/composition-api';
import { mount } from '@vue/test-utils';
import { useSessions } from '@/composables/useSessions';
import { sessionApi } from '@/api';
import store from '@/store';

Vue.use(CompositionApi);

jest.mock('@/api', () => ({
  sessionApi: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('@/store', () => ({
  __esModule: true,
  default: { dispatch: jest.fn(() => Promise.resolve()) },
}));

async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await Vue.nextTick();
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// watch 需要组件实例，因此挂在宿主组件里执行 setup；返回原始 composable 结果以便断言 ref
function mountSessions(initialAgentId = null) {
  const agentId = ref(initialAgentId);
  let api;
  const Host = {
    setup() {
      api = useSessions(agentId);
      return {};
    },
    render(h) {
      return h('div');
    },
  };
  const wrapper = mount(Host);
  return { wrapper, agentId, api };
}

const ids = (sessions) => sessions.map((item) => item.session.id);

describe('useSessions 列表拉取', () => {
  beforeEach(() => {
    sessionApi.list.mockResolvedValue({ sessions: [] });
  });

  it('无 agentId 时不发请求，列表为空', async () => {
    const { wrapper, api } = mountSessions(null);
    await flushPromises();

    expect(sessionApi.list).not.toHaveBeenCalled();
    expect(api.sessions.value).toEqual([]);
    expect(api.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('按 agentId 拉取并过滤 SOP 来源的会话', async () => {
    sessionApi.list.mockResolvedValue({
      sessions: [
        { session: { id: 's1', origin: { type: 'user' } } },
        { session: { id: 's2', origin: { type: 'sop' } } },
        { session: { id: 's3' } },
      ],
    });
    const { wrapper, api } = mountSessions('a1');

    expect(api.loading.value).toBe(true);
    await flushPromises();

    expect(sessionApi.list).toHaveBeenCalledWith('a1');
    expect(ids(api.sessions.value)).toEqual(['s1', 's3']);
    expect(api.loading.value).toBe(false);
    expect(api.error.value).toBeNull();
    wrapper.destroy();
  });

  it('兼容接口直接返回数组的响应形态', async () => {
    sessionApi.list.mockResolvedValue([{ session: { id: 'raw' } }]);
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();

    expect(ids(api.sessions.value)).toEqual(['raw']);
    wrapper.destroy();
  });

  it('拉取失败记录 error，列表回空且 loading 复位', async () => {
    const boom = new Error('boom');
    sessionApi.list.mockRejectedValue(boom);
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();

    expect(api.error.value).toBe(boom);
    expect(api.sessions.value).toEqual([]);
    expect(api.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('agentId 变化时重新拉取', async () => {
    const { wrapper, agentId } = mountSessions('a1');
    await flushPromises();
    expect(sessionApi.list).toHaveBeenCalledTimes(1);

    agentId.value = 'a2';
    await flushPromises();

    expect(sessionApi.list).toHaveBeenCalledTimes(2);
    expect(sessionApi.list).toHaveBeenLastCalledWith('a2');
    wrapper.destroy();
  });

  it('silent 刷新不切换 loading', async () => {
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();

    const pending = deferred();
    sessionApi.list.mockReturnValueOnce(pending.promise);
    const refreshing = api.refetch({ silent: true });
    expect(api.loading.value).toBe(false);

    pending.resolve({ sessions: [] });
    await refreshing;
    expect(api.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('旧请求晚返回时不覆盖新请求的结果', async () => {
    const first = deferred();
    const second = deferred();
    sessionApi.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { wrapper, api, agentId } = mountSessions('a1');
    await Vue.nextTick();
    expect(sessionApi.list).toHaveBeenCalledTimes(1);

    agentId.value = 'a2';
    await Vue.nextTick();
    expect(sessionApi.list).toHaveBeenCalledTimes(2);
    expect(sessionApi.list).toHaveBeenLastCalledWith('a2');

    second.resolve({ sessions: [{ session: { id: 'new' } }] });
    await flushPromises();
    expect(ids(api.sessions.value)).toEqual(['new']);

    first.resolve({ sessions: [{ session: { id: 'old' } }] });
    await flushPromises();
    expect(ids(api.sessions.value)).toEqual(['new']);
    expect(api.loading.value).toBe(false);
    wrapper.destroy();
  });
});

describe('useSessions 写操作', () => {
  beforeEach(() => {
    sessionApi.list.mockResolvedValue({ sessions: [] });
  });

  it('create 期间驱动 chat 的 creating 状态，并刷新列表', async () => {
    sessionApi.create.mockResolvedValue({ session_id: 's-new' });
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();
    store.dispatch.mockClear();
    sessionApi.list.mockClear();

    const res = await api.create({ name: '新会话' });

    expect(store.dispatch).toHaveBeenNthCalledWith(1, 'chat/startCreating');
    expect(store.dispatch).toHaveBeenNthCalledWith(2, 'chat/endCreating');
    expect(sessionApi.create).toHaveBeenCalledWith({ name: '新会话' });
    expect(sessionApi.list).toHaveBeenCalledWith('a1');
    expect(res).toEqual({ session_id: 's-new' });
    wrapper.destroy();
  });

  it('create 失败时仍结束 creating 状态并向上抛错', async () => {
    const boom = new Error('create failed');
    sessionApi.create.mockRejectedValue(boom);
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();
    store.dispatch.mockClear();
    sessionApi.list.mockClear();

    await expect(api.create({})).rejects.toBe(boom);

    expect(store.dispatch).toHaveBeenCalledTimes(2);
    expect(store.dispatch).toHaveBeenLastCalledWith('chat/endCreating');
    // 创建失败不触发刷新，列表请求保持为 0
    expect(sessionApi.list).not.toHaveBeenCalled();
    wrapper.destroy();
  });

  it('createWithInput 创建后把首条消息暂存到 chat 模块', async () => {
    sessionApi.create.mockResolvedValue({ session_id: 's-new' });
    const content = [{ type: 'text', text: '你好' }];
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();
    store.dispatch.mockClear();

    const sessionId = await api.createWithInput({ name: '新会话' }, content);

    expect(sessionId).toBe('s-new');
    expect(store.dispatch).toHaveBeenCalledWith('chat/stageInput', {
      agentId: 'a1',
      sessionId: 's-new',
      content,
    });
    wrapper.destroy();
  });

  it('update 透传参数并刷新列表', async () => {
    sessionApi.update.mockResolvedValue({ ok: true });
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();
    sessionApi.list.mockClear();

    await api.update('s1', 'a1', { name: '改名' }, { silent: true });

    expect(sessionApi.update).toHaveBeenCalledWith('s1', 'a1', { name: '改名' }, { silent: true });
    expect(sessionApi.list).toHaveBeenCalledWith('a1');
    wrapper.destroy();
  });

  it('remove 后刷新列表', async () => {
    sessionApi.remove.mockResolvedValue(undefined);
    const { wrapper, api } = mountSessions('a1');
    await flushPromises();
    sessionApi.list.mockClear();

    await api.remove('s1', 'a1');

    expect(sessionApi.remove).toHaveBeenCalledWith('s1', 'a1');
    expect(sessionApi.list).toHaveBeenCalledWith('a1');
    wrapper.destroy();
  });
});
