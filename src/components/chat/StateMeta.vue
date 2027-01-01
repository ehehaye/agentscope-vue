<template>
  <span class="tw-flex tw-items-center tw-gap-2">
    <StateIcon :state="state" />
    <span
      v-if="label"
      :class="{ shimmer: state === 'running' }"
      >{{ label }}</span
    >
    <span
      v-if="duration"
      class="tw-shrink-0 tw-text-xs tw-text-gray-400 tw-tabular-nums"
      >{{ duration }}</span
    >
  </span>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import StateIcon from './StateIcon.vue';

export default defineComponent({
  name: 'StateMeta',
  components: { StateIcon },
  props: {
    state: { type: String, default: 'running' },
    label: { type: String, default: '' },
    duration: { type: String, default: '' },
  },
});
</script>
