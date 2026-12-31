import { summarizeToolGroupStatus } from '@/components/chat/tool-utils';

const pair = (state, created_at, finished_at) => ({
  call: { name: 'Read' },
  result: state ? { state, created_at, finished_at } : undefined,
});

describe('tool-utils / summarizeToolGroupStatus', () => {
  it('汇总各状态计数，运行中不计算墙钟耗时', () => {
    const stats = summarizeToolGroupStatus([
      pair('success', '2026-01-01T00:00:00Z', '2026-01-01T00:00:02Z'),
      pair(undefined, '2026-01-01T00:00:03Z', null),
    ]);
    expect(stats).toMatchObject({ total: 2, running: 1, success: 1, error: 0, elapsedMs: null });
  });

  it('全部结束时按最早结果创建到最晚完成计算墙钟耗时，而非各调用耗时相加', () => {
    const stats = summarizeToolGroupStatus([
      pair('success', '2026-01-01T00:00:00Z', '2026-01-01T00:00:05Z'),
      pair('success', '2026-01-01T00:00:01Z', '2026-01-01T00:00:03Z'),
    ]);
    expect(stats.elapsedMs).toBe(5000);
    expect(stats.success).toBe(2);
  });

  it('区分失败、拒绝、中断，并给运行中提供计时起点', () => {
    const stats = summarizeToolGroupStatus([
      pair('error', '2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z'),
      pair('denied', '2026-01-01T00:00:02Z', '2026-01-01T00:00:02Z'),
      pair('interrupted'),
    ]);
    expect(stats).toMatchObject({
      total: 3,
      running: 0,
      error: 1,
      denied: 1,
      interrupted: 1,
      startMs: Date.parse('2026-01-01T00:00:00Z'),
      elapsedMs: 2000,
    });
    expect(summarizeToolGroupStatus([])).toMatchObject({ total: 0, running: 0, startMs: null, elapsedMs: null });
  });

  it('全拒绝等亚毫秒窗口不返回 0ms 耗时，无结果时回退用 call 时间作起点', () => {
    const deniedOnly = summarizeToolGroupStatus([
      {
        call: { name: 'Bash' },
        result: { state: 'denied', created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:00:00Z' },
      },
    ]);
    expect(deniedOnly.elapsedMs).toBeNull();

    const runningFromCall = summarizeToolGroupStatus([
      {
        call: { name: 'Bash', created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:00:01Z' },
        result: { state: 'running' },
      },
    ]);
    expect(runningFromCall.startMs).toBe(Date.parse('2026-01-01T00:00:01Z'));
    expect(runningFromCall.elapsedMs).toBeNull();
  });
});
