import { useLatestWins } from '@/composables/useLatestWins';

describe('useLatestWins', () => {
  it('把 isLatest 作为最后一个参数传入，且透传原有参数与返回值', () => {
    const fn = jest.fn((a, b, isLatest) => {
      expect(typeof isLatest).toBe('function');
      return a + b;
    });
    const run = useLatestWins(fn);

    expect(run(1, 2)).toBe(3);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('连续调用时只有最后一次的结果有效', async () => {
    const resolvers = [];
    const seen = [];
    const run = useLatestWins(
      (tag, isLatest) =>
        new Promise((resolve) => {
          resolvers.push(() => {
            seen.push([tag, isLatest()]);
            resolve();
          });
        }),
    );

    run('a');
    run('b');
    // 旧调用先落地：此时已不是最新
    resolvers[0]();
    await Promise.resolve();
    resolvers[1]();
    await Promise.resolve();

    expect(seen).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('同步函数同样能判断是否最新', () => {
    const seen = [];
    const run = useLatestWins((isLatest) => seen.push(isLatest()));

    run();
    expect(seen).toEqual([true]);
  });

  it('没有后续调用时，结果始终有效', async () => {
    let flag;
    const run = useLatestWins(async (isLatest) => {
      await Promise.resolve();
      flag = isLatest();
    });

    await run();
    expect(flag).toBe(true);
  });
});
