/**
 * 消息内容块 → 可直接渲染的块序列。
 *
 * 工具调用与结果在 content 里是两个独立块，渲染前要按 id 配对并聚成
 * `tool_call_group`（连续的工具调用合成一组，中间夹着的文本/思考会把组切断），
 * 找不到 call 的孤立结果也单独成组，避免内容丢失。
 */

/** 孤立结果合成的占位调用块（原逻辑保存在此，缓存分组器也复用）。 */
function orphanCall(block) {
  return {
    type: 'tool_call',
    id: block.id,
    name: block.name,
    input: '',
    state: 'finished',
    created_at: block.created_at,
    finished_at: block.finished_at,
  };
}

// 纯函数版本与带缓存的分组器共用同一套分组规则：
// pairFactory / groupFactory 决定是否复用上一轮的对象。
function buildGroups(content, pairFactory, groupFactory) {
  const callMap = new Map();
  const orphanResults = [];
  const ordering = [];

  for (const block of content) {
    if (block.type === 'tool_call') {
      callMap.set(block.id, { call: block, result: undefined });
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
    const calls = current.map((entry) => pairFactory(`call:${entry.call.id}`, entry.call, entry.result));
    result.push(groupFactory(`group:${current[0].call.id}`, calls));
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
    const key = `orphan:${block.id}`;
    const calls = [pairFactory(key, orphanCall(block), block)];
    result.push(groupFactory(`group:${key}`, calls));
  }

  return result;
}

export function groupToolCalls(content) {
  return buildGroups(
    content,
    (key, call, result) => ({ call, result }),
    (key, calls) => ({ type: 'tool_call_group', calls }),
  );
}

/** 同 `groupToolCalls`，并过滤掉由独立区域渲染的 data 块。 */
export function groupMessageBlocks(message) {
  return groupToolCalls((message && message.content) || []).filter((b) => b.type !== 'data');
}

/**
 * 带引用缓存的块分组器：同一消息反复分组时，call / result 块引用未变的工具对与
 * 工具组复用上一轮对象。消息内容变化（追加块、登记新 key）会让父组件重算 blocks，
 * 若每次都新建 pair，所有 ToolCallRow / ToolCallGroup 的 prop 都会换引用，
 * 连带 Collapsible / transition / 渲染器整条子树重渲染。每条消息持有一个实例。
 */
export function createBlockGrouper() {
  let pairCache = new Map();
  let groupCache = new Map();
  let nextPairs = new Map();
  let nextGroups = new Map();

  function cachedPairFactory(key, call, result) {
    const prev = pairCache.get(key);
    // 孤立结果的占位 call 每次新建，只按 result 块判断是否复用
    const reusable = prev && prev.result === result && (key.startsWith('orphan:') || prev.call === call);
    const entry = reusable ? prev : { call, result };
    nextPairs.set(key, entry);
    return entry;
  }

  function cachedGroupFactory(key, calls) {
    const prev = groupCache.get(key);
    const reusable = prev && prev.calls.length === calls.length && prev.calls.every((pair, i) => pair === calls[i]);
    const group = reusable ? prev : { type: 'tool_call_group', calls };
    nextGroups.set(key, group);
    return group;
  }

  function group(content) {
    nextPairs = new Map();
    nextGroups = new Map();
    const result = buildGroups(content, cachedPairFactory, cachedGroupFactory);
    pairCache = nextPairs;
    groupCache = nextGroups;
    return result;
  }

  function groupMessageBlocks(message) {
    return group((message && message.content) || []).filter((b) => b.type !== 'data');
  }

  return { group, groupMessageBlocks };
}

/** 块列表的稳定 key：索引在中间插入新块时会整体错位，会让整串组件重挂。 */
export function messageBlockKey(block, index) {
  if (block.type === 'tool_call_group') return `group:${block.calls[0]?.call?.id ?? index}`;
  return block.id ?? `index:${index}`;
}
