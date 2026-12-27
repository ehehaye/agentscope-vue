/**
 * useForeground 单测：可见性信号、keep-alive 激活信号、双信号合成去重与卸载清理。
 */
import { mount } from '@vue/test-utils';
import { useForeground } from '@/composables/useForeground';
import { mountComposable, flushPromises } from './helpers/composable';

/** 覆写 document.hidden 并派发 visibilitychange，模拟页面可见性切换。 */
function setHidden(hidden) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** 用 keep-alive + v-if 宿主承载 Child，返回宿主 wrapper（可切 show 模拟收起/恢复）。 */
function mountInKeepAlive(Child) {
  const Host = {
    data: () => ({ show: true }),
    render(h) {
      return h('keep-alive', this.show ? [h(Child)] : []);
    },
  };
  return mount(Host);
}

describe('useForeground', () => {
  afterEach(() => {
    // 移除 spec 内定义的 own property，恢复 jsdom 原型上的 hidden getter
    delete document.hidden;
  });

  it('初始前台不触发回调；页面隐藏→onBackground，恢复→onForeground', () => {
    const events = [];
    const { wrapper } = mountComposable(useForeground, {
      onForeground: () => events.push('foreground'),
      onBackground: () => events.push('background'),
    });

    expect(events).toEqual([]);
    setHidden(true);
    expect(events).toEqual(['background']);
    setHidden(false);
    expect(events).toEqual(['background', 'foreground']);
    wrapper.destroy();
  });

  it('后台状态挂载不触发回调，恢复可见时才回调 onForeground', () => {
    const events = [];
    setHidden(true);
    const { wrapper } = mountComposable(useForeground, {
      onForeground: () => events.push('foreground'),
      onBackground: () => events.push('background'),
    });

    expect(events).toEqual([]);
    setHidden(false);
    expect(events).toEqual(['foreground']);
    wrapper.destroy();
  });

  it('keep-alive 收起→onBackground，激活→onForeground', async () => {
    const events = [];
    const Child = {
      setup() {
        useForeground({
          onForeground: () => events.push('foreground'),
          onBackground: () => events.push('background'),
        });
      },
      render(h) {
        return h('div');
      },
    };
    const wrapper = mountInKeepAlive(Child);

    expect(events).toEqual([]);
    wrapper.setData({ show: false });
    await flushPromises();
    expect(events).toEqual(['background']);
    wrapper.setData({ show: true });
    await flushPromises();
    expect(events).toEqual(['background', 'foreground']);
    wrapper.destroy();
  });

  it('双信号合成：任一后台即离开前台，恢复需两者同时满足', async () => {
    const events = [];
    const Child = {
      setup() {
        useForeground({
          onForeground: () => events.push('foreground'),
          onBackground: () => events.push('background'),
        });
      },
      render(h) {
        return h('div');
      },
    };
    const wrapper = mountInKeepAlive(Child);

    // 页面隐藏 → 离开前台；deactivated 不重复回调（已在前台之外）
    setHidden(true);
    expect(events).toEqual(['background']);
    wrapper.setData({ show: false });
    await flushPromises();
    expect(events).toEqual(['background']);

    // 页面恢复但组件仍被收起 → 不回前台
    setHidden(false);
    expect(events).toEqual(['background']);

    // 激活且页面可见 → 回到前台
    wrapper.setData({ show: true });
    await flushPromises();
    expect(events).toEqual(['background', 'foreground']);
    wrapper.destroy();
  });

  it('卸载视为离开前台，且不再响应 visibilitychange', () => {
    const events = [];
    const { wrapper } = mountComposable(useForeground, {
      onForeground: () => events.push('foreground'),
      onBackground: () => events.push('background'),
    });

    wrapper.destroy();
    expect(events).toEqual(['background']);
    setHidden(true);
    expect(events).toEqual(['background']);
  });
});
