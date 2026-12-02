import { shallowMount } from '@vue/test-utils';
import ASMessageBubble from '@/components/chat/ASMessageBubble.vue';

function mountBubble(pending) {
  return shallowMount(ASMessageBubble, {
    propsData: {
      pending,
      message: {
        id: 'u1',
        role: 'user',
        name: 'user',
        content: [{ id: 't1', type: 'text', text: 'hello' }],
        created_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      },
    },
    // Element UI 未在测试环境注册，按钮与本用例无关，直接 stub 掉。
    stubs: { 'el-button': true },
  });
}

describe('ASMessageBubble 发送状态', () => {
  it('POST 在途时显示发送中', () => {
    const wrapper = mountBubble({ text: '发送中…', tip: '' });
    expect(wrapper.text()).toContain('发送中');
    expect(wrapper.text()).not.toContain('等待模型响应');
  });

  it('已受理、等待回复时显示提示与说明', () => {
    const wrapper = mountBubble({
      text: '等待模型响应…',
      tip: '模型尚未开始回复。此期间刷新或切换会话，这条消息可能还未出现在历史里。',
    });
    expect(wrapper.text()).toContain('等待模型响应');
    expect(wrapper.find('[title]').attributes('title')).toContain('还未出现在历史里');
  });

  it('模型开始回复后不再展示状态', () => {
    const wrapper = mountBubble(null);
    expect(wrapper.text()).not.toContain('发送中');
    expect(wrapper.text()).not.toContain('等待模型响应');
    expect(wrapper.find('[title]').exists()).toBe(false);
  });
});
