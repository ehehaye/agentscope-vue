/**
 * 旁路订阅某个会话的 CUSTOM 通知事件，不经过 chat store、不触碰消息状态。
 *
 * 用于「正在查看团队成员会话、但仍需感知主会话变更」的场景：团队工具只在 leader
 * 会话里执行，`team_updated` 也只发到 leader 的流，成员会话的数据订阅收不到它。
 *
 * 只处理团队/会话级通知；不要在这里分发 `state_updated`（会和当前会话自身的状态
 * 互相覆盖）或 `subagent_*`（HITL 确认会按 chat store 的 currentKey 发到当前会话）。
 *
 * 订阅不带 `after`：控制流只关心 CUSTOM 事件，后端日志正常只保留未落库的尾巴，
 * 即使重放少量非 CUSTOM 事件也会被忽略；为拿游标额外请求一次 messages 不划算。
 *
 * @param {import('@/composables/vue').Ref<string|null>|string|null} agentId
 * @param {import('@/composables/vue').Ref<string|null>|string|null} sessionId
 * @param {{ onTeamUpdated?: () => void, onSessionUpdated?: () => void }} [handlers]
 */
import { EventType } from '@agentscope-ai/agentscope/event';
import { sessionApi } from '@/api';
import { BackendCustomEventName } from '@/constants/protocol';
import { watch, unref, onUnmounted } from '@/composables/vue';

export function useSessionControlEvents(agentId, sessionId, handlers = {}) {
  let controller = null;

  function stop() {
    if (!controller) return;
    controller.abort();
    controller = null;
  }

  function start(aid, sid) {
    stop();
    const ctrl = new AbortController();
    controller = ctrl;

    (async () => {
      try {
        for await (const events of sessionApi.streamEvents(sid, aid, ctrl.signal)) {
          if (controller !== ctrl) return;
          for (const event of events) {
            if (event.type !== EventType.CUSTOM) continue;
            // stream 重放时包含历史事件，消费端可根据时间戳过滤（严格依赖前后端时区同步）或 debounce 兼容
            if (event.name === BackendCustomEventName.TEAM_UPDATED) {
              handlers.onTeamUpdated?.();
            } else if (event.name === BackendCustomEventName.SESSION_UPDATED) {
              handlers.onSessionUpdated?.();
            }
          }
        }
      } catch {
        // 旁路流失败（中止 / 建连失败）不影响主视图，主流程另有兜底
      }
    })();
  }

  watch(
    () => {
      const aid = unref(agentId);
      const sid = unref(sessionId);
      return aid && sid ? `${aid}:${sid}` : null;
    },
    (key) => {
      stop();
      if (!key) return;
      const [aid, sid] = key.split(':');
      start(aid, sid);
    },
    { immediate: true },
  );

  onUnmounted(stop);
}
