/**
 * useDocumentStatusPolling 单测：条件轮询、id 合并、状态 fan-out、错误吞掉与卸载清理。
 */
import { ref } from '@vue/composition-api';
import { useDocumentStatusPolling } from '@/composables/useDocumentStatusPolling';
import { knowledgeBaseApi } from '@/api';
import { __mock as uploadMocks } from '@/composables/useUploadCenter';
import { mountComposable, flushPromises } from './helpers/composable';

jest.mock('@/composables/useUploadCenter.js', () => {
  const pollableDocumentIds = jest.fn(() => ['d3']);
  const applyServerStatuses = jest.fn();
  return {
    __mock: { pollableDocumentIds, applyServerStatuses },
    useUploadCenter: () => ({ pollableDocumentIds, applyServerStatuses }),
  };
});

jest.mock('@/api', () => ({
  knowledgeBaseApi: { getDocumentStatus: jest.fn() },
}));

function mountPolling({ kbId = 'kb1', documents = [] } = {}) {
  const knowledgeBaseId = ref(kbId);
  const docs = ref(documents);
  const { wrapper, exposed } = mountComposable(useDocumentStatusPolling, {
    knowledgeBaseId,
    documents: docs,
  });
  return { wrapper, exposed, knowledgeBaseId, documents: docs };
}

describe('useDocumentStatusPolling', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    uploadMocks.pollableDocumentIds.mockReturnValue(['d3']);
    knowledgeBaseApi.getDocumentStatus.mockResolvedValue({
      items: [{ id: 'd1', status: 'ready', error: null }],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('立即首读，合并服务端非终态与本地可轮询 id 并 fan-out 状态', async () => {
    const { wrapper, exposed } = mountPolling({
      documents: [
        { id: 'd1', status: 'processing' },
        { id: 'd2', status: 'ready' },
      ],
    });
    await flushPromises();

    expect(knowledgeBaseApi.getDocumentStatus).toHaveBeenCalledWith('kb1', ['d1', 'd3']);
    expect(exposed.statuses.value).toEqual({ d1: { id: 'd1', status: 'ready', error: null } });
    expect(uploadMocks.applyServerStatuses).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb1',
      items: [{ id: 'd1', status: 'ready', error: null }],
    });
    expect(exposed.polling.value).toBe(true);
    wrapper.destroy();
  });

  it('按 1.5s 间隔继续轮询', async () => {
    const { wrapper } = mountPolling({ documents: [{ id: 'd1', status: 'processing' }] });
    await flushPromises();
    expect(knowledgeBaseApi.getDocumentStatus).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1500);
    await flushPromises();
    expect(knowledgeBaseApi.getDocumentStatus).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(1500);
    await flushPromises();
    expect(knowledgeBaseApi.getDocumentStatus).toHaveBeenCalledTimes(3);
    wrapper.destroy();
  });

  it('全部文档终态且无可轮询 id 时不发请求', async () => {
    uploadMocks.pollableDocumentIds.mockReturnValue([]);
    const { wrapper, exposed } = mountPolling({
      documents: [
        { id: 'd1', status: 'ready' },
        { id: 'd2', status: 'error' },
      ],
    });
    await flushPromises();

    expect(knowledgeBaseApi.getDocumentStatus).not.toHaveBeenCalled();
    expect(exposed.polling.value).toBe(false);
    wrapper.destroy();
  });

  it('请求失败被吞掉，轮询保持开启；卸载后停止计时与请求', async () => {
    knowledgeBaseApi.getDocumentStatus.mockRejectedValue(new Error('network'));
    const { wrapper, exposed } = mountPolling({ documents: [{ id: 'd1', status: 'processing' }] });
    await flushPromises();

    expect(exposed.polling.value).toBe(true);
    expect(exposed.statuses.value).toEqual({});

    wrapper.destroy();
    const calls = knowledgeBaseApi.getDocumentStatus.mock.calls.length;
    jest.advanceTimersByTime(4500);
    await flushPromises();

    expect(knowledgeBaseApi.getDocumentStatus).toHaveBeenCalledTimes(calls);
  });
});
