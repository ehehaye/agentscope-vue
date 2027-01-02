<template>
  <div
    class="tw-flex tw-w-full"
    :class="isUser ? 'tw-justify-end' : 'tw-justify-start'"
    :data-role="message.role"
  >
    <!-- 回复区宽度由 tw-w-full + tw-max-w-65pct 固定为 65%：助手内容统一占满整个宽度，
         折叠面板（Runtime State / 思考中 / 工具调用）展开收起不会改变任何宽度；
         用户消息保持贴合内容并右对齐。 -->
    <div
      class="tw-flex tw-w-full tw-min-w-0 tw-max-w-65pct tw-flex-col tw-gap-1"
      :class="isUser ? 'tw-items-end' : ''"
    >
      <template v-if="isUser">
        <Bubble
          v-if="blocks.length > 0 || hasAttachments"
          variant="muted"
        >
          <div class="tw-flex tw-flex-col tw-gap-2">
            <ASBlock
              v-for="(block, index) in blocks"
              :key="blockKey(block, index)"
              :block="block"
              plain
              expandable
            />
            <MessageAttachments
              v-if="hasAttachments"
              :images="imageBlocks"
              :files="fileBlocks"
              fit-width
            />
          </div>
        </Bubble>

        <!-- 助手回复出错 / 回复中断弱提示（由 ChatContent 经 resolveMessageView 派生） -->
        <ChatErrorNotice :notice="notice" />
      </template>

      <template v-else>
        <div class="tw-flex tw-flex-col tw-gap-2">
          <template v-for="(block, index) in blocks">
            <Bubble
              v-if="block.type !== 'data'"
              :key="blockKey(block, index)"
              variant="ghost"
            >
              <ASBlock :block="block" />
            </Bubble>
          </template>

          <ChatErrorNotice :notice="notice" />
        </div>

        <MessageAttachments
          v-if="hasAttachments"
          class="tw-mt-2"
          :images="imageBlocks"
          :files="fileBlocks"
        />
      </template>

      <div
        v-if="!isUser"
        class="as-message-toolbar tw-flex tw-items-center tw-gap-1 tw-pl-2"
      >
        <span class="tw-font-mono tw-text-xs tw-text-muted-foreground">{{ timeText }}</span>
        <Badge
          v-if="elapsedText"
          class="tw-font-mono"
        >
          <Icon
            v-if="isRunning"
            icon="lucide:loader-2"
            class="tw-h-3 tw-w-3 tw-animate-spin"
          />
          <Icon
            v-else
            icon="lucide:check-circle"
            class="tw-h-3 tw-w-3"
          />
          <span
            class="tw-tabular-nums"
            :title="isRunning ? '运行中' : '已完成'"
            >{{ elapsedText }}</span
          >
          <template v-if="hasUsage">
            <Icon
              icon="lucide:arrow-up"
              class="tw-ml-1 tw-h-3 tw-w-3"
            />
            <span
              class="tw-tabular-nums"
              title="输入 tokens"
              >{{ formatNumber(message.usage?.input_tokens || 0) }}</span
            >
            <Icon
              icon="lucide:arrow-down"
              class="tw-ml-1 tw-h-3 tw-w-3"
            />
            <span
              class="tw-tabular-nums"
              title="输出 tokens"
              >{{ formatNumber(message.usage?.output_tokens || 0) }}</span
            >
            <template v-if="(message.usage?.cache_input_tokens || 0) > 0">
              <Icon
                icon="lucide:database-zap"
                class="tw-ml-1 tw-h-3 tw-w-3"
              />
              <span
                class="tw-tabular-nums"
                title="缓存输入 tokens"
                >{{ formatNumber(message.usage.cache_input_tokens) }}</span
              >
            </template>
          </template>
          <AudioInlineControl
            v-for="ab in audioBlocks"
            :key="ab.id"
            :block="ab"
          />
        </Badge>
        <CopyButton
          v-if="hasText"
          :text="copyMessageText"
        />
      </div>
      <div
        v-else
        class="as-message-toolbar tw-flex tw-items-center tw-justify-end tw-gap-1"
      >
        <span
          v-if="status"
          class="tw-flex tw-items-center tw-gap-1 tw-text-xs"
          :class="status.error ? 'tw-text-red-500 dark:tw-text-red-400' : 'tw-text-muted-foreground'"
          :title="status.tip || null"
        >
          <Icon
            :icon="status.error ? 'lucide:triangle-alert' : 'lucide:loader-2'"
            class="tw-h-3 tw-w-3"
            :class="{ 'tw-animate-spin': !status.error }"
          />
          <span>{{ status.text }}</span>
        </span>
        <span class="tw-font-mono tw-text-xs tw-text-muted-foreground">{{ timeText }}</span>
        <CopyButton
          v-if="hasText"
          :text="copyMessageText"
        />
      </div>
    </div>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import { useElapsedText } from '@/composables/useElapsedText';
import Icon from '@/components/ui/Icon';
import CopyButton from '@/components/ui/CopyButton.vue';
import { format } from 'date-fns';
import { getContentBlocks, getTextContent } from '@agentscope-ai/agentscope/message';
import { SdkMessageRole } from '@/constants/protocol';
import { formatNumber } from '@/utils/common';
import Bubble from '@/components/ui/Bubble.vue';
import Badge from '@/components/ui/Badge.vue';
import ASBlock from './ASBlock.vue';
import ChatErrorNotice from './ChatErrorNotice.vue';
import MessageAttachments from './MessageAttachments.vue';
import { createBlockGrouper, messageBlockKey } from './message-blocks';
import AudioInlineControl from './AudioInlineControl.vue';

export default defineComponent({
  name: 'ASMessageBubble',
  components: { Icon, Bubble, Badge, ASBlock, ChatErrorNotice, AudioInlineControl, CopyButton, MessageAttachments },
  props: {
    message: { type: Object, required: true },
    /** 消息工具栏状态（发送中 / 等待模型响应 / 消息发送失败），由 ChatContent 经 resolveMessageView 派生 */
    status: { type: Object, default: null },
    /** 气泡内错误提示（历史错误卡片 / 回复中断弱提示），同上 */
    notice: { type: Object, default: null },
  },
  setup(props) {
    // role 在消息生命周期内不变，但 finished_at 会随 REPLY_END 变化，
    // 必须是 computed——setup 只执行一次，静态取值会让计时器永不停止。
    const isUser = computed(() => props.message.role === SdkMessageRole.USER);
    const isRunning = computed(() => !props.message.finished_at);

    const startMs = new Date(props.message.created_at).getTime();
    const timeText = computed(() => format(startMs, 'MM-dd HH:mm:ss'));
    const elapsedText = useElapsedText(
      () => props.message.created_at,
      () => props.message.finished_at,
      () => isRunning.value,
    );

    const hasUsage = computed(
      () =>
        props.message.usage &&
        ((props.message.usage.input_tokens || 0) > 0 || (props.message.usage.output_tokens || 0) > 0),
    );

    // 只判断「有没有文本块」：模板里用它决定复制按钮，不能读 block.text——
    // 否则每个文本增量都会让整个气泡重渲染。
    const hasText = computed(() => getContentBlocks(props.message, 'text').length > 0);

    // 复制文本以 getter 传给 CopyButton，点击时才求值，同样避免文本增量触发重渲染
    const copyMessageText = () => getTextContent(props.message, '\n\n') || '';

    // 工具调用分组与块 key 的规则与二级时间线（成员过程）共用，见 message-blocks.js；
    // 分组器复用未变化的 pair / group 引用，避免重算时给整串工具行换 prop。
    const blockKey = messageBlockKey;
    const blockGrouper = createBlockGrouper();

    const blocks = computed(() => blockGrouper.groupMessageBlocks(props.message));
    // 音频块只在工具栏渲染成内联播放器，不进 data 卡片区（避免双重展示）；
    // 图片与文件拆成两组渲染：图片卡高、文件卡矮，混排时 flex-wrap 行高参差、留白大。
    const mediaTypeOf = (block) => (block.source && block.source.media_type) || '';
    const imageBlocks = computed(() =>
      props.message.content.filter((b) => b.type === 'data' && mediaTypeOf(b).startsWith('image/')),
    );
    const fileBlocks = computed(() =>
      props.message.content.filter(
        (b) => b.type === 'data' && !mediaTypeOf(b).startsWith('image/') && !mediaTypeOf(b).startsWith('audio/'),
      ),
    );
    const audioBlocks = computed(() =>
      props.message.content.filter((b) => b.type === 'data' && mediaTypeOf(b).startsWith('audio/')),
    );
    const hasAttachments = computed(() => imageBlocks.value.length > 0 || fileBlocks.value.length > 0);

    return {
      isUser,
      isRunning,
      timeText,
      elapsedText,
      hasUsage,
      hasText,
      copyMessageText,
      blocks,
      imageBlocks,
      fileBlocks,
      audioBlocks,
      hasAttachments,
      blockKey,
      formatNumber,
    };
  },
});
</script>
