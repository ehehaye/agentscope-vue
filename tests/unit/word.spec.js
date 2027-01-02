/**
 * word.js 单测：Markdown AST → docx 块转换器。
 *
 * docx 依赖用轻量桩替换（仅捕获构造参数），聚焦四块逻辑：
 * 块级映射与顺序、有序列表编号、state 渲染上下文（引用块/列表层级）、
 * registry toDocx 自定义节点分派。
 *
 * renderMarkdownToHtml 被替换为恒等函数，因此用例直接传 HTML 片段，
 * 绕开 marked/highlight.js/DOMPurify 渲染层（有自己的单测覆盖）。
 */

jest.mock('docx', () => {
  // 桩实例形如 { kind: 'Paragraph', props: { ...构造参数 } }
  const stub = (name) =>
    function (props = {}) {
      this.kind = name;
      this.props = props;
    };
  return {
    AlignmentType: { START: 'start' },
    BorderStyle: { SINGLE: 'single' },
    HeadingLevel: {
      HEADING_1: 'HEADING_1',
      HEADING_2: 'HEADING_2',
      HEADING_3: 'HEADING_3',
      HEADING_4: 'HEADING_4',
      HEADING_5: 'HEADING_5',
      HEADING_6: 'HEADING_6',
    },
    LevelFormat: { DECIMAL: 'decimal' },
    WidthType: { PERCENTAGE: 'percentage' },
    Paragraph: stub('Paragraph'),
    TextRun: stub('TextRun'),
    Table: stub('Table'),
    TableRow: stub('TableRow'),
    TableCell: stub('TableCell'),
    ImageRun: stub('ImageRun'),
  };
});

jest.mock('docx/embedded-files', () => ({
  EmbeddedFileRun: function EmbeddedFileRun(props = {}) {
    this.kind = 'EmbeddedFileRun';
    this.props = props;
  },
}));

jest.mock('@/components/md/render', () => ({
  renderMarkdownToHtml: jest.fn((markdown) => markdown),
}));

jest.mock('@/components/echarts/image', () => ({
  ...jest.requireActual('@/components/echarts/image'),
  renderEchartsDataUrl: jest.fn(() => 'data:image/png;base64,ZWNobWFyaw=='),
}));

jest.mock('@/utils/file', () => ({
  ...jest.requireActual('@/utils/file'),
  triggerDownload: jest.fn(),
}));

const { createDocxBuilder } = require('@/utils/word');
const { registerTagComp, registerCodeBlockComp } = require('@/components/md/registry');
const { renderEchartsDataUrl } = require('@/components/echarts/image');

// 传入的即消毒后的 HTML，经 parseDocument 解析后交给转换器
async function blocksOf(html) {
  const builder = await createDocxBuilder();
  return builder.markdownBlocks(html);
}

const kinds = (blocks) => blocks.map((b) => b.kind);
const textOf = (run) => run.props.text;

// 100×50 真实 PNG（RGBA，纯红），用于校验附件图片按原始宽高比缩放（600 → 300）
const PNG_100x50 =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAYAAACqNX6+AAAAjElEQVR4nO3RoQ0AMBDEsNt/6e8YDTAwj5TddnTsdwCGpBkSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITGGxBgSY0iMITEPecHrKycKIXIAAAAASUVORK5CYII=';

describe('word.js 块级映射', () => {
  it('标题/段落/列表/代码块/表格按文档顺序产出', async () => {
    const blocks = await blocksOf(
      '<h2>标题</h2><p>段落</p><ul><li>项目</li></ul>' +
        '<pre><code>const a = 1;</code></pre>' +
        '<table><tbody><tr><td>1</td></tr></tbody></table>',
    );
    expect(kinds(blocks)).toEqual(['Paragraph', 'Paragraph', 'Paragraph', 'Paragraph', 'Table']);
    expect(blocks[0].props.heading).toBe('HEADING_2');
    expect(blocks[2].props.bullet).toEqual({ level: 0 });
    // 代码块：等宽字体 + 灰底，文本经行内 break 拼在同一个段落里
    expect(blocks[3].props.shading).toEqual({ fill: 'F6F8FA' });
    expect(blocks[3].props.children.map(textOf)).toEqual(['const a = 1;']);
    expect(blocks[4].kind).toBe('Table');
  });

  it('hr 产出带底边框的空段落，br 产出为空', async () => {
    const blocks = await blocksOf('<hr/><p>a</p><br/><p>b</p>');
    expect(kinds(blocks)).toEqual(['Paragraph', 'Paragraph', 'Paragraph']);
    expect(blocks[0].props.border.bottom.style).toBe('single');
    expect(blocks[0].props.children).toBeUndefined();
    expect(blocks[2].props.children[0].props.text).toBe('b');
  });

  it('表格整行 th 视为表头：加粗 + 灰底，且标记 tableHeader', async () => {
    const blocks = await blocksOf(
      '<table><thead><tr><th>A</th><th>B</th></tr></thead>' + '<tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
    );
    const table = blocks[0];
    const rows = table.props.rows;
    expect(rows).toHaveLength(2);
    expect(rows[0].props.tableHeader).toBe(true);
    expect(rows[1].props.tableHeader).toBeFalsy();
    // TableRow.children → TableCell → TableCell.children → Paragraph → runs
    const headerCellPara = rows[0].props.children[0].props.children[0];
    expect(headerCellPara.props.children[0].props.bold).toBe(true);
    const bodyCellPara = rows[1].props.children[0].props.children[0];
    expect(bodyCellPara.props.children[0].props.text).toBe('1');
    expect(bodyCellPara.props.children[0].props.bold).toBeFalsy();
  });
});

describe('word.js 行内节点', () => {
  it('加粗/斜体/删除线/行内代码/链接/换行/图片占位', async () => {
    const blocks = await blocksOf(
      '<p><strong>粗</strong><em>斜</em><del>删</del>' +
        '<code>code</code><a href="#">链</a><br/><img alt="图表" src="a.png"/></p>',
    );
    const runs = blocks[0].props.children;
    expect(runs[0].props).toMatchObject({ bold: true, text: '粗' });
    expect(runs[1].props).toMatchObject({ italics: true, text: '斜' });
    expect(runs[2].props).toMatchObject({ strike: true, text: '删' });
    expect(runs[3].props).toMatchObject({ font: 'Courier New', shading: { fill: 'F2F2F2' } });
    expect(runs[3].props.text).toBe('code');
    expect(runs[4].props).toMatchObject({ color: '0563C1', text: '链' });
    expect(runs[4].props.underline).toBeDefined();
    expect(runs[5].props.break).toBe(1);
    expect(runs[6].props.text).toBe('[图片：图表]');
  });

  it('嵌套样式累积：加粗里套斜体', async () => {
    const blocks = await blocksOf('<p><strong><em>又粗又斜</em></strong></p>');
    const run = blocks[0].props.children[0];
    expect(run.props).toMatchObject({ bold: true, italics: true, text: '又粗又斜' });
  });
});

describe('word.js 有序列表编号', () => {
  it('每个顶层有序列表独立计数，重新从 1 开始', async () => {
    const blocks = await blocksOf('<ol><li>甲</li><li>乙</li></ol><ol><li>丙</li></ol>');
    const numbered = blocks.filter((b) => b.props.numbering);
    expect(numbered).toHaveLength(3);
    expect(numbered.map((b) => b.props.numbering.instance)).toEqual([1, 1, 2]);
    expect(numbered.map((b) => b.props.numbering.level)).toEqual([0, 0, 0]);
    expect(numbered[0].props.numbering.reference).toBe('md-ordered-list');
  });

  it('嵌套有序列表复用父编号实例并降一级', async () => {
    const blocks = await blocksOf('<ol><li>外层<ol><li>内层</li></ol></li></ol>');
    const numbered = blocks.filter((b) => b.props.numbering);
    expect(numbered.map((b) => b.props.numbering.instance)).toEqual([1, 1]);
    expect(numbered.map((b) => b.props.numbering.level)).toEqual([0, 1]);
  });

  it('无序列表不受编号计数影响，嵌套 bullet 逐级递增', async () => {
    const blocks = await blocksOf('<ol><li>有序</li></ol><ul><li>一<ul><li>二</li></ul></li></ul>');
    const bullets = blocks.filter((b) => b.props.bullet);
    expect(bullets.map((b) => b.props.bullet)).toEqual([{ level: 0 }, { level: 1 }]);
    // 后续再出现有序列表时，编号仍从 1 开始（ul 不消耗 instance）
    const blocks2 = await blocksOf('<ul><li>无序</li></ul><ol><li>有序</li></ol>');
    const numbered = blocks2.filter((b) => b.props.numbering);
    expect(numbered[0].props.numbering.instance).toBe(1);
  });
});

describe('word.js state 渲染上下文', () => {
  it('引用块内段落带左缩进与左侧竖线，退出后不残留', async () => {
    const blocks = await blocksOf('<blockquote><p>引用</p></blockquote><p>正文</p>');
    expect(blocks[0].props.indent).toEqual({ left: 400 });
    expect(blocks[0].props.border.left.color).toBe('409EFF');
    expect(blocks[1].props.indent).toBeUndefined();
    expect(blocks[1].props.border).toBeUndefined();
  });

  it('引用块上下文穿透嵌套列表', async () => {
    const blocks = await blocksOf('<blockquote><ul><li>引用列表</li></ul></blockquote>');
    const bulletPara = blocks.find((b) => b.props.bullet);
    expect(bulletPara.props.indent).toEqual({ left: 400 });
    expect(bulletPara.props.border.left.color).toBe('409EFF');
  });

  it('列表内其余块级节点继承列表上下文，兄弟分支不互相污染', async () => {
    const blocks = await blocksOf('<ul><li>文本<ul><li>嵌套</li></ul></li><li>第二个</li></ul>');
    const bullets = blocks.filter((b) => b.props.bullet);
    expect(bullets.map((b) => b.props.bullet.level)).toEqual([0, 1, 0]);
  });
});

describe('word.js registry toDocx 自定义节点', () => {
  it('自定义节点优先走 toDocx，产出参与文档顺序', async () => {
    registerTagComp('wx-chart', {
      toDocx: (props, api) => api.codeBlock('自定义图表'),
    });
    const blocks = await blocksOf('<p>前</p><wx-chart></wx-chart><p>后</p>');
    expect(blocks).toHaveLength(3);
    expect(blocks[1].props.shading).toEqual({ fill: 'F6F8FA' });
    expect(blocks[1].props.children[0].props.text).toBe('自定义图表');
    expect(textOf(blocks[0].props.children[0])).toBe('前');
    expect(textOf(blocks[2].props.children[0])).toBe('后');
  });

  it('异步 toDocx（含延迟）不打乱兄弟节点顺序', async () => {
    registerTagComp('wx-slow', {
      toDocx: async (props, api) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return api.codeBlock('慢速自定义块');
      },
    });
    const blocks = await blocksOf('<p>第一</p><wx-slow></wx-slow><p>第二</p>');
    expect(blocks).toHaveLength(3);
    expect(blocks[1].props.children[0].props.text).toBe('慢速自定义块');
    expect(textOf(blocks[0].props.children[0])).toBe('第一');
    expect(textOf(blocks[2].props.children[0])).toBe('第二');
  });

  it('多个异步自定义节点并行产出时仍按文档顺序拼接', async () => {
    registerTagComp('wx-slow-a', {
      toDocx: async (props, api) => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return api.codeBlock('A');
      },
    });
    registerTagComp('wx-slow-b', {
      toDocx: async (props, api) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return api.codeBlock('B');
      },
    });
    // B 先完成、A 后完成，但拼接顺序必须跟随文档顺序
    const blocks = await blocksOf('<wx-slow-a></wx-slow-a><wx-slow-b></wx-slow-b>');
    expect(blocks.map((b) => b.props.children[0].props.text)).toEqual(['A', 'B']);
  });

  it('data-lang 代码块注册项同样生效', async () => {
    registerCodeBlockComp('wx-lang', {
      resolve: (ctx) => ({ code: ctx.code }),
      toDocx: (props, api) => api.codeBlock(props.code),
    });
    const blocks = await blocksOf('<div data-lang="wx-lang" data-complete="1"><code>{"code":"图表配置"}</code></div>');
    expect(blocks[0].props.children[0].props.text).toBe('{"code":"图表配置"}');
  });

  it('toDocx 缺省时降级为原生文本兜底', async () => {
    registerTagComp('wx-plain', {});
    const blocks = await blocksOf('<wx-plain>兜底文本</wx-plain>');
    expect(kinds(blocks)).toEqual(['Paragraph']);
    expect(blocks[0].props.children[0].props.text).toBe('兜底文本');
  });
});

describe('word.js ECharts 导出尺寸自适应', () => {
  beforeEach(() => {
    renderEchartsDataUrl.mockClear();
    registerCodeBlockComp('wx-echarts-auto', {
      resolve: (ctx) => ({ option: JSON.parse(ctx.code) }),
      toDocx: (props, api) => api.renderEcharts(props.option),
    });
  });

  it('固定像素 matrix 按离屏宽度缩放并抬高画布，Word 图片按同比例缩放不截断', async () => {
    const code = JSON.stringify({ matrix: { left: 240, top: 50, width: 720, height: 720 } });
    const html = `<div data-lang="wx-echarts-auto" data-complete="1"><code>${code}</code></div>`;
    const blocks = await blocksOf(html);

    const [fittedOption, dims] = renderEchartsDataUrl.mock.calls[0];
    // 离屏宽 800 下 matrix 右边界不超画布，高度大于默认 400 以容纳矩阵高度
    expect(fittedOption.matrix.left + fittedOption.matrix.width).toBeLessThanOrEqual(800);
    expect(dims.width).toBe(800);
    expect(dims.height).toBeGreaterThan(600);

    const imageRun = blocks[0].props.children[0];
    const { width, height } = imageRun.props.transformation;
    expect(width).toBe(600);
    expect(height / width).toBeCloseTo(dims.height / dims.width, 2);
  });

  it('普通折线图按推导高度离屏渲染且图片比例一致；显式 opts.height 优先', async () => {
    const code = JSON.stringify({ series: [{ type: 'line', data: [1, 2] }] });
    const html = `<div data-lang="wx-echarts-auto" data-complete="1"><code>${code}</code></div>`;
    const blocks = await blocksOf(html);
    expect(renderEchartsDataUrl.mock.calls[0][1].height).toBe(380);
    expect(blocks[0].props.children[0].props.transformation).toEqual({ width: 600, height: 285 });

    registerTagComp('wx-echarts-fixed-h', {
      toDocx: (_props, api) => api.renderEcharts({ series: [{ type: 'bar' }] }, { height: 400, displayWidth: 500 }),
    });
    const fixedBlocks = await blocksOf('<wx-echarts-fixed-h></wx-echarts-fixed-h>');
    expect(renderEchartsDataUrl.mock.calls[1][1].height).toBe(400);
    expect(fixedBlocks[0].props.children[0].props.transformation).toEqual({ width: 500, height: 250 });
  });
});

describe('word.js 嵌套结构转换', () => {
  it('多层引用块逐层保留引用样式，退出后不残留', async () => {
    const blocks = await blocksOf(
      '<blockquote><blockquote><p>深层</p></blockquote><p>外层</p></blockquote><p>正文</p>',
    );

    expect(kinds(blocks)).toEqual(['Paragraph', 'Paragraph', 'Paragraph']);
    for (const block of blocks.slice(0, 2)) {
      expect(block.props.indent).toEqual({ left: 400 });
      expect(block.props.border.left.color).toBe('409EFF');
    }
    expect(blocks[2].props.indent).toBeUndefined();
    expect(blocks[2].props.border).toBeUndefined();
  });

  it('列表项内段落转行内，子列表与引用块按文档顺序跟在后面', async () => {
    const blocks = await blocksOf(
      '<ul><li><p>前缀</p><ul><li>子项</li></ul><blockquote><p>引文</p></blockquote></li></ul>',
    );

    expect(blocks).toHaveLength(3);
    expect(blocks[0].props.bullet).toEqual({ level: 0 });
    expect(textOf(blocks[0].props.children[0])).toBe('前缀');
    expect(blocks[1].props.bullet).toEqual({ level: 1 });
    expect(textOf(blocks[1].props.children[0])).toBe('子项');
    // 引用块继承列表层级上下文，但不继承 bullet
    expect(blocks[2].props.bullet).toBeUndefined();
    expect(blocks[2].props.indent).toEqual({ left: 400 });
    expect(textOf(blocks[2].props.children[0])).toBe('引文');
  });

  it('三层嵌套有序列表共享同一编号实例，层级逐级递增', async () => {
    const blocks = await blocksOf('<ol><li>一<ol><li>二<ol><li>三</li></ol></li></ol></li></ol>');

    const numbered = blocks.filter((b) => b.props.numbering);
    expect(numbered.map((b) => b.props.numbering.instance)).toEqual([1, 1, 1]);
    expect(numbered.map((b) => b.props.numbering.level)).toEqual([0, 1, 2]);
  });

  it('无序列表内嵌有序列表时内层独立编号', async () => {
    const blocks = await blocksOf('<ul><li>外层<ol><li>一</li><li>二</li></ol></li></ul>');

    const bullets = blocks.filter((b) => b.props.bullet);
    const numbered = blocks.filter((b) => b.props.numbering);
    expect(bullets.map((b) => b.props.bullet)).toEqual([{ level: 0 }]);
    expect(numbered.map((b) => b.props.numbering.instance)).toEqual([1, 1]);
    expect(numbered.map((b) => b.props.numbering.level)).toEqual([1, 1]);
  });

  it('表格收集 thead/tbody/tfoot 全部行，并保留单元格内行内样式', async () => {
    const blocks = await blocksOf(
      '<table><thead><tr><th>A</th></tr></thead>' +
        '<tbody><tr><td><strong>粗</strong><em>斜</em></td></tr></tbody>' +
        '<tfoot><tr><td>尾</td></tr></tfoot></table>',
    );

    const rows = blocks[0].props.rows;
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.props.tableHeader)).toEqual([true, false, false]);
    // TableRow → TableCell → Paragraph → TextRun[]
    const cellRuns = rows[1].props.children[0].props.children[0].props.children;
    expect(cellRuns.map((run) => run.props)).toMatchObject([
      { bold: true, text: '粗' },
      { italics: true, text: '斜' },
    ]);
    expect(textOf(rows[2].props.children[0].props.children[0].props.children[0])).toBe('尾');
  });

  it('链接/加粗/行内代码深层嵌套时样式累积', async () => {
    const blocks = await blocksOf('<p><a href="#"><strong><code>深</code></strong></a></p>');

    expect(blocks[0].props.children[0].props).toMatchObject({
      color: '0563C1',
      underline: {},
      bold: true,
      font: 'Courier New',
      text: '深',
    });
  });

  it('未识别的嵌套标签逐层递归展开为块级内容', async () => {
    const blocks = await blocksOf('<div><section><p>递归</p></section></div>');

    expect(kinds(blocks)).toEqual(['Paragraph']);
    expect(textOf(blocks[0].props.children[0])).toBe('递归');
  });
});

describe('word.js data 附件图片内嵌', () => {
  it('图片附件内嵌时不显式指定 type，交给 docx 按字节签名推断', async () => {
    const builder = await createDocxBuilder();
    const blocks = await builder.attachmentBlocks({
      type: 'data',
      name: 'photo.jpg',
      source: { type: 'base64', data: 'AQID', media_type: 'image/jpeg' },
    });

    expect(blocks).toHaveLength(1);
    const imageRun = blocks[0].props.children[0];
    expect(imageRun.kind).toBe('ImageRun');
    expect('type' in imageRun.props).toBe(false);
  });

  it('图片附件按真实宽高比计算高度，不固定 600×400', async () => {
    const builder = await createDocxBuilder();
    const blocks = await builder.attachmentBlocks({
      type: 'data',
      name: 'photo.png',
      source: { type: 'base64', data: PNG_100x50, media_type: 'image/png' },
    });

    const imageRun = blocks[0].props.children[0];
    expect(imageRun.props.transformation).toEqual({ width: 600, height: 300 });
  });
});

describe('word.js data 附件 OLE 嵌入', () => {
  it('非图片 base64 附件以 EmbeddedFileRun 嵌入为可打开的文件', async () => {
    const builder = await createDocxBuilder();
    const blocks = await builder.attachmentBlocks({
      type: 'data',
      name: '说明文档.pdf',
      source: { type: 'base64', data: 'JVBERi0=', media_type: 'application/pdf' },
    });

    expect(blocks).toHaveLength(1);
    const run = blocks[0].props.children[0];
    expect(run.kind).toBe('EmbeddedFileRun');
    expect(run.props.fileName).toBe('说明文档.pdf');
    expect(run.props.data).toBe('data:application/pdf;base64,JVBERi0=');
    expect(run.props.preview.type).toBe('png');
    expect(run.props.preview.data).toMatch(/^data:image\/png;base64,/);
    // 单测环境无 canvas，回退静态图标；真实浏览器会按文件名现场绘制预览图
    expect(run.props.transformation).toEqual({ width: 96, height: 96 });
    expect(run.props.displayAsIcon).toBe(true);
  });

  it('URL 附件先拉取再嵌入，文件名缺失时按媒体类型补扩展名', async () => {
    const builder = await createDocxBuilder();
    const fetchAttachment = jest.fn().mockResolvedValue('data:application/pdf;base64,JVBERi0=');
    const blocks = await builder.attachmentBlocks(
      {
        type: 'data',
        name: '链接文档',
        source: { type: 'url', url: '/mock/data/doc.pdf', media_type: 'application/pdf' },
      },
      fetchAttachment,
    );

    const run = blocks[0].props.children[0];
    expect(run.kind).toBe('EmbeddedFileRun');
    expect(fetchAttachment).toHaveBeenCalledWith('/mock/data/doc.pdf');
    expect(run.props.fileName).toBe('链接文档.pdf');
  });

  it('无有效数据时回退为占位行', async () => {
    const builder = await createDocxBuilder();
    const blocks = await builder.attachmentBlocks({
      type: 'data',
      name: '空.pdf',
      source: { type: 'base64', data: '', media_type: 'application/pdf' },
    });

    expect(blocks).toHaveLength(1);
    expect(blocks[0].props.children[0].kind).toBe('TextRun');
    expect(blocks[0].props.children[0].props.text).toContain('📎');
  });
});
