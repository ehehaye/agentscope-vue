/**
 * 视图层测试公共桩。
 *
 * - flushPromises：等待连续的微任务与一次渲染 tick（接口 mock 立即 resolve 时足够）
 * - passthroughStub：保留默认插槽的容器桩，用于不被测但会包裹内容的结构组件
 * - elButtonStub / elTagStub：Element UI 未在测试环境注册，用最小桩保留可断言的
 *   disabled 属性与文本内容
 */
import Vue from 'vue';

export async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await Vue.nextTick();
}

export const passthroughStub = {
  name: 'PassthroughStub',
  render(h) {
    return h('div', this.$slots.default);
  },
};

export const elButtonStub = {
  name: 'ElButton',
  props: {
    disabled: { type: Boolean, default: false },
  },
  render(h) {
    return h(
      'button',
      {
        attrs: { disabled: this.disabled },
        on: { click: (event) => this.$emit('click', event) },
      },
      this.$slots.default,
    );
  },
};

export const elTagStub = {
  name: 'ElTag',
  render(h) {
    return h('span', { class: 'el-tag' }, this.$slots.default);
  },
};
