/**
 * AST（htmlparser2 节点）通用工具。
 */
import _ from 'lodash';

/** 深度优先查找第一个满足条件的子节点 */
export const findNode = (node, predicate) => {
  if (!node || node.type !== 'tag') return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const hit = findNode(child, predicate);
    if (hit) return hit;
  }
  return null;
};

/** 递归提取节点下的全部文本（拼接 text 节点的 data） */
export const getText = (node) => {
  if (!node) return '';
  if (node.type === 'text') return node.data;
  return (node.children || []).map(getText).join('');
};

/** 在代码块包裹节点中提取原始代码文本 */
export const extractCode = (node) => {
  const codeNode = findNode(node, (n) => n.tagName === 'code');
  return codeNode ? getText(codeNode) : '';
};

/**
 * 将文本中「字符串字面量内的裸换行」还原为转义序列，引号外的换行原样保留。
 *
 * 典型来源是上游数据少转义一层（如 JSON 嵌套）：文本被解析后，单/双引号字符串内残留真实换行，
 * 逐字符扫描区分引号内外，已有转义与其他字符均不改动，适用于任意待求值的源码文本。
 *
 * @example
 * escapeRawNewlinesInLiterals('return "a\nb"');                  // 'return "a\\nb"' —— 裸换行变转义
 * escapeRawNewlinesInLiterals('function () {\n  return 1;\n}');   // 引号外换行原样保留
 * escapeRawNewlinesInLiterals('return "a\\nb"');                 // 'return "a\\nb"' —— 已有转义不重复处理
 */
export function escapeRawNewlinesInLiterals(src = '') {
  let out = '';
  let quote = '';
  let escaped = false;
  for (const ch of String(src)) {
    if (quote) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === quote) {
        quote = '';
        out += ch;
      } else if (ch === '\n' || ch === '\r') {
        out += ch === '\n' ? '\\n' : '\\r';
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    out += ch;
  }
  return out;
}

/**
 * 把函数源码字符串还原成函数对象。
 * 包一层括号使其成为表达式，参数、箭头、默认值全部交给引擎解析，避免手写切片出错。
 */
export function stringToFunction(fnStr = '') {
  const src = String(fnStr)
    .trim()
    .replace(/[;\s]+$/, '');
  // 收尾换行：防止行尾注释把补上的右括号注释掉
  return new Function(`return (${src}\n)`)();
}

/**
 * 判断两个 htmlparser2 节点是否内容一致（递归深比较）。
 * DomHandler 会给节点挂 parent / prev / next 兄弟与父级指针（含循环引用），
 * 不属于内容本身，跳过不比；其余字段交给 isEqualWith 全量深比较。
 */
export const sameNode = (a, b) =>
  _.isEqualWith(a, b, (value, other, key) => {
    if (key === 'parent' || key === 'prev' || key === 'next') return true;
  });

/**
 * htmlparser2 节点复用
 *
 * 逐位对齐：下标相同且内容一致的节点用旧引用替换
 * 判定未变、整棵子树跳过更新。中间某个块变化时，其后的未变块仍能复用
 */
export const reuseUnchanged = (prev, next) => {
  const result = next.slice();
  for (let i = 0; i < Math.min(prev.length, result.length); i++) {
    if (sameNode(prev[i], result[i])) result[i] = prev[i];
  }
  return result;
};
