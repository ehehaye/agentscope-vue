import { onActivated, onDeactivated, onBeforeUnmount } from '@/composables/vue';

/**
 * 前后台感知：把 keep-alive 激活状态与页面可见性两个正交信号合成一个
 * 「是否处于前台」的状态，进出前台时各回调一次。
 *
 * - 后台 = 组件被 keep-alive 收起（deactivated）或页面不可见（document.hidden）；
 *   两者任一发生即离开前台，恢复且另一条件也满足才回到前台。
 * - 组件卸载视为离开前台（回调 onBackground），消费方在 onBackground 里做
 *   暂停 / 清理即可覆盖全部退出路径。
 * - 不在 keep-alive 内时 onActivated/onDeactivated 不触发，仅页面可见性生效。
 *
 * @param {object} handlers
 * @param {() => void} [handlers.onForeground] 回到前台（激活且页面可见）时回调
 * @param {() => void} [handlers.onBackground] 离开前台（被收起 / 页面隐藏 / 卸载）时回调
 */
export function useForeground({ onForeground, onBackground } = {}) {
  let activated = true;
  let visible = !document.hidden;
  let foreground = activated && visible;

  function sync() {
    const next = activated && visible;
    if (next === foreground) return;
    foreground = next;
    if (next) onForeground?.();
    else onBackground?.();
  }

  const handleVisibilityChange = () => {
    visible = !document.hidden;
    sync();
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  onActivated(() => {
    activated = true;
    sync();
  });
  onDeactivated(() => {
    activated = false;
    sync();
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    activated = false;
    sync();
  });
}
