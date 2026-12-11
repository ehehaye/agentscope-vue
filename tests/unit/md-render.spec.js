/**
 * md/render.js 单测：「Markdown → 消毒 HTML」共享入口。
 *
 * marked 配置（md-* 类名、代码块 data-lang）已由 md-markdown-renderer.spec
 * 经组件挂载覆盖，这里补 render.js 自身的边界：空输入、remend 补全、
 * DOMPurify 消毒语义（script/事件剥离、data-* 属性保留）。
 */

import { renderMarkdownToHtml, sanitizeMarkdownHtml, SANITIZE_OPTIONS } from '@/components/md/render';

describe('renderMarkdownToHtml', () => {
  it('空输入直接返回空串', () => {
    expect(renderMarkdownToHtml('')).toBe('');
    expect(renderMarkdownToHtml(undefined)).toBe('');
    expect(renderMarkdownToHtml(null)).toBe('');
  });

  it('Markdown 渲染为带 md-* 类名与 data-comp 标记的 HTML', () => {
    const html = renderMarkdownToHtml('# 标题\n\n**加粗**');
    expect(html).toContain('<h1 class="md-h1" data-comp="heading">标题</h1>');
    expect(html).toContain('<p class="md-p" data-comp="paragraph">');
    expect(html).toContain('<strong>加粗</strong>');
  });

  it('remend 补全未闭合的 Markdown 强调语法', () => {
    const html = renderMarkdownToHtml('前文 **未闭合');
    expect(html).toContain('<strong>未闭合</strong>');
  });

  it('未闭合代码块标记 data-complete="0"，供导出层降级为纯文本', () => {
    const html = renderMarkdownToHtml('```js\nconst a = 1;');
    expect(html).toContain('md-code-wrapper');
    // remend 不补代码块围栏：未闭合时 lang 保留、complete 标记为 0
    expect(html).toContain('data-lang="js"');
    expect(html).toContain('data-complete="0"');
  });
});

describe('sanitizeMarkdownHtml', () => {
  it('剥离 script 标签但保留正常文本', () => {
    const html = sanitizeMarkdownHtml('<script>alert(1)</script><p>正文</p>');
    expect(html).not.toContain('<script');
    expect(html).toContain('正文');
  });

  it('剥离内联事件属性', () => {
    const html = sanitizeMarkdownHtml('<p onclick="hack()">x</p>');
    expect(html).not.toContain('onclick');
  });

  it('按 SANITIZE_OPTIONS 保留 data-* 属性（自定义节点识别依赖）', () => {
    const html = sanitizeMarkdownHtml('<div data-lang="echarts" data-complete="1">x</div>');
    expect(html).toContain('data-lang="echarts"');
    expect(html).toContain('data-complete="1"');
  });

  it('消毒选项仅放行 data-* 属性', () => {
    expect(SANITIZE_OPTIONS).toEqual({ ALLOW_DATA_ATTR: true });
  });
});
