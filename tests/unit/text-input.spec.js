/**
 * TextInput 单测：聊天输入区的契约。
 *
 * 覆盖：
 * - 回车发送 / Shift+Enter 换行 / 输入后清空
 * - 附件 chips 展示、移除事件、发送时 data 块置顶并触发 clear-attachments
 * - sending / streaming / 加载中 / disabled 各相位下的发送按钮与中断行为
 * - 错误文案优先展示、接近 maxlength 时的计数提醒
 * - 自动聚焦：挂载 / 解除禁用 / focusKey 变化
 */
import { mount } from '@vue/test-utils';
import TextInput from '@/components/chat/TextInput.vue';
import { AppConnectionState, AppReplyPhase } from '@/constants/app-state';
import { flushPromises, elButtonStub } from './helpers/view';

// Scrollbar 继承 element-ui 的 ElScrollbar，测试环境不需要真实滚动容器
jest.mock('@/components/ui/Scrollbar.vue', () => ({
  name: 'Scrollbar',
  render(h) {
    return h('div', this.$slots.default);
  },
}));

const IconStub = {
  name: 'Icon',
  props: { icon: { type: String, required: true } },
  render(h) {
    return h('i', { attrs: { 'data-icon': this.icon } });
  },
};

const focusSpy = jest.fn();

const TextareaStub = {
  name: 'ElInput',
  props: {
    value: { type: String, default: '' },
    disabled: Boolean,
    placeholder: String,
  },
  methods: {
    focus() {
      focusSpy();
    },
  },
  render(h) {
    return h('textarea', {
      attrs: { disabled: this.disabled, placeholder: this.placeholder },
      domProps: { value: this.value },
      on: { input: (event) => this.$emit('input', event.target.value) },
    });
  },
};

function mountInput(propsData = {}) {
  return mount(TextInput, {
    propsData: { maxlength: 200, ...propsData },
    stubs: {
      Icon: IconStub,
      DotSpinner: true,
      'el-input': TextareaStub,
      'el-button': elButtonStub,
    },
  });
}

const attachment = (id, name, block) => ({ id, name, block });

describe('TextInput 发送', () => {
  it('回车发送文本块并清空输入，Shift+Enter 不发送', async () => {
    const wrapper = mountInput();
    const textarea = wrapper.find('textarea');

    await textarea.setValue('你好');
    expect(wrapper.find('.send-btn').attributes('disabled')).toBeUndefined();

    await textarea.trigger('keydown', { key: 'Enter', shiftKey: true });
    expect(wrapper.emitted('send')).toBeUndefined();

    await textarea.trigger('keydown', { key: 'Enter' });
    const blocks = wrapper.emitted('send')[0][0];
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: 'text', text: '你好' });
    expect(blocks[0].id).toBeTruthy();
    expect(wrapper.find('textarea').element.value).toBe('');
  });

  it('附件先 data 块后文本块，最后才是输入内容；发送后清空附件', async () => {
    const attachments = [
      attachment('a1', '图表', { id: 'b-data', type: 'data', source: { type: 'url', url: 'https://x' } }),
      attachment('a2', '引用文本', { id: 'b-text', type: 'text', text: '引用' }),
    ];
    const wrapper = mountInput({ attachments });

    expect(wrapper.text()).toContain('图表');
    expect(wrapper.text()).toContain('引用文本');

    await wrapper.find('textarea').setValue('提问');
    await wrapper.find('.send-btn').trigger('click');

    const blocks = wrapper.emitted('send')[0][0];
    expect(blocks.map((block) => block.type)).toEqual(['data', 'text', 'text']);
    expect(blocks[0].id).toBe('b-data');
    expect(blocks[1].id).toBe('b-text');
    expect(blocks[2]).toMatchObject({ type: 'text', text: '提问' });
    expect(wrapper.emitted('clear-attachments')).toHaveLength(1);
  });

  it('移除附件 chip 时按索引冒泡 remove-attachment', async () => {
    const wrapper = mountInput({
      attachments: [
        attachment('a1', '甲', { type: 'text', text: '甲' }),
        attachment('a2', '乙', { type: 'text', text: '乙' }),
      ],
    });

    const removeIcons = wrapper.findAll('[data-icon="lucide:x"]');
    expect(removeIcons).toHaveLength(2);

    await removeIcons.at(1).trigger('click');
    expect(wrapper.emitted('remove-attachment')[0]).toEqual([1]);
  });
});

describe('TextInput 相位与状态', () => {
  it('sending 阶段锁定发送，Enter 不发消息', async () => {
    const wrapper = mountInput({ phase: AppReplyPhase.SENDING });
    await wrapper.find('textarea').setValue('排队中');

    expect(wrapper.find('.send-btn').attributes('disabled')).toBeTruthy();
    await wrapper.find('.send-btn').trigger('click');
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter' });

    expect(wrapper.emitted('send')).toBeUndefined();
  });

  it('streaming 阶段点击发送按钮转为 interrupt', async () => {
    const wrapper = mountInput({ phase: AppReplyPhase.STREAMING });
    await wrapper.find('textarea').setValue('再来一条');

    expect(wrapper.find('.send-btn').attributes('disabled')).toBeUndefined();
    await wrapper.find('.send-btn').trigger('click');
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter' });

    expect(wrapper.emitted('interrupt')).toHaveLength(1);
    expect(wrapper.emitted('send')).toBeUndefined();
  });

  it('会话加载中禁用发送，已禁用时展示自定义占位文案', async () => {
    const loading = mountInput({ phase: AppConnectionState.LOADING });
    await loading.find('textarea').setValue('加载中也别发');
    expect(loading.find('.send-btn').attributes('disabled')).toBeTruthy();

    const disabled = mountInput({ disabled: true, disabledPlaceholder: '请先选择助手' });
    expect(disabled.find('textarea').attributes('placeholder')).toBe('请先选择助手');
    expect(disabled.find('.send-btn').attributes('disabled')).toBeTruthy();
  });

  it('错误文案优先展示，接近 maxlength 时计数变红', async () => {
    const wrapper = mountInput({ error: { message: '网络异常' }, maxlength: 10 });
    await wrapper.find('textarea').setValue('123456789');
    await flushPromises();

    expect(wrapper.text()).toContain('网络异常');
    const counter = wrapper.findAll('span').wrappers.find((node) => node.text() === '9/10');
    expect(counter).toBeTruthy();
    expect(counter.classes()).toContain('tw-text-red-500');
  });
});

describe('TextInput 自动聚焦', () => {
  beforeEach(() => {
    focusSpy.mockClear();
  });

  it('挂载且未禁用时默认聚焦输入框', async () => {
    mountInput();
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('禁用时不聚焦，解除禁用后自动聚焦', async () => {
    const wrapper = mountInput({ disabled: true });
    await flushPromises();
    expect(focusSpy).not.toHaveBeenCalled();

    await wrapper.setProps({ disabled: false });
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('focusKey 变化（请求聚焦）时自动聚焦', async () => {
    const wrapper = mountInput({ focusKey: 'a:1' });
    await flushPromises();
    focusSpy.mockClear();

    await wrapper.setProps({ focusKey: 'a:2' });
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(1);

    await wrapper.setProps({ focusKey: null });
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(2);
  });

  it('外部可通过 ref 调用 focus()（禁用时忽略）', async () => {
    const enabled = mountInput();
    await flushPromises();
    focusSpy.mockClear();

    enabled.vm.focus();
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(1);

    const disabled = mountInput({ disabled: true });
    await flushPromises();
    disabled.vm.focus();
    await flushPromises();
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });
});
