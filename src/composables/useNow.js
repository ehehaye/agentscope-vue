import { ref, getCurrentInstance } from '@/composables/vue';

const INTERVAL_MS = 1000;

/** 全局共享的当前时间（毫秒）；模块级单例，整个应用共用一个 1s 定时器 */
const now = ref(Date.now());
let timer = null;
let boundRoot = null;

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (boundRoot) {
    boundRoot.$off('hook:beforeDestroy', stop);
    boundRoot = null;
  }
}

/**
 * 全局共享 now（每 1s 刷新一次）：任意多个组件调用也只跑一个定时器。
 * 首次调用启动定时器；子组件卸载不停止，只在根组件实例销毁时统一清理并停表。
 *
 * @returns {import('@/composables/vue').Ref<number>}
 */
export function useNow() {
  if (!timer) {
    now.value = Date.now();
    timer = setInterval(() => {
      now.value = Date.now();
    }, INTERVAL_MS);
  }

  const root = getCurrentInstance()?.proxy?.$root;
  if (root && root !== boundRoot) {
    if (boundRoot) boundRoot.$off('hook:beforeDestroy', stop);
    boundRoot = root;
    boundRoot.$once('hook:beforeDestroy', stop);
  }

  return now;
}
