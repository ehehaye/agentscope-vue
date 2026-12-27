/**
 * SSE 事件攒批流：把 SSE 响应体解析成事件批序列，供 `for await` 消费。
 *
 * 解决的问题：网络分片到达多快，渲染就被迫多频。1000 条/秒的压力下每 20ms 来一小片，
 * 来一片渲染一次的话，渲染次数随到达速率线性上涨。这里把节奏收回来：
 *
 *   网络分片 ──解析──→ pending 缓冲区 ──时间闸门──→ 体积闸门 ──→ 一批事件（渲染一次）
 *                    只攒不吐                 ≥50ms 才开      单批 ≤200
 *
 * 两级闸门串联：时间闸门决定「何时开闸」（渲染频率封顶在 `SSE_RENDER_INTERVAL_MS`），
 * 体积闸门决定「开闸后放多少」（单批不超过 `SSE_BATCH_MAX`，防止追平回放时出现超长
 * 同步段）。真实生产流的分片间隔远大于 50ms，每片到达即可放行，行为与不攒批一致。
 *
 * 时间线示例（1000 条/秒，网络每 20ms 送来 20 条）：
 *    0ms  分片#1 → pending=[20条]   距上次开闸不足 50ms，继续攒
 *   20ms  分片#2 → pending=[40条]   继续攒
 *   40ms  分片#3 → pending=[60条]   继续攒
 *   60ms  到点开闸 → 一次放行 60 条，渲染 1 次（而不是 3 次）
 *
 * 解析按 `data:` 行进行，不完整行留在缓冲区等下一个分片拼齐。
 */
const SSE_BATCH_MAX = 200;
const SSE_RENDER_INTERVAL_MS = 50;

/**
 * 开闸信号：缓冲区到点、但网络一直没有新数据时由定时器发出。
 * SSE 发完事件后连接长期保持打开（永远不会 done），尾部事件只能靠它吐出。
 */
const TAIL_TICK = Symbol('tail');

export class SseBatchStream {
  /**
   * @param {ReadableStream<Uint8Array>} body fetch 响应的 `body`
   */
  constructor(body) {
    /** @type {ReadableStreamDefaultReader<Uint8Array>} */
    this.reader = body.getReader();
    /** @type {TextDecoder} */
    this.decoder = new TextDecoder();
    /** @type {string} 不完整行的缓冲：等下一个分片拼齐。 */
    this.buffer = '';
    /** @type {import('@agentscope-ai/agentscope/event').AgentEvent[]} 已解析、待放行的事件：两级闸门之间的缓冲区。 */
    this.pending = [];
    /** @type {number} 时间闸门基点：上次开闸时刻。初值取负间隔，让首个分片无需等待即可开闸。 */
    this.lastFlushAt = -SSE_RENDER_INTERVAL_MS;
    /** @type {Promise<ReadableStreamReadResult<Uint8Array>>|null} 在途的 read() 请求：与开闸定时器竞速时若定时器先到，保留它复用（见 `nextSignal`）。 */
    this.readPromise = null;
  }

  [Symbol.asyncIterator]() {
    return this.batches();
  }

  /** 主循环：等信号 → 开闸放行 → 收数据 → 到点开闸。 */
  async *batches() {
    try {
      for (;;) {
        const signal = await this.nextSignal();
        if (signal === TAIL_TICK) {
          // 到点但没新数据：开闸放行缓冲区里攒着的事件，然后回到等数据。
          yield* this.flushPending();
          continue;
        }

        const { done, value } = signal;
        if (done) break;

        this.collectEvents(value);
        if (performance.now() - this.lastFlushAt >= SSE_RENDER_INTERVAL_MS) {
          yield* this.flushPending();
        }
      }
      // 流正常关闭：把缓冲区剩的尾巴全部放行。
      yield* this.drainPending();
    } finally {
      // 消费方 break / 中途出错都会走到这里，释放底层流。
      this.dispose();
    }
  }

  /** 体积闸门：把缓冲区按 `SSE_BATCH_MAX` 切成同步批依次放行（splice = 取走并移出缓冲区）。 */
  *drainPending() {
    while (this.pending.length > 0) yield this.pending.splice(0, SSE_BATCH_MAX);
  }

  /** 开闸放行：刷新时间闸门基点，再经体积闸门放行缓冲区。 */
  *flushPending() {
    this.lastFlushAt = performance.now();
    yield* this.drainPending();
  }

  /** 解析一个网络分片：`data:` 行进缓冲区，注释帧（`:heartbeat`）与空行跳过，不完整行留在 buffer。 */
  collectEvents(value) {
    this.buffer += this.decoder.decode(value, { stream: true });
    const lines = this.buffer.split('\n');
    // 末段可能是不完整行，留回 buffer 等下一个分片拼齐。
    this.buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const json = line.slice(5).trim();
      if (json) this.pending.push(JSON.parse(json));
    }
  }

  /**
   * 等待下一个信号，二选一：
   * - 缓冲区有攒着的事件：read()（新数据来了，解析后可能立刻开闸）与开闸定时器
   *   （等够了时间，必须把攒着的事件吐出去）竞速，谁先到算谁的。竞速是必须的——
   *   SSE 连接发完事件后长期保持打开，若只等 read()，攒着的尾部事件永远出不来。
   * - 缓冲区为空：没有可吐的内容，定时器无意义，直接等 read()。
   */
  async nextSignal() {
    // Web Streams 规定上一次 read() 未决时不能再次调用，所以保留这个 promise 复用，
    // 直到它真正返回数据（或关闭）才清空。
    if (!this.readPromise) this.readPromise = this.reader.read();
    if (this.pending.length === 0) {
      const result = await this.readPromise;
      this.readPromise = null;
      return result;
    }
    const wait = Math.max(0, SSE_RENDER_INTERVAL_MS - (performance.now() - this.lastFlushAt));
    let timer = null;
    const tail = new Promise((resolve) => {
      timer = setTimeout(() => resolve(TAIL_TICK), wait);
    });
    const result = await Promise.race([this.readPromise, tail]);
    // 竞速结束：无论谁赢，输掉一方的 promise 会被丢弃，定时器必须清掉。
    clearTimeout(timer);
    if (result !== TAIL_TICK) this.readPromise = null;
    return result;
  }

  /**
   * 迭代收尾（消费方 break、出错、正常结束都会经过）。
   * 若此刻 read() 仍在途，releaseLock 会让它以错误结束；挂上空 catch，
   * 避免「丢弃的 promise」报未处理 rejection。
   */
  dispose() {
    if (this.readPromise) this.readPromise.catch(() => {});
    this.readPromise = null;
    this.reader.releaseLock();
  }
}
