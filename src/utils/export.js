import { SdkMessageRole } from '@/constants/protocol';
import { splitMarkdownBlocks } from '@/components/md/blocks';

/**
 * 会话导出的段落分组逻辑（纯函数，供 ExportWordButton 等导出组件复用）。
 *
 * 角色标签、「用户纯文本 / 助手 Markdown」这类会话导出语义放在这里，
 * `utils/word.js` 仍只负责「label/format → Word 元素」，不感知消息角色。
 */

// 角色 → 中文标签；未知角色兜底为「助手」
const ROLE_LABELS = {
  [SdkMessageRole.USER]: '用户',
  [SdkMessageRole.ASSISTANT]: '助手',
  system: '系统',
};

/**
 * 提取一条消息里的纯文本。
 *
 * `Msg.content` 既有 `ContentBlock[]`（SDK `createMsg` 归一化后），
 * 也可能以纯字符串形态出现（`createMsg` 入参、后端回放的原始数据），
 * 这里统一成 text 块后再拼接；thinking / tool_call / tool_result / data / hint
 * 等非文本块不进文档。
 *
 * @param {string|Array|undefined} content 消息内容。
 * @returns {string} 拼接后的纯文本，无内容时为空串。
 */
export function messageText(content) {
  const blocks =
    typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
  return blocks
    .filter((block) => block && block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n\n')
    .trim();
}

/**
 * 把 SDK 消息列表转成「连续同角色合并」的段落分组。
 *
 * @param {Array} msgs SDK Msg 列表（history）。
 * @returns {{label: string, content: string, format: 'text'|'markdown'}[]}
 *   label 为角色标签；用户文本按纯文本导出（保留原始换行），
 *   其余按 Markdown 富文本导出。
 */
export function buildExportSections(msgs) {
  const result = [];
  for (const msg of msgs || []) {
    const text = messageText(msg?.content);
    if (!text) continue;

    const label = ROLE_LABELS[msg?.role] || '助手';
    const last = result[result.length - 1];
    if (last && last.label === label) {
      last.content += `\n\n${text}`;
      continue;
    }
    result.push({ label, content: text, format: msg?.role === SdkMessageRole.USER ? 'text' : 'markdown' });
  }
  return result;
}

/**
 * 按行内勾选结果构建导出段落（ChatContent 选择模式用）。
 *
 * 与 buildExportSections 一样按「连续同角色合并」，但内容只含被勾中的部分：
 * 用户消息按整块纯文本导出；助手消息按 Markdown 顶层块（splitMarkdownBlocks 的粒度）
 * 只收勾中块的原始 md，用空行拼回整段，仍走标准「md → 消毒 HTML → docx」管线。
 *
 * @param {Array} msgs SDK Msg 列表。
 * @param {(msg: object, block: object, nodeIndex: number|null) => boolean} isSelected
 *   勾选判定；nodeIndex 为 null 表示整块判定（用户纯文本），否则为顶层块下标。
 * @returns {{label: string, format: 'text'|'markdown', content: string}[]}
 */
export function buildSelectedExportSections(msgs, isSelected) {
  const result = [];
  const push = (label, format, content) => {
    const last = result[result.length - 1];
    if (last && last.label === label && last.format === format) {
      last.content += `\n\n${content}`;
      return;
    }
    result.push({ label, format, content });
  };

  for (const msg of msgs || []) {
    const label = ROLE_LABELS[msg?.role] || '助手';
    const isUser = msg?.role === SdkMessageRole.USER;
    const content = Array.isArray(msg?.content) ? msg.content : [];
    for (const block of content) {
      if (!block || block.type !== 'text' || !block.text) continue;
      if (isUser) {
        if (isSelected(msg, block, null)) push(label, 'text', block.text);
      } else {
        const selected = splitMarkdownBlocks(block.text)
          .map((part) => part.raw)
          .filter((_, index) => isSelected(msg, block, index));
        if (selected.length) push(label, 'markdown', selected.join('\n\n'));
      }
    }
  }
  return result;
}
