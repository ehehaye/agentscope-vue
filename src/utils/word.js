import { parseDocument } from 'htmlparser2';
import { resolveDocxRenderer } from '@/components/md/registry';
import { renderMarkdownToHtml } from '@/components/md/render';
import { extractCode, getText } from '@/utils/ast';
import { renderEchartsDataUrl } from '@/components/echarts/image';
import { fitPixelLayouts, resolveChartHeight } from '@/components/echarts/layout';
import { triggerDownload, mediaTypeToExtension, formatBytes } from '@/utils/file';
import { format } from 'date-fns';
/**
 * Markdown → .docx 导出。
 *
 * 输入与渲染层共用同一份「md → 消毒 HTML」（components/md/render.js），
 * 因此自定义节点的识别规则只有一份：registry 按 data-lang（代码块）或
 * tagName（标签）匹配，注册时提供了 toDocx 的组件自行决定如何落成 Word 元素。
 *
 * 分派顺序：
 *   1. registry 的 toDocx（echarts 等）
 *   2. 内置 HTML 标签映射（标题/段落/列表/表格/代码块…）
 *   3. 未识别的标签递归子节点，最终由纯文本兜底
 */

const MONO_FONT = 'Courier New';
const CODE_FILL = 'F6F8FA';
const ORDERED_LIST_REFERENCE = 'md-ordered-list';

// 无 canvas 环境（单测 jsdom）或绘制失败时的静态兜底预览图（96×96 文档图标）
const FILE_PREVIEW_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAABAElEQVR42u3Z0QmAIBQFUPdfLOivFaKfprAVUtSnci60wD3F41JKIiIiItIgeePcz5u3ATjOK/SpKX8rgNXefAATlA8guHwAweUDCC4fQHD5AILLBxBcviHWaYj9LR9AB4CS8gE0BigtH0DDp6Z8R3jwwQUwWfkAgssHMEEAAAAAAAAAQ2zwT3kAAAAAAOAIAwAAAAAAAAAAAAAAwBADAAAAAACOMAAAAAAAAAAAAAAAAAwxAAAAAADgCAMAAAAAAAAAAAAAAMAQAwAAAAAAjjAAAAAAAAAAAAAAAIaYIQYAAAAAjrAjDAAAAAAAAAAAAACAIWaI+QJWAxARERFZIh/UMxRMzr5EMgAAAABJRU5ErkJggg==';

// OLE 预览图里类型色块的配色，与 DataBlockView 的 FILE_TYPE_META（Tailwind 500 色阶）保持一致
const PREVIEW_COLORS = {
  pdf: '#EF4444',
  doc: '#3B82F6',
  docx: '#3B82F6',
  xls: '#10B981',
  xlsx: '#10B981',
  csv: '#10B981',
  ppt: '#F97316',
  pptx: '#F97316',
  zip: '#F59E0B',
  rar: '#F59E0B',
  '7z': '#F59E0B',
  gz: '#F59E0B',
  mp3: '#D946EF',
  wav: '#D946EF',
  m4a: '#D946EF',
  mp4: '#8B5CF6',
  mov: '#8B5CF6',
  txt: '#9CA3AF',
  md: '#9CA3AF',
  default: '#9CA3AF',
};
const PREVIEW_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncateCanvasText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function dataUrlByteLength(data) {
  if (typeof data !== 'string') return 0;
  const comma = data.indexOf(',');
  const base64 = (comma >= 0 ? data.slice(comma + 1) : data).replace(/\s/g, '');
  if (!base64) return 0;
  return Math.floor((base64.replace(/=+$/, '').length * 3) / 4);
}

/**
 * 给 OLE 嵌入的附件现场画一张预览图：类型色块（扩展名）+ 文件名 + 「类型 · 大小」。
 * Word 显示的就是 v:imagedata 引用的这张缓存图（DrawAspect=Icon 不会自动生成文件名标签），
 * 所有附件共用一张通用图标会让导出结果全长一个样、分不清哪个是哪个。
 * jsdom（单测）没有 canvas 实现，返回 null 由调用方退回静态图标。
 */
function renderAttachmentPreviewPng({ fileName, ext, sizeText }) {
  if (process.env.NODE_ENV === 'test' || typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return null;

    const SCALE = 3;
    const HEIGHT = 48;
    const PAD = 8;
    const ICON = 32;
    const GAP = 8;
    const MIN_WIDTH = 168;
    const MAX_WIDTH = 248;
    const nameFont = `500 13px ${PREVIEW_FONT}`;
    const metaFont = `400 11px ${PREVIEW_FONT}`;
    const label = (ext || 'bin').toUpperCase();
    const meta = [label, sizeText].filter(Boolean).join(' · ');
    const maxTextWidth = MAX_WIDTH - PAD * 2 - ICON - GAP;

    ctx.font = nameFont;
    const name = truncateCanvasText(ctx, fileName, maxTextWidth);
    const nameWidth = ctx.measureText(name).width;
    ctx.font = metaFont;
    const metaText = truncateCanvasText(ctx, meta, maxTextWidth);
    const metaWidth = ctx.measureText(metaText).width;
    const width = Math.min(
      MAX_WIDTH,
      Math.max(MIN_WIDTH, Math.ceil(PAD * 2 + ICON + GAP + Math.max(nameWidth, metaWidth))),
    );

    canvas.width = width * SCALE;
    canvas.height = HEIGHT * SCALE;
    ctx.scale(SCALE, SCALE);
    ctx.clearRect(0, 0, width, HEIGHT);

    // 卡片底：浅灰圆角块 + 细描边，白纸页面上也能看清边界
    roundRectPath(ctx, 0.5, 0.5, width - 1, HEIGHT - 1, 8);
    ctx.fillStyle = '#F3F4F6';
    ctx.fill();
    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 类型色块 + 扩展名
    const iconY = (HEIGHT - ICON) / 2;
    roundRectPath(ctx, PAD, iconY, ICON, ICON, 7);
    ctx.fillStyle = PREVIEW_COLORS[(ext || '').toLowerCase()] || PREVIEW_COLORS.default;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${label.length > 3 ? 8 : 9}px ${PREVIEW_FONT}`;
    ctx.fillText(label.slice(0, 4), PAD + ICON / 2, iconY + ICON / 2 + 0.5);

    // 文件名 + 次要信息
    const textX = PAD + ICON + GAP;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = nameFont;
    ctx.fillStyle = '#111827';
    ctx.fillText(name, textX, 8);
    if (metaText) {
      ctx.font = metaFont;
      ctx.fillStyle = '#6B7280';
      ctx.fillText(metaText, textX, 27);
    }

    return { data: canvas.toDataURL('image/png'), width, height: HEIGHT };
  } catch (e) {
    console.error('[word] 附件预览图绘制失败，回退静态图标', e);
    return null;
  }
}

// list item 内出现这些标签时按块级处理，其余视为行内内容
const BLOCK_TAGS = new Set([
  'p',
  'ul',
  'ol',
  'pre',
  'blockquote',
  'table',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
]);

const QUOTE_BORDER_COLOR = '409EFF';

function readU16BE(u8, o) {
  return (u8[o] << 8) | u8[o + 1];
}
function readU32BE(u8, o) {
  return ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
}
function readU16LE(u8, o) {
  return u8[o] | (u8[o + 1] << 8);
}
function readI32LE(u8, o) {
  return u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24);
}

/**
 * 从 base64 图片的字节头解析宽高（PNG/GIF/BMP/JPEG），不依赖 DOM，node/browser 通用。
 * 供 Word 图片按原始比例缩放，避免固定 600×400 拉伸非 3:2 图片。
 * @param {string} base64 纯 base64（不含 data: 前缀）。
 * @returns {{width: number, height: number}|null} 解析失败返回 null。
 */
function imageSizeFromBase64(base64) {
  try {
    const bytes = atob(base64.replace(/\s/g, ''));
    const u8 = Uint8Array.from(bytes, (c) => c.charCodeAt(0));
    // PNG：IHDR 宽高为 32 位大端
    if (u8.length > 24 && u8[0] === 0x89 && u8[1] === 0x50)
      return { width: readU32BE(u8, 16), height: readU32BE(u8, 20) };
    // GIF：逻辑屏幕宽高为 16 位小端
    if (u8.length > 10 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46)
      return { width: readU16LE(u8, 6), height: readU16LE(u8, 8) };
    // BMP：DIB 头宽高为 32 位小端，高度可能为负（自顶向下）
    if (u8.length > 26 && u8[0] === 0x42 && u8[1] === 0x4d)
      return { width: readI32LE(u8, 18), height: Math.abs(readI32LE(u8, 22)) };
    // JPEG：扫描 SOF0-SOF15 段（跳过 DHT/DAC/RST）
    let i = 2;
    while (i + 9 < u8.length) {
      if (u8[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = u8[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: readU16BE(u8, i + 5), width: readU16BE(u8, i + 7) };
      }
      i += 2 + readU16BE(u8, i + 2);
    }
  } catch (e) {
    /* 解码失败按未知尺寸处理 */
  }
  return null;
}

function normalizeBlocks(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value.flat() : [value];
}

// docx 由调用方动态 import 后传入，转换器内部不持有模块级状态，便于按需加载
function createConverter(docx, EmbeddedFileRun) {
  const {
    AlignmentType,
    BorderStyle,
    HeadingLevel,
    ImageRun,
    LevelFormat,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;

  const QUOTE_PROPS = {
    indent: { left: 400 },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: QUOTE_BORDER_COLOR } },
  };

  const HEADING_LEVELS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ];

  const orderedListDefinition = {
    reference: ORDERED_LIST_REFERENCE,
    levels: Array.from({ length: 9 }, (_, level) => ({
      level,
      format: LevelFormat.DECIMAL,
      text: `%${level + 1}.`,
      alignment: AlignmentType.START,
    })),
  };

  // 每个顶层有序列表独立计数，对应一个 numbering instance（重新从 1 开始）；
  // 嵌套有序列表复用父列表的 instance，保证多级编号连续
  let orderedListInstance = 0;

  // 引用块内的所有块级元素统一加左缩进和左侧竖线
  const stateProps = (state, extra = {}) => ({ ...(state.quote ? QUOTE_PROPS : {}), ...extra });

  function paragraph(runs, state, extra = {}) {
    return new Paragraph({
      ...stateProps(state, extra),
      children: runs.length ? runs : [new TextRun({ text: '' })],
    });
  }

  // 行内节点 → TextRun[]：样式随嵌套层级向下累积（加粗里套斜体等）
  function inlineRuns(nodes, flags = {}) {
    const runs = [];
    for (const node of nodes || []) {
      if (node.type === 'text') {
        if (node.data) runs.push(new TextRun({ ...flags, text: node.data }));
        continue;
      }
      if (node.type !== 'tag') continue;
      switch (node.tagName) {
        case 'strong':
        case 'b':
          runs.push(...inlineRuns(node.children, { ...flags, bold: true }));
          break;
        case 'em':
        case 'i':
          runs.push(...inlineRuns(node.children, { ...flags, italics: true }));
          break;
        case 'del':
        case 's':
        case 'strike':
          runs.push(...inlineRuns(node.children, { ...flags, strike: true }));
          break;
        case 'code':
          runs.push(new TextRun({ ...flags, text: getText(node), font: MONO_FONT, shading: { fill: 'F2F2F2' } }));
          break;
        case 'a':
          runs.push(...inlineRuns(node.children, { ...flags, color: '0563C1', underline: {} }));
          break;
        case 'br':
          runs.push(new TextRun({ ...flags, break: 1 }));
          break;
        case 'img':
          runs.push(
            new TextRun({ ...flags, text: `[图片：${node.attribs.alt || node.attribs.src || ''}]`, italics: true }),
          );
          break;
        default:
          runs.push(...inlineRuns(node.children, flags));
      }
    }
    return runs;
  }

  // 用行内 break 而不是拆成多个 Paragraph，保证代码块的底色和行距连续
  function codeBlock(text) {
    const lines = (text || '').split('\n');
    const runs = lines.map(
      (line, index) => new TextRun({ text: line, font: MONO_FONT, size: 18, break: index === 0 ? 0 : 1 }),
    );
    const border = { style: BorderStyle.SINGLE, size: 4, color: 'E4E7ED' };
    return new Paragraph({
      children: runs,
      shading: { fill: CODE_FILL },
      spacing: { before: 120, after: 120 },
      indent: { left: 200, right: 200 },
      border: { top: border, bottom: border, left: border, right: border },
    });
  }

  function collectRows(node, rows) {
    for (const child of node.children || []) {
      if (child.type !== 'tag') continue;
      if (child.tagName === 'tr') rows.push(child);
      else if (['thead', 'tbody', 'tfoot'].includes(child.tagName)) collectRows(child, rows);
    }
  }

  // 整行都是 th 才当作表头（GFM 表格的 thead 语义），表头加粗 + 灰底
  function tableFromNode(node) {
    const rowNodes = [];
    collectRows(node, rowNodes);
    if (!rowNodes.length) return null;
    const rows = rowNodes.map((tr) => {
      const cells = (tr.children || []).filter((n) => n.type === 'tag' && (n.tagName === 'th' || n.tagName === 'td'));
      const header = cells.length > 0 && cells.every((cell) => cell.tagName === 'th');
      return new TableRow({
        tableHeader: header,
        children: cells.map(
          (cell) =>
            new TableCell({
              shading: header ? { fill: 'F2F2F2' } : undefined,
              children: [paragraph(inlineRuns(cell.children, { bold: header }), {})],
            }),
        ),
      });
    });
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } });
  }

  function imageParagraph(data, { width = 600, height = 400, type } = {}) {
    // type 缺省时交给 docx 按字节签名推断（PNG/JPEG/GIF/BMP），避免 JPEG 等被误写为 .png 部件
    return new Paragraph({
      children: [new ImageRun({ ...(type ? { type } : {}), data, transformation: { width, height } })],
    });
  }

  // 注册组件的 docx 能力入口；组件实现只依赖这些原语，不直接 import docx
  const api = {
    table: tableFromNode,
    codeBlock,
    inlineRuns,
    image: imageParagraph,
    async renderEcharts(option, opts = {}) {
      // 固定像素布局先按离屏宽度缩放并推导所需高度，离屏渲染后等比缩到正文宽度（最多 600px），避免截断或变形
      const renderWidth = opts.width || 800;
      const fittedOption = fitPixelLayouts(option, renderWidth);
      const renderHeight =
        opts.height || parseInt(resolveChartHeight(fittedOption, { minHeight: 300, maxHeight: 1200 }), 10) || 400;
      const displayWidth = Math.min(opts.displayWidth || 600, 600);
      const dataUrl = await renderEchartsDataUrl(fittedOption, { width: renderWidth, height: renderHeight });
      if (!dataUrl) return null;
      return imageParagraph(dataUrl, {
        width: displayWidth,
        height: Math.round((displayWidth * renderHeight) / renderWidth),
      });
    },
    /**
     * 把 data 附件块渲染成 Word 元素：
     * - 图片（image/*）：base64 解码 / URL 拉取为字节后内嵌正文；
     * - 其余类型（pdf/audio/video/未知）：输出「📎 文件名（类型）」占位行。
     * 返回 Word 块数组（可能为空，调用方自行 fallback）。
     */
    async attachment(block, { fetchAttachment } = {}) {
      const src = block && block.source;
      if (!src) return [];

      const name = String(block.name || '').trim() || '附件';
      const mediaType = (typeof src.media_type === 'string' && src.media_type) || '';
      const isImage = mediaType.startsWith('image/');

      // 图片：优先内嵌正文
      if (isImage) {
        try {
          let dataUrl = '';
          if (src.type === 'base64' && src.data) {
            dataUrl = `data:${mediaType};base64,${src.data}`;
          } else if (src.type === 'url' && src.url && typeof fetchAttachment === 'function') {
            dataUrl = await fetchAttachment(src.url);
          }
          if (dataUrl) {
            const size = imageSizeFromBase64(dataUrl.replace(/^data:[^,]*,/, ''));
            const displayWidth = 600;
            const displayHeight = size ? Math.round((600 * size.height) / size.width) : 400;
            return [imageParagraph(dataUrl, { width: displayWidth, height: displayHeight })];
          }
        } catch (e) {
          // 图片拉取/解码失败时回退到占位行
          console.error('[word] 附件图片内嵌失败，回退占位', e);
        }
      }

      // 非图片：优先 OLE 嵌入（正文里显示文件预览图，双击打开原文件），失败或无数据回退占位行
      try {
        let data = '';
        if (src.type === 'base64' && src.data) {
          data = `data:${mediaType};base64,${src.data}`;
        } else if (src.type === 'url' && src.url && typeof fetchAttachment === 'function') {
          data = await fetchAttachment(src.url);
        }
        if (data) {
          const ext = mediaType ? mediaTypeToExtension(mediaType) : '';
          const fileName = /\.[A-Za-z0-9]{1,8}$/.test(name) ? name : ext ? `${name}.${ext}` : name;
          const preview = renderAttachmentPreviewPng({
            fileName,
            ext: ext || 'bin',
            sizeText: formatBytes(dataUrlByteLength(data)),
          });
          return [
            new Paragraph({
              spacing: { before: 80, after: 80 },
              children: [
                new EmbeddedFileRun({
                  fileName,
                  data,
                  preview: { type: 'png', data: preview ? preview.data : FILE_PREVIEW_PNG },
                  transformation: preview
                    ? { width: preview.width, height: preview.height }
                    : { width: 96, height: 96 },
                  // 统一按「图标 + 文件名」展示（Office 文件默认会按 Content 试图渲染内嵌内容，与预览图风格不一致）
                  displayAsIcon: true,
                  altText: name,
                }),
              ],
            }),
          ];
        }
      } catch (e) {
        console.error('[word] 附件 OLE 嵌入失败，回退占位', e);
      }

      // OLE 嵌入失败或无数据：占位行
      const ext = mediaType ? mediaTypeToExtension(mediaType).toUpperCase() : '';
      const label = ext ? `${name}（${ext}）` : name;
      return [
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [new TextRun({ text: `📎 ${label}`, italics: true, color: '606266', size: 20 })],
        }),
      ];
    },
  };

  async function listBlocks(node, state, level, instance) {
    const ordered = node.tagName === 'ol';
    const currentInstance = ordered ? (instance ?? ++orderedListInstance) : undefined;
    const out = [];
    const items = (node.children || []).filter((n) => n.type === 'tag' && n.tagName === 'li');
    for (const li of items) {
      const inlineNodes = [];
      const blockNodes = [];
      // li 里的 <p> 视为行内内容，其余块级节点递归处理；
      // 嵌套列表降一级，并从父列表继承编号实例
      for (const child of li.children || []) {
        if (child.type === 'tag' && child.tagName === 'p') inlineNodes.push(...(child.children || []));
        else if (child.type === 'tag' && BLOCK_TAGS.has(child.tagName)) blockNodes.push(child);
        else if (child.type === 'text' && !child.data.trim()) continue;
        else inlineNodes.push(child);
      }
      out.push(
        paragraph(
          inlineRuns(inlineNodes),
          state,
          ordered
            ? { numbering: { reference: ORDERED_LIST_REFERENCE, level, instance: currentInstance } }
            : { bullet: { level } },
        ),
      );
      for (const child of blockNodes) {
        const childState = { ...state, listLevel: level + 1, listInstance: ordered ? currentInstance : undefined };
        out.push(...(await nodeBlocks(child, childState)));
      }
    }
    return out;
  }

  async function nodeBlocks(node, state) {
    if (node.type === 'text') {
      const text = node.data.trim();
      return text ? [paragraph([new TextRun({ text })], state, { spacing: { after: 120 } })] : [];
    }
    if (node.type !== 'tag') return [];

    // 自定义组件优先：与渲染层共用 registry 匹配规则（data-lang / tagName）
    const custom = resolveDocxRenderer(node);
    if (custom?.toDocx) {
      const produced = normalizeBlocks(await custom.toDocx(custom.props, api));
      if (produced.length) return produced;
      // 转换器未产出内容时继续走原生映射，最终由 default 分支兜底为文本
    }

    switch (node.tagName) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        return [
          paragraph(inlineRuns(node.children), state, {
            heading: HEADING_LEVELS[Number(node.tagName[1]) - 1],
            spacing: { before: 240, after: 120 },
          }),
        ];
      case 'p':
        return [paragraph(inlineRuns(node.children), state, { spacing: { after: 120 } })];
      case 'blockquote':
        return blocks(node.children, { ...state, quote: true });
      case 'ul':
      case 'ol':
        return listBlocks(node, state, state.listLevel || 0, state.listInstance);
      case 'li':
        return blocks(node.children, state);
      case 'table': {
        const table = tableFromNode(node);
        return table ? [table] : [];
      }
      case 'pre':
        return [codeBlock(extractCode(node) || getText(node))];
      case 'div':
        // 未注册的代码块（含流式中未闭合的）仍按代码文本导出
        if (node.attribs['data-lang'] || /(^|\s)md-code-wrapper(\s|$)/.test(node.attribs.class || '')) {
          return [codeBlock(extractCode(node) || getText(node))];
        }
        return blocks(node.children, state);
      case 'hr':
        return [
          new Paragraph({
            spacing: { before: 120, after: 120 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'DCDFE6' } },
          }),
        ];
      case 'img':
        return [
          paragraph(
            [new TextRun({ text: `[图片：${node.attribs.alt || node.attribs.src || ''}]`, italics: true })],
            state,
            { spacing: { after: 120 } },
          ),
        ];
      case 'br':
        return [];
      default:
        return blocks(node.children, state);
    }
  }

  async function blocks(nodes, state = {}) {
    const results = await Promise.all((nodes || []).map((node) => nodeBlocks(node, state)));
    return results.flat();
  }

  return { blocks, attachment: api.attachment, orderedListDefinition };
}

const defaultDocxName = () => `export-${format(new Date(), 'yyyyMMddHHmmss')}.docx`;

/**
 * 通用 docx 构建器：懒加载 docx，暴露 Markdown → 块转换与保存能力。
 * 文档结构（分节、标签等）由调用方决定，word.js 不感知业务语义。
 */
export async function createDocxBuilder() {
  // docx 依赖在导出时按需加载，避免进入首屏包
  const docx = await import('docx');
  const { EmbeddedFileRun } = await import('docx/embedded-files');
  const converter = createConverter(docx, EmbeddedFileRun);
  return {
    docx,
    markdownBlocks: (markdown) => converter.blocks(parseDocument(renderMarkdownToHtml(markdown)).children),
    /**
     * 把 data 附件块渲染成 Word 元素（图片内嵌、其余占位行）。
     * @param {object} block DataBlock
     * @param {(url: string) => Promise<string>} [fetchAttachment] 拉取 URL 附件为 data URL（图片内嵌用）
     */
    attachmentBlocks: (block, fetchAttachment) => converter.attachment(block, { fetchAttachment }),
    async save(children, filename) {
      // 空文档补一个空段落，避免生成 Word 打不开的 section
      const doc = new docx.Document({
        numbering: { config: [converter.orderedListDefinition] },
        sections: [{ children: children.length ? children : [new docx.Paragraph({})] }],
      });
      triggerDownload(await docx.Packer.toBlob(doc), filename || defaultDocxName());
    },
  };
}

/**
 * 将 Markdown 源码转换为 .docx 并触发下载
 *
 * @param {string} markdown - Markdown 原文
 * @param {string} [filename] - 文件名，缺省为 export-YYYYMMDDHHmmss.docx（本地时间）
 */
export async function downloadDocxFromMarkdown(markdown, filename) {
  const builder = await createDocxBuilder();
  const children = await builder.markdownBlocks(markdown);
  await builder.save(children, filename);
}
