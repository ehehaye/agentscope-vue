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
            :pending="index === msgs.length - 1 ? pendingSend : null"
          />
        </div>
        <div
          v-if="showMaxItersAlert"
          class="tw-rounded-md tw-border tw-border-amber-200 tw-bg-amber-50 tw-p-3 tw-text-sm tw-text-amber-900 dark:tw-border-amber-900 dark:tw-bg-amber-950 dark:tw-text-amber-50"
        >
          <div class="tw-flex tw-items-center tw-gap-2 tw-font-medium">
            <Icon
              icon="lucide:triangle-alert"
              class="tw-h-4 tw-w-4"
            />
            达到最大迭代次数
          </div>
          <p class="tw-mt-1 tw-text-xs">本轮回复已达到最大迭代次数限制。</p>
          <el-button
            size="mini"
            class="tw-mt-2"
            @click="continueAfterMaxIters"
          >
            继续
          </el-button>
        </div>
      </div>
    </MessageScroller>

    <div class="tw-relative tw-w-full tw-p-4">
      <!-- 导出选择模式：在会话流里按块勾选，确认后导出 -->
      <div
        v-if="selecting"
        class="tw-mb-2 tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-2 tw-rounded-lg tw-border tw-border-border tw-bg-card tw-px-3 tw-py-2"
      >
        <span class="tw-text-xs tw-text-muted-foreground">已选 {{ selectedCount }} 块（Markdown 按顶层块勾选）</span>
        <div>
          <el-button
            size="mini"
            @click="selectAllBlocks"
            >全选</el-button
          >
          <el-button
            size="mini"
            @click="exportSelection.clear()"
            >清空</el-button
          >
          <el-button
            size="mini"
            @click="exitExportSelect"
            >取消</el-button
          >
          <el-button
            size="mini"
            type="primary"
            :loading="exporting"
            :disabled="selectedCount === 0"
            @click="confirmExportSelect"
            >导出 Word</el-button
          >
        </div>
      </div>
      <div
        v-if="hideInput && msgs.length > 0 && !showFlipCard"
        class="tw-absolute tw-bottom-1 tw-right-3"
      >
        <ExportButton
          type="word"
          :msgs="msgs"
          selectable
          @select="startExportSelect"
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
        :disabled="inputDisabled || selecting"
        :disabled-placeholder="turnLimitReached ? '已达到对话轮次上限' : ''"
        :phase="inputPhase"
        :error="error"
        :allowed-input-types="allowedInputTypes"
        @send="onSend"
        @interrupt="onInterrupt"
      >
        <template #actions>
          <ExportButton
            type="word"
            :msgs="msgs"
            v-show="msgs.length > 0"
            :disabled="showFlipCard"
            selectable
            @select="startExportSelect"
          />
          <WorkingDirectoryDialog
            :agent-id="agentId"
            :session-id="sessionId"
            :value="cwd"
            :disabled="inputDisabled"
            :on-change="onCwdChange"
          />
        </template>
      </TextInput>
    </div>
  </div>
</template>

<script>
import { defineComponent, computed, ref, watch, provide, onUnmounted } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { getContentBlocks } from '@agentscope-ai/agentscope/message';
import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import { SdkBlockType, SdkMessageRole, SdkToolCallState } from '@/constants/protocol';
import { AppConnectionState, AppReplyPhase } from '@/constants/app-state';
import { hitlKey } from '@/utils/agentscope';
import { splitMarkdownBlocks } from '@/components/md/blocks';
import { buildSelectedExportSections } from '@/utils/export';
import { createExportSelection, EXPORT_SELECTION_KEY, selectKeyOf } from '@/components/exports/selection';
import { createDocxBuilder } from '@/utils/word';
import { toast } from '@/lib/toast';
import Spinner from '@/components/ui/Spinner.vue';
import MessageScroller from './MessageScroller.vue';
import ASMessageBubble from './ASMessageBubble.vue';
import TextInput from './TextInput.vue';
import FlipCard from './FlipCard.vue';
import ConfirmCard from './ConfirmCard.vue';
import AskUserCard from './AskUserCard.vue';
import SubagentHitlCard from './SubagentHitlCard.vue';
import TimeMarker from './TimeMarker.vue';
import ExportButton from '@/components/exports/ExportButton.vue';
import WorkingDirectoryDialog from '@/components/dialog/WorkingDirectoryDialog.vue';

const TIME_MARKER_GAP_MS = 10 * 60 * 1000;
const SPINNER_DELAY_MS = 150;

export default defineComponent({
  name: 'ChatContent',
  components: {
    Icon,
    Spinner,
    MessageScroller,
    ASMessageBubble,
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
    cwd: { type: String, default: null },
    onAskUserSubmit: { type: Function, default: () => Promise.resolve(null) },
    onSubagentAskUserSubmit: { type: Function, default: () => Promise.resolve(null) },
    onCwdChange: { type: Function, default: () => Promise.resolve(null) },
  },
  emits: ['send', 'user-confirm', 'subagent-confirm', 'interrupt'],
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

    // 发送/等待提示只可能落在最后一条用户消息上：REPLY_START 会先插入助手占位消息。
    const pendingSend = computed(() => {
      const last = props.msgs[props.msgs.length - 1];
      if (!last || last.role !== SdkMessageRole.USER) return null;
      if (props.phase === AppReplyPhase.SENDING) return { text: '发送中…', tip: '' };
      if (props.phase === AppReplyPhase.STREAMING) {
        return {
          text: '等待模型响应…',
          tip: '模型尚未开始回复。此期间刷新或切换会话，这条消息可能还未出现在历史里。',
        };
      }
      return null;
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

    const showMaxItersAlert = computed(
      () =>
        props.msgs.length > 0 &&
        props.msgs[props.msgs.length - 1].finished_reason === ReplyFinishedReason.EXCEED_MAX_ITERS &&
        props.phase === AppReplyPhase.IDLE,
    );

    // ---------- 导出选择模式：点击导出按钮后，在会话流里按块勾选再导出 ----------
    const exportSelection = createExportSelection();
    provide(EXPORT_SELECTION_KEY, exportSelection);
    const selecting = exportSelection.selecting;
    const exporting = ref(false);

    /** 可导出的文本块（用户纯文本与助手 Markdown 的载体） */
    function textBlocksOf(msg) {
      return (Array.isArray(msg?.content) ? msg.content : []).filter((b) => b && b.type === 'text' && b.text);
    }

    const selectedCount = computed(() => {
      if (!selecting.value) return 0;
      let count = 0;
      for (const msg of props.msgs) {
        for (const block of textBlocksOf(msg)) {
          const value = exportSelection.get(selectKeyOf(msg.id, block));
          if (value === true) {
            count += msg.role === SdkMessageRole.USER ? 1 : splitMarkdownBlocks(block.text).length;
          } else if (Array.isArray(value)) {
            count += value.filter(Boolean).length;
          }
        }
      }
      return count;
    });

    function startExportSelect() {
      exportSelection.start();
    }

    function exitExportSelect() {
      exportSelection.stop();
    }

    function selectAllBlocks() {
      for (const msg of props.msgs) {
        for (const block of textBlocksOf(msg)) {
          exportSelection.set(selectKeyOf(msg.id, block), true);
        }
      }
    }

    // 导出段落的展示原语（角色标签行 / 用户纯文本段落），留在组件内避免进入通用 word.js
    function sectionLabel(docx, label) {
      return new docx.Paragraph({
        spacing: { before: 240, after: 80 },
        children: [new docx.TextRun({ text: label, bold: true, color: '909399', size: 20 })],
      });
    }

    function plainBlocks(docx, text) {
      const runs = text.split('\n').map((line, index) => new docx.TextRun({ text: line, break: index === 0 ? 0 : 1 }));
      return [new docx.Paragraph({ children: runs, spacing: { after: 120 } })];
    }

    async function confirmExportSelect() {
      if (exporting.value || selectedCount.value === 0) return;
      exporting.value = true;
      try {
        const sections = buildSelectedExportSections(props.msgs, (msg, block, nodeIndex) => {
          const value = exportSelection.get(selectKeyOf(msg.id, block));
          return nodeIndex == null ? value === true : Array.isArray(value) ? Boolean(value[nodeIndex]) : value === true;
        });
        if (sections.length === 0) {
          toast.info('请先勾选要导出的内容');
          return;
        }
        const builder = await createDocxBuilder();
        const { docx } = builder;
        const children = [];
        for (const section of sections) {
          children.push(sectionLabel(docx, section.label));
          children.push(
            ...(section.format === 'text'
              ? plainBlocks(docx, section.content)
              : await builder.markdownBlocks(section.content)),
          );
        }
        await builder.save(children);
        exitExportSelect();
      } catch (err) {
        console.error('[ChatContent] 导出 Word 失败', err);
        toast.error('导出 Word 失败，详见控制台');
      } finally {
        exporting.value = false;
      }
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

    function continueAfterMaxIters() {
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
      pendingSend,
      inputDisabled,
      turnLimitReached,
      showSpinner,
      pendingToolCall,
      pendingAskUser,
      showFlipCard,
      showMaxItersAlert,
      shouldShowMarker,
      previousTimestamp,
      exportSelection,
      selecting,
      exporting,
      selectedCount,
      startExportSelect,
      exitExportSelect,
      selectAllBlocks,
      confirmExportSelect,
      onSend,
      onUserConfirm,
      submitAskUser,
      submitSubagentAskUser,
      hitlKey,
      onSubagentConfirm,
      onInterrupt,
      continueAfterMaxIters,
    };
  },
});
</script>
