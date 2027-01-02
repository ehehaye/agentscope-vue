<template>
  <!-- 图片：方形缩略图（cover 铺满，点击进入大图预览），悬停/触屏浮现文件名与下载 -->
  <div
    v-if="isImage && dataUrl"
    class="data-block-view tw-relative tw-h-32 tw-w-32 tw-overflow-hidden tw-rounded-xl tw-border tw-border-border tw-bg-muted"
  >
    <el-image
      :src="dataUrl"
      :preview-src-list="previewSrcList"
      fit="cover"
      :title="block.name || '图片'"
      class="tw-block tw-h-full tw-w-full tw-cursor-zoom-in"
    >
      <div
        slot="error"
        class="tw-flex tw-h-full tw-w-full tw-items-center tw-justify-center"
      >
        <Icon
          icon="lucide:file-image"
          class="tw-h-6 tw-w-6 tw-text-muted-foreground"
        />
      </div>
    </el-image>
    <div
      class="data-block-overlay tw-pointer-events-none tw-absolute tw-bottom-0 tw-left-0 tw-right-0 tw-flex tw-items-end tw-gap-1 tw-p-1.5"
    >
      <span class="tw-min-w-0 tw-flex-1 tw-truncate tw-text-xs tw-font-medium tw-text-white">{{
        block.name || '图片'
      }}</span>
      <button
        v-if="canDownload"
        type="button"
        class="data-block-overlay-btn tw-pointer-events-auto tw-inline-flex tw-h-6 tw-w-6 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-md tw-text-white"
        :title="downloading ? '下载中…' : '下载'"
        :disabled="downloading"
        @click.stop="onDownload"
      >
        <Icon
          icon="lucide:download"
          class="tw-h-3.5 tw-w-3.5"
        />
      </button>
    </div>
  </div>

  <!-- 文件：定宽横向 chip（类型图标 + 名称/大小 + 低调操作），换行后成整齐网格 -->
  <div
    v-else
    class="data-block-view tw-flex tw-w-56 tw-max-w-full tw-items-center tw-gap-2.5 tw-rounded-xl tw-border tw-border-border tw-bg-card tw-px-2.5 tw-py-2"
  >
    <div
      class="tw-flex tw-h-9 tw-w-9 tw-shrink-0 tw-items-center tw-justify-center tw-overflow-hidden tw-rounded-lg tw-bg-muted"
    >
      <Icon
        :icon="typeMeta.icon"
        class="tw-h-5 tw-w-5"
        :class="typeMeta.color"
      />
    </div>

    <div class="tw-min-w-0 tw-flex-1">
      <div class="tw-truncate tw-text-sm tw-font-medium tw-text-foreground">{{ block.name || 'File' }}</div>
      <div class="tw-truncate tw-text-xs tw-text-muted-foreground">{{ metaText }}</div>
    </div>

    <div
      v-if="canPreview || canDownload"
      class="tw-flex tw-shrink-0 tw-items-center tw-gap-0.5"
    >
      <button
        v-if="canPreview"
        type="button"
        class="data-block-action tw-inline-flex tw-h-7 tw-w-7 tw-items-center tw-justify-center tw-rounded-lg tw-text-muted-foreground hover:tw-bg-muted hover:tw-text-foreground"
        title="预览"
        @click="onPreview"
      >
        <Icon
          icon="lucide:eye"
          class="tw-h-4 tw-w-4"
        />
      </button>
      <button
        v-if="canDownload"
        type="button"
        class="data-block-action tw-inline-flex tw-h-7 tw-w-7 tw-items-center tw-justify-center tw-rounded-lg tw-text-muted-foreground hover:tw-bg-muted hover:tw-text-foreground disabled:tw-pointer-events-none disabled:tw-opacity-50"
        :title="downloading ? '下载中…' : '下载'"
        :disabled="downloading"
        @click="onDownload"
      >
        <Icon
          icon="lucide:download"
          class="tw-h-4 tw-w-4"
        />
      </button>
    </div>
  </div>
</template>

<script>
import { defineComponent, computed, ref } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { base64ToBlob, triggerDownload, resolveAttachmentUrl, formatBytes, mediaTypeToExtension } from '@/utils/file';
import { getUserId } from '@/api/client';

// 常见文件类型 → 图标 + 颜色
const FILE_TYPE_META = {
  pdf: { icon: 'lucide:file-text', color: 'tw-text-red-500' },
  doc: { icon: 'lucide:file-text', color: 'tw-text-blue-500' },
  docx: { icon: 'lucide:file-text', color: 'tw-text-blue-500' },
  xls: { icon: 'lucide:file-spreadsheet', color: 'tw-text-emerald-500' },
  xlsx: { icon: 'lucide:file-spreadsheet', color: 'tw-text-emerald-500' },
  csv: { icon: 'lucide:file-spreadsheet', color: 'tw-text-emerald-500' },
  ppt: { icon: 'lucide:presentation', color: 'tw-text-orange-500' },
  pptx: { icon: 'lucide:presentation', color: 'tw-text-orange-500' },
  zip: { icon: 'lucide:file-archive', color: 'tw-text-amber-500' },
  rar: { icon: 'lucide:file-archive', color: 'tw-text-amber-500' },
  '7z': { icon: 'lucide:file-archive', color: 'tw-text-amber-500' },
  gz: { icon: 'lucide:file-archive', color: 'tw-text-amber-500' },
  mp3: { icon: 'lucide:file-audio', color: 'tw-text-fuchsia-500' },
  wav: { icon: 'lucide:file-audio', color: 'tw-text-fuchsia-500' },
  m4a: { icon: 'lucide:file-audio', color: 'tw-text-fuchsia-500' },
  mp4: { icon: 'lucide:file-video', color: 'tw-text-violet-500' },
  mov: { icon: 'lucide:file-video', color: 'tw-text-violet-500' },
  txt: { icon: 'lucide:file-text', color: 'tw-text-gray-400' },
  md: { icon: 'lucide:file-text', color: 'tw-text-gray-400' },
};
const DEFAULT_FILE_META = { icon: 'lucide:file', color: 'tw-text-gray-400' };

export default defineComponent({
  name: 'DataBlockView',
  components: { Icon },
  props: {
    block: { type: Object, required: true },
  },
  setup(props) {
    const mediaType = computed(() => {
      const src = props.block && props.block.source;
      return (src && typeof src.media_type === 'string' && src.media_type) || '';
    });
    const dataType = computed(() => (mediaType.value ? mediaType.value.split('/')[0] : ''));
    const isImage = computed(() => dataType.value === 'image');

    const dataUrl = computed(() => {
      const src = props.block.source;
      if (src.type === 'url') return resolveAttachmentUrl(src.url);
      if (src.type === 'base64' && src.data) {
        return `data:${src.media_type};base64,${src.data}`;
      }
      return '';
    });

    const rawExtension = computed(() => mediaTypeToExtension(mediaType.value));
    const extension = computed(() => rawExtension.value.toUpperCase());

    const typeMeta = computed(() => {
      if (isImage.value) return { icon: 'lucide:file-image', color: 'tw-text-sky-500' };
      if (FILE_TYPE_META[rawExtension.value]) return FILE_TYPE_META[rawExtension.value];
      if (dataType.value === 'audio') return { icon: 'lucide:file-audio', color: 'tw-text-fuchsia-500' };
      if (dataType.value === 'video') return { icon: 'lucide:file-video', color: 'tw-text-violet-500' };
      return DEFAULT_FILE_META;
    });

    // base64 源可从数据长度推算近似字节数；URL 源无法得知大小，仅展示扩展名
    const fileSizeText = computed(() => {
      const src = props.block.source;
      if (src && src.type === 'base64' && src.data) {
        const bytes = Math.floor((src.data.replace(/=+$/, '').length * 3) / 4);
        return formatBytes(bytes);
      }
      return '';
    });
    const metaText = computed(() => [extension.value, fileSizeText.value].filter(Boolean).join(' · '));

    const previewSrcList = computed(() => (isImage.value && dataUrl.value ? [dataUrl.value] : []));
    // 只有浏览器能在新标签页直接渲染的类型才给预览按钮；
    // 未知二进制（application/x-custom、octet-stream 等）打开只会变成下载或乱码
    const canPreview = computed(() => {
      if (!dataUrl.value) return false;
      if (['image', 'audio', 'video', 'text'].includes(dataType.value)) return true;
      return (
        ['application/pdf', 'application/json', 'application/xml'].includes(mediaType.value) ||
        /\+(json|xml)$/.test(mediaType.value)
      );
    });
    const canDownload = computed(() => Boolean(dataUrl.value));

    const downloadName = computed(() => {
      const rawName = String(props.block.name || '').trim();
      if (!rawName) return `file.${rawExtension.value}`;
      const dot = rawName.lastIndexOf('.');
      if (dot > 0 && dot < rawName.length - 1) return rawName;
      return `${rawName}.${rawExtension.value}`;
    });

    const downloading = ref(false);

    function onPreview() {
      if (!dataUrl.value) return;
      const src = props.block.source;
      if (src.type === 'url') {
        window.open(resolveAttachmentUrl(src.url), '_blank', 'noopener,noreferrer');
        return;
      }
      try {
        const blobUrl = URL.createObjectURL(base64ToBlob(src.data, src.media_type));
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60 * 1000);
      } catch (e) {
        console.error('Preview failed', e);
      }
    }

    async function onDownload() {
      if (!dataUrl.value || downloading.value) return;
      const src = props.block.source;
      const filename = downloadName.value;
      if (src.type === 'base64') {
        try {
          triggerDownload(base64ToBlob(src.data, src.media_type), filename);
        } catch (e) {
          console.error('Download failed', e);
        }
        return;
      }
      if (src.type !== 'url') return;
      downloading.value = true;
      try {
        // 统一带鉴权头下载：相对地址归一化为后端绝对地址，随请求注入 X-User-ID
        const res = await fetch(resolveAttachmentUrl(src.url), { headers: { 'X-User-ID': getUserId() } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        triggerDownload(await res.blob(), filename);
      } catch (e) {
        // 跨域或网络受限时退化为浏览器直链下载
        const link = document.createElement('a');
        link.href = resolveAttachmentUrl(src.url);
        link.download = filename;
        link.target = '_blank';
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } finally {
        downloading.value = false;
      }
    }

    return {
      isImage,
      dataUrl,
      extension,
      metaText,
      typeMeta,
      previewSrcList,
      canPreview,
      canDownload,
      downloading,
      onPreview,
      onDownload,
    };
  },
});
</script>

<style lang="less" scoped>
// 缩略图底部渐变遮罩：桌面悬停 / 键盘聚焦时浮现；触屏设备常驻显示文件名与下载
.data-block-overlay {
  background: linear-gradient(to top, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0));
  opacity: 0;
  transition: opacity 0.15s ease;
}

.data-block-view:hover .data-block-overlay,
.data-block-view:focus-within .data-block-overlay {
  opacity: 1;
}

.data-block-overlay-btn {
  background-color: rgba(0, 0, 0, 0.55);
  transition: background-color 0.15s ease;

  &:hover {
    background-color: rgba(0, 0, 0, 0.75);
  }
}

@media (hover: none) {
  .data-block-overlay {
    opacity: 1;
  }
}
</style>
