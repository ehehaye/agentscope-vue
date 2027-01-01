import { mount } from '@vue/test-utils';
import MarkdownRenderer from '@/components/md/MarkdownRenderer.vue';
import TextNodeRenderer from '@/components/md/TextNodeRenderer.vue';
// 触发 md/registry 注册（md-code → MdCodeBlock、echarts），与 App 启动行为一致
import '@/plugins/md-components';

/**
 * 首次渲染同步执行，之后按渲染间隔合并解析；
 * 内容更新相关用例用假定时器推进到下一次解析。
 * 测试环境不装 element-ui，CopyButton/FullscreenButton 内部的 el-button 用原生 button 桩代替。
 * MdCodeBlock 经 registry 以异步组件注册（动态 import），相关用例需先 flushPromises 等解析完成。
 */
const render = (content, props = {}) =>
  mount(MarkdownRenderer, {
    propsData: { content, ...props },
    stubs: {
      'el-button': {
        template: '<button class="el-button" type="button"><slot /></button>',
      },
    },
  });

async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('MarkdownRenderer 基础结构', () => {
  it('始终渲染根容器，空内容不产生节点', () => {
    const wrapper = render('');
    expect(wrapper.find('.markdown-renderer').exists()).toBe(true);
    expect(wrapper.find('.markdown-renderer').text()).toBe('');
    expect(wrapper.vm.astTree).toEqual([]);
  });

  it('渲染段落与行内样式', () => {
    const wrapper = render('hello **world**');
    expect(wrapper.find('p.md-p').exists()).toBe(true);
    expect(wrapper.find('p.md-p').html()).toContain('<strong>world</strong>');
  });

  it('默认（非 streaming）文本直接走文本 vnode，不创建 TextNodeRenderer 实例', () => {
    const wrapper = render('plain **bold** text');
    expect(wrapper.text()).toBe('plain bold text');
    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(false);
  });

  it('streaming 结束后无选区时切回纯文本 vnode', async () => {
    const wrapper = render('hello', { streaming: true });
    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(true);
    const spy = jest.spyOn(window, 'getSelection').mockReturnValue({ rangeCount: 0, getRangeAt: jest.fn() });

    await wrapper.setProps({ streaming: false });

    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(false);
    expect(wrapper.text()).toBe('hello');
    spy.mockRestore();
  });

  it('streaming 结束后选区落在本组件内时保留 TextNodeRenderer 与 Text 节点', async () => {
    const wrapper = render('hello', { streaming: true });
    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(true);
    const textNode = wrapper.find('p.md-p').element.firstChild;
    expect(textNode.nodeType).toBe(Node.TEXT_NODE);
    const root = wrapper.find('.markdown-renderer').element;
    const intersectsNode = jest.fn((el) => el === root);
    const spy = jest
      .spyOn(window, 'getSelection')
      .mockReturnValue({ rangeCount: 1, getRangeAt: () => ({ intersectsNode }) });

    await wrapper.setProps({ streaming: false });

    expect(intersectsNode).toHaveBeenCalledWith(root);
    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(true);
    expect(wrapper.find('p.md-p').element.firstChild).toBe(textNode);
    expect(textNode.data).toBe('hello');
    expect(wrapper.text()).toBe('hello');
    spy.mockRestore();
  });

  it('streaming 结束后选区在本组件外时切回纯文本 vnode', async () => {
    const wrapper = render('hello', { streaming: true });
    const spy = jest
      .spyOn(window, 'getSelection')
      .mockReturnValue({ rangeCount: 1, getRangeAt: () => ({ intersectsNode: () => false }) });

    await wrapper.setProps({ streaming: false });

    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(false);
    expect(wrapper.text()).toBe('hello');
    spy.mockRestore();
  });
});

describe('MarkdownRenderer 块级元素', () => {
  it('标题带层级类名', () => {
    const wrapper = render('# Title');
    expect(wrapper.find('h1.md-h1').text()).toBe('Title');
  });

  it('列表使用 md-list / md-li 类名', () => {
    const wrapper = render('- a\n- b');
    expect(wrapper.find('ul.md-list').exists()).toBe(true);
    expect(wrapper.findAll('li.md-li')).toHaveLength(2);
  });

  it('有序列表从指定序号开始', () => {
    const wrapper = render('3. c\n4. d');
    const ol = wrapper.find('ol.md-list');
    expect(ol.exists()).toBe(true);
    expect(ol.attributes('start')).toBe('3');
  });

  it('引用块与分割线', () => {
    const quote = render('> note');
    expect(quote.find('blockquote.md-blockquote').text()).toContain('note');

    const hr = render('---');
    expect(hr.find('hr.md-hr').exists()).toBe(true);
  });

  it('表格带 md-table / md-th / md-td 类名', () => {
    const wrapper = render('| a | b |\n| - | - |\n| 1 | 2 |');
    expect(wrapper.find('table.md-table').exists()).toBe(true);
    expect(wrapper.findAll('th.md-th')).toHaveLength(2);
    expect(wrapper.findAll('td.md-td')).toHaveLength(2);
  });

  it('链接与图片带对应类名并转义属性', () => {
    const wrapper = render('[site](http://example.com "标题") ![alt](http://img.png)');
    const link = wrapper.find('a.md-link');
    expect(link.attributes('href')).toBe('http://example.com');
    expect(link.attributes('title')).toBe('标题');

    const img = wrapper.find('img.md-img');
    expect(img.attributes('src')).toBe('http://img.png');
    expect(img.attributes('alt')).toBe('alt');
  });
});

describe('MarkdownRenderer 代码块', () => {
  it('代码块渲染带语言、行号、高亮与操作按钮', async () => {
    const wrapper = render('```js\nconst a = 1;\n```');
    // MdCodeBlock 是异步组件，等动态 import 解析并触发重渲染后再断言
    await flushPromises();
    await wrapper.vm.$nextTick();
    const box = wrapper.find('.md-code-wrapper');
    expect(box.exists()).toBe(true);
    expect(box.attributes('data-lang')).toBe('js');
    expect(box.attributes('data-complete')).toBe('1');
    expect(box.find('.md-code-lang').text()).toBe('js');
    expect(box.findAll('.md-code-lines span').length).toBeGreaterThan(0);
    expect(box.find('pre.md-pre code.hljs').exists()).toBe(true);
    expect(box.findAll('.md-code-actions button')).toHaveLength(2);
  });

  it('未指定语言的代码块也渲染语言栏（回退 plaintext，供操作按钮落位）', async () => {
    const wrapper = render('```\nconst a = 1;\n```');
    await flushPromises();
    await wrapper.vm.$nextTick();
    const box = wrapper.find('.md-code-wrapper');
    expect(box.attributes('data-lang')).toBe('plaintext');
    expect(box.find('.md-code-lang').text()).toBe('plaintext');
  });

  it('行内代码使用 md-code 类名', () => {
    const wrapper = render('use `npm install` now');
    expect(wrapper.find('code.md-code').text()).toBe('npm install');
  });
});

describe('MarkdownRenderer 安全与更新', () => {
  it('移除 script 等危险内容', () => {
    const wrapper = render('safe\n\n<script>alert(1)</script>');
    expect(wrapper.html()).not.toContain('<script');
    expect(wrapper.text()).toContain('safe');
  });

  it('content 变化后按渲染间隔重新解析并渲染', async () => {
    jest.useFakeTimers();
    const wrapper = render('first');
    expect(wrapper.text()).toContain('first');

    await wrapper.setProps({ content: 'second **bold**' });
    // 间隔未到，仍显示旧内容
    expect(wrapper.text()).toContain('first');

    jest.advanceTimersByTime(200);
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('second');
    expect(wrapper.find('strong').text()).toBe('bold');
    jest.useRealTimers();
  });

  it('结构共享：内容未变的顶层节点复用旧对象，变化的节点被替换', async () => {
    jest.useFakeTimers();
    const wrapper = render('# Title\n\nfirst paragraph');
    const prevTree = wrapper.vm.astTree;
    expect(prevTree.length).toBeGreaterThan(1);

    await wrapper.setProps({ content: '# Title\n\nfirst paragraph\n\nsecond paragraph' });
    jest.advanceTimersByTime(200);
    await wrapper.vm.$nextTick();

    const nextTree = wrapper.vm.astTree;
    // 同下标节点内容一致 → 引用不变（NodeRenderer 的 props 浅比较因此跳过更新）
    expect(nextTree[0]).toBe(prevTree[0]);
    expect(nextTree[1]).toBe(prevTree[1]);
    // 尾部新增段落 → 节点数增加，新节点是新对象
    expect(nextTree.length).toBe(prevTree.length + 1);
    expect(wrapper.text()).toContain('second paragraph');
    jest.useRealTimers();
  });

  it('结构共享：中间块变化时，其后的未变块仍复用旧引用', async () => {
    jest.useFakeTimers();
    const wrapper = render('# Title\n\nfirst paragraph\n\nlast paragraph');
    const prevTree = wrapper.vm.astTree;
    expect(prevTree.length).toBe(3);

    await wrapper.setProps({ content: '# Title\n\nfirst paragraph edited\n\nlast paragraph' });
    jest.advanceTimersByTime(200);
    await wrapper.vm.$nextTick();

    const nextTree = wrapper.vm.astTree;
    // 逐位对齐：变化的中间块被替换，前后未变块引用不变
    expect(nextTree[0]).toBe(prevTree[0]);
    expect(nextTree[1]).not.toBe(prevTree[1]);
    expect(nextTree[2]).toBe(prevTree[2]);
    expect(wrapper.text()).toContain('first paragraph edited');
    jest.useRealTimers();
  });

  it('销毁时清理未执行的渲染定时器', async () => {
    jest.useFakeTimers();
    const wrapper = render('text');

    await wrapper.setProps({ content: 'text more' });
    expect(jest.getTimerCount()).toBeGreaterThan(0);

    wrapper.destroy();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });
});
