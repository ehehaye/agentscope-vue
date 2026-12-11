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

jest.mock('@/components/md/render', () => ({
  renderMarkdownToHtml: jest.fn((markdown) => markdown),
}));

jest.mock('@/components/echarts/image', () => ({
  renderEchartsDataUrl: jest.fn(() => 'data:image/png;base64,ZWNobWFyaw=='),
}));

jest.mock('@/utils/file', () => ({
  triggerDownload: jest.fn(),
}));

const { createDocxBuilder } = require('@/utils/word');
const { registerTagComp, registerCodeBlockComp } = require('@/components/md/registry');

// 传入的即消毒后的 HTML，经 parseDocument 解析后交给转换器
async function blocksOf(html) {
  const builder = await createDocxBuilder();
  return builder.markdownBlocks(html);
}

const kinds = (blocks) => blocks.map((b) => b.kind);
const textOf = (run) => run.props.text;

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
