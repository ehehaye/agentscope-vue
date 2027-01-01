/**
 * 消息展示状态派生（纯函数）：把一条消息的发送状态与错误提示统一收口到 resolveMessageView。
 * 组件只消费派生结果，不再各自判断 finished_reason / ErrorType / 相位。
 */
import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import { AppReplyPhase } from '@/constants/app-state';
import { SdkMessageRole } from '@/constants/protocol';

/**
 * 助手回复非限流错误在列表尾部提醒中的展示配置。
 * 带 action 的为可重试类型（网络/服务类）；缺少 action 的为配置/请求类，重试无法解决。
 */
const ERROR_ALERT_META = {
  authentication: {
    tone: 'danger',
    icon: 'lucide:key-round',
    title: '认证失败',
    description: '凭证缺失或无效，请检查模型凭证配置。',
  },
  permission: {
    tone: 'danger',
    icon: 'lucide:shield-alert',
    title: '权限不足',
    description: '当前凭证没有调用该模型的权限，请检查权限配置。',
  },
  invalid_request: {
    tone: 'danger',
    icon: 'lucide:file-warning',
    title: '请求参数错误',
    description: '请求参数校验失败，请检查模型参数后重试。',
  },
  setup: {
    tone: 'danger',
    icon: 'lucide:settings',
    title: '初始化失败',
    description: '智能体启动前装配失败，请检查工作区或知识库配置。',
  },
  upstream: {
    tone: 'warning',
    icon: 'lucide:cloud-alert',
    title: '上游服务错误',
    description: '模型服务暂时不可用，请稍后点击「继续」重试。',
    action: '继续',
  },
  connection: {
    tone: 'warning',
    icon: 'lucide:wifi-off',
    title: '网络连接失败',
    description: '网络连接异常，请稍后点击「继续」重试。',
    action: '继续',
  },
  internal: {
    tone: 'warning',
    icon: 'lucide:bug',
    title: '内部错误',
    description: '服务内部异常，请稍后点击「继续」重试。',
    action: '继续',
  },
  unknown: {
    tone: 'warning',
    icon: 'lucide:circle-question-mark',
    title: '回复失败',
    description: '未知错误，请稍后点击「继续」重试。',
    action: '继续',
  },
};

/** 429 限流：助手回复的 ErrorInfo.type 为 rate_limit。 */
function isRateLimitError(error) {
  return error?.type === 'rate_limit';
}

/** 429 专属提示：任意位置的限流错误都使用同一套文案与徽标，仅最后一条可操作时带「继续」。 */
function resolveRateLimitNotice(error, { action = '' } = {}) {
  return {
    tone: 'warning',
    icon: 'lucide:gauge',
    title: '请求过于频繁',
    badge: '429',
    tooltip: error?.message || '',
    description: '当前模型的并发或调用配额已达上限，本次请求未能完成。请稍等片刻后重试。',
    ...(action ? { action } : {}),
  };
}

/** 用户消息工具栏状态：发送失败优先，其余仅最后一条用户消息展示发送/等待相位。 */
function resolveUserStatus(message, isLast, phase) {
  if (message.error) {
    return {
      text: '消息发送失败',
      tip: message.error.message || '消息未送达，请重试',
      error: true,
    };
  }
  if (!isLast) return null;
  if (phase === AppReplyPhase.SENDING) return { text: '发送中…', tip: '' };
  if (phase === AppReplyPhase.STREAMING) {
    return {
      text: '等待模型响应…',
      tip: '模型尚未开始回复。此期间刷新或切换会话，这条消息可能还未出现在历史里。',
    };
  }
  return null;
}

/** 气泡内提示：助手回复出错 / 中断弱提示。 */
function resolveBubbleNotice(message) {
  // 中断属于回复自身状态：在消息内以不显眼的弱提示展示，不做全局提醒、不提供继续
  if (message.finished_reason === ReplyFinishedReason.INTERRUPTED) {
    return { subtle: true, icon: 'lucide:ban', title: '回复已中断' };
  }
  if (message.finished_reason !== ReplyFinishedReason.ERROR) return null;
  // 历史消息中的 429 同样使用专属文案与徽标，只是没有「继续」动作
  if (isRateLimitError(message.error)) return resolveRateLimitNotice(message.error);
  return {
    tone: 'danger',
    icon: 'lucide:triangle-alert',
    title: '回复出错',
    description: message.error?.message || '未知错误',
  };
}

/** 列表尾部提醒：最后一条助手消息、空闲相位，可重试场景带「继续」。 */
function resolveTailNotice(message, phase) {
  if (phase !== AppReplyPhase.IDLE) return null;
  if (message.finished_reason === ReplyFinishedReason.EXCEED_MAX_ITERS) {
    return {
      tone: 'warning',
      icon: 'lucide:triangle-alert',
      title: '达到最大迭代次数',
      description: '本轮回复已达到最大迭代次数限制。',
      action: '继续',
    };
  }
  if (message.finished_reason !== ReplyFinishedReason.ERROR) return null;
  const error = message.error;
  if (isRateLimitError(error)) {
    return resolveRateLimitNotice(error, { action: '继续' });
  }
  const type = error && typeof error === 'object' && typeof error.type === 'string' ? error.type : 'unknown';
  const meta = ERROR_ALERT_META[type] || ERROR_ALERT_META.unknown;
  return {
    tone: meta.tone,
    icon: meta.icon,
    title: meta.title,
    description: error?.message || meta.description,
    ...(meta.action ? { action: meta.action } : {}),
  };
}

/**
 * 派生一条消息的展示状态：
 * - status：用户消息工具栏的状态行（发送中 / 等待模型响应 / 消息发送失败）
 * - notice：气泡内错误提示（历史错误卡片 / 429 / 回复中断弱提示）
 * - alert：列表尾部提醒（仅最后一条助手消息且空闲相位：达到最大迭代次数 / 429 / 其它 ErrorType）
 * 最后一条助手消息的错误由 alert 承接，此时不再在气泡内重复；alert 未展示（非空闲相位）时回落为 notice。
 */
export function resolveMessageView(message, { isLast = false, phase = AppReplyPhase.IDLE } = {}) {
  if (!message) return { status: null, notice: null, alert: null };
  if (message.role === SdkMessageRole.USER) {
    return { status: resolveUserStatus(message, isLast, phase), notice: null, alert: null };
  }
  const alert = isLast ? resolveTailNotice(message, phase) : null;
  return {
    status: null,
    notice: alert ? null : resolveBubbleNotice(message),
    alert,
  };
}
