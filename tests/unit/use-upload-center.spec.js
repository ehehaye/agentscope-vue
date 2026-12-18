/**
 * useUploadCenter 单测：Vuex upload 模块的薄封装，重点验证 action/getter 接线。
 */
import { useUploadCenter } from '@/composables/useUploadCenter';
import store from '@/store';
import { mountComposable } from './helpers/composable';

jest.mock('@/store', () => ({
  __esModule: true,
  default: {
    state: { upload: { tasks: [{ id: 't1' }] } },
    getters: {
      'upload/hasInFlight': true,
      'upload/tasksForKb': jest.fn((kbId) => [{ id: `${kbId}-task` }]),
      'upload/pollableDocumentIds': jest.fn(() => ['d1']),
    },
    dispatch: jest.fn(() => Promise.resolve('ok')),
  },
}));

describe('useUploadCenter', () => {
  it('透传 dispatch 的 action 与参数', async () => {
    const { wrapper, exposed } = mountComposable(useUploadCenter);

    await exposed.enqueue({ file: 'a' });
    expect(store.dispatch).toHaveBeenCalledWith('upload/enqueue', { file: 'a' });

    await exposed.cancel('t1');
    expect(store.dispatch).toHaveBeenCalledWith('upload/cancel', 't1');

    await exposed.dismiss('t1');
    expect(store.dispatch).toHaveBeenCalledWith('upload/dismiss', 't1');

    await exposed.clearFinishedForKb('kb1');
    expect(store.dispatch).toHaveBeenCalledWith('upload/clearFinishedForKb', 'kb1');

    await exposed.applyServerStatuses({ knowledgeBaseId: 'kb1', items: [] });
    expect(store.dispatch).toHaveBeenCalledWith('upload/applyServerStatuses', {
      knowledgeBaseId: 'kb1',
      items: [],
    });
    wrapper.destroy();
  });

  it('同步读取 tasks 与 hasInFlight', () => {
    const { wrapper, exposed } = mountComposable(useUploadCenter);

    expect(exposed.tasks.value).toEqual([{ id: 't1' }]);
    expect(exposed.hasInFlight.value).toBe(true);
    wrapper.destroy();
  });

  it('getter 透传 knowledgeBaseId', () => {
    const { wrapper, exposed } = mountComposable(useUploadCenter);

    expect(exposed.tasksForKb('kb1')).toEqual([{ id: 'kb1-task' }]);
    expect(store.getters['upload/tasksForKb']).toHaveBeenCalledWith('kb1');
    expect(exposed.pollableDocumentIds('kb1')).toEqual(['d1']);
    expect(store.getters['upload/pollableDocumentIds']).toHaveBeenCalledWith('kb1');
    wrapper.destroy();
  });
});
