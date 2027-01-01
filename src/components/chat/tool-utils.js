/**
 * 工具调用渲染共享函数。
 */
import { durationMs } from '@/utils/common';

const TODO_TOOLS = new Set(['TaskGet', 'TaskUpdate', 'TaskList', 'TaskCreate']);
const MCP_TOOL_PREFIX = 'mcp__';

export function parseInput(input) {
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function tryGetFilePath(input) {
  const { file_path } = parseInput(input);
  return typeof file_path === 'string' && file_path.length > 0 ? file_path : undefined;
}

export function tryGetFileName(input) {
  const filePath = tryGetFilePath(input);
  if (!filePath) return undefined;
  const segments = filePath.split(/[/\\]+/).filter(Boolean);
  return segments.length > 0 ? segments[segments.length - 1] : filePath;
}

export function getResultText(result) {
  if (!result) return '';
  if (typeof result.output === 'string') return result.output;
  if (Array.isArray(result.output)) {
    return result.output.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  }
  return '';
}

export function getResultDiff(result) {
  const diff = result.metadata?.diff;
  return typeof diff === 'string' && diff.length > 0 ? diff : undefined;
}

/**
 * 计算工具执行耗时（result.created_at → result.finished_at），未完成时返回 undefined。
 *
 * 只有 success / error 代表真的执行过：denied（用户拒绝）、interrupted（中断）
 * 从未进入执行，后端这两个时间戳只相差构造 block 的瞬间，量出来恒为 0ms，不予展示。
 * 成功时下限 1ms：极快工具（缓存命中等）的 START/END 常落在同一毫秒，量出 0ms
 * 展示成 1ms，避免「没量到」的观感。
 */
export function getCallDuration(pair) {
  const { created_at, finished_at, state } = pair?.result || {};
  if (state !== 'success' && state !== 'error') return undefined;
  if (!created_at || !finished_at) return undefined;
  const ms = durationMs(created_at, finished_at);
  return ms === undefined ? undefined : Math.max(ms, 1);
}

/** 等待确认时长低于该值视为「未等待」（如权限规则直接拒绝），不予展示。 */
const WAIT_MIN_MS = 1000;

/**
 * 计算「等待确认」时长（tool_call 参数就绪 → 结果产生）。
 *
 * 仅 denied / interrupted 适用：它们没有执行窗口，result 的 created_at 与
 * finished_at 只差构造 block 的瞬间，量不出耗时；真正的起点是 TOOL_CALL_END
 * （SDK 记在 tool_call.finished_at），即进入 asking、开始等用户确认的时刻。
 */
export function getWaitDuration(pair) {
  const { state, created_at: createdAt } = pair?.result || {};
  if (state !== 'denied' && state !== 'interrupted') return undefined;
  const ms = durationMs(pair?.call?.finished_at, createdAt);
  return ms !== undefined && ms >= WAIT_MIN_MS ? ms : undefined;
}

/**
 * 工具分组汇总：状态计数与整组墙钟耗时（首调创建 → 末调完成）。
 * startMs 供运行中实时计时取起点；全部结束后才给 elapsedMs，
 * 不足 1ms（如纯 denied 组结果创建与结束几乎同刻）返回 null 不展示 0ms。
 */
export function summarizeToolGroupStatus(calls) {
  const list = Array.isArray(calls) ? calls : [];
  const stats = {
    total: list.length,
    running: 0,
    success: 0,
    error: 0,
    denied: 0,
    interrupted: 0,
    startMs: null,
    elapsedMs: null,
  };
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const pair of list) {
    const state = pair?.result?.state;
    if (state === 'success') stats.success += 1;
    else if (state === 'error') stats.error += 1;
    else if (state === 'denied') stats.denied += 1;
    else if (state === 'interrupted') stats.interrupted += 1;
    else stats.running += 1;
    const start = Date.parse(pair?.result?.created_at || pair?.call?.finished_at || pair?.call?.created_at || '');
    const end = Date.parse(pair?.result?.finished_at || '');
    if (Number.isFinite(start)) minStart = Math.min(minStart, start);
    if (Number.isFinite(end)) maxEnd = Math.max(maxEnd, end);
  }
  if (minStart !== Infinity) {
    stats.startMs = minStart;
    if (stats.running === 0 && maxEnd - minStart >= 1) stats.elapsedMs = maxEnd - minStart;
  }
  return stats;
}

export function countDiffStats(diffText) {
  let insertions = 0;
  let deletions = 0;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) insertions++;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions++;
  }
  return { insertions, deletions };
}

export function summarizeToolGroup(calls) {
  let nBash = 0;
  let nRead = 0;
  let nEdit = 0;
  let nSearch = 0;
  let nTodo = 0;
  let nMCP = 0;

  for (const { call } of calls) {
    const name = call.name;
    if (name === 'Bash') nBash += 1;
    else if (name === 'Read') nRead += 1;
    else if (name === 'Edit' || name === 'Write') nEdit += 1;
    else if (name === 'Grep' || name === 'Glob') nSearch += 1;
    else if (TODO_TOOLS.has(name)) nTodo += 1;
    else if (name.startsWith(MCP_TOOL_PREFIX)) nMCP += 1;
  }

  // 段内用不换行空格，配合 .tool-group-title 的 keep-all，标题换行只发生在逗号处，
  // 不会把「更新 2 个任务」拆成两行
  const NBSP = '\u00a0';
  const parts = [];
  if (nBash > 0) parts.push(`运行${NBSP}${nBash}${NBSP}个命令`);
  if (nRead > 0) parts.push(`读取${NBSP}${nRead}${NBSP}个文件`);
  if (nEdit > 0) parts.push(`修改${NBSP}${nEdit}${NBSP}个文件`);
  if (nSearch > 0) parts.push(`搜索${NBSP}${nSearch}${NBSP}次`);
  if (nTodo > 0) parts.push(`更新${NBSP}${nTodo}${NBSP}个任务`);
  if (nMCP > 0) parts.push(`调用${NBSP}${nMCP}${NBSP}个${NBSP}MCP${NBSP}工具`);

  return parts.length > 0 ? parts.join('，') : `调用${NBSP}${calls.length}${NBSP}个工具`;
}
