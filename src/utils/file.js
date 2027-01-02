import { getBaseUrl } from '@/api/client';
import * as mime from 'mime-types';

// mime-types 对 audio/mpeg 返回 mpga（非标准），覆盖为 mp3 保证扩展名正确
const EXTENSION_OVERRIDES = { 'audio/mpeg': 'mp3' };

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
 * 将 base64 字符串（支持带 data URL 前缀）转换为 Blob。
 * @param {string} data base64 数据
 * @param {string} [mediaType] MIME 类型
 * @returns {Blob}
 */
export function base64ToBlob(data, mediaType) {
  const raw = String(data || '')
    .replace(/^data:[^,]*,/, '')
    .replace(/\s/g, '');
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mediaType || 'application/octet-stream' });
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

/**
 * 归一化附件相对 URL：
 * - 绝对地址（http/https）与 data:/blob: 原样返回；
 * - `/mock/` 是 dev server 的 mock 命名空间（vue.config.js 中间件 + public/mock 静态文件），
 *   相对当前页面 origin 解析，避免被误解析到后端地址；
 * - 其余相对地址视为后端相对，相对 getBaseUrl() 解析。
 */
export function resolveAttachmentUrl(url) {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith('/mock/')) return new URL(url, window.location.origin).toString();
  return new URL(url, getBaseUrl()).toString();
}

/**
 * 把字节数格式化为可读文本（B/KB/MB/GB）。
 * @param {number} bytes
 * @returns {string} 0 或非法输入返回空串。
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const text = i === 0 || value >= 100 ? Math.round(value).toString() : value.toFixed(1);
  return `${text} ${units[i]}`;
}

/**
 * 媒体类型 → 文件扩展名（小写，未知时兜底 bin）。
 * 与 DataBlockView 徽标 / Word 导出占位共用同一套映射，避免「MPEG/PLAIN」与「MP3/TXT」不一致。
 */
export function mediaTypeToExtension(mediaType) {
  if (!mediaType || typeof mediaType !== 'string') return 'bin';
  if (EXTENSION_OVERRIDES[mediaType]) return EXTENSION_OVERRIDES[mediaType];
  return mime.extension(mediaType) || 'bin';
}
