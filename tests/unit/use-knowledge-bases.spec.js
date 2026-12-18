/**
 * useKnowledgeBases 单测：列表、creating 状态、创建失败回滚与文档操作透传。
 */
import { useKnowledgeBases } from '@/composables/useKnowledgeBases';
import { knowledgeBaseApi } from '@/api';
import { mountComposable, flushPromises } from './helpers/composable';

jest.mock('@/api', () => ({
  knowledgeBaseApi: {
    listAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    uploadDocument: jest.fn(),
    deleteDocument: jest.fn(),
    search: jest.fn(),
  },
}));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useKnowledgeBases', () => {
  beforeEach(() => {
    knowledgeBaseApi.listAll.mockResolvedValue([{ id: 'kb1', name: '知识库' }]);
  });

  it('onMounted 拉取列表', async () => {
    const { wrapper, exposed } = mountComposable(useKnowledgeBases);
    await flushPromises();

    expect(knowledgeBaseApi.listAll).toHaveBeenCalledTimes(1);
    expect(exposed.knowledgeBases.value).toEqual([{ id: 'kb1', name: '知识库' }]);
    expect(exposed.loading.value).toBe(false);
    wrapper.destroy();
  });

  it('create 期间 creating 为 true，成功后返回 id 并刷新', async () => {
    const pending = deferred();
    knowledgeBaseApi.create.mockReturnValue(pending.promise);
    const { wrapper, exposed } = mountComposable(useKnowledgeBases);
    await flushPromises();
    knowledgeBaseApi.listAll.mockClear();

    const creating = exposed.create({ name: '新库' });
    expect(exposed.creating.value).toBe(true);

    pending.resolve({ knowledge_base_id: 'kb-new' });
    await expect(creating).resolves.toBe('kb-new');

    expect(knowledgeBaseApi.create).toHaveBeenCalledWith({ name: '新库' });
    expect(knowledgeBaseApi.listAll).toHaveBeenCalledTimes(1);
    expect(exposed.creating.value).toBe(false);
    wrapper.destroy();
  });

  it('create 失败时 creating 复位并把错误抛给调用方', async () => {
    const boom = new Error('create failed');
    knowledgeBaseApi.create.mockRejectedValue(boom);
    const { wrapper, exposed } = mountComposable(useKnowledgeBases);
    await flushPromises();

    await expect(exposed.create({ name: '坏库' })).rejects.toBe(boom);

    expect(exposed.creating.value).toBe(false);
    expect(exposed.error.value).toBe(boom);
    wrapper.destroy();
  });

  it('文档操作与搜索直接透传 API', async () => {
    const { wrapper, exposed } = mountComposable(useKnowledgeBases);
    await flushPromises();

    const file = new File(['x'], 'a.txt');
    knowledgeBaseApi.uploadDocument.mockResolvedValue({ ok: 1 });
    knowledgeBaseApi.deleteDocument.mockResolvedValue(undefined);
    knowledgeBaseApi.search.mockResolvedValue({ nodes: [] });

    await exposed.uploadDocument('kb1', file);
    expect(knowledgeBaseApi.uploadDocument).toHaveBeenCalledWith('kb1', file);

    await exposed.deleteDocument('kb1', 'doc1');
    expect(knowledgeBaseApi.deleteDocument).toHaveBeenCalledWith('kb1', 'doc1');

    await exposed.search('kb1', { query: 'x' });
    expect(knowledgeBaseApi.search).toHaveBeenCalledWith('kb1', { query: 'x' });
    wrapper.destroy();
  });
});
