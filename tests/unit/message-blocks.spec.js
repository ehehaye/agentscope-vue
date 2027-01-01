import { createBlockGrouper, groupMessageBlocks, groupToolCalls } from '@/components/chat/message-blocks';

function toolCall(id, name = 'Bash') {
  return { id, type: 'tool_call', name, input: '', state: 'pending', created_at: 't0' };
}

function toolResult(id, name = 'Bash') {
  return { id, type: 'tool_result', name, output: [], state: 'running', created_at: 't1' };
}

describe('message-blocks 分组', () => {
  it('按 id 配对工具调用与结果，文本块切断分组', () => {
    const callA = toolCall('a');
    const resultA = toolResult('a');
    const callB = toolCall('b');
    const text = { id: 't1', type: 'text', text: 'hello' };
    const blocks = groupToolCalls([callA, callB, resultA, text]);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('tool_call_group');
    expect(blocks[0].calls).toEqual([
      { call: callA, result: resultA },
      { call: callB, result: undefined },
    ]);
    expect(blocks[1]).toBe(text);
  });

  it('孤立结果单独成组并补占位调用块', () => {
    const orphan = toolResult('x', 'Read');
    const blocks = groupToolCalls([orphan]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].calls[0].result).toBe(orphan);
    expect(blocks[0].calls[0].call).toMatchObject({
      type: 'tool_call',
      id: 'x',
      name: 'Read',
      input: '',
      state: 'finished',
      created_at: 't1',
    });
  });

  it('过滤 data 块', () => {
    const text = { id: 't1', type: 'text', text: 'hi' };
    const data = { id: 'd1', type: 'data' };
    expect(groupMessageBlocks({ content: [text, data] })).toEqual([text]);
  });
});

describe('createBlockGrouper 引用复用', () => {
  it('追加无关块时复用未变化的 pair 与 group', () => {
    const call = toolCall('a');
    const msg = { content: [call] };
    const grouper = createBlockGrouper();

    const first = grouper.groupMessageBlocks(msg);
    msg.content.push({ id: 't1', type: 'text', text: 'hi' });
    const second = grouper.groupMessageBlocks(msg);

    expect(second[0]).toBe(first[0]);
    expect(second[0].calls[0]).toBe(first[0].calls[0]);
  });

  it('结果到达时只替换对应 pair，其他分组复用', () => {
    const callA = toolCall('a');
    const callB = toolCall('b');
    const text = { id: 't1', type: 'text', text: 'mid' };
    const callC = toolCall('c');
    const msg = { content: [callA, callB, text, callC] };
    const grouper = createBlockGrouper();

    const first = grouper.groupMessageBlocks(msg);
    const resultA = toolResult('a');
    msg.content.push(resultA);
    const second = grouper.groupMessageBlocks(msg);

    // 含 a 的组：a 换新 pair（带上 result），b 的 pair 保持同一引用
    expect(second[0]).not.toBe(first[0]);
    expect(second[0].calls[0]).not.toBe(first[0].calls[0]);
    expect(second[0].calls[0].result).toBe(resultA);
    expect(second[0].calls[1]).toBe(first[0].calls[1]);
    // 后面的组与文本块均不受影响
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toBe(text);
  });

  it('孤立结果在追加其他块时复用同一 pair 与 group', () => {
    const orphan = toolResult('x');
    const msg = { content: [orphan] };
    const grouper = createBlockGrouper();

    const first = grouper.groupMessageBlocks(msg);
    msg.content.push({ id: 't1', type: 'text', text: 'hi' });
    const second = grouper.groupMessageBlocks(msg);

    // 孤立结果组始终排在末尾（与原分组规则一致）
    expect(second[1]).toBe(first[0]);
    expect(second[1].calls[0]).toBe(first[0].calls[0]);
  });

  it('过滤 data 块后仍保持工具组引用', () => {
    const call = toolCall('a');
    const msg = { content: [call, { id: 'd1', type: 'data' }] };
    const grouper = createBlockGrouper();

    const first = grouper.groupMessageBlocks(msg);
    msg.content.push({ id: 't1', type: 'text', text: 'hi' });
    const second = grouper.groupMessageBlocks(msg);

    expect(second[0]).toBe(first[0]);
    expect(second.find((b) => b.type === 'data')).toBeUndefined();
  });
});
