/**
 * useAutoOpen 单测：未手动操作时跟随 auto，手动操作后以用户选择为准且不再被 auto 覆盖。
 */
import { defineComponent, ref, computed, nextTick } from '@/composables/vue';
import { mount } from '@vue/test-utils';
import { useAutoOpen } from '@/composables/useAutoOpen';

function setup(options) {
  let state;
  const wrapper = mount(
    defineComponent({
      setup() {
        const auto = ref(false);
        state = {
          auto,
          ...useAutoOpen(
            computed(() => auto.value),
            options,
          ),
        };
        return {};
      },
      render: (h) => h('div'),
    }),
  );
  return { wrapper, state };
}

describe('useAutoOpen', () => {
  it('未手动操作时跟随 auto 变化', () => {
    const { wrapper, state } = setup();
    expect(state.open.value).toBe(false);

    state.auto.value = true;
    expect(state.open.value).toBe(true);

    state.auto.value = false;
    expect(state.open.value).toBe(false);

    wrapper.destroy();
  });

  it('手动操作后以用户选择为准，不再跟随 auto', () => {
    const { wrapper, state } = setup();
    state.auto.value = true;
    expect(state.open.value).toBe(true);

    state.onOpenChange(false);
    expect(state.open.value).toBe(false);

    state.auto.value = false;
    state.auto.value = true;
    expect(state.open.value).toBe(false);

    wrapper.destroy();
  });

  it('latch 模式下 auto 变真后保持展开，用户手动收起仍生效', async () => {
    const { wrapper, state } = setup({ latch: true });
    expect(state.open.value).toBe(false);

    state.auto.value = true;
    await nextTick();
    expect(state.open.value).toBe(true);

    state.auto.value = false;
    await nextTick();
    expect(state.open.value).toBe(true);

    state.onOpenChange(false);
    expect(state.open.value).toBe(false);

    wrapper.destroy();
  });
});
