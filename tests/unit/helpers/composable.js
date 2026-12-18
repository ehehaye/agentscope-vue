/**
 * Composable 测试辅助：挂到宿主组件执行 setup，以触发 onMounted / watch / provide。
 */
import { mount } from '@vue/test-utils';

export { flushPromises } from './view';

export function mountComposable(composable, ...args) {
  let exposed;
  const Host = {
    setup() {
      exposed = composable(...args);
      return {};
    },
    render(h) {
      return h('div');
    },
  };
  const wrapper = mount(Host);
  return { wrapper, exposed };
}
