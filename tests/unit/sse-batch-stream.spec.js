import { SseBatchStream } from '@/utils/SseBatchStream';

const encoder = new TextEncoder();

/** 可手动推送分片的 SSE 响应体替身：读取挂起时等待 push/close。 */
function createStreamBody() {
  const queue = [];
  let waiter = null;
  let closed = false;
  const releaseLock = jest.fn();
  const cancel = jest.fn(() => {
    closed = true;
    return Promise.resolve();
  });
  const body = {
    getReader() {
      return {
        read() {
          if (queue.length > 0) {
            return Promise.resolve({ done: false, value: encoder.encode(queue.shift()) });
          }
          if (closed) return Promise.resolve({ done: true, value: undefined });
          return new Promise((resolve) => {
            waiter = resolve;
          });
        },
        releaseLock,
      };
    },
    cancel,
  };
  return {
    body,
    releaseLock,
    push(text) {
      if (waiter) {
        const resolve = waiter;
        waiter = null;
        resolve({ done: false, value: encoder.encode(text) });
      } else {
        queue.push(text);
      }
    },
    close() {
      closed = true;
      if (waiter) {
        const resolve = waiter;
        waiter = null;
        resolve({ done: true, value: undefined });
      }
    },
  };
}

const frame = (events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');

/** 把生成器消费到 out，返回消费完成（或流关闭后）的 Promise。 */
function consume(gen, out) {
  return (async () => {
    for await (const batch of gen) out.push(batch);
  })();
}

/** 排空微任务，让挂起的 read/getReader 解析回调推进生成器。 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('SseBatchStream', () => {
  let clock;
  let batches;
  let stream;
  let finished;

  beforeEach(() => {
    clock = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    batches = [];
    stream = createStreamBody();
    finished = consume(new SseBatchStream(stream.body), batches);
  });

  afterEach(() => {
    stream.close();
    jest.restoreAllMocks();
  });

  it('首个分片立即发射，跳过注释帧，按 data: 行解析', async () => {
    stream.push(`:heartbeat\ndata: ${JSON.stringify({ id: 1 })}\n\ndata: ${JSON.stringify({ id: 2 })}\n\n`);
    await settle();

    expect(batches).toEqual([[{ id: 1 }, { id: 2 }]]);
  });

  it('不完整行留在缓冲区，与下一个分片拼齐后解析', async () => {
    stream.push(`data: ${JSON.stringify({ id: 1 })}\n\ndata: ${JSON.stringify({ id: 2 })}`);
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    clock = 130;
    stream.push('\n\n');
    await settle();
    expect(batches).toEqual([[{ id: 1 }], [{ id: 2 }]]);
  });

  it('快于节奏间隔的分片合并成一次发射', async () => {
    stream.push(frame([{ id: 1 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    // 时钟未前进：后续分片只进缓冲区，不发射
    stream.push(frame([{ id: 2 }]));
    await settle();
    stream.push(frame([{ id: 3 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    clock = 130;
    stream.push(frame([{ id: 4 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }], [{ id: 2 }, { id: 3 }, { id: 4 }]]);
  });

  it('到达间隔大于节奏时分片即时发射，不引入额外延迟', async () => {
    stream.push(frame([{ id: 1 }]));
    await settle();

    clock = 130;
    stream.push(frame([{ id: 2 }]));
    await settle();

    clock = 260;
    stream.push(frame([{ id: 3 }]));
    await settle();

    expect(batches).toEqual([[{ id: 1 }], [{ id: 2 }], [{ id: 3 }]]);
  });

  it('单次发射超过 200 条时按 200 切片，限制单批同步处理量', async () => {
    const events = Array.from({ length: 450 }, (_, i) => ({ id: i }));
    stream.push(frame(events));
    await settle();

    expect(batches.map((b) => b.length)).toEqual([200, 200, 50]);
  });

  it('缓冲区到点后即使无新分片、流也不关闭，也借定时器吐出', async () => {
    stream.push(frame([{ id: 1 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    // 分片进缓冲但未到发射点，此后不再来数据（真实 SSE 发完不关连接）
    stream.push(frame([{ id: 2 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    // 尾部定时器按真实时间触发（约 120ms）
    await new Promise((resolve) => setTimeout(resolve, 150));
    await settle();
    expect(batches).toEqual([[{ id: 1 }], [{ id: 2 }]]);
  });

  it('流结束时把攒着的尾巴一次性吐出，并释放读取锁', async () => {
    stream.push(frame([{ id: 1 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    stream.push(frame([{ id: 2 }]));
    await settle();
    expect(batches).toEqual([[{ id: 1 }]]);

    stream.close();
    await finished;

    expect(batches).toEqual([[{ id: 1 }], [{ id: 2 }]]);
    expect(stream.releaseLock).toHaveBeenCalled();
  });
});
