import { marked } from 'marked';
import hljs from 'highlight.js/lib/common';
import { escapeHtml } from '@/utils/html';

export const MARKED_OPTIONS = { breaks: true, gfm: true };

const renderer = {
  blockquote(token) {
    const inner = this.parser.parse(token.tokens);
    return `<blockquote class="md-blockquote" data-comp="blockquote">${inner}</blockquote>`;
  },

  code({ text, lang, raw }) {
    const language = hljs.getLanguage(lang) ? lang : 'plaintext';
    const highlighted = hljs.highlight(text, { language }).value;
    // 语言栏始终渲染（未指定语言时回退 plaintext）：语言栏是操作按钮的落位区，
    // 缺栏时按钮会绝对定位压到代码首行上
    const langTag = `<div class="md-code-lang">${escapeHtml(lang || language)}</div>`;
    const lines = text.split('\n');
    const lineNumbers = lines.map((_, i) => `<span>${i + 1}</span>`).join('');
    // 未完全闭合的 code 可能混入反引号，完整性无法确认
    const lastLine = (raw || '').trimEnd().split('\n').pop().trim();
    const complete = /^(`{3,}|~{3,})/.test(lastLine);
    // 包裹层标记 code-block 而非 code：内层 <code>（无标记）按 tagName 匹配时不会与块级注册相撞
    return `<div class="md-code-wrapper" data-comp="code-block" data-lang="${escapeHtml(lang || language)}" data-complete="${~~complete}">${langTag}<div class="md-code-scroll"><div class="md-code-lines">${lineNumbers}</div><pre class="md-pre"><code class="md-code hljs language-${language}">${highlighted}</code></pre></div></div>`;
  },

  codespan({ text }) {
    return `<code class="md-code" data-comp="codespan">${escapeHtml(text)}</code>`;
  },

  heading({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    return `<h${depth} class="md-h${depth}" data-comp="heading">${text}</h${depth}>`;
  },

  hr() {
    return '<hr class="md-hr" data-comp="hr" />';
  },

  image({ href, title, text }) {
    return `<img class="md-img" data-comp="image" src="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ''} alt="${escapeHtml(text)}" />`;
  },

  link({ href, title, text }) {
    return `<a class="md-link" data-comp="link" href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${text}</a>`;
  },

  list(token) {
    const tag = token.ordered ? 'ol' : 'ul';
    const start = token.ordered && token.start !== 1 ? ` start="${token.start}"` : '';
    const items = token.items.map((item) => this.listitem(item)).join('');
    return `<${tag} class="md-list" data-comp="list"${start}>${items}</${tag}>`;
  },

  listitem(token) {
    const inner = this.parser.parse(token.tokens);
    return `<li class="md-li" data-comp="listitem">${inner}</li>`;
  },

  paragraph({ tokens }) {
    const inner = this.parser.parseInline(tokens);
    return `<p class="md-p" data-comp="paragraph">${inner}</p>`;
  },

  table(token) {
    const header = `<tr>${token.header.map((cell) => this.tablecell(cell)).join('')}</tr>`;

    const body = token.rows.map((row) => `<tr>${row.map((cell) => this.tablecell(cell)).join('')}</tr>`).join('');

    return `
      <table class="md-table" data-comp="table">
        <thead>${header}</thead>
        <tbody>${body}</tbody>
      </table>
    `;
  },

  tablerow(token) {
    return `<tr class="md-tr" data-comp="tablerow">${token.map((cell) => this.tablecell(cell)).join('')}</tr>`;
  },

  tablecell(token) {
    const tag = token.header ? 'th' : 'td';
    return `<${tag} class="md-${tag}" data-comp="tablecell">${this.parser.parseInline(token.tokens)}</${tag}>`;
  },
};

marked.use({ renderer });
marked.setOptions(MARKED_OPTIONS);

export { marked };
