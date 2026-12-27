import { watch, set } from '@/composables/vue';
import { sessionApi } from '@/api';
import { AppReplyPhase } from '@/constants/app-state';
import { BackendSessionStatus } from '@/constants/protocol';
import { useForeground } from './useForeground';
import { useIntervalFn } from './useIntervalFn';
import { useLatestWins } from './useLatestWins';

/** 轮询间隔：在途状态（尤其是 awaiting_permission）需要秒级捕捉。 */
const POLL_INTERVAL_MS = 5000;

/** 需要持续跟踪的在途状态；探回 idle 即移出轮询集合。 */
const ACTIVE_STATUSES = new Set([
  BackendSessionStatus.RUNNING,
  BackendSessionStatus.AWAITING_PERMISSION,
  BackendSessionStatus.AWAITING_EXTERNAL_RESULT,
]);

/**
 * 会话状态轮询：在两次 `session.list` 之间刷新侧边栏状态图标。
 * 只探当前打开会话、本页发过回复的会话、已知在途的会话。
 *
 * @param {object} sources
 * @param {import('@/composables/vue').Ref<object[]>} sources.sessions 会话视图列表（status 写回目标）
 * @param {import('@/composables/vue').Ref<string>} sources.agentId 当前 agent（status 端点的归属校验参数）
 * @param {import('@/composables/vue').Ref<string>} sources.sessionId 当前打开会话 id
 * @param {import('@/composables/vue').Ref<string>} sources.phase AppReplyPhase，当前会话的回复相位
 * @returns {{ probe: () => Promise<void> }}
 */
export function useSessionStatusPolling({ sessions, agentId, sessionId, phase }) {
  /** 本页发过回复、尚未探回 idle 的会话：切走后仍跟踪到它落地。 */
  const tracking = new Set();

  /** 只让最新一轮的响应落地（useLatestWins 丢弃过期结果）。 */
  const probe = useLatestWins(async (isLatest) => {
    if (document.hidden || !agentId.value) return;
    const batch = (sessions.value || []).filter((v) => {
      const id = v.session?.id;
      return !!id && (id === sessionId.value || tracking.has(id) || ACTIVE_STATUSES.has(v.status));
    });
    if (batch.length === 0) return;

    await Promise.all(
      batch.map(async (view) => {
        const id = view.session.id;
        try {
          const { status } = await sessionApi.status(id, agentId.value, { silent: true });
          if (!isLatest()) return; // 已有更新的一轮：丢弃过期响应
          // Vue 2：status 是视图上新增的动态属性，必须 set 才有响应性
          if (view.status !== status) set(view, 'status', status);
          if (status === BackendSessionStatus.IDLE) tracking.delete(id);
        } catch (e) {
          if (e?.status === 404) tracking.delete(id); // 会话已删；其余为网络抖动，等列表刷新纠正
        }
      }),
    );
  });

  // 回复发出 → 记入跟踪；回复结束 → 立即补探，区分真正 idle 与停在 awaiting_*
  watch(phase, (next, prev) => {
    if (!sessionId.value) return;
    if (next === AppReplyPhase.IDLE) probe();
    else if (prev === AppReplyPhase.IDLE) tracking.add(sessionId.value);
  });
  // 打开会话立即补探，省去最多一个周期的空窗
  watch(sessionId, (sid) => sid && probe());

  // 前台轮询；页面隐藏 / keep-alive 收起 / 卸载即暂停，恢复时补探一轮
  const { pause, resume } = useIntervalFn(probe, POLL_INTERVAL_MS);
  useForeground({
    onForeground: () => {
      probe();
      resume();
    },
    onBackground: pause,
  });

  return { probe };
}
