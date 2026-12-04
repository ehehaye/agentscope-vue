<template>
  <div class="tw-w-full">
    <div
      ref="textEl"
      class="tw-whitespace-pre-wrap tw-break-words"
      :style="expanded ? null : clampStyle"
    >
      {{ text }}
    </div>
    <div
      v-if="overflowing"
      class="tw-flex tw-justify-end"
    >
      <button
        type="button"
        class="tw-cursor-pointer tw-text-xs tw-text-muted-foreground hover:tw-text-foreground"
        @click="expanded = !expanded"
      >
        {{ expanded ? '收起' : '展开' }}
      </button>
    </div>
  </div>
</template>

<script>
import { defineComponent, ref, computed, watch, onMounted, nextTick } from '@/composables/vue';

/**
 * 纯文本超过 lines 行默认收起（-webkit-line-clamp），可点击展开/收起。
 * 仅在收起态测量溢出：展开后 scrollHeight === clientHeight，无法再测，
 * 因此一旦测出溢出就保持 true，避免展开后按钮消失。
 */
export default defineComponent({
  name: 'ExpandableText',
  props: {
    text: { type: String, default: '' },
    lines: { type: Number, default: 3 },
  },
  setup(props) {
    const textEl = ref(null);
    const expanded = ref(false);
    const overflowing = ref(false);

    const clampStyle = computed(() => ({
      display: '-webkit-box',
      '-webkit-box-orient': 'vertical',
      '-webkit-line-clamp': String(props.lines),
      overflow: 'hidden',
    }));

    function measureOverflow() {
      const el = textEl.value;
      if (!el || expanded.value) return;
      overflowing.value = el.scrollHeight > el.clientHeight + 1;
    }

    onMounted(() => nextTick(measureOverflow));
    watch(
      () => props.text,
      () => nextTick(measureOverflow),
    );

    return { textEl, expanded, overflowing, clampStyle };
  },
});
</script>
