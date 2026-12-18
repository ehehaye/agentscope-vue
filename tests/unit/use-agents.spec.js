/**
 * useAgents 单测：列表拉取、错误归一、reqId 竞态守卫与写操作后的刷新。
 */
import { useAgents } from '@/composables/useAgents';
import { agentApi } from '@/api';
import { mountComposable, flushPromises } from './helpers/composable';

jest.mock('@/api', () => ({
  agentApi: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  },
}));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useAgents', () => {
  beforeEach(() => {
    agentApi.list.mockResolvedValue({ agents: [{ id: 'a1' }] });
  });

  it('onMounted 自动拉取并复位 loading', async () => {
    const { wrapper, exposed } = mountComposable(useAgents);
    expect(exposed.loading.value).toBe(true);

    await flushPromises();

    expect(agentApi.list).toHaveBeenCalledTimes(1);
    expect(exposed.agents.value).toEqual([{ id: 'a1' }]);
    expect(exposed.loading.value).toBe(false);
    expect(exposed.error.value).toBeNull();
    wrapper.destroy();
  });

  it('拉取失败时记录 error 并返回空列表', async () => {
    const boom = new Error('boom');
    agentApi.list.mockRejectedValue(boom);
    const { wrapper, exposed } = mountComposable(useAgents);

    await flushPromises();

    expect(exposed.error.value).toBe(boom);
    expect(exposed.agents.value).toEqual([]);
    expect(exposed.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('旧请求晚返回时不覆盖新请求结果', async () => {
    const first = deferred();
    const second = deferred();
    agentApi.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { wrapper, exposed } = mountComposable(useAgents);
    await Promise.resolve();
    exposed.refetch();

    second.resolve({ agents: [{ id: 'new' }] });
    await flushPromises();
    expect(exposed.agents.value).toEqual([{ id: 'new' }]);

    first.resolve({ agents: [{ id: 'old' }] });
    await flushPromises();
    expect(exposed.agents.value).toEqual([{ id: 'new' }]);
    expect(exposed.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('create/update/remove 后自动刷新列表', async () => {
    const { wrapper, exposed } = mountComposable(useAgents);
    await flushPromises();
    agentApi.list.mockClear();

    agentApi.create.mockResolvedValue({ id: 'a2' });
    await expect(exposed.create({ name: '新助手' }, { silent: true })).resolves.toEqual({ id: 'a2' });
    expect(agentApi.create).toHaveBeenCalledWith({ name: '新助手' }, { silent: true });
    expect(agentApi.list).toHaveBeenCalledTimes(1);

    agentApi.update.mockResolvedValue({ id: 'a1' });
    await exposed.update('a1', { name: '改名' });
    expect(agentApi.update).toHaveBeenCalledWith('a1', { name: '改名' }, undefined);
    expect(agentApi.list).toHaveBeenCalledTimes(2);

    agentApi.remove.mockResolvedValue(undefined);
    await exposed.remove('a1');
    expect(agentApi.remove).toHaveBeenCalledWith('a1');
    expect(agentApi.list).toHaveBeenCalledTimes(3);
    wrapper.destroy();
  });
});
