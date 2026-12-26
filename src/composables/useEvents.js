import { onBeforeUnmount } from '@/composables/vue';

/**
 * DOM 事件监听的生命周期托管：setup 时挂载，unmount 时清理。
 * 不感知 keep-alive / 页面可见性——需要前后台启停语义时用 useForeground。
 *
 * @param {Window|Document} target 事件目标
 * @param {string|string[]} type 事件名（或数组）
 * @param {Function} handler 监听回调
 * @param {AddEventListenerOptions|boolean} [options] 透传 addEventListener 的选项
 */
export function useEvents(target, type, handler, options) {
  const types = Array.isArray(type) ? type : [type];
  const remove = () => types.forEach((t) => target.removeEventListener(t, handler, options));

  types.forEach((t) => target.addEventListener(t, handler, options));
  onBeforeUnmount(remove);
}
