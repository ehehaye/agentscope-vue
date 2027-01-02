import { shallowMount } from '@vue/test-utils';
import MessageAttachments from '@/components/chat/MessageAttachments.vue';

const img = (id) => ({
  id,
  type: 'data',
  name: `${id}.png`,
  source: { type: 'base64', data: 'AA==', media_type: 'image/png' },
});
const file = (id) => ({
  id,
  type: 'data',
  name: `${id}.pdf`,
  source: { type: 'base64', data: 'AA==', media_type: 'application/pdf' },
});

function mountAttachments(propsData) {
  return shallowMount(MessageAttachments, {
    propsData,
    stubs: { ASBlock: { name: 'ASBlock', props: ['block'], template: '<div class="as-block-stub" />' } },
  });
}

describe('MessageAttachments 附件分组', () => {
  it('图片与文件各占一行，分别渲染', () => {
    const wrapper = mountAttachments({ images: [img('i1'), img('i2')], files: [file('f1')] });
    const rows = wrapper.findAll('.tw-flex-wrap');
    expect(rows).toHaveLength(2);
    expect(rows.at(0).findAll('.as-block-stub')).toHaveLength(2);
    expect(rows.at(1).findAll('.as-block-stub')).toHaveLength(1);
  });

  it('fitWidth 按每行上限（图片 3 张、文件 2 个）计算理想宽度，供用户气泡撑开', () => {
    const wrapper = mountAttachments({
      images: [img('i1'), img('i2'), img('i3'), img('i4')],
      files: [file('f1'), file('f2')],
      fitWidth: true,
    });
    // 图片 3×128+2×8=400，文件 2×224+8=456，取较大者
    expect(wrapper.element.getAttribute('style')).toContain('width: 456px');
  });

  it('未开启 fitWidth 时不写死宽度（助手消息区随列宽自适应）', () => {
    const wrapper = mountAttachments({ images: [img('i1')], files: [file('f1')] });
    expect(wrapper.element.getAttribute('style')).toBeNull();
  });
});
