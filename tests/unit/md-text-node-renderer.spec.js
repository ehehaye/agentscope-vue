import { mount } from '@vue/test-utils';
import TextNodeRenderer from '@/components/md/TextNodeRenderer.vue';

describe('TextNodeRenderer', () => {
  let rafCallback;

  beforeEach(() => {
    rafCallback = null;
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallback = cb;
      return 1;
    });
    jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {
      rafCallback = null;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const flushRaf = () => {
    const cb = rafCallback;
    rafCallback = null;
    if (cb) cb();
  };

  const create = (data) => {
    const wrapper = mount(TextNodeRenderer, { propsData: { data } });
    return { wrapper, textNode: wrapper.vm.$el };
  };

  it('挂载时立即同步文本，渲染为 Text 节点', () => {
    const { textNode } = create('hello');
    expect(textNode.nodeType).toBe(Node.TEXT_NODE);
    expect(textNode.data).toBe('hello');
  });

  it('尾部追加在下一帧用 appendData 写增量，并复用同一 Text 节点', async () => {
    const { wrapper, textNode } = create('hello');
    const appendSpy = jest.spyOn(textNode, 'appendData');

    await wrapper.setProps({ data: 'hello world' });
    expect(appendSpy).not.toHaveBeenCalled();

    flushRaf();
    expect(appendSpy).toHaveBeenCalledWith(' world');
    expect(wrapper.vm.$el).toBe(textNode);
    expect(textNode.data).toBe('hello world');
  });

  it('非追加更新只替换公共前后缀之间的变化区间', async () => {
    const { wrapper, textNode } = create('hello world');
    const replaceSpy = jest.spyOn(textNode, 'replaceData');

    await wrapper.setProps({ data: 'hello vue' });
    flushRaf();

    expect(replaceSpy).toHaveBeenCalledWith(6, 5, 'vue');
    expect(textNode.data).toBe('hello vue');
  });

  it('无公共前后缀时整段覆写', async () => {
    const { wrapper, textNode } = create('abc');
    const replaceSpy = jest.spyOn(textNode, 'replaceData');

    await wrapper.setProps({ data: 'xyz' });
    flushRaf();

    expect(replaceSpy).not.toHaveBeenCalled();
    expect(textNode.data).toBe('xyz');
  });

  it('替换跨代理对的变化后仍得到完整 emoji', async () => {
    const { wrapper, textNode } = create('a😀b');
    const replaceSpy = jest.spyOn(textNode, 'replaceData');

    await wrapper.setProps({ data: 'a😁b' });
    flushRaf();

    expect(replaceSpy).toHaveBeenCalled();
    expect(textNode.data).toBe('a😁b');
  });

  it('跨增量补齐代理对后得到完整 emoji', async () => {
    const { wrapper, textNode } = create('hi \uD83D');

    await wrapper.setProps({ data: 'hi \uD83D\uDE00' });
    flushRaf();

    expect(textNode.data).toBe('hi 😀');
  });

  it('同一帧内多次更新合并为一次同步', async () => {
    const { wrapper, textNode } = create('a');
    const appendSpy = jest.spyOn(textNode, 'appendData');

    await wrapper.setProps({ data: 'ab' });
    await wrapper.setProps({ data: 'abc' });

    expect(global.requestAnimationFrame).toHaveBeenCalledTimes(2);
    expect(global.cancelAnimationFrame).toHaveBeenCalledTimes(1);

    flushRaf();
    expect(appendSpy).toHaveBeenCalledTimes(1);
    expect(appendSpy).toHaveBeenCalledWith('bc');
    expect(textNode.data).toBe('abc');
  });

  it('卸载时取消待执行的 rAF，不再写 DOM', async () => {
    const { wrapper, textNode } = create('a');

    await wrapper.setProps({ data: 'ab' });
    wrapper.destroy();

    expect(global.cancelAnimationFrame).toHaveBeenCalled();
    expect(textNode.data).toBe('a');
  });
});
