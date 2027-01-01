import { shallowMount } from '@vue/test-utils';
import InputErrorNotice from '@/components/chat/InputErrorNotice.vue';

function mountNotice(propsData = {}) {
  return shallowMount(InputErrorNotice, { propsData });
}

describe('InputErrorNotice（输入框底部单行错误）', () => {
  it('展示 Error / 字符串 / ApiError 文案并带上完整 title', () => {
    const err = new Error('请求超时');
    const fromError = mountNotice({ error: err });
    expect(fromError.text()).toBe('请求超时');
    expect(fromError.attributes('title')).toBe('请求超时');
    expect(fromError.classes()).toContain('tw-text-red-500');

    const str = mountNotice({ error: '连接已断开' });
    expect(str.text()).toBe('连接已断开');
    expect(str.attributes('title')).toBe('连接已断开');

    const apiError = mountNotice({ error: { status: 0, message: '无法连接到服务器，请检查服务器地址和网络' } });
    expect(apiError.text()).toBe('无法连接到服务器，请检查服务器地址和网络');
    expect(apiError.attributes('title')).toBe('无法连接到服务器，请检查服务器地址和网络');
  });

  it('无错误时不渲染', () => {
    expect(mountNotice({ error: null }).text()).toBe('');
    expect(mountNotice({ error: '' }).text()).toBe('');
  });
});
