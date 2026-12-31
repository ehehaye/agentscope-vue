<template>
  <div
    data-slot="marker"
    :data-variant="variant"
    :class="cn(markerClass, markerVariants[variant] || '', className)"
  >
    <slot />
  </div>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import { cn } from '@/lib/utils';

const markerClass =
  'tw-group tw-relative tw-flex tw-min-h-4 tw-w-full tw-items-center tw-gap-2 tw-text-left tw-text-sm tw-text-muted-foreground';

const markerVariants = {
  default: '',
  // v2 不支持 before/after 变体，separator 不再绘制两侧分隔线
  separator: '',
  border: 'tw-border-b tw-border-border tw-pb-2',
};

export default defineComponent({
  name: 'Marker',
  props: {
    className: { type: String, default: '' },
    variant: { type: String, default: 'default' },
  },
  setup() {
    return { cn, markerClass, markerVariants };
  },
});
</script>
