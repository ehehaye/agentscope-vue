/**
 * 凭证页单测：视图层的“接线”契约。
 *
 * 业务数据由 useCredentials 提供（mock），页面自身负责：
 * - 按 schema 类型分组、默认选中第一条、只读标记
 * - 选中变化时加载并切换 LLM / TTS / Embedding 模型
 * - 只读凭证禁用编辑/删除，删除走 confirmDialog 后清空选中
 */
import { shallowMount } from '@vue/test-utils';
import CredentialPage from '@/views/credential/index.vue';
import { credentialApi, modelApi, ttsModelApi, embeddingModelApi } from '@/api';
import { __state as credentialsState } from '@/composables/useCredentials';
import { confirmDialog } from '@/utils/common';
import { flushPromises, passthroughStub, elButtonStub, elTagStub } from './helpers/view';

jest.mock('@/composables/useCredentials', () => {
  const { ref } = require('@vue/composition-api');
  const state = {
    credentials: ref([]),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(() => Promise.resolve()),
  };
  return {
    __state: state,
    useCredentials: () => ({ ...state, loading: ref(false), error: ref(null) }),
  };
});

jest.mock('@/api', () => ({
  credentialApi: { schemas: jest.fn(), create: jest.fn() },
  modelApi: { list: jest.fn() },
  ttsModelApi: { list: jest.fn() },
  embeddingModelApi: { list: jest.fn() },
}));

jest.mock('@/utils/common', () => ({
  confirmDialog: jest.fn(),
  formatNumber: (value) => (value == null ? '' : String(value)),
}));

const OPENAI_SCHEMA = {
  title: 'OpenAI 官方',
  properties: {
    type: { const: 'openai' },
    api_key: { title: 'API Key', writeOnly: true },
    base_url: { title: 'Base URL' },
  },
};

const READ_ONLY = {
  id: 'c1',
  editable: false,
  data: { type: 'openai', name: '只读凭证', api_key: 'sk-1234567890', base_url: 'https://api.one' },
};

const EDITABLE = {
  id: 'c2',
  editable: true,
  data: { type: 'openai', name: '可编辑凭证', api_key: 'sk-abcdefghij', base_url: 'https://api.two' },
};

const MaskedValueStub = {
  name: 'MaskedValue',
  props: { value: { type: String, default: '' } },
  render(h) {
    return h('span', this.value);
  },
};

function mountView() {
  return shallowMount(CredentialPage, {
    stubs: {
      Icon: true,
      MaskedValue: MaskedValueStub,
      CreateCredentialDialog: true,
      EditCredentialDialog: true,
      'el-skeleton': true,
      'el-empty': true,
      'el-tag': elTagStub,
      'el-button': elButtonStub,
      'el-descriptions': passthroughStub,
      'el-descriptions-item': passthroughStub,
      'el-tabs': true,
      'el-tab-pane': true,
      'el-table': true,
      'el-table-column': true,
    },
    directives: { loading: {} },
  });
}

function clickRecord(wrapper, name) {
  const row = wrapper.findAll('div.tw-cursor-pointer').wrappers.find((node) => node.text() === name);
  if (!row) throw new Error(`未找到凭证记录：${name}`);
  return row.trigger('click');
}

describe('凭证页', () => {
  beforeEach(() => {
    credentialsState.credentials.value = [];
    credentialApi.schemas.mockResolvedValue({ schemas: [OPENAI_SCHEMA] });
    modelApi.list.mockResolvedValue({
      models: [
        {
          name: 'gpt-4o',
          label: 'GPT-4o',
          context_size: 128000,
          output_size: 16384,
          input_types: ['text/plain', 'application/x-thinking'],
          output_types: ['text/plain'],
        },
      ],
    });
    ttsModelApi.list.mockResolvedValue({ models: [] });
    embeddingModelApi.list.mockResolvedValue({ models: [] });
    confirmDialog.mockImplementation(({ onSubmit }) => onSubmit());
  });

  it('按 schema 分组、默认选中第一条并加载模型，密钥字段走 MaskedValue', async () => {
    const wrapper = mountView();
    credentialsState.credentials.value = [READ_ONLY, EDITABLE];
    await flushPromises();

    expect(credentialApi.schemas).toHaveBeenCalled();
    expect(wrapper.vm.selectedId).toBe('c1');
    expect(wrapper.text()).toContain('OpenAI 官方');
    expect(wrapper.text()).toContain('只读凭证');
    expect(wrapper.text()).toContain('只读');

    expect(wrapper.vm.displayFields.map(([key]) => key)).toEqual(['api_key', 'base_url']);
    expect(wrapper.findComponent(MaskedValueStub).props('value')).toBe('sk-1234567890');

    expect(modelApi.list).toHaveBeenCalledWith('openai');
    expect(wrapper.vm.shownModels.map((model) => model.label)).toEqual(['GPT-4o']);
    wrapper.destroy();
  });

  it('只读凭证禁用编辑/删除，切换到可编辑凭证后恢复', async () => {
    const wrapper = mountView();
    credentialsState.credentials.value = [READ_ONLY, EDITABLE];
    await flushPromises();

    const buttons = wrapper.findAllComponents(elButtonStub);
    expect(buttons).toHaveLength(2);
    expect(buttons.at(0).props('disabled')).toBe(true);
    expect(buttons.at(1).props('disabled')).toBe(true);

    await clickRecord(wrapper, '可编辑凭证');
    await flushPromises();

    expect(wrapper.vm.selectedId).toBe('c2');
    expect(wrapper.findAllComponents(elButtonStub).at(0).props('disabled')).toBe(false);
    expect(modelApi.list).toHaveBeenCalledTimes(2);
    wrapper.destroy();
  });

  it('存在 TTS 模型时展示多 Tab，切换凭证后回到 LLM', async () => {
    ttsModelApi.list.mockResolvedValue({ models: [{ name: 'tts-1', label: 'TTS-1', realtime: true }] });
    const wrapper = mountView();
    credentialsState.credentials.value = [READ_ONLY, EDITABLE];
    await flushPromises();

    expect(wrapper.vm.hasMultipleModelTypes).toBe(true);
    expect(wrapper.vm.modelTab).toBe('llm');

    wrapper.vm.modelTab = 'tts';
    await flushPromises();
    expect(wrapper.vm.shownModels.map((model) => model.label)).toEqual(['TTS-1']);

    await clickRecord(wrapper, '可编辑凭证');
    await flushPromises();
    expect(wrapper.vm.modelTab).toBe('llm');
    wrapper.destroy();
  });

  it('确认删除后调用 remove 并清空选中', async () => {
    const wrapper = mountView();
    credentialsState.credentials.value = [READ_ONLY, EDITABLE];
    await flushPromises();

    await wrapper.vm.handleDelete();
    await flushPromises();

    expect(confirmDialog).toHaveBeenCalled();
    expect(credentialsState.remove).toHaveBeenCalledWith('c1');
    expect(wrapper.vm.selectedId).toBeNull();
    wrapper.destroy();
  });
});
