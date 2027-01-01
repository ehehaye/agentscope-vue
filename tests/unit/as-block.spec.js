import { mount } from '@vue/test-utils';
import ASBlock from '@/components/chat/ASBlock.vue';
import TextNodeRenderer from '@/components/md/TextNodeRenderer.vue';

describe('ASBlock streaming 模式', () => {
  const baseText = {
    id: 't1',
    type: 'text',
    text: 'hello',
    created_at: '2027-01-01T00:00:00.000Z',
  };

  it('流式中的文本块开启 streaming，结束后无选区时切回纯文本', async () => {
    const wrapper = mount(ASBlock, { propsData: { block: baseText } });
    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(true);
    const spy = jest.spyOn(window, 'getSelection').mockReturnValue({ rangeCount: 0, getRangeAt: jest.fn() });

    await wrapper.setProps({
      block: { ...baseText, finished_at: '2027-01-01T00:00:01.000Z' },
    });

    expect(wrapper.findComponent(TextNodeRenderer).exists()).toBe(false);
    expect(wrapper.text()).toContain('hello');
    spy.mockRestore();
  });
});
