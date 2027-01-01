import { mount } from '@vue/test-utils';
import ChatContent from '@/components/chat/ChatContent.vue';

function mountContent({ msgs, phase = 'idle', error = null }) {
  return mount(ChatContent, {
    propsData: { msgs, phase, error },
    stubs: {
      MessageScroller: { template: '<div><slot /></div>' },
      ASMessageBubble: {
        name: 'ASMessageBubble',
        props: ['message', 'status', 'notice'],
        template: '<div />',
      },
      TextInput: {
        name: 'TextInput',
        props: ['error'],
        template: '<div />',
      },
      FlipCard: true,
      ConfirmCard: true,
      AskUserCard: true,
      SubagentHitlCard: true,
      TimeMarker: true,
      Spinner: true,
      ExportButton: true,
      WorkingDirectoryDialog: true,
      Icon: true,
      'el-button': true,
    },
  });
}

const baseMsg = {
  id: 'r1',
  name: 'agent',
  role: 'assistant',
  content: [],
  created_at: new Date().toISOString(),
  finished_at: new Date().toISOString(),
};

const rateLimitReply = {
  ...baseMsg,
  finished_reason: 'error',
  error: { type: 'rate_limit', message: 'Rate limit or quota exceeded — try again later.' },
};

describe('ChatContent 错误提醒与继续', () => {
  it('最后一条回复因 429 失败时展示 429 提示，点击继续发送「继续」', () => {
    const wrapper = mountContent({ msgs: [rateLimitReply] });
    expect(wrapper.text()).toContain('请求过于频繁');
    expect(wrapper.text()).toContain('429');
    expect(wrapper.find('span[title="Rate limit or quota exceeded — try again later."]').exists()).toBe(true);

    wrapper.find('button').trigger('click');
    const sent = wrapper.emitted('send');
    expect(sent).toHaveLength(1);
    expect(sent[0][0][0]).toMatchObject({ type: 'text', text: '继续' });
  });

  it('达到最大迭代次数提醒的继续按钮发送「继续」', () => {
    const wrapper = mountContent({ msgs: [{ ...baseMsg, finished_reason: 'exceed_max_iters' }] });
    expect(wrapper.text()).toContain('达到最大迭代次数');
    wrapper.find('button').trigger('click');
    expect(wrapper.emitted('send')[0][0][0]).toMatchObject({ type: 'text', text: '继续' });
  });

  it('非限流错误按 ErrorType 展示尾部提醒；非空闲相位不展示尾部提醒', () => {
    const upstream = mountContent({
      msgs: [{ ...baseMsg, finished_reason: 'error', error: { type: 'upstream', message: '上游服务错误' } }],
    });
    expect(upstream.text()).toContain('上游服务错误');
    expect(upstream.text()).not.toContain('请求过于频繁');
    expect(upstream.find('button').exists()).toBe(true);

    const streaming = mountContent({ msgs: [rateLimitReply], phase: 'streaming' });
    expect(streaming.text()).not.toContain('请求过于频繁');
    expect(streaming.find('button').exists()).toBe(false);
  });

  it('历史错误进入气泡 notice，最后一条的尾部提醒不进入气泡', () => {
    const wrapper = mountContent({
      msgs: [
        { ...rateLimitReply, id: 'r1' },
        { ...rateLimitReply, id: 'r2' },
      ],
    });
    const bubbles = wrapper.findAllComponents({ name: 'ASMessageBubble' });
    expect(bubbles).toHaveLength(2);
    expect(bubbles.at(0).props('notice')).toMatchObject({ title: '请求过于频繁', badge: '429' });
    expect(bubbles.at(0).props('notice').action).toBeUndefined();
    expect(bubbles.at(1).props('notice')).toBeNull();
    expect(bubbles.at(1).props('status')).toBeNull();
    expect(wrapper.text()).toContain('请求过于频繁');
  });

  it('用户发送失败在消息状态行显示「消息发送失败」，不渲染错误卡片', () => {
    const error = { message: '网络异常' };
    const failedUser = { ...baseMsg, id: 'u1', role: 'user', name: 'user', error };
    const wrapper = mountContent({
      msgs: [failedUser, { ...baseMsg, id: 'r2', finished_reason: 'completed' }],
    });
    const bubbles = wrapper.findAllComponents({ name: 'ASMessageBubble' });
    expect(bubbles.at(0).props('status')).toMatchObject({ text: '消息发送失败', tip: '网络异常', error: true });
    expect(wrapper.text()).not.toContain('发送失败');

    const noDetail = mountContent({
      msgs: [{ ...baseMsg, id: 'u2', role: 'user', name: 'user', error: { message: '' } }],
    });
    expect(noDetail.findComponent({ name: 'ASMessageBubble' }).props('status')).toMatchObject({
      text: '消息发送失败',
      tip: '消息未送达，请重试',
      error: true,
    });
  });

  it('交互层错误原样透传给输入框，用户发送失败不进入输入框', () => {
    const error = { status: 500, message: 'Internal Server Error' };
    const wrapper = mountContent({ msgs: [baseMsg], error });
    expect(wrapper.findComponent({ name: 'TextInput' }).props('error')).toEqual(error);

    const failedUser = { ...baseMsg, id: 'u1', role: 'user', name: 'user', error: { message: '网络异常' } };
    const failed = mountContent({ msgs: [failedUser] });
    expect(failed.findComponent({ name: 'TextInput' }).props('error')).toBeNull();
  });
});
