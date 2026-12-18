/**
 * 列表型 CRUD composable 单测：凭证 / 频道 / SOP 的共享契约。
 *
 * 三者结构相近但响应形态、专有动作不同，分别覆盖：
 * - 自动拉取与列表归一化（对象包裹 / 裸数组）
 * - 失败归一为 error + 空列表
 * - 写操作（含 enable/disable）后自动 refetch
 */
import { useCredentials } from '@/composables/useCredentials';
import { useChannels } from '@/composables/useChannels';
import { useSops } from '@/composables/useSops';
import { credentialApi, channelApi, sopApi } from '@/api';
import { mountComposable, flushPromises } from './helpers/composable';

jest.mock('@/api', () => ({
  credentialApi: { list: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn() },
  channelApi: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    enable: jest.fn(),
    disable: jest.fn(),
  },
  sopApi: { list: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn() },
}));

describe('useCredentials', () => {
  beforeEach(() => {
    credentialApi.list.mockResolvedValue({ credentials: [{ id: 'c1' }] });
  });

  it('拉取 credentials 包裹并复位 loading', async () => {
    const { wrapper, exposed } = mountComposable(useCredentials);
    await flushPromises();

    expect(exposed.credentials.value).toEqual([{ id: 'c1' }]);
    expect(exposed.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('拉取失败归一为 error + 空列表', async () => {
    credentialApi.list.mockRejectedValue(new Error('boom'));
    const { wrapper, exposed } = mountComposable(useCredentials);
    await flushPromises();

    expect(exposed.credentials.value).toEqual([]);
    expect(exposed.error.value).toBeInstanceOf(Error);
    wrapper.destroy();
  });

  it('update 透传参数并刷新', async () => {
    const { wrapper, exposed } = mountComposable(useCredentials);
    await flushPromises();
    credentialApi.list.mockClear();
    credentialApi.update.mockResolvedValue({ id: 'c1' });

    await exposed.update('c1', { name: '改名' });

    expect(credentialApi.update).toHaveBeenCalledWith('c1', { name: '改名' });
    expect(credentialApi.list).toHaveBeenCalledTimes(1);
    wrapper.destroy();
  });
});

describe('useChannels', () => {
  beforeEach(() => {
    channelApi.list.mockResolvedValue([{ id: 'ch1' }]);
  });

  it('兼容裸数组响应，enable/disable 后刷新', async () => {
    const { wrapper, exposed } = mountComposable(useChannels);
    await flushPromises();
    expect(exposed.channels.value).toEqual([{ id: 'ch1' }]);

    channelApi.list.mockClear();
    channelApi.enable.mockResolvedValue(undefined);
    channelApi.disable.mockResolvedValue(undefined);

    await exposed.enable('ch1');
    expect(channelApi.enable).toHaveBeenCalledWith('ch1');
    expect(channelApi.list).toHaveBeenCalledTimes(1);

    await exposed.disable('ch1');
    expect(channelApi.disable).toHaveBeenCalledWith('ch1');
    expect(channelApi.list).toHaveBeenCalledTimes(2);
    wrapper.destroy();
  });

  it('拉取失败时清空列表并记录 error', async () => {
    channelApi.list.mockRejectedValue(new Error('offline'));
    const { wrapper, exposed } = mountComposable(useChannels);
    await flushPromises();

    expect(exposed.channels.value).toEqual([]);
    expect(exposed.error.value.message).toBe('offline');
    wrapper.destroy();
  });
});

describe('useSops', () => {
  beforeEach(() => {
    sopApi.list.mockResolvedValue({ sops: [{ id: 's1' }] });
  });

  it('拉取 sops 包裹，写操作后刷新', async () => {
    const { wrapper, exposed } = mountComposable(useSops);
    await flushPromises();
    expect(exposed.sops.value).toEqual([{ id: 's1' }]);
    sopApi.list.mockClear();

    sopApi.create.mockResolvedValue({ id: 's2' });
    await exposed.create({ name: '新流程' });
    expect(sopApi.create).toHaveBeenCalledWith({ name: '新流程' });

    sopApi.update.mockResolvedValue({ id: 's1' });
    await exposed.update('s1', { name: '改名' });
    expect(sopApi.update).toHaveBeenCalledWith('s1', { name: '改名' });

    sopApi.remove.mockResolvedValue(undefined);
    await exposed.remove('s1');
    expect(sopApi.remove).toHaveBeenCalledWith('s1');
    expect(sopApi.list).toHaveBeenCalledTimes(3);
    wrapper.destroy();
  });

  it('兼容裸数组响应', async () => {
    sopApi.list.mockResolvedValue([{ id: 'raw' }]);
    const { wrapper, exposed } = mountComposable(useSops);
    await flushPromises();

    expect(exposed.sops.value).toEqual([{ id: 'raw' }]);
    wrapper.destroy();
  });
});
