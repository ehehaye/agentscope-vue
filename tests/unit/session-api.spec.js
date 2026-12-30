import { client } from '@/api/client';
import { sessionApi } from '@/api/session';

jest.mock('@/api/client', () => ({ client: { request: jest.fn() } }));

describe('sessionApi.messagesAll', () => {
  beforeEach(() => client.request.mockReset());

  it('按游标向前翻页，并把各页按时间升序拼接', async () => {
    client.request
      .mockResolvedValueOnce({ messages: [{ id: 'm3' }, { id: 'm4' }], has_more: true })
      .mockResolvedValueOnce({ messages: [{ id: 'm1' }, { id: 'm2' }], has_more: false });

    const { messages: all } = await sessionApi.messagesAll('s1', 'a1');

    expect(all.map((msg) => msg.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(client.request).toHaveBeenNthCalledWith(1, 'session.messages', {
      pathParams: { sessionId: 's1' },
      params: { agent_id: 'a1', limit: '200' },
    });
    expect(client.request).toHaveBeenNthCalledWith(2, 'session.messages', {
      pathParams: { sessionId: 's1' },
      params: { agent_id: 'a1', limit: '200', before: 'm3' },
    });
  });

  it('has_more 为 false 时只请求一页', async () => {
    client.request.mockResolvedValue({ messages: [{ id: 'm1' }], has_more: false });

    const { messages: all } = await sessionApi.messagesAll('s1', 'a1');

    expect(all.map((msg) => msg.id)).toEqual(['m1']);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('has_more 但没有游标时停止，避免死循环', async () => {
    client.request.mockResolvedValue({ messages: [{ text: '无 id' }], has_more: true });

    const { messages: all } = await sessionApi.messagesAll('s1', 'a1');

    expect(all).toHaveLength(1);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('空页直接结束', async () => {
    client.request.mockResolvedValue({ messages: [], has_more: true });

    await expect(sessionApi.messagesAll('s1', 'a1')).resolves.toEqual({
      messages: [],
      is_running: false,
      eventCursor: null,
    });
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('透传各页响应里的 is_running', async () => {
    client.request
      .mockResolvedValueOnce({ messages: [{ id: 'm3' }], has_more: true, is_running: false })
      .mockResolvedValueOnce({ messages: [{ id: 'm1' }], has_more: false, is_running: true });

    const { messages: all, is_running: isRunning } = await sessionApi.messagesAll('s1', 'a1');

    expect(all.map((msg) => msg.id)).toEqual(['m1', 'm3']);
    expect(isRunning).toBe(true);
  });

  it('透传最新页响应里的 event_cursor 作为重放游标', async () => {
    client.request
      .mockResolvedValueOnce({ messages: [{ id: 'm3' }], has_more: true, event_cursor: 'cur-1' })
      .mockResolvedValueOnce({ messages: [{ id: 'm1' }], has_more: false });

    const { eventCursor } = await sessionApi.messagesAll('s1', 'a1');

    expect(eventCursor).toBe('cur-1');
  });

  it('streamEvents 把 after 游标透传为查询参数', async () => {
    // body 非法让生成器在建流时失败即可，断言重点是请求参数
    client.request.mockResolvedValue({ body: undefined });

    await sessionApi
      .streamEvents('s1', 'a1', undefined, undefined, { after: 'cur-1' })
      .next()
      .catch(() => {});

    expect(client.request).toHaveBeenCalledWith(
      'session.streamEvents',
      expect.objectContaining({ params: { agent_id: 'a1', after: 'cur-1' } }),
    );
  });

  it('streamEvents 不传 after 时不带该查询参数', async () => {
    client.request.mockResolvedValue({ body: undefined });

    await sessionApi
      .streamEvents('s1', 'a1')
      .next()
      .catch(() => {});

    expect(client.request).toHaveBeenCalledWith(
      'session.streamEvents',
      expect.objectContaining({ params: { agent_id: 'a1' } }),
    );
  });
});
