/**
 * 消息内容块 → 可直接渲染的块序列。
 *
 * 工具调用与结果在 content 里是两个独立块，渲染前要按 id 配对并聚成
 * `tool_call_group`（连续的工具调用合成一组，中间夹着的文本/思考会把组切断），
 * 找不到 call 的孤立结果也单独成组，避免内容丢失。
 */
export function groupToolCalls(content) {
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

/** 同 `groupToolCalls`，并过滤掉由独立区域渲染的 data 块。 */
export function groupMessageBlocks(message) {
  return groupToolCalls((message && message.content) || []).filter((b) => b.type !== 'data');
}

/** 块列表的稳定 key：索引在中间插入新块时会整体错位，会让整串组件重挂。 */
export function messageBlockKey(block, index) {
  if (block.type === 'tool_call_group') return `group:${block.calls[0]?.call?.id ?? index}`;
  return block.id ?? `index:${index}`;
}
