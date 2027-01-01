<template>
  <div
    class="tw-flex tw-h-full tw-w-full tw-flex-col"
    :class="isEmpty ? 'tw-justify-center' : ''"
  >
    <div
      v-if="showSpinner"
      class="tw-flex tw-flex-1 tw-items-center tw-justify-center"
    >
      <Spinner class="tw-h-5 tw-w-5 tw-text-muted-foreground" />
    </div>
    <div
      v-else-if="isEmpty"
      class="tw-flex tw-flex-1 tw-items-center tw-justify-center"
    >
      <div class="tw-text-center tw-text-4xl tw-font-light tw-tracking-tight tw-text-foreground">
        {{ emptyText }}
      </div>
    </div>
    <MessageScroller
      v-else
      class="tw-flex-1"
    >
      <div
        id="as-chat-history"
        class="tw-flex tw-flex-col tw-gap-6"
      >
        <div
          v-for="(message, index) in msgs"
          :key="message.id"
          :data-msg-id="message.id"
          class="tw-flex tw-flex-col tw-gap-2"
        >
          <TimeMarker
            v-if="shouldShowMarker(message, msgs[index - 1])"
            :at="new Date(message.created_at)"
            :previous="previousTimestamp(message, msgs[index - 1])"
          />
          <ASMessageBubble
            :message="message"
            :status="messageViews[index].status"
            :notice="messageViews[index].notice"
          />
        </div>
        <ChatErrorNotice
          v-if="tailAlert"
          class="tw-w-full tw-max-w-65pct"
          :notice="tailAlert"
          @continue="sendContinue"
        />
      </div>
    </MessageScroller>

    <div class="tw-relative tw-w-full tw-p-4">
      <div
        v-if="hideInput && msgs.length > 0 && !showFlipCard"
        class="tw-absolute tw-bottom-1 tw-right-3"
      >
        <ExportButton
          type="word"
          :msgs="msgs"
          :filename="exportFilename"
        />
      </div>
      <FlipCard
        :visible="showFlipCard"
        class="tw-w-full"
      >
        <ConfirmCard
          v-if="pendingToolCall"
          :tool-call="pendingToolCall.toolCall"
          @confirm="(confirm, rules) => onUserConfirm(pendingToolCall.toolCall, confirm, rules)"
        />
        <AskUserCard
          v-if="pendingAskUser"
          :key="pendingAskUser.toolCall.id"
          :tool-call="pendingAskUser.toolCall"
          :on-submit="submitAskUser"
        />
        <SubagentHitlCard
          v-for="entry in subagentHitl"
          :key="hitlKey(entry)"
          :entry="entry"
          :on-ask-user-submit="(toolCall, answers) => submitSubagentAskUser(entry, toolCall, answers)"
          @confirm="(toolCall, confirm, rules) => onSubagentConfirm(entry, toolCall, confirm, rules)"
        />
      </FlipCard>
      <TextInput
        v-if="!hideInput"
        class="tw-mt-2 tw-w-full tw-rounded-32px tw-bg-muted tw-p-1"
        :disabled="inputDisabled"
        :disabled-placeholder="turnLimitReached ? '已达到对话轮次上限' : ''"
        :phase="inputPhase"
        :error="error"
        :allowed-input-types="allowedInputTypes"
        :attachments="attachments"
        :focus-key="sessionId"
        @send="onSend"
        @interrupt="onInterrupt"
        @remove-attachment="onRemoveAttachment"
        @clear-attachments="onClearAttachments"
      >
        <template #actions>
          <ExportButton
            type="word"
            :msgs="msgs"
            :filename="exportFilename"
            v-show="msgs.length > 0"
            :disabled="showFlipCard"
          />
          <WorkingDirectoryDialog
            :agent-id="agentId"
            :session-id="sessionId"
            :value="cwd"
            :disabled="inputDisabled"
            :on-change="onCwdChange"
          />
          <slot name="actions"></slot>
        </template>
      </TextInput>
    </div>
  </div>
</template>

<script>
import { defineComponent, computed, ref, watch, onUnmounted } from '@/composables/vue';
import { getContentBlocks } from '@agentscope-ai/agentscope/message';
import { SdkBlockType, SdkMessageRole, SdkToolCallState } from '@/constants/protocol';
import { AppConnectionState, AppReplyPhase } from '@/constants/app-state';
import { hitlKey } from '@/utils/agentscope';
import Spinner from '@/components/ui/Spinner.vue';
import MessageScroller from './MessageScroller.vue';
import ASMessageBubble from './ASMessageBubble.vue';
import ChatErrorNotice from './ChatErrorNotice.vue';
import TextInput from './TextInput.vue';
import FlipCard from './FlipCard.vue';
import ConfirmCard from './ConfirmCard.vue';
import AskUserCard from './AskUserCard.vue';
import SubagentHitlCard from './SubagentHitlCard.vue';
import TimeMarker from './TimeMarker.vue';
import { resolveMessageView } from './message-view';
import ExportButton from '@/components/exports/ExportButton.vue';
import WorkingDirectoryDialog from '@/components/dialog/WorkingDirectoryDialog.vue';

const TIME_MARKER_GAP_MS = 10 * 60 * 1000;
const SPINNER_DELAY_MS = 150;

export default defineComponent({
  name: 'ChatContent',
  components: {
    Spinner,
    MessageScroller,
    ASMessageBubble,
    ChatErrorNotice,
    TextInput,
    FlipCard,
    ConfirmCard,
    AskUserCard,
    SubagentHitlCard,
    TimeMarker,
    ExportButton,
    WorkingDirectoryDialog,
  },
  props: {
    msgs: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    phase: { type: String, default: AppReplyPhase.IDLE },
    error: { type: [Object, String, Error], default: null },
    disabled: { type: Boolean, default: false },
    /** 只读内嵌场景（如 SOP 运行查看）：隐藏输入框，保留上方 HITL 卡片 */
    hideInput: { type: Boolean, default: false },
    emptyText: { type: String, default: '有什么可以帮你的？' },
    allowedInputTypes: { type: Array, default: () => [] },
    /** 用户消息轮次上限；<= 0 表示不限。HITL 等消息内交互不产生用户消息，因此不计入。 */
    maxUserTurns: { type: Number, default: 0 },
    subagentHitl: { type: Array, default: () => [] },
    agentId: { type: String, default: null },
    sessionId: { type: String, default: null },
    exportFilename: { type: String, default: '' },
    cwd: { type: String, default: null },
    onAskUserSubmit: { type: Function, default: () => Promise.resolve(null) },
    onSubagentAskUserSubmit: { type: Function, default: () => Promise.resolve(null) },
    onCwdChange: { type: Function, default: () => Promise.resolve(null) },
    attachments: { type: Array, default: () => [] },
  },
  emits: ['send', 'user-confirm', 'subagent-confirm', 'interrupt', 'remove-attachment', 'clear-attachments'],
  setup(props, { emit }) {
    const isEmpty = computed(() => !props.loading && props.msgs.length === 0);

    // 轮次按「连续的用户消息段」计数：附件与文本同属一条消息的内容块，正常只产生
    // 一条用户消息；若后端把一次发送拆成多条相邻用户消息，也只算一轮。
    // 发送失败的消息仍留在列表里，不应占用轮次。
    const userTurnCount = computed(() => {
      let count = 0;
      let inUserTurn = false;
      for (const msg of props.msgs) {
        const isUser = msg.role === SdkMessageRole.USER && !msg.error;
        if (isUser && !inUserTurn) count += 1;
        inUserTurn = isUser;
      }
      return count;
    });
    const turnLimitReached = computed(() => props.maxUserTurns > 0 && userTurnCount.value >= props.maxUserTurns);
    const inputDisabled = computed(() => props.disabled || turnLimitReached.value);

    // 输入框相位：会同时出现两套本应用自定义取值——AppReplyPhase（回复相位）与
    // AppConnectionState.LOADING（会话未就绪），后者用于在历史/建连期间禁用发送。
    // 切换会话加载历史期间：输入框保持挂载，避免被内容区加载态遮挡
    const inputPhase = computed(() => (props.loading ? AppConnectionState.LOADING : props.phase));

    // 每条消息的展示状态统一由纯函数派生（状态行 / 气泡内提示 / 列表尾部提醒）
    const messageViews = computed(() =>
      props.msgs.map((message, index) =>
        resolveMessageView(message, { isLast: index === props.msgs.length - 1, phase: props.phase }),
      ),
    );
    const tailAlert = computed(() => {
      const views = messageViews.value;
      return views.length > 0 ? views[views.length - 1].alert : null;
    });

    // spinner 延迟显示，避免短加载闪烁。
    // 仅在「加载中且还没有内容可展示」时占位：loading 会一直持续到 SSE 建连完成，
    // 若期间历史已加载，不能再被 spinner 盖住。
    const showSpinner = ref(false);
    let spinnerTimer = null;
    watch(
      () => props.loading && props.msgs.length === 0,
      (shouldPlaceholder) => {
        if (shouldPlaceholder) {
          spinnerTimer = setTimeout(() => {
            showSpinner.value = true;
          }, SPINNER_DELAY_MS);
        } else {
          clearTimeout(spinnerTimer);
          spinnerTimer = null;
          showSpinner.value = false;
        }
      },
      { immediate: true },
    );
    onUnmounted(() => {
      clearTimeout(spinnerTimer);
    });

    const pendingToolCall = computed(() => {
      if (props.msgs.length === 0) return null;
      const lastMsg = props.msgs[props.msgs.length - 1];
      const asking = getContentBlocks(lastMsg, SdkBlockType.TOOL_CALL).filter(
        (tc) => tc.state === SdkToolCallState.ASKING,
      );
      if (asking.length === 0) return null;
      return { replyId: lastMsg.id, toolCall: asking[0] };
    });

    // AskUser 调用停在 submitted 状态（外部 HITL），与询问确认的 asking 不同
    const pendingAskUser = computed(() => {
      if (props.msgs.length === 0) return null;
      const lastMsg = props.msgs[props.msgs.length - 1];
      const pending = getContentBlocks(lastMsg, SdkBlockType.TOOL_CALL).filter(
        (tc) => tc.name === 'AskUser' && tc.state === SdkToolCallState.SUBMITTED,
      );
      if (pending.length === 0) return null;
      return { replyId: lastMsg.id, toolCall: pending[0] };
    });

    const showFlipCard = computed(
      () => !!pendingToolCall.value || !!pendingAskUser.value || props.subagentHitl.length > 0,
    );

    function submitAskUser(answers) {
      if (!pendingAskUser.value || !props.onAskUserSubmit) return Promise.resolve();
      const { toolCall, replyId } = pendingAskUser.value;
      return props.onAskUserSubmit({ toolCall, replyId, answers });
    }

    function submitSubagentAskUser(entry, toolCall, answers) {
      if (!props.onSubagentAskUserSubmit) return Promise.resolve();
      return props.onSubagentAskUserSubmit({ entry, toolCall, answers });
    }

    function previousTimestamp(message, previous) {
      if (!previous) return new Date(message.created_at);
      return new Date(previous.finished_at || previous.created_at);
    }

    function shouldShowMarker(message, previous) {
      if (!previous) return false;
      const at = new Date(message.created_at).getTime();
      const prev = previousTimestamp(message, previous).getTime();
      return at - prev > TIME_MARKER_GAP_MS;
    }

    function onSend(blocks) {
      if (turnLimitReached.value) return;
      emit('send', blocks);
    }

    function onUserConfirm(toolCall, confirm, rules) {
      emit('user-confirm', { toolCall, confirm, rules });
    }

    function onSubagentConfirm(entry, toolCall, confirm, rules) {
      emit('subagent-confirm', { entry, toolCall, confirm, rules });
    }

    function onInterrupt() {
      emit('interrupt');
    }

    function onRemoveAttachment(index) {
      emit('remove-attachment', index);
    }

    function onClearAttachments() {
      emit('clear-attachments');
    }

    function sendContinue() {
      emit('send', [
        {
          id: crypto.randomUUID(),
          type: 'text',
          text: '继续',
          created_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
        },
      ]);
    }

    return {
      isEmpty,
      inputPhase,
      messageViews,
      tailAlert,
      inputDisabled,
      turnLimitReached,
      showSpinner,
      pendingToolCall,
      pendingAskUser,
      showFlipCard,
      shouldShowMarker,
      previousTimestamp,
      onSend,
      onUserConfirm,
      submitAskUser,
      submitSubagentAskUser,
      hitlKey,
      onSubagentConfirm,
      onInterrupt,
      onRemoveAttachment,
      onClearAttachments,
      sendContinue,
    };
  },
});
</script>
