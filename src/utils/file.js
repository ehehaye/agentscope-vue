// 各平台文件名非法字符（Windows 最严格，统一按它清洗）
const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|]/g;
// Windows 保留设备名（带扩展名同样不可用）
const RESERVED_FILENAME_BASE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// 常见文件系统单段文件名上限为 255 字节，留出余量按 UTF-8 字节数截断
export const MAX_FILENAME_BYTES = 200;

/** 换行、制表等控制字符统一替换为单个空格。 */
function replaceControlChars(text) {
  let result = '';
  let pendingSpace = false;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || code === 0x7f) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace) {
      result += ' ';
      pendingSpace = false;
    }
    result += ch;
  }
  return pendingSpace ? `${result} ` : result;
}

/** 计算字符串的 UTF-8 字节数（用于跨平台文件名长度限制）。 */
export function utf8ByteLength(text) {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

/** 按 UTF-8 字节数截断，且不拆开多字节字符。 */
export function truncateUtf8(text, maxBytes) {
  let bytes = 0;
  let result = '';
  for (const ch of text) {
    const size = utf8ByteLength(ch);
    if (bytes + size > maxBytes) break;
    bytes += size;
    result += ch;
  }
  return result;
}

/** 拆分最后一个扩展名；无扩展名或点在开头时整体视为基名。 */
function splitExtension(name) {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return { base: name, ext: '' };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

/**
 * 清洗下载文件名：
 * - 非法字符替换为下划线，控制字符替换为空格并去掉首尾空白；
 * - 规避 Windows 保留设备名（如 CON.docx → _CON.docx）；
 * - 超过 200 字节时按 UTF-8 字符边界截断基名，保留扩展名；
 * - 清洗后为空时回退到 fallback。
 *
 * @param {string} filename 原始文件名。
 * @param {string} [fallback] 清洗后为空时的回退名。
 * @returns {string} 可安全用于 download 属性的文件名。
 */
export function sanitizeFilename(filename, fallback = 'export') {
  const cleaned = replaceControlChars(String(filename ?? ''))
    .replace(ILLEGAL_FILENAME_CHARS, '_')
    .trim();
  if (!cleaned) return fallback;

  const { base, ext } = splitExtension(cleaned);
  const safeBase = RESERVED_FILENAME_BASE.test(base) ? `_${base}` : base;
  const fixed = `${safeBase}${ext}`;
  if (utf8ByteLength(fixed) <= MAX_FILENAME_BYTES) return fixed;

  const baseBudget = Math.max(1, MAX_FILENAME_BYTES - utf8ByteLength(ext));
  return `${truncateUtf8(safeBase, baseBudget)}${ext}`;
}

/**
 * 触发浏览器下载文件
 * @param {Blob} blob
 * @param {string} filename
 */
export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFilename(filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
