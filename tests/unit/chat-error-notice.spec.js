import { shallowMount } from '@vue/test-utils';
import ChatErrorNotice from '@/components/chat/ChatErrorNotice.vue';

function mountNotice(notice) {
  return shallowMount(ChatErrorNotice, {
    propsData: { notice },
    stubs: { Icon: true },
  });
}

describe('ChatErrorNotice 展示（消费派生好的 notice）', () => {
  it('danger 卡片渲染标题与描述，无按钮', () => {
    const wrapper = mountNotice({
      tone: 'danger',
      icon: 'lucide:triangle-alert',
      title: '回复出错',
      description: '502 Bad Gateway',
    });
    expect(wrapper.text()).toContain('回复出错');
    expect(wrapper.text()).toContain('502 Bad Gateway');
    expect(wrapper.classes()).toContain('tw-bg-red-50');
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('warning 卡片支持 badge、原始文案 tooltip 与「继续」动作', () => {
    const wrapper = mountNotice({
      tone: 'warning',
      icon: 'lucide:gauge',
      title: '请求过于频繁',
      badge: '429',
      tooltip: 'Rate limit or quota exceeded — try again later.',
      description: '当前模型的并发或调用配额已达上限，本次请求未能完成。请稍等片刻后重试。',
      action: '继续',
    });
    expect(wrapper.text()).toContain('请求过于频繁');
    expect(wrapper.text()).toContain('429');
    expect(wrapper.find('span[title="Rate limit or quota exceeded — try again later."]').exists()).toBe(true);
    expect(wrapper.classes()).toContain('tw-bg-amber-50');

    wrapper.find('button').trigger('click');
    expect(wrapper.emitted('continue')).toHaveLength(1);
  });

  it('subtle 弱提示为灰色单行，无描述与按钮', () => {
    const wrapper = mountNotice({ subtle: true, icon: 'lucide:ban', title: '回复已中断' });
    expect(wrapper.text()).toBe('回复已中断');
    expect(wrapper.classes()).toContain('tw-text-muted-foreground');
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('notice 为空时不渲染', () => {
    expect(mountNotice(null).text()).toBe('');
  });
});
