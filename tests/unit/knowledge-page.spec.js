/**
 * 知识库页单测：列表选择与路由的联动。
 *
 * 覆盖：
 * - 列表到达后默认选中第一条并纠正深链
 * - 点击列表项推送路由、URL 参数变化反向同步选中
 * - 只读知识库展示只读标记
 * - 删除确认后调用 remove 并退出当前深链
 */
import Vue from 'vue';
import { reactive } from '@vue/composition-api';
import { shallowMount } from '@vue/test-utils';
import KnowledgePage from '@/views/knowledge/index.vue';
import { __state as knowledgeState } from '@/composables/useKnowledgeBases';
import { confirmDialog } from '@/utils/common';
import { flushPromises } from './helpers/view';

let mockRoute;
const mockRouter = { push: jest.fn(), replace: jest.fn() };

jest.mock('@/composables/vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => mockRouter,
}));

jest.mock('@/composables/useKnowledgeBases', () => {
  const { ref } = require('@vue/composition-api');
  const state = {
    knowledgeBases: ref([]),
    refetch: jest.fn(() => Promise.resolve()),
    remove: jest.fn(() => Promise.resolve()),
  };
  return {
    __state: state,
    useKnowledgeBases: () => ({
      ...state,
      loading: ref(false),
      creating: ref(false),
      error: ref(null),
      create: jest.fn(),
      update: jest.fn(),
      uploadDocument: jest.fn(),
      deleteDocument: jest.fn(),
      search: jest.fn(),
    }),
  };
});

jest.mock('@/api', () => ({
  credentialApi: { create: jest.fn() },
}));

jest.mock('@/utils/common', () => ({
  confirmDialog: jest.fn(),
}));

const KB_A = { id: 'kb1', name: '知识库 A', editable: true };
const KB_B = { id: 'kb2', name: '知识库 B', editable: false };

function mountView() {
  return shallowMount(KnowledgePage, {
    stubs: {
      Icon: true,
      Spinner: true,
      PanelEmpty: true,
      DetailPanel: true,
      CreateKnowledgeBaseDialog: true,
      CreateCredentialDialog: true,
      EditKnowledgeBaseDialog: true,
      KnowledgeSearchDrawer: true,
      'el-button': true,
      'el-dropdown': true,
      'el-dropdown-menu': true,
      'el-dropdown-item': true,
    },
  });
}

function clickKb(wrapper, name) {
  const row = wrapper.findAll('div.tw-cursor-pointer').wrappers.find((node) => node.text().includes(name));
  if (!row) throw new Error(`未找到知识库：${name}`);
  return row.trigger('click');
}

describe('知识库页', () => {
  beforeEach(() => {
    knowledgeState.knowledgeBases.value = [];
    knowledgeState.remove.mockClear();
    // 预先声明 kbId 键：Vue 2 无法侦测后加属性
    mockRoute = reactive({ params: { kbId: undefined }, query: {} });
    mockRouter.push.mockClear();
    mockRouter.replace.mockClear();
    confirmDialog.mockImplementation(({ onSubmit }) => onSubmit());
  });

  it('列表到达后默认选中第一项并纠正深链，只读项展示标记', async () => {
    const wrapper = mountView();
    knowledgeState.knowledgeBases.value = [KB_A, KB_B];
    await flushPromises();

    expect(wrapper.vm.selectedKbId).toBe('kb1');
    expect(mockRouter.replace).toHaveBeenCalledWith('/knowledge/kb1');
    expect(wrapper.text()).toContain('知识库 A');
    expect(wrapper.text()).toContain('知识库 B');
    expect(wrapper.text()).toContain('只读');
    wrapper.destroy();
  });

  it('点击列表项推送路由并切换选中', async () => {
    const wrapper = mountView();
    knowledgeState.knowledgeBases.value = [KB_A, KB_B];
    await flushPromises();
    mockRouter.push.mockClear();

    await clickKb(wrapper, '知识库 B');
    await Vue.nextTick();

    expect(wrapper.vm.selectedKbId).toBe('kb2');
    expect(mockRouter.push).toHaveBeenCalledWith({ name: 'knowledge', params: { kbId: 'kb2' } });
    wrapper.destroy();
  });

  it('URL 参数变化时反向同步选中项', async () => {
    const wrapper = mountView();
    knowledgeState.knowledgeBases.value = [KB_A, KB_B];
    await flushPromises();
    expect(wrapper.vm.selectedKbId).toBe('kb1');

    mockRoute.params.kbId = 'kb2';
    await flushPromises();

    expect(wrapper.vm.selectedKbId).toBe('kb2');
    wrapper.destroy();
  });

  it('确认删除后调用 remove 并退出当前深链', async () => {
    const wrapper = mountView();
    knowledgeState.knowledgeBases.value = [KB_A, KB_B];
    await flushPromises();

    await wrapper.vm.handleCommand('delete', KB_A);
    await flushPromises();

    expect(confirmDialog).toHaveBeenCalled();
    expect(knowledgeState.remove).toHaveBeenCalledWith('kb1');
    expect(wrapper.vm.selectedKbId).toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledWith('/knowledge');
    wrapper.destroy();
  });
});
