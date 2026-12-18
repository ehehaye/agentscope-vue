/**
 * Hub 卡片分页 composable 单测：MCP 与 Skill 逻辑一致，用同一组契约覆盖。
 */
import { ref } from '@vue/composition-api';
import { useMCPHubCards } from '@/composables/useMCPHubCards';
import { useSkillHubCards } from '@/composables/useSkillHubCards';
import { hubApi } from '@/api';
import { mountComposable, flushPromises } from './helpers/composable';

jest.mock('@/api', () => ({
  hubApi: {
    mcp: { listCards: jest.fn() },
    skill: { listCards: jest.fn() },
  },
}));

const CASES = [
  ['useMCPHubCards', useMCPHubCards, () => hubApi.mcp.listCards],
  ['useSkillHubCards', useSkillHubCards, () => hubApi.skill.listCards],
];

describe.each(CASES)('%s', (name, useHubCards, getListCards) => {
  beforeEach(() => {
    getListCards().mockResolvedValue({ cards: [{ id: 'c1' }], next_cursor: 'cur1' });
  });

  it('hubId/query 就绪后立即拉取首页', async () => {
    const hubId = ref('hub1');
    const query = ref('search');
    const { wrapper, exposed } = mountComposable(useHubCards, hubId, query);
    await flushPromises();

    expect(getListCards()).toHaveBeenCalledWith('hub1', { q: 'search', cursor: undefined, limit: 20 });
    expect(exposed.cards.value).toEqual([{ id: 'c1' }]);
    expect(exposed.hasMore.value).toBe(true);
    expect(exposed.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('loadMore 携带 cursor 追加，到底后不再请求', async () => {
    const hubId = ref('hub1');
    const query = ref('');
    const { wrapper, exposed } = mountComposable(useHubCards, hubId, query);
    await flushPromises();

    getListCards().mockResolvedValueOnce({ cards: [{ id: 'c2' }], next_cursor: null });
    await exposed.loadMore();

    expect(getListCards()).toHaveBeenLastCalledWith('hub1', { q: '', cursor: 'cur1', limit: 20 });
    expect(exposed.cards.value).toEqual([{ id: 'c1' }, { id: 'c2' }]);
    expect(exposed.hasMore.value).toBe(false);
    expect(exposed.loadingMore.value).toBe(false);

    const calls = getListCards().mock.calls.length;
    await exposed.loadMore();
    expect(getListCards()).toHaveBeenCalledTimes(calls);
    wrapper.destroy();
  });

  it('refetch 重置游标并替换列表', async () => {
    const hubId = ref('hub1');
    const query = ref('');
    const { wrapper, exposed } = mountComposable(useHubCards, hubId, query);
    await flushPromises();

    getListCards().mockResolvedValueOnce({ cards: [{ id: 'c9' }], next_cursor: undefined });
    await exposed.refetch();

    expect(getListCards()).toHaveBeenLastCalledWith('hub1', { q: '', cursor: undefined, limit: 20 });
    expect(exposed.cards.value).toEqual([{ id: 'c9' }]);
    expect(exposed.hasMore.value).toBe(false);
    wrapper.destroy();
  });

  it('无 hubId 不发请求；失败时清空列表并记录 error', async () => {
    const emptyHub = ref(null);
    const emptyQuery = ref('');
    const empty = mountComposable(useHubCards, emptyHub, emptyQuery);
    await flushPromises();
    expect(getListCards()).not.toHaveBeenCalled();
    empty.wrapper.destroy();

    getListCards().mockRejectedValueOnce(new Error('hub down'));
    const hubId = ref('hub1');
    const query = ref('');
    const { wrapper, exposed } = mountComposable(useHubCards, hubId, query);
    await flushPromises();

    expect(exposed.error.value.message).toBe('hub down');
    expect(exposed.cards.value).toEqual([]);
    expect(exposed.hasMore.value).toBe(false);
    wrapper.destroy();
  });
});
