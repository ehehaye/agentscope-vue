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
      <div
        v-if="dataBlocks.length > 0"
        class="tw-flex tw-flex-wrap tw-gap-4"
      >
        <ASBlock
          v-for="(block, index) in dataBlocks"
          :key="blockKey(block, index)"
          :block="block"
        />
      </div>

      <div class="tw-flex tw-flex-col tw-gap-2">
        <template v-for="(block, index) in blocks">
          <Bubble
            v-if="block.type !== 'data'"
            :key="blockKey(block, index)"
            :variant="isUser ? 'muted' : 'ghost'"
          >
            <ASBlock
              :block="block"
              :plain="isUser"
              :expandable="isUser"
            />
          </Bubble>
        </template>

        <!-- 助手回复出错 / 用户消息发送失败（如网络异常，消息实际未送达） -->
        <div
          v-if="message.finished_reason === 'error' || (isUser && message.error)"
          class="tw-rounded-md tw-border tw-border-red-200 tw-bg-red-50 tw-p-3 tw-text-sm tw-text-red-900 dark:tw-border-red-900 dark:tw-bg-red-950 dark:tw-text-red-50"
        >
          <div class="tw-flex tw-items-center tw-gap-2 tw-font-medium">
            <Icon
              icon="lucide:triangle-alert"
              class="tw-h-4 tw-w-4"
            />
            {{ message.finished_reason === 'error' ? '回复出错' : '发送失败' }}
          </div>
          <p class="tw-mt-1 tw-text-xs">
            {{ message.error?.message || (message.finished_reason === 'error' ? '未知错误' : '消息未送达，请重试') }}
          </p>
        </div>
      </div>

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
        <el-button
          v-if="hasText"
          type="text"
          size="mini"
          @click="copyText"
        >
          <Icon
            :icon="copied ? 'lucide:check' : 'lucide:copy'"
            class="tw-h-3 tw-w-3"
          />
        </el-button>
      </div>
      <div
        v-else
        class="as-message-toolbar tw-flex tw-items-center tw-justify-end tw-gap-1"
      >
        <span
          v-if="pending"
          class="tw-flex tw-items-center tw-gap-1 tw-text-xs tw-text-muted-foreground"
          :title="pending.tip || null"
        >
          <Icon
            icon="lucide:loader-2"
            class="tw-h-3 tw-w-3 tw-animate-spin"
          />
          <span>{{ pending.text }}</span>
        </span>
        <span class="tw-font-mono tw-text-xs tw-text-muted-foreground">{{ timeText }}</span>
        <el-button
          v-if="hasText"
          type="text"
          size="mini"
          @click="copyText"
        >
          <Icon
            :icon="copied ? 'lucide:check' : 'lucide:copy'"
            class="tw-h-3 tw-w-3"
          />
        </el-button>
      </div>
    </div>
  </div>
</template>

<script>
import { defineComponent, ref, computed, watch, onUnmounted } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { format } from 'date-fns';
import { getContentBlocks, getTextContent } from '@agentscope-ai/agentscope/message';
import { SdkMessageRole } from '@/constants/protocol';
import { copyToClipboard, formatNumber, formatTime, durationMs } from '@/utils/common';
import Bubble from '@/components/ui/Bubble.vue';
import Badge from '@/components/ui/Badge.vue';
import ASBlock from './ASBlock.vue';
import AudioInlineControl from './AudioInlineControl.vue';

export default defineComponent({
  name: 'ASMessageBubble',
  components: { Icon, Bubble, Badge, ASBlock, AudioInlineControl },
  props: {
    message: { type: Object, required: true },
    /** 发送/等待提示 `{ text, tip }`；由 ChatContent 只挂到最后一条用户消息上 */
    pending: { type: Object, default: null },
  },
  setup(props) {
    // role 在消息生命周期内不变，但 finished_at 会随 REPLY_END 变化，
    // 必须是 computed——setup 只执行一次，静态取值会让计时器永不停止。
    const isUser = computed(() => props.message.role === SdkMessageRole.USER);
    const isRunning = computed(() => !props.message.finished_at);
    const now = ref(Date.now());
    let timer = null;

    watch(
      isRunning,
      (running) => {
        if (running) {
          now.value = Date.now();
          timer = setInterval(() => {
            now.value = Date.now();
          }, 1000);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      },
      { immediate: true },
    );
    onUnmounted(() => {
      if (timer) clearInterval(timer);
    });

    const startMs = new Date(props.message.created_at).getTime();
    const timeText = computed(() => format(startMs, 'MM-dd HH:mm:ss'));
    const elapsedText = computed(() => {
      // 进行中读 now.value 建立响应式依赖，保证每秒刷新
      const ms = durationMs(
        props.message.created_at,
        isRunning.value ? new Date(now.value) : props.message.finished_at,
      );
      return ms === undefined ? '' : formatTime(ms / 1000);
    });

    const hasUsage = computed(
      () =>
        props.message.usage &&
        ((props.message.usage.input_tokens || 0) > 0 || (props.message.usage.output_tokens || 0) > 0),
    );

    // 只判断「有没有文本块」：模板里用它决定复制按钮，不能读 block.text——
    // 否则每个文本增量都会让整个气泡重渲染。
    const hasText = computed(() => getContentBlocks(props.message, 'text').length > 0);

    const copied = ref(false);
    async function copyText() {
      const text = getTextContent(props.message, '\n\n') || '';
      if (!(await copyToClipboard(text))) return;
      copied.value = true;
      setTimeout(() => {
        copied.value = false;
      }, 2000);
    }

    function groupToolCalls(content) {
      const callMap = new Map();
      const orphanResults = [];
      const ordering = [];

      for (const block of content) {
        if (block.type === 'tool_call') {
          callMap.set(block.id, { call: block });
          ordering.push({ type: 'tool', id: block.id });
        } else if (block.type === 'tool_result') {
          const matching = callMap.get(block.id);
          if (matching) matching.result = block;
          else orphanResults.push(block);
        } else {
          ordering.push({ type: 'other', block });
        }
      }

      const result = [];
      let current = [];
      function flush() {
        if (current.length === 0) return;
        result.push({ type: 'tool_call_group', calls: current });
        current = [];
      }

      for (const item of ordering) {
        if (item.type === 'other') {
          flush();
          result.push(item.block);
        } else {
          const entry = callMap.get(item.id);
          if (entry) current.push(entry);
        }
      }
      flush();

      for (const block of orphanResults) {
        result.push({
          type: 'tool_call_group',
          calls: [
            {
              call: {
                type: 'tool_call',
                id: block.id,
                name: block.name,
                input: '',
                state: 'finished',
                created_at: block.created_at,
                finished_at: block.finished_at,
              },
              result: block,
            },
          ],
        });
      }

      return result;
    }

    // 块的稳定 key：索引在「中间插入新块」时会整体错位，导致整串组件重挂。
    function blockKey(block, index) {
      if (block.type === 'tool_call_group') return `group:${block.calls[0]?.call?.id ?? index}`;
      return block.id ?? `index:${index}`;
    }

    const blocks = computed(() => groupToolCalls(props.message.content).filter((b) => b.type !== 'data'));
    const dataBlocks = computed(() => props.message.content.filter((b) => b.type === 'data'));
    const audioBlocks = computed(() => dataBlocks.value.filter((b) => b.source?.media_type?.startsWith('audio/')));

    return {
      isUser,
      isRunning,
      timeText,
      elapsedText,
      hasUsage,
      hasText,
      copied,
      copyText,
      blocks,
      dataBlocks,
      audioBlocks,
      blockKey,
      formatNumber,
    };
  },
});
</script>
