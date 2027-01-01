/**
 * useNow 单测：全局单一定时器共享、子组件卸载不停表、仅根实例销毁停表与重启恢复。
 */
import { defineComponent } from '@/composables/vue';
import { mount } from '@vue/test-utils';
import { useNow } from '@/composables/useNow';

function makeChild(onNow) {
  return defineComponent({
    setup() {
      const now = useNow();
      if (onNow) onNow(now);
      return { now };
    },
    render(h) {
      return h('div', String(this.now));
    },
  });
}

describe('useNow', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('多个子组件共享同一个 ref 与同一定时器，卸载部分子组件后仍继续走时', () => {
    const refs = [];
    const Child = makeChild((n) => refs.push(n));
    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const wrapper = mount(
      defineComponent({
        data: () => ({ showSecond: true }),
        render(h) {
          return h('div', [h(Child), this.showSecond ? h(Child) : null]);
        },
      }),
    );

    expect(refs[0]).toBe(refs[1]);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1000);
    const tick1 = refs[0].value;
    expect(tick1).toBeGreaterThan(0);

    // 卸载一个子组件不影响共享定时器
    wrapper.setData({ showSecond: false });
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1000);
    expect(refs[0].value).toBeGreaterThan(tick1);

    // 外层 wrapper 组件销毁（子组件卸载）也不停表
    wrapper.destroy();
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
    wrapper.vm.$root.$destroy();
  });

  it('只有根实例销毁才停表；之后再次使用可重新启动', () => {
    const refs = [];
    const Child = makeChild((n) => refs.push(n));
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const wrapper = mount(defineComponent({ render: (h) => h(Child) }));
    const root = wrapper.vm.$root;
    jest.advanceTimersByTime(1000);
    const atTick = refs[0].value;

    // 真正的根实例销毁：触发 hook:beforeDestroy -> 停表
    root.$destroy();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    expect(refs[0].value).toBe(atTick);

    // 重新挂载新根：重新启动定时器并立即刷新 now
    const refs2 = [];
    const Child2 = makeChild((n) => refs2.push(n));
    const wrapper2 = mount(defineComponent({ render: (h) => h(Child2) }));
    jest.advanceTimersByTime(1000);
    expect(refs2[0].value).toBeGreaterThan(atTick);

    clearIntervalSpy.mockRestore();
    wrapper2.vm.$root.$destroy();
  });
});
