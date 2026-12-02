import { marked } from './marked';

/**
 * Markdown 顶层块切分：基于 marked.lexer 的顶层 token，token.raw 即该块的逐字原始 md。
 *
 * 为什么从源头切而不是从渲染后的 AST 反推：md → HTML → AST 是单向管线，
 * AST 节点上没有指回 md 源码的位置信息；而勾选导出需要「勾的块 = 导的 md」，
 * 让切分结果同时供勾选 UI 与导出拼装使用，对齐由同源保证，不依赖索引映射。
 *
 * 不产生可见输出的 token（链接定义 def、纯注释的 html）单独归并进相邻块，
 * 避免勾选列表出现空行、导出的 md 丢失链接定义；space token 只含空白，直接丢弃。
 */

function isHiddenToken(token) {
  if (token.type === 'def') return true;
  if (token.type === 'html') return !token.raw.replace(/<!--[\s\S]*?-->/g, '').trim();
  return false;
}

/**
 * @param {string} markdown Markdown 原文
 * @returns {{raw: string}[]} 顶层块列表；raw 拼接（\n\n 分隔）后仍是合法的等价 Markdown
 */
export function splitMarkdownBlocks(markdown) {
  const blocks = [];
  let pending = ''; // 可见块之间的隐藏 token，并入下一个可见块；落在末尾则并入最后一个块
  for (const token of marked.lexer(markdown || '')) {
    if (token.type === 'space') continue;
    if (isHiddenToken(token)) {
      pending += token.raw;
      continue;
    }
    blocks.push({ raw: pending + token.raw });
    pending = '';
  }
  if (pending) {
    if (blocks.length) blocks[blocks.length - 1].raw += pending;
    else blocks.push({ raw: pending });
  }
  return blocks;
}
