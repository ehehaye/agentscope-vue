/**
 * useIntervalFn 单测：启动/暂停/重启、幂等 resume、选项语义与卸载清理。
 */
import { ref } from '@vue/composition-api';
import { useIntervalFn } from '@/composables/useIntervalFn';
import { mountComposable } from './helpers/composable';

describe('useIntervalFn', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('默认 setup 即启动，按间隔周期触发回调', () => {
    const cb = jest.fn();
    const { wrapper } = mountComposable(useIntervalFn, cb, 100);

    jest.advanceTimersByTime(100);
    expect(cb).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(200);
    expect(cb).toHaveBeenCalledTimes(3);
    wrapper.destroy();
  });

  it('immediate: false 时 setup 不启动，resume 后才开始', () => {
    const cb = jest.fn();
    const { exposed, wrapper } = mountComposable(useIntervalFn, cb, 100, { immediate: false });

    expect(exposed.isActive.value).toBe(false);
    jest.advanceTimersByTime(300);
    expect(cb).not.toHaveBeenCalled();

    exposed.resume();
    expect(exposed.isActive.value).toBe(true);
    jest.advanceTimersByTime(100);
    expect(cb).toHaveBeenCalledTimes(1);
    wrapper.destroy();
  });

  it('pause 停止触发，resume 重启；resume 幂等不叠加定时器', () => {
    const cb = jest.fn();
    const { exposed, wrapper } = mountComposable(useIntervalFn, cb, 100);

    exposed.pause();
    expect(exposed.isActive.value).toBe(false);
    jest.advanceTimersByTime(300);
    expect(cb).not.toHaveBeenCalled();

    exposed.resume();
    exposed.resume();
    jest.advanceTimersByTime(100);
    expect(cb).toHaveBeenCalledTimes(1);
    wrapper.destroy();
  });

  it('immediateCallback 时每次 resume 先同步执行一次回调', () => {
    const cb = jest.fn();
    const { exposed, wrapper } = mountComposable(useIntervalFn, cb, 100, { immediateCallback: true });

    expect(cb).toHaveBeenCalledTimes(1);
    exposed.pause();
    exposed.resume();
    expect(cb).toHaveBeenCalledTimes(2);
    wrapper.destroy();
  });

  it('支持响应式间隔：resume 时读取当前值重新调度', () => {
    const cb = jest.fn();
    const interval = ref(100);
    const { exposed, wrapper } = mountComposable(useIntervalFn, cb, interval, { immediate: false });

    interval.value = 250;
    exposed.resume();
    jest.advanceTimersByTime(100);
    expect(cb).not.toHaveBeenCalled();
    jest.advanceTimersByTime(150);
    expect(cb).toHaveBeenCalledTimes(1);
    wrapper.destroy();
  });

  it('卸载自动清理定时器', () => {
    const cb = jest.fn();
    const { wrapper } = mountComposable(useIntervalFn, cb, 100);

    wrapper.destroy();
    jest.advanceTimersByTime(500);
    expect(cb).not.toHaveBeenCalled();
  });
});
