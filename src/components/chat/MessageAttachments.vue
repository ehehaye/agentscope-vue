<template>
  <div
    class="tw-flex tw-flex-col tw-gap-2"
    :style="contentStyle"
  >
    <div
      v-if="images.length > 0"
      class="tw-flex tw-flex-wrap tw-gap-2"
    >
      <ASBlock
        v-for="(block, index) in images"
        :key="messageBlockKey(block, index)"
        :block="block"
      />
    </div>
    <div
      v-if="files.length > 0"
      class="tw-flex tw-flex-wrap tw-gap-2"
    >
      <ASBlock
        v-for="(block, index) in files"
        :key="messageBlockKey(block, index)"
        :block="block"
      />
    </div>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import ASBlock from './ASBlock.vue';
import { messageBlockKey } from './message-blocks';

// 与 DataBlockView 的卡片尺寸保持一致：图片缩略图 tw-w-32（128px）、文件 chip tw-w-56（224px），组内间距 gap-2（8px）
const IMAGE_TILE = 128;
const FILE_CHIP = 224;
const GAP = 8;
const IMAGES_PER_ROW = 3;
const FILES_PER_ROW = 2;

/**
 * 消息附件区：图片与文件拆成两组渲染（图片卡高、文件卡矮，混排会让行高参差）。
 * 用户消息放在气泡内底部（对齐 ChatGPT / Claude），助手消息放在正文下方。
 */
export default defineComponent({
  name: 'MessageAttachments',
  components: { ASBlock },
  props: {
    images: { type: Array, default: () => [] },
    files: { type: Array, default: () => [] },
    /** 放进 shrink-to-fit 的用户气泡时显式撑开理想宽度（助手消息区在列内拉伸，无需） */
    fitWidth: { type: Boolean, default: false },
  },
  setup(props) {
    // 用户气泡是 shrink-to-fit 的 flex item，Chrome 对 flex-wrap 容器取「最宽单卡」做 max-content，
    // 显式给出理想宽度，气泡才能撑开到多列网格。
    const contentStyle = computed(() => {
      if (!props.fitWidth) return null;
      const imgCols = Math.min(props.images.length, IMAGES_PER_ROW);
      const fileCols = Math.min(props.files.length, FILES_PER_ROW);
      const imgWidth = imgCols > 0 ? imgCols * IMAGE_TILE + (imgCols - 1) * GAP : 0;
      const fileWidth = fileCols > 0 ? fileCols * FILE_CHIP + (fileCols - 1) * GAP : 0;
      const width = Math.max(imgWidth, fileWidth);
      return width > 0 ? { width: `${width}px`, maxWidth: '100%' } : null;
    });

    return { contentStyle, messageBlockKey };
  },
});
</script>
