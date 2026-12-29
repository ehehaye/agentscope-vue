<template>
  <div class="tw-flex tw-h-full tw-flex-col">
    <header
      class="tw-flex tw-flex-wrap tw-items-center tw-gap-3 tw-border-b tw-border-border tw-bg-card tw-px-6 tw-py-3"
    >
      <div class="tw-min-w-0">
        <h1 class="tw-text-sm tw-font-semibold tw-text-foreground">渲染基准</h1>
        <p class="tw-mt-0.5 tw-text-xs tw-text-muted-foreground">
          同一份 mock 数据、两条渲染路径的对比：SSE 回放通过 /mock/stream 拉取 mock/stream.txt，按所选节奏以真实 SSE
          送达（fetch + 流式读取 + 按批渲染）；历史整载通过 /mock/messages 拉取由事件重放生成的
          mock/messages.txt，一次性上屏。均统计耗时并用渲染探针校验结果。「选择日志文件回放」不经过
          devServer，直接回放本地 SSE 抓包（如团队流水线 TeamPipeline.txt）。
        </p>
      </div>
      <div class="tw-flex-1"></div>
    </header>

    <!-- 控制 + 统计 | 渲染结果（左右布局） -->
    <div class="tw-flex tw-min-h-0 tw-flex-1">
      <!-- 控制 + 统计 -->
      <div class="tw-w-96 tw-shrink-0 tw-overflow-y-auto tw-border-r tw-border-border tw-p-4">
        <!-- 控制区 -->
        <div class="tw-space-y-3">
          <div class="tw-flex tw-gap-2">
            <el-button
              size="small"
              type="primary"
              :loading="running"
              :disabled="running"
              @click="runSse"
              >SSE 拉流回放</el-button
            >
            <el-button
              size="small"
              :loading="historyLoading"
              :disabled="running || historyLoading"
              @click="loadHistory"
              >拉取历史消息</el-button
            >
            <el-button
              v-show="messages.length > 0 && !running && !historyLoading"
              size="small"
              @click="clearMessages"
              >清空</el-button
            >
            <el-button
              v-show="running"
              size="small"
              type="danger"
              @click="stop"
              >停止</el-button
            >
          </div>
          <el-select
            v-model="speed"
            size="small"
            class="tw-w-full"
            :disabled="running"
          >
            <el-option
              v-for="option in speedOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
          <div class="tw-flex tw-gap-2">
            <el-button
              size="small"
              :disabled="running || historyLoading"
              @click="pickFile"
              >选择日志文件回放</el-button
            >
            <input
              ref="fileInput"
              type="file"
              accept=".txt,.log,.sse"
              class="tw-hidden"
              @change="onFileChange"
            />
          </div>
          <div
            v-if="error"
            class="tw-text-xs tw-text-destructive"
          >
            {{ error }}
          </div>
        </div>

        <!-- 统计 -->
        <div class="tw-mt-4 tw-rounded-lg tw-border tw-border-border tw-bg-card tw-p-4">
          <div class="tw-flex tw-items-center tw-gap-2">
            <span class="tw-text-sm tw-font-medium">回放统计</span>
            <span
              v-if="stats"
              class="tw-rounded tw-bg-muted tw-px-1.5 tw-py-0.5 tw-font-mono tw-text-10px tw-text-muted-foreground"
              >{{ stats.finished ? '已结束' : running ? '流式中' : '已停止' }}</span
            >
          </div>
          <dl
            v-if="stats"
            class="tw-mt-3 tw-grid tw-grid-cols-2 tw-gap-x-4 tw-gap-y-1 tw-text-xs md:tw-grid-cols-3"
          >
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">事件</dt>
              <dd class="tw-font-mono">{{ stats.events }}</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">耗时</dt>
              <dd class="tw-font-mono">{{ stats.ms / 1000 }} s</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">每条</dt>
              <dd class="tw-font-mono">{{ stats.perEventMs }} ms</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">渲染次数</dt>
              <dd class="tw-font-mono">{{ stats.renders }}</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">块数</dt>
              <dd class="tw-font-mono">{{ stats.blocks }}</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">文本字符</dt>
              <dd class="tw-font-mono">{{ stats.textChars }}</dd>
            </div>
            <div class="tw-flex tw-justify-between">
              <dt class="tw-text-muted-foreground">日志一致</dt>
              <dd
                class="tw-font-mono"
                :class="stats.textChars === stats.expectedChars ? 'tw-text-green-600' : 'tw-text-destructive'"
              >
                {{ stats.textChars === stats.expectedChars ? '是' : `否（期望 ${stats.expectedChars}）` }}
              </dd>
            </div>
          </dl>
          <div
            v-if="stats && stats.topComponents.length > 0"
            class="tw-mt-2 tw-border-t tw-border-border tw-pt-2"
          >
            <div class="tw-text-10px tw-text-muted-foreground">组件更新 Top 8</div>
            <div
              v-for="[name, count] in stats.topComponents"
              :key="name"
              class="tw-flex tw-justify-between tw-text-10px"
            >
              <span class="tw-text-muted-foreground">{{ name }}</span>
              <span class="tw-font-mono">{{ count }}</span>
            </div>
          </div>
          <p
            v-else
            class="tw-mt-3 tw-text-xs tw-text-muted-foreground"
          >
            尚未运行
          </p>
        </div>

        <!-- 运行状态：放在统计下方，出现/消失时不影响上方内容 -->
        <div class="tw-mt-4 tw-space-y-2">
          <div
            v-if="running"
            class="tw-font-mono tw-text-xs tw-text-muted-foreground"
          >
            已接收 {{ progress }}<template v-if="totalEvents"> / {{ totalEvents }}</template> 条
          </div>
          <div
            v-if="historyInfo"
            class="tw-font-mono tw-text-xs tw-text-muted-foreground"
          >
            历史 {{ historyInfo.count }} 条 · {{ historyInfo.ms }} ms · 渲染 {{ historyInfo.renders }} 次
          </div>
          <div
            v-if="localInfo"
            class="tw-font-mono tw-text-xs tw-text-muted-foreground"
          >
            {{ localInfo.name }} · {{ localInfo.size }} · {{ localInfo.events }} 条事件
          </div>
          <div
            v-if="domInfo"
            class="tw-font-mono tw-text-xs tw-text-muted-foreground"
          >
            DOM 元素 {{ domInfo.elements }} · 文本节点 {{ domInfo.texts }} · JS 堆 {{ domInfo.heap }}
          </div>
        </div>
      </div>

      <!-- 渲染结果：与生产一致的 ChatContent（只读内嵌，隐藏输入框） -->
      <div class="tw-flex tw-min-w-0 tw-flex-1 tw-flex-col tw-bg-canvas">
        <ChatContent
          :msgs="messages"
          :phase="phase"
          hide-input
          empty-text="点击「SSE 拉流回放」或「选择日志文件回放」后，这里会显示由 SSE 事件流渲染出的消息。"
        />
      </div>
    </div>
  </div>
</template>

<script>
import { defineComponent, ref, reactive, computed, nextTick, onMounted, onUnmounted } from '@/composables/vue';
import Vue from 'vue';
import { EventType } from '@agentscope-ai/agentscope/event';
import chat from '@/store/modules/chat';
import ChatContent from '@/components/chat/ChatContent.vue';
import { AppReplyPhase } from '@/constants/app-state';
import { SseBatchStream } from '@/utils/SseBatchStream';

/** 开发期 mock SSE（见 vue.config.js），把 mock/stream.txt 当真实事件流发送。 */
const SSE_URL = '/mock/stream';
/** 开发期 mock 历史消息（见 vue.config.js），返回 messages.txt 生成的 /messages 响应。 */
const MESSAGES_URL = '/mock/messages';

/**
 * 渲染次数探针：全局 mixin 对每个组件的每次更新计数。
 * 注意 Vue.mixin 是全局注册（Vue 单例），首次进入本页后即对全应用生效且无法注销；
 * 因此用 probeEnabled 开关把计数严格限定在本页挂载期间，其它页面只剩一次布尔判断。
 * 相对 wall-clock，它不受机器负载影响，适合做优化前后对比；
 * `window.__asRenderProbe` 便于在控制台查看分组件明细。
 */
const renderProbe = { total: 0, byComp: Object.create(null) };
let probeEnabled = false;
Vue.mixin({
  updated() {
    if (!probeEnabled) return;
    const name = this.$options.name || this.$options._componentTag || 'anonymous';
    renderProbe.total += 1;
    renderProbe.byComp[name] = (renderProbe.byComp[name] || 0) + 1;
  },
});
if (typeof window !== 'undefined') window.__asRenderProbe = renderProbe;
function resetRenderProbe() {
  renderProbe.total = 0;
  renderProbe.byComp = Object.create(null);
}

/** 一条事件列表应渲染出的文本量，用来判断有没有事件被丢弃。 */
function expectedText(events) {
  return events.filter((e) => e.type === 'TEXT_BLOCK_DELTA').reduce((sum, e) => sum + (e.delta || '').length, 0);
}

/** 从渲染结果里取实际值：团队流水线有多条回复并存，按所有消息汇总。 */
function inspect(messages) {
  let blocks = 0;
  let textChars = 0;
  for (const message of messages) {
    const content = (message && message.content) || [];
    blocks += content.length;
    textChars += content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('').length;
  }
  return { blocks, textChars };
}

/**
 * 把一份 SSE 抓包文本拆成事件数组：按 `data:` 行解析（与 SseBatchStream 同口径），
 * 注释帧（`:heartbeat`）与空行跳过。
 */
function parseSseText(text) {
  const events = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const json = line.slice(5).trim();
    if (json) events.push(JSON.parse(json));
  }
  return events;
}

export default defineComponent({
  name: 'BenchmarkDevPage',
  components: { ChatContent },
  setup() {
    const speed = ref(0);
    const speedOptions = [
      { label: '全速', value: 0 },
      { label: '10000 条/秒', value: 10000 },
      { label: '1000 条/秒', value: 1000 },
      { label: '100 条/秒', value: 100 },
      { label: '真实节奏（13 条/秒）', value: 13 },
    ];
    const running = ref(false);
    const progress = ref(0);
    const totalEvents = ref(0);
    const error = ref('');
    const stats = ref(null);
    const historyLoading = ref(false);
    const historyInfo = ref(null);
    const domInfo = ref(null);
    const localInfo = ref(null);
    const fileInput = ref(null);
    let cancelled = false;
    let controller = null;

    // 页面私有的 chat 状态：直接用 chat 模块的 mutation/action，但不进全局 store，
    // 避免影响正在打开的会话。
    const state = reactive(chat.state());
    const commit = (type, payload) => chat.mutations[type](state, payload);
    const dispatch = (type, payload) => chat.actions[type]({ commit, dispatch, state }, payload);
    const processEvents = (events) => dispatch('processEvents', { events });
    const messages = computed(() => state.messages);
    const phase = computed(() => state.phase);

    // 探针只在本页挂载期间计数（Vue.mixin 全局注册且无法注销，见 renderProbe 处说明）
    onMounted(() => {
      probeEnabled = true;
    });
    onUnmounted(() => {
      probeEnabled = false;
    });

    function clearMessages() {
      if (running.value) return;
      commit('SET_MESSAGES', []);
      commit('SET_CURRENT_REPLY_ID', null);
      commit('SET_PHASE', AppReplyPhase.IDLE);
      stats.value = null;
      progress.value = 0;
      totalEvents.value = 0;
      historyInfo.value = null;
      domInfo.value = null;
      localInfo.value = null;
      error.value = '';
    }

    function stop() {
      cancelled = true;
      controller?.abort();
    }

    /**
     * 渲染结果的 DOM 占用统计：元素 / 文本节点数（TreeWalker 遍历 #as-chat-history）
     * 与 JS 堆大小（performance.memory，仅 Chromium 提供）。
     */
    function collectDom() {
      const root = document.getElementById('as-chat-history');
      if (!root) return null;
      let elements = 0;
      let texts = 0;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === Node.ELEMENT_NODE) elements += 1;
        else if (node.nodeValue.trim()) texts += 1;
      }
      const heap = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : '不可用';
      return { elements, texts, heap };
    }

    function collect(received, ms) {
      const got = inspect(state.messages);
      return {
        events: received.length,
        ms: Math.round(ms),
        perEventMs: received.length ? Math.round((ms / received.length) * 100) / 100 : 0,
        renders: renderProbe.total,
        blocks: got.blocks,
        textChars: got.textChars,
        expectedChars: expectedText(received),
        finished: state.messages.length > 0 && state.messages.every((message) => message.finished_at),
        topComponents: Object.entries(renderProbe.byComp)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8),
      };
    }

    /**
     * 逐批消费事件：SSE 拉流与本地日志回放共用同一段流程。
     * 每批同步处理完再 nextTick（一批只渲染一次），并实时刷新统计面板。
     * @param {AsyncIterable<object[]>} batches
     * @param {object[]} received 已接收事件，供统计读回
     * @param {number} started performance.now() 起点
     * @param {{ stopOnReplyEnd?: boolean }} [options]
     *   stopOnReplyEnd：mock/抓包发完不关连接，需要按 REPLY_END 主动收尾；
     *   本地日志是有限序列，自然跑完即可（团队流水线里本就有多个 REPLY_END）。
     */
    async function consumeBatches(batches, received, started, { stopOnReplyEnd = false } = {}) {
      for await (const batch of batches) {
        if (cancelled) break;
        // 与 openConversation 一致：每批同步处理完再等下一批。
        received.push(...batch);
        processEvents(batch);
        await nextTick();
        // 流式过程中实时刷新统计，面板不再显示「尚未运行」；结束后在 finish 里做最终统计。
        progress.value = received.length;
        stats.value = collect(received, performance.now() - started);
        if (stopOnReplyEnd && batch.some((event) => event.type === EventType.REPLY_END)) break;
      }
    }

    /** 收尾：写最终统计、复位运行态，并在 Markdown 尾部节流落地后再取 DOM 统计。 */
    function finish(received, started) {
      controller = null;
      progress.value = received.length;
      stats.value = collect(received, performance.now() - started);
      running.value = false;
      // MarkdownRenderer 尾部解析按 120ms 节流，稍等最后一拍落地后再取 DOM 统计
      setTimeout(() => {
        domInfo.value = collectDom();
      }, 300);
    }

    /**
     * 通过 mock SSE 拉流。
     * 事件读取与攒批与生产 `api/session.js#streamEvents` 完全共用同一段实现。
     */
    async function runSse() {
      if (running.value) return;
      clearMessages();
      resetRenderProbe();
      running.value = true;
      cancelled = false;
      progress.value = 0;
      const received = [];
      const ctrl = new AbortController();
      controller = ctrl;
      const started = performance.now();
      try {
        const res = await fetch(`${SSE_URL}?speed=${speed.value}`, { signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);
        totalEvents.value = Number(res.headers.get('X-Total-Events')) || 0;
        await consumeBatches(new SseBatchStream(res.body), received, started, { stopOnReplyEnd: true });
        // generator 收尾时已 releaseLock，这里把底层流取消掉，让 mock 服务端停表。
        await res.body.cancel().catch(() => {});
      } catch (e) {
        if (!cancelled) error.value = e?.message || String(e);
      } finally {
        finish(received, started);
      }
    }

    /**
     * 本地 SSE 抓包回放：读文件 → 解析 `data:` 帧 → 按所选节奏
     * 喂给与 SSE 拉流相同的消费流程。与 /mock/stream 的区别只是数据来源，
     * 因此大体积抓包（如团队流水线 TeamPipeline.txt）不必进仓库。
     */
    async function playLocal(file) {
      if (!file || running.value) return;
      error.value = '';
      let events;
      try {
        events = parseSseText(await file.text());
      } catch (e) {
        error.value = `日志解析失败：${e?.message || String(e)}`;
        return;
      }
      clearMessages();
      resetRenderProbe();
      running.value = true;
      cancelled = false;
      progress.value = 0;
      totalEvents.value = events.length;
      localInfo.value = {
        name: file.name,
        size: `${(file.size / 1048576).toFixed(1)} MB`,
        events: events.length,
      };
      const received = [];
      const started = performance.now();
      try {
        await consumeBatches(localBatches(events), received, started);
      } catch (e) {
        if (!cancelled) error.value = e?.message || String(e);
      } finally {
        finish(received, started);
      }
    }

    /**
     * 把事件切批放行，节奏口径与 /mock/stream 一致：20 ms 一拍、每拍 round(speed / 50) 条；
     * speed 为 0（全速）时按 SSE_BATCH_MAX 的 200 条一批，只让出主线程不额外等待。
     */
    async function* localBatches(events) {
      const perTick = speed.value > 0 ? Math.max(1, Math.round(speed.value / 50)) : 200;
      const interval = speed.value > 0 ? Math.round((perTick / speed.value) * 1000) : 0;
      for (let index = 0; index < events.length; index += perTick) {
        if (cancelled) return;
        yield events.slice(index, index + perTick);
        // 放行后让出主线程，浏览器才有机会把这一批真正画出来
        await new Promise((resolve) => setTimeout(resolve, interval));
      }
    }

    function pickFile() {
      fileInput.value?.click();
    }

    function onFileChange(event) {
      const file = event.target.files?.[0];
      // 复位 value，否则再次选择同一个文件不会触发 change
      event.target.value = '';
      if (file) playLocal(file);
    }

    /**
     * 模拟 openConversation 的「拉历史」分支：GET /mock/messages 一次性拿到
     * messages.txt 里由事件流重放出的完整 Msg[]，直接 SET_MESSAGES 上屏，不走 SSE。
     * 用于对比「事件流回放」与「历史整载」两条渲染路径的开销（渲染次数走同一探针）。
     */
    async function loadHistory() {
      if (running.value || historyLoading.value) return;
      clearMessages();
      resetRenderProbe();
      historyLoading.value = true;
      const started = performance.now();
      try {
        const res = await fetch(MESSAGES_URL);
        if (!res.ok) throw new Error(`messages ${res.status}`);
        const { messages: history, is_running: isRunning } = await res.json();
        // 与 openConversation 一致：历史一次性 SET_MESSAGES；is_running 时相位进 streaming。
        commit('SET_MESSAGES', history || []);
        if (isRunning) commit('SET_PHASE', AppReplyPhase.STREAMING);
        await nextTick();
        historyInfo.value = {
          count: (history || []).length,
          ms: Math.round(performance.now() - started),
          renders: renderProbe.total,
        };
        // 历史整载的首渲染同步解析，nextTick 后 DOM 即就绪
        domInfo.value = collectDom();
      } catch (e) {
        error.value = e?.message || String(e);
      } finally {
        historyLoading.value = false;
      }
    }

    return {
      speed,
      speedOptions,
      running,
      progress,
      totalEvents,
      error,
      stats,
      messages,
      phase,
      historyLoading,
      historyInfo,
      domInfo,
      localInfo,
      fileInput,
      clearMessages,
      runSse,
      loadHistory,
      pickFile,
      onFileChange,
      stop,
    };
  },
});
</script>
