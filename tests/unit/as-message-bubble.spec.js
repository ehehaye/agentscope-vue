import { shallowMount } from '@vue/test-utils';
import ASMessageBubble from '@/components/chat/ASMessageBubble.vue';

const userMsg = {
  id: 'u1',
  role: 'user',
  name: 'user',
  content: [{ id: 't1', type: 'text', text: 'hello' }],
  created_at: new Date().toISOString(),
  finished_at: new Date().toISOString(),
};

const ChatErrorNoticeStub = {
  name: 'ChatErrorNotice',
  props: ['notice'],
  template: '<div />',
};

function mountBubble(options = {}) {
  const { status = null, notice = null, message = userMsg } = options || {};
  return shallowMount(ASMessageBubble, {
    propsData: { status, notice, message },
    // Element UI 未在测试环境注册，按钮与本用例无关，直接 stub 掉。
    stubs: { 'el-button': true, ChatErrorNotice: ChatErrorNoticeStub },
  });
}

describe('ASMessageBubble 发送状态', () => {
  it('POST 在途时显示发送中', () => {
    const wrapper = mountBubble({ status: { text: '发送中…', tip: '' } });
    expect(wrapper.text()).toContain('发送中');
    expect(wrapper.text()).not.toContain('等待模型响应');
  });

  it('已受理、等待回复时显示提示与说明', () => {
    const wrapper = mountBubble({
      status: {
        text: '等待模型响应…',
        tip: '模型尚未开始回复。此期间刷新或切换会话，这条消息可能还未出现在历史里。',
      },
    });
    expect(wrapper.text()).toContain('等待模型响应');
    expect(wrapper.find('[title]').attributes('title')).toContain('还未出现在历史里');
  });

  it('发送失败时在状态位置显示「消息发送失败」与错误提示', () => {
    const wrapper = mountBubble({ status: { text: '消息发送失败', tip: '网络异常', error: true } });
    expect(wrapper.text()).toContain('消息发送失败');
    expect(wrapper.find('[title]').attributes('title')).toBe('网络异常');
  });

  it('模型开始回复后不再展示状态', () => {
    const wrapper = mountBubble(null);
    expect(wrapper.text()).not.toContain('发送中');
    expect(wrapper.text()).not.toContain('等待模型响应');
    expect(wrapper.find('[title]').exists()).toBe(false);
  });

  it('气泡内错误提示经 notice prop 透传给 ChatErrorNotice', () => {
    const notice = { tone: 'danger', icon: 'lucide:triangle-alert', title: '回复出错', description: '上游服务错误' };
    const wrapper = mountBubble({ message: { ...userMsg, role: 'assistant', name: 'agent' }, notice });
    expect(wrapper.findComponent({ name: 'ChatErrorNotice' }).props('notice')).toEqual(notice);
  });

  it('音频块只在工具栏内联播放，不进 data 卡片区', () => {
    const wrapper = mountBubble({
      message: {
        ...userMsg,
        role: 'assistant',
        name: 'agent',
        content: [
          {
            id: 'a1',
            type: 'data',
            name: 'voice.mp3',
            source: { type: 'url', url: '/media/voice.mp3', media_type: 'audio/mpeg' },
          },
        ],
      },
    });

    // 音频块不落入 data 卡片区（ASBlock 不渲染），但内联播放器存在
    expect(wrapper.findComponent({ name: 'ASBlock' }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'AudioInlineControl' }).exists()).toBe(true);
  });
});
