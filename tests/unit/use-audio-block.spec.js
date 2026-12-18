/**
 * useAudioBlock 单测：provide/inject 订阅、状态映射、卸载退订与无 provider 兜底。
 */
import { provide, ref } from '@vue/composition-api';
import { mount } from '@vue/test-utils';
import { useAudioBlock } from '@/composables/useAudioCenter';
import { flushPromises } from './helpers/composable';

const AUDIO_CENTER_KEY = '__audio_center';

function mountBlock(blockId, manager) {
  let exposed;
  const Host = {
    setup() {
      if (manager) provide(AUDIO_CENTER_KEY, manager);
      exposed = useAudioBlock(blockId);
      return {};
    },
    render(h) {
      return h('div');
    },
  };
  const wrapper = mount(Host);
  return { wrapper, exposed };
}

function createManager(state) {
  return {
    getState: jest.fn(() => state),
    subscribe: jest.fn(() => jest.fn()),
  };
}

describe('useAudioBlock', () => {
  it('挂载后读取 manager 状态并映射为 url/status/interruptCount', () => {
    const manager = createManager({ url: 'blob:1', status: 'streaming', interruptCount: 2 });
    const { wrapper, exposed } = mountBlock('b1', manager);

    expect(manager.getState).toHaveBeenCalledWith('b1');
    expect(manager.subscribe).toHaveBeenCalledWith('b1', expect.any(Function));
    expect(exposed.url.value).toBe('blob:1');
    expect(exposed.status.value).toBe('streaming');
    expect(exposed.isStreaming.value).toBe(true);
    expect(exposed.interruptCount.value).toBe(2);
    wrapper.destroy();
  });

  it('支持 ref 形式的 blockId，并在订阅回调触发时同步新状态', async () => {
    const blockId = ref('b2');
    let listener;
    const manager = {
      getState: jest.fn(() => ({ status: 'streaming' })),
      subscribe: jest.fn((id, callback) => {
        listener = callback;
        return jest.fn();
      }),
    };
    const { wrapper, exposed } = mountBlock(blockId, manager);

    expect(manager.getState).toHaveBeenCalledWith('b2');
    expect(exposed.status.value).toBe('streaming');

    manager.getState.mockReturnValue({ status: 'done', url: 'blob:2' });
    listener();
    await flushPromises();

    expect(exposed.status.value).toBe('done');
    expect(exposed.isStreaming.value).toBe(false);
    expect(exposed.url.value).toBe('blob:2');
    wrapper.destroy();
  });

  it('卸载时执行退订', () => {
    const unsubscribe = jest.fn();
    const manager = createManager({ status: 'done' });
    manager.subscribe.mockReturnValue(unsubscribe);
    const { wrapper } = mountBlock('b3', manager);

    wrapper.destroy();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('无 provider 时返回惰性空值，不抛错', () => {
    const { wrapper, exposed } = mountBlock('b4', null);

    expect(exposed.state.value).toBeNull();
    expect(exposed.url.value).toBeNull();
    expect(exposed.status.value).toBeNull();
    expect(exposed.isStreaming.value).toBe(false);
    expect(exposed.interruptCount.value).toBe(0);
    wrapper.destroy();
  });
});
