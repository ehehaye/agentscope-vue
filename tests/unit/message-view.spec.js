import { resolveMessageView } from '@/components/chat/message-view';
import { AppReplyPhase } from '@/constants/app-state';

const baseMsg = {
  id: 'm1',
  name: 'agent',
  role: 'assistant',
  content: [],
  created_at: '2027-01-01T00:00:00.000Z',
  finished_at: '2027-01-01T00:00:01.000Z',
};

const userMsg = { ...baseMsg, id: 'u1', role: 'user', name: 'user' };

describe('resolveMessageView / 用户消息状态行', () => {
  it('最后一条用户消息按相位给出发送中 / 等待模型响应，其余为空', () => {
    expect(resolveMessageView(userMsg, { isLast: true, phase: AppReplyPhase.SENDING }).status).toEqual({
      text: '发送中…',
      tip: '',
    });
    const waiting = resolveMessageView(userMsg, { isLast: true, phase: AppReplyPhase.STREAMING }).status;
    expect(waiting.text).toBe('等待模型响应…');
    expect(waiting.tip).toContain('还未出现在历史里');

    expect(resolveMessageView(userMsg, { isLast: true, phase: AppReplyPhase.IDLE }).status).toBeNull();
    expect(resolveMessageView(userMsg, { isLast: false, phase: AppReplyPhase.SENDING }).status).toBeNull();
  });

  it('发送失败优先于相位且不依赖是否为最后一条，无文案时给出兜底提示', () => {
    const failed = { ...userMsg, error: { status: 0, message: '网络异常' } };
    expect(resolveMessageView(failed, { isLast: false, phase: AppReplyPhase.STREAMING }).status).toEqual({
      text: '消息发送失败',
      tip: '网络异常',
      error: true,
    });

    const noDetail = resolveMessageView(
      { ...userMsg, error: { message: '' } },
      { isLast: true, phase: AppReplyPhase.IDLE },
    );
    expect(noDetail.status).toEqual({ text: '消息发送失败', tip: '消息未送达，请重试', error: true });
  });

  it('用户消息不产生气泡内提示或尾部提醒（含 429 发送失败）', () => {
    const failed = { ...userMsg, error: { status: 429, message: 'Too Many Requests' } };
    const view = resolveMessageView(failed, { isLast: true, phase: AppReplyPhase.IDLE });
    expect(view.notice).toBeNull();
    expect(view.alert).toBeNull();
  });
});

describe('resolveMessageView / 助手回复提示', () => {
  const emptyView = { status: null, notice: null, alert: null };

  it('正常回复与空消息不产生任何提示', () => {
    expect(resolveMessageView({ ...baseMsg, finished_reason: 'completed' }, { isLast: true })).toEqual(emptyView);
    expect(resolveMessageView(null, { isLast: true })).toEqual(emptyView);
  });

  it('回复中断在气泡内以弱提示展示（最后一条与历史一致），无尾部提醒', () => {
    for (const isLast of [true, false]) {
      const view = resolveMessageView(
        { ...baseMsg, finished_reason: 'interrupted' },
        { isLast, phase: AppReplyPhase.IDLE },
      );
      expect(view.notice).toEqual({ subtle: true, icon: 'lucide:ban', title: '回复已中断' });
      expect(view.alert).toBeNull();
    }
  });

  it('历史错误在气泡内展示：429 使用专属文案与徽标无继续，其它为通用「回复出错」', () => {
    const rate = resolveMessageView(
      {
        ...baseMsg,
        finished_reason: 'error',
        error: { type: 'rate_limit', message: 'Rate limit or quota exceeded' },
      },
      { isLast: false },
    );
    expect(rate.notice).toMatchObject({
      tone: 'warning',
      title: '请求过于频繁',
      badge: '429',
      tooltip: 'Rate limit or quota exceeded',
    });
    expect(rate.notice.action).toBeUndefined();
    expect(rate.alert).toBeNull();

    const upstream = resolveMessageView(
      { ...baseMsg, finished_reason: 'error', error: { type: 'upstream', message: '502 Bad Gateway' } },
      { isLast: false },
    );
    expect(upstream.notice).toMatchObject({ tone: 'danger', title: '回复出错', description: '502 Bad Gateway' });
    expect(upstream.notice.action).toBeUndefined();

    const noMessage = resolveMessageView({ ...baseMsg, finished_reason: 'error', error: null }, { isLast: false });
    expect(noMessage.notice.description).toBe('未知错误');
  });

  it('最后一条助手消息的错误交给尾部提醒，气泡内不再重复', () => {
    const rate = resolveMessageView(
      {
        ...baseMsg,
        finished_reason: 'error',
        error: { type: 'rate_limit', message: 'Rate limit or quota exceeded' },
      },
      { isLast: true, phase: AppReplyPhase.IDLE },
    );
    expect(rate.notice).toBeNull();
    expect(rate.alert).toMatchObject({ tone: 'warning', title: '请求过于频繁', badge: '429', action: '继续' });
    expect(rate.alert.tooltip).toBe('Rate limit or quota exceeded');

    const upstream = resolveMessageView(
      { ...baseMsg, finished_reason: 'error', error: { type: 'upstream', message: '503 Service Unavailable' } },
      { isLast: true, phase: AppReplyPhase.IDLE },
    );
    expect(upstream.notice).toBeNull();
    expect(upstream.alert).toMatchObject({
      title: '上游服务错误',
      description: '503 Service Unavailable',
      action: '继续',
    });
  });

  it('最后一条助手消息在非空闲相位不展示尾部提醒，回落为气泡内错误提示', () => {
    const streaming = resolveMessageView(
      {
        ...baseMsg,
        finished_reason: 'error',
        error: { type: 'rate_limit', message: 'Rate limit or quota exceeded' },
      },
      { isLast: true, phase: AppReplyPhase.STREAMING },
    );
    expect(streaming.alert).toBeNull();
    expect(streaming.notice).toMatchObject({ title: '请求过于频繁', badge: '429' });
    expect(streaming.notice.action).toBeUndefined();
  });

  it('达到最大迭代次数：最后一条空闲时尾部提醒带继续，否则不展示', () => {
    const last = resolveMessageView(
      { ...baseMsg, finished_reason: 'exceed_max_iters' },
      { isLast: true, phase: AppReplyPhase.IDLE },
    );
    expect(last).toMatchObject({
      status: null,
      notice: null,
      alert: {
        tone: 'warning',
        title: '达到最大迭代次数',
        description: '本轮回复已达到最大迭代次数限制。',
        action: '继续',
      },
    });
    expect(
      resolveMessageView(
        { ...baseMsg, finished_reason: 'exceed_max_iters' },
        { isLast: true, phase: AppReplyPhase.STREAMING },
      ).alert,
    ).toBeNull();
    expect(resolveMessageView({ ...baseMsg, finished_reason: 'exceed_max_iters' }, { isLast: false })).toEqual(
      emptyView,
    );
  });

  it('可重试类 ErrorType（connection / upstream / internal / unknown 及缺失 error）给出类型标题与继续动作', () => {
    const cases = [
      ['connection', '网络连接失败', '连接模型服务超时'],
      ['upstream', '上游服务错误', '503 Service Unavailable'],
      ['internal', '内部错误', 'unexpected exception'],
      ['unknown', '回复失败', 'The reply failed for an unknown reason.'],
    ];
    for (const [type, title, message] of cases) {
      const { alert } = resolveMessageView(
        { ...baseMsg, finished_reason: 'error', error: { type, message } },
        { isLast: true, phase: AppReplyPhase.IDLE },
      );
      expect(alert).toMatchObject({ tone: 'warning', title, description: message, action: '继续' });
    }

    const missing = resolveMessageView(
      { ...baseMsg, finished_reason: 'error', error: null },
      { isLast: true, phase: AppReplyPhase.IDLE },
    );
    expect(missing.alert).toMatchObject({
      title: '回复失败',
      description: '未知错误，请稍后点击「继续」重试。',
      action: '继续',
    });
  });

  it('配置/请求类 ErrorType（authentication / permission / invalid_request / setup）为红色且不提供继续', () => {
    const cases = [
      ['authentication', '认证失败', '401 Unauthorized'],
      ['permission', '权限不足', '403 Forbidden'],
      ['invalid_request', '请求参数错误', '400 Bad Request'],
      ['setup', '初始化失败', 'Failed to initialize the agent'],
    ];
    for (const [type, title, message] of cases) {
      const { alert } = resolveMessageView(
        { ...baseMsg, finished_reason: 'error', error: { type, message } },
        { isLast: true, phase: AppReplyPhase.IDLE },
      );
      expect(alert).toMatchObject({ tone: 'danger', title, description: message });
      expect(alert.action).toBeUndefined();
    }
  });
});
