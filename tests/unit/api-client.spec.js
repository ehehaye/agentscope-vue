/**
 * api/client 单测：请求编排与错误归一。
 *
 * 重点覆盖报告点名的两条高风险分支：
 * - proxy 模式把业务失败包装成 200 + { success: false } 的错误提取
 * - 超时（AbortSignal TimeoutError）/ 网络不可达 / 主动取消的区分
 * 以及非 2xx 的 detail 提取（字符串、FastAPI 422 数组、非 JSON 回落）。
 *
 * fetch 用轻量 Response 桩替换；toast 被 mock，避免依赖 Element UI。
 */
import { client, ApiError, TIMEOUT_STATUS } from '@/api/client';
import { AppStorageKeys } from '@/constants/app-state';
import { toast } from '@/lib/toast';

jest.mock('@/lib/toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

// jsdom 20 的 AbortSignal 没有 timeout/any，client 默认会调用 AbortSignal.timeout
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = () => new AbortController().signal;
}
if (typeof AbortSignal.any !== 'function') {
  AbortSignal.any = (signals) => signals[0];
}

// 轻量 Response 桩：只实现 client 用到的字段，并记录 clone/json 调用
function makeResponse(body, { status = 200, statusText = 'OK', contentType = 'application/json' } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const clone = { text: jest.fn(async () => text) };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    headers: { get: jest.fn((name) => (name.toLowerCase() === 'content-type' ? contentType : null)) },
    clone: jest.fn(() => clone),
    text: jest.fn(async () => text),
    json: jest.fn(async () => JSON.parse(text)),
  };
}

const fetchMock = jest.fn();

async function catchError(promise) {
  return promise.then(
    () => {
      throw new Error('expected promise to reject');
    },
    (error) => error,
  );
}

describe('client.request 基础请求', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(AppStorageKeys.SERVER_URL, 'http://api.test/base');
    localStorage.setItem(AppStorageKeys.USERNAME, 'alice');
    global.fetch = fetchMock;
    fetchMock.mockReset();
  });

  it('按 mapping 拼接 URL、注入请求头并解析 JSON', async () => {
    fetchMock.mockResolvedValue(makeResponse({ ok: 1 }));

    const data = await client.request('session.create', { body: { name: 'x' } });

    expect(data).toEqual({ ok: 1 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/base/sessions/');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'X-User-ID': 'alice', 'Content-Type': 'application/json' });
    expect(init.body).toBe('{"name":"x"}');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('params 写入 Query，无 body 时不带 Content-Type', async () => {
    fetchMock.mockResolvedValue(makeResponse({ sessions: [] }));

    await client.request('session.list', { params: { agent_id: 'a1' } });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/base/sessions/?agent_id=a1');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ 'X-User-ID': 'alice' });
    expect(init.body).toBeUndefined();
  });

  it('204 直接返回 undefined，不解析响应体', async () => {
    const res = makeResponse('', { status: 204, statusText: 'No Content' });
    fetchMock.mockResolvedValue(res);

    await expect(client.request('session.remove', { pathParams: { sessionId: 's1' } })).resolves.toBeUndefined();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('stream 模式返回原始 Response，不做 JSON 解析', async () => {
    const res = makeResponse({ any: 'thing' });
    fetchMock.mockResolvedValue(res);

    const returned = await client.request('session.streamEvents', {
      pathParams: { sessionId: 's1' },
      stream: true,
    });

    expect(returned).toBe(res);
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe('client.request 非 2xx 错误归一', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(AppStorageKeys.SERVER_URL, 'http://api.test/base');
    global.fetch = fetchMock;
    fetchMock.mockReset();
  });

  it('提取 JSON detail 字符串并提示', async () => {
    fetchMock.mockResolvedValue(makeResponse({ detail: '会话不存在' }, { status: 404, statusText: 'Not Found' }));

    const error = await catchError(client.request('session.list'));

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(404);
    expect(error.detail).toBe('会话不存在');
    expect(toast.error).toHaveBeenCalledWith('会话不存在');
  });

  it('FastAPI 422 的 detail 数组只拼接可读 msg', async () => {
    fetchMock.mockResolvedValue(
      makeResponse(
        { detail: [{ msg: 'field required' }, { msg: 'bad type' }, { other: 1 }] },
        { status: 422, statusText: 'Unprocessable Entity' },
      ),
    );

    const error = await catchError(client.request('session.list'));

    expect(error.status).toBe(422);
    expect(error.detail).toBe('field required\nbad type');
    expect(toast.error).toHaveBeenCalledWith('field required\nbad type');
  });

  it('非 JSON 错误体回落到纯文本', async () => {
    fetchMock.mockResolvedValue(
      makeResponse('Bad Gateway', { status: 502, statusText: 'Bad Gateway', contentType: 'text/plain' }),
    );

    const error = await catchError(client.request('session.list'));

    expect(error.status).toBe(502);
    expect(error.detail).toBe('Bad Gateway');
  });

  it('响应体与文本都为空时回落到 statusText', async () => {
    fetchMock.mockResolvedValue(
      makeResponse('', { status: 500, statusText: 'Internal Server Error', contentType: 'text/plain' }),
    );

    const error = await catchError(client.request('session.list'));

    expect(error.detail).toBe('Internal Server Error');
  });

  it('silent 模式不弹 toast，但仍抛出结构化错误', async () => {
    fetchMock.mockResolvedValue(makeResponse({ detail: '无权访问' }, { status: 403 }));

    const error = await catchError(client.request('session.list', { silent: true }));

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('client.request proxy 模式包裹错误', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(AppStorageKeys.SERVER_URL, 'http://api.test/base');
    localStorage.setItem(AppStorageKeys.API_MODE, 'proxy');
    global.fetch = fetchMock;
    fetchMock.mockReset();
  });

  it('PATCH 端点走 proxy 的 /update 覆盖，并把 200 + success:false 转成 ApiError', async () => {
    fetchMock.mockResolvedValue(makeResponse({ success: false, code: 1001, message: '会话不存在' }));

    const error = await catchError(
      client.request('session.update', { pathParams: { sessionId: 's1' }, params: { agent_id: 'a1' }, body: {} }),
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/base/sessions/s1/update?agent_id=a1');
    expect(init.method).toBe('POST');
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(1001);
    expect(error.detail).toBe('会话不存在');
    expect(toast.error).toHaveBeenCalledWith('会话不存在');
  });

  it('success 为 true 的包裹响应正常解析', async () => {
    fetchMock.mockResolvedValue(makeResponse({ success: true, data: { id: 'x' } }));

    await expect(client.request('health.check')).resolves.toEqual({ success: true, data: { id: 'x' } });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('非 JSON content-type 不参与包裹错误识别', async () => {
    fetchMock.mockResolvedValue(makeResponse({ success: false }, { contentType: 'text/plain' }));

    await expect(client.request('health.check')).resolves.toEqual({ success: false });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('响应体不是合法 JSON 时跳过包裹错误识别', async () => {
    const res = makeResponse('not json', { contentType: 'application/json' });
    res.json.mockResolvedValue({ raw: true });
    fetchMock.mockResolvedValue(res);

    await expect(client.request('health.check')).resolves.toEqual({ raw: true });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('direct 模式不识别 success 包裹（仅 proxy 生效）', async () => {
    localStorage.removeItem(AppStorageKeys.API_MODE);
    fetchMock.mockResolvedValue(makeResponse({ success: false, message: '业务数据' }));

    await expect(client.request('health.check')).resolves.toEqual({ success: false, message: '业务数据' });
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('client.request 超时与网络异常', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(AppStorageKeys.SERVER_URL, 'http://api.test/base');
    global.fetch = fetchMock;
    fetchMock.mockReset();
  });

  it('TimeoutError 映射为 408 超时错误并提示', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    const error = await catchError(client.request('health.check'));

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(TIMEOUT_STATUS);
    expect(error.detail).toBe('连接超时');
    expect(toast.error).toHaveBeenCalledWith('连接超时');
  });

  it('silent 模式超时不弹 toast', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    const error = await catchError(client.request('health.check', { silent: true }));

    expect(error.status).toBe(TIMEOUT_STATUS);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('网络不可达归一为 status 0 并提示', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await catchError(client.request('health.check'));

    expect(error.status).toBe(0);
    expect(error.detail).toBe('无法连接到服务器，请检查服务器地址和网络');
    expect(toast.error).toHaveBeenCalledWith('无法连接到服务器，请检查服务器地址和网络');
  });

  it('调用方主动取消（AbortError）原样抛出，不包装也不提示', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    fetchMock.mockRejectedValue(abort);

    const error = await catchError(client.request('health.check', { signal: new AbortController().signal }));

    expect(error).toBe(abort);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
