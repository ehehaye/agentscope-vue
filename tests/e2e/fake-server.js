/**
 * E2E 假后端：只实现聊天黄金路径需要的最小 REST + SSE。
 *
 * - 默认端口 8900（FAKE_API_PORT 可覆盖），由 playwright.config.js 注入到 devServer 代理；
 * - 会话流按 sessionId 保存连接，POST /chat/ 后推送一段最小回复事件；
 * - 未显式实现的接口统一返回空对象，避免面板/工作区请求把页面卡在错误态。
 *
 * 作用域仅限 E2E：真实后端行为仍以 Python 服务为准。
 */
const http = require('http');

const PORT = Number(process.env.FAKE_API_PORT) || 8900;
const AGENT_ID = 'agent-1';
const SESSION_ID = 'session-1';
const CREDENTIAL_ID = 'cred-1';

/** @type {Map<string, Set<import('http').ServerResponse>>} */
const streams = new Map();
/** @type {Map<string, object[]>} 连接建立前产生的事件先入队 */
const queued = new Map();

const AGENTS = {
  agents: [{ id: AGENT_ID, data: { name: '测试助手' } }],
};

const SESSIONS = {
  sessions: [
    {
      session: {
        id: SESSION_ID,
        agent_id: AGENT_ID,
        origin: { type: 'user' },
        config: {
          name: '测试会话',
          chat_model_config: {
            type: 'openai',
            credential_id: CREDENTIAL_ID,
            model: 'gpt-4o',
            parameters: {},
          },
        },
        state: {},
      },
    },
  ],
};

const CREDENTIALS = {
  credentials: [{ id: CREDENTIAL_ID, editable: true, data: { type: 'openai', name: '测试凭证' } }],
};

const MODELS = {
  models: [
    {
      name: 'gpt-4o',
      label: 'GPT-4o',
      input_types: ['text/plain'],
      output_types: ['text/plain'],
      context_size: 128000,
      output_size: 16384,
    },
  ],
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function sseWrite(res, event) {
  res.write(`data:${JSON.stringify(event)}\n\n`);
}

function emitReply(sessionId) {
  const replyId = `reply-${Date.now()}`;
  const blockId = `block-${Date.now()}`;
  const now = () => new Date().toISOString();
  const events = [
    {
      id: `${replyId}-start`,
      created_at: now(),
      metadata: {},
      type: 'REPLY_START',
      session_id: sessionId,
      reply_id: replyId,
      name: '测试助手',
      role: 'assistant',
    },
    {
      id: `${blockId}-start`,
      created_at: now(),
      metadata: {},
      type: 'TEXT_BLOCK_START',
      reply_id: replyId,
      block_id: blockId,
    },
    {
      id: `${blockId}-d1`,
      created_at: now(),
      metadata: {},
      type: 'TEXT_BLOCK_DELTA',
      reply_id: replyId,
      block_id: blockId,
      delta: '你好',
    },
    {
      id: `${blockId}-d2`,
      created_at: now(),
      metadata: {},
      type: 'TEXT_BLOCK_DELTA',
      reply_id: replyId,
      block_id: blockId,
      delta: '，我是测试助手。',
    },
    {
      id: `${blockId}-end`,
      created_at: now(),
      metadata: {},
      type: 'TEXT_BLOCK_END',
      reply_id: replyId,
      block_id: blockId,
      text: null,
    },
    {
      id: `${replyId}-end`,
      created_at: now(),
      metadata: {},
      type: 'REPLY_END',
      session_id: sessionId,
      reply_id: replyId,
      finished_reason: 'completed',
      error: null,
    },
  ];

  const targets = streams.get(sessionId);
  if (!targets || targets.size === 0) {
    queued.set(sessionId, events);
    return;
  }
  // 分帧推送，覆盖「同一连接多次到达」的流式渲染路径
  events.forEach((event, index) => {
    setTimeout(() => {
      for (const res of targets) {
        if (!res.writableEnded) sseWrite(res, event);
      }
    }, index * 25);
  });
}

function openStream(req, res, sessionId) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(': connected\n\n');

  const targets = streams.get(sessionId) || new Set();
  targets.add(res);
  streams.set(sessionId, targets);

  const pending = queued.get(sessionId);
  if (pending) {
    pending.forEach((event) => sseWrite(res, event));
    queued.delete(sessionId);
  }

  req.on('close', () => {
    targets.delete(res);
    if (targets.size === 0) streams.delete(sessionId);
  });
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && pathname === '/health') return sendJson(res, 200, { status: 'ok' });
  if (req.method === 'GET' && pathname === '/agent/') return sendJson(res, 200, AGENTS);
  if (req.method === 'GET' && pathname === '/sessions/') return sendJson(res, 200, SESSIONS);
  if (req.method === 'GET' && pathname === `/sessions/${SESSION_ID}/messages`) {
    return sendJson(res, 200, { messages: [], is_running: false });
  }
  if (req.method === 'GET' && pathname === `/sessions/${SESSION_ID}/stream`) {
    return openStream(req, res, SESSION_ID);
  }
  if (req.method === 'POST' && pathname === '/chat/') {
    req.resume();
    sendJson(res, 200, { ok: true });
    setTimeout(() => emitReply(SESSION_ID), 50);
    return;
  }
  if (req.method === 'GET' && pathname === '/credential/') return sendJson(res, 200, CREDENTIALS);
  if (req.method === 'GET' && pathname === '/credential/schemas') return sendJson(res, 200, { schemas: [] });
  if (req.method === 'GET' && pathname === '/model/') return sendJson(res, 200, MODELS);
  if (req.method === 'GET' && pathname === '/tts-model/') return sendJson(res, 200, { models: [] });
  if (req.method === 'GET' && pathname === '/embedding-model/') return sendJson(res, 200, { models: [] });
  if (req.method === 'GET' && pathname === '/knowledge_bases/') return sendJson(res, 200, { knowledge_bases: [] });

  // 未覆盖的接口：GET 给空对象，写操作给成功包，保证页面不会卡在错误态
  if (req.method === 'GET') return sendJson(res, 200, {});
  req.resume();
  return sendJson(res, 200, { success: true });
});

server.listen(PORT);

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
