import { ref } from '@/composables/vue';

/** provide/inject key：会话导出的行内勾选状态。 */
export const EXPORT_SELECTION_KEY = 'asExportSelection';

/** 导出勾选的最小单元 key：一条消息里的一个文本块（块 id 来自事件的 block_id，稳定）。 */
export function selectKeyOf(msgId, block) {
  return `${msgId}:${block.id}`;
}

/**
 * 会话导出的行内勾选状态：ChatContent provide，ASBlock / MarkdownRenderer inject。
 * selection[key] 取值：
 * - `true`：整块选中（用户纯文本块、或「全选」时的 Markdown 块）；
 * - `boolean[]`：Markdown 顶层块的逐个勾选，下标与 splitMarkdownBlocks 的返回顺序一致。
 * 每次写入整体替换 selection 对象（ref 触发），避免 Vue 2 新增 key 不响应的问题。
 */
export function createExportSelection() {
  const selecting = ref(false);
  const selection = ref(Object.create(null));

  function write(key, value) {
    selection.value = { ...selection.value, [key]: value };
  }

  return {
    selecting,
    get: (key) => selection.value[key],
    isSelected: (key) => selection.value[key] === true,
    isNodeSelected: (key, index) => {
      const value = selection.value[key];
      return Array.isArray(value) ? Boolean(value[index]) : value === true;
    },
    set: write,
    toggleBlock: (key) => write(key, selection.value[key] !== true),
    toggleNode: (key, index, total) => {
      const current = selection.value[key];
      // 从「整块选中」进入逐块勾选时，以当前块数铺满全 true，再翻转目标块
      const arr = Array.isArray(current) ? current.slice() : new Array(total).fill(current === true);
      arr[index] = !arr[index];
      write(key, arr);
    },
    clear() {
      selection.value = Object.create(null);
    },
    start() {
      this.clear();
      selecting.value = true;
    },
    stop() {
      selecting.value = false;
      this.clear();
    },
  };
}
