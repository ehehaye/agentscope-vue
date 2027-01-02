import { mount } from '@vue/test-utils';
import DataBlockView from '@/components/chat/DataBlockView.vue';
import { triggerDownload } from '@/utils/file';

jest.mock('@/utils/file', () => ({
  ...jest.requireActual('@/utils/file'),
  triggerDownload: jest.fn(),
}));

const ElImageStub = {
  name: 'ElImage',
  props: ['src', 'previewSrcList', 'fit'],
  template: '<div class="el-image-stub" />',
};

const ElButtonStub = {
  name: 'ElButton',
  props: ['disabled', 'title'],
  template: '<button :title="title" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
};

function mountBlock(block) {
  return mount(DataBlockView, {
    propsData: { block },
    stubs: {
      Icon: true,
      'el-image': ElImageStub,
      'el-button': ElButtonStub,
    },
  });
}

function buttonByTitle(wrapper, title) {
  return wrapper.findAll('button').wrappers.find((btn) => btn.attributes('title') === title);
}

describe('DataBlockView 预览与下载', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.open = jest.fn();
  });

  it('图片使用 el-image 方形缩略图（cover）提供大图预览，悬停层展示文件名', () => {
    const url = 'https://example.com/arch.png';
    const wrapper = mountBlock({
      id: 'd1',
      type: 'data',
      name: '架构图.png',
      source: { type: 'url', url, media_type: 'image/png' },
    });

    expect(wrapper.findComponent(ElImageStub).props('previewSrcList')).toEqual([url]);
    expect(wrapper.findComponent(ElImageStub).props('fit')).toBe('cover');
    expect(wrapper.text()).toContain('架构图.png');
    expect(buttonByTitle(wrapper, '预览')).toBeUndefined();
    expect(buttonByTitle(wrapper, '下载')).toBeTruthy();
  });

  it('base64 图片下载时自动补齐缺失扩展名并传递 Blob', () => {
    const wrapper = mountBlock({
      id: 'd2',
      type: 'data',
      name: '像素图',
      source: { type: 'base64', data: 'AQID', media_type: 'image/png' },
    });

    buttonByTitle(wrapper, '下载').trigger('click');

    expect(triggerDownload).toHaveBeenCalledTimes(1);
    const [blob, filename] = triggerDownload.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('image/png');
    expect(filename).toBe('像素图.png');
  });

  it('非图片资源支持悬停预览与下载，预览时 base64 转为 blob URL 打开新标签', () => {
    const createObjectURL = jest.fn(() => 'blob:mock-preview');
    const revokeObjectURL = jest.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    const wrapper = mountBlock({
      id: 'd3',
      type: 'data',
      name: '报告.pdf',
      source: { type: 'base64', data: 'JVBERi0=', media_type: 'application/pdf' },
    });

    buttonByTitle(wrapper, '预览').trigger('click');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(window.open).toHaveBeenCalledWith('blob:mock-preview', '_blank', 'noopener,noreferrer');

    buttonByTitle(wrapper, '下载').trigger('click');
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    expect(triggerDownload.mock.calls[0][1]).toBe('报告.pdf');
  });

  it('URL 资源预览直接打开链接，下载先拉取 Blob', async () => {
    const url = 'https://example.com/voice';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['audio'], { type: 'audio/wav' })),
    });

    const wrapper = mountBlock({
      id: 'd4',
      type: 'data',
      name: '语音',
      source: { type: 'url', url, media_type: 'audio/wav' },
    });

    buttonByTitle(wrapper, '预览').trigger('click');
    expect(window.open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');

    buttonByTitle(wrapper, '下载').trigger('click');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(global.fetch).toHaveBeenCalledWith(url, expect.objectContaining({ headers: expect.any(Object) }));
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    expect(triggerDownload.mock.calls[0][1]).toBe('语音.wav');
  });

  it('无有效数据源时不展示预览与下载操作', () => {
    const wrapper = mountBlock({
      id: 'd5',
      type: 'data',
      name: '空图.png',
      source: { type: 'base64', data: '', media_type: 'image/png' },
    });

    expect(wrapper.findComponent(ElImageStub).exists()).toBe(false);
    expect(wrapper.findAll('button')).toHaveLength(0);
  });

  it('media_type 缺失时不崩溃，按未知类型展示文件图标且不提供预览', () => {
    const wrapper = mountBlock({
      id: 'd6',
      type: 'data',
      name: '无类型文件',
      source: { type: 'base64', data: 'AQID' },
    });

    expect(wrapper.text()).toContain('无类型文件');
    // 扩展名兜底为 BIN
    expect(wrapper.text()).toContain('BIN');
    // 未知类型无法预览，只能下载
    expect(buttonByTitle(wrapper, '预览')).toBeUndefined();
    expect(buttonByTitle(wrapper, '下载')).toBeTruthy();
  });

  it('相对 URL 归一化为后端绝对地址用于预览与下载', () => {
    localStorage.setItem('as-server_url', 'http://localhost:8000');
    const wrapper = mountBlock({
      id: 'd7',
      type: 'data',
      name: 'arch.png',
      source: { type: 'url', url: '/files/arch.png', media_type: 'image/png' },
    });

    // 图片预览：el-image 的 src 归一化为后端绝对地址
    expect(wrapper.findComponent(ElImageStub).props('src')).toBe('http://localhost:8000/files/arch.png');

    // URL 下载走带鉴权头的 fetch，地址归一化
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['x'], { type: 'image/png' })),
    });
    buttonByTitle(wrapper, '下载').trigger('click');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/files/arch.png',
      expect.objectContaining({ headers: expect.objectContaining({ 'X-User-ID': expect.any(String) }) }),
    );
    localStorage.removeItem('as-server_url');
  });

  it('/mock/ 前缀相对地址解析到当前页面 origin（dev server 静态文件）', () => {
    const wrapper = mountBlock({
      id: 'd10',
      type: 'data',
      name: 'arch.png',
      source: { type: 'url', url: '/mock/data/arch.png', media_type: 'image/png' },
    });

    expect(wrapper.findComponent(ElImageStub).props('src')).toBe(`${window.location.origin}/mock/data/arch.png`);
  });

  it('未知 MIME（application/x-custom）展示文件图标、扩展名兜底且不提供预览', () => {
    const wrapper = mountBlock({
      id: 'd8',
      type: 'data',
      name: '未知格式.bin',
      source: { type: 'base64', data: 'bW9jaw==', media_type: 'application/x-custom' },
    });

    expect(wrapper.text()).toContain('未知格式.bin');
    expect(wrapper.text()).toContain('BIN');
    expect(buttonByTitle(wrapper, '预览')).toBeUndefined();
    expect(buttonByTitle(wrapper, '下载')).toBeTruthy();
  });

  it('text/plain 与 application/pdf 保留预览按钮', () => {
    const textWrapper = mountBlock({
      id: 'd11',
      type: 'data',
      name: '数据说明.txt',
      source: { type: 'base64', data: 'aGVsbG8=', media_type: 'text/plain' },
    });
    expect(buttonByTitle(textWrapper, '预览')).toBeTruthy();

    const pdfWrapper = mountBlock({
      id: 'd12',
      type: 'data',
      name: '报告.pdf',
      source: { type: 'base64', data: 'JVBERi0=', media_type: 'application/pdf' },
    });
    expect(buttonByTitle(pdfWrapper, '预览')).toBeTruthy();
  });

  it('audio/mpeg 覆盖扩展名为 MP3（而非 MPGA），下载名以 .mp3 结尾', () => {
    const wrapper = mountBlock({
      id: 'd9',
      type: 'data',
      name: '语音片段',
      source: { type: 'base64', data: 'SUQz', media_type: 'audio/mpeg' },
    });

    expect(wrapper.text()).toContain('MP3');
    expect(wrapper.text()).not.toContain('MPGA');

    buttonByTitle(wrapper, '下载').trigger('click');
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    expect(triggerDownload.mock.calls[0][1]).toBe('语音片段.mp3');
  });
});
