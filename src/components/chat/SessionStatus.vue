<template>
  <span
    class="tw-inline-flex tw-h-5 tw-w-5 tw-items-center tw-justify-center tw-rounded tw-transition-opacity tw-duration-150 hover:tw-bg-muted"
    :class="idle ? 'tw-opacity-0 group-hover:tw-opacity-100' : 'tw-opacity-100'"
    :title="meta.label"
  >
    <Icon
      :icon="meta.icon"
      class="tw-h-3 tw-w-3"
      :class="[meta.spin ? 'tw-animate-spin' : '', meta.accent ? 'session-status__icon--accent' : '']"
    />
  </span>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { BackendSessionStatus } from '@/constants/protocol';

const STATUS_META = {
  [BackendSessionStatus.RUNNING]: { icon: 'lucide:loader-2', label: '运行中', spin: true },
  [BackendSessionStatus.IDLE]: { icon: 'lucide:ellipsis', label: '更多操作' },
  [BackendSessionStatus.AWAITING_PERMISSION]: { icon: 'lucide:bell-ring', label: '等待权限确认', accent: true },
  [BackendSessionStatus.AWAITING_EXTERNAL_RESULT]: { icon: 'lucide:bell-ring', label: '等待外部结果', accent: true },
};

export default defineComponent({
  name: 'SessionStatus',
  components: { Icon },
  props: {
    status: { type: String, default: '' },
  },
  setup(props) {
    // 未知/未下发状态按 IDLE 处理：悬停显示省略号，保持菜单触发器行为
    const meta = computed(() => STATUS_META[props.status] || STATUS_META[BackendSessionStatus.IDLE]);
    const idle = computed(() => !props.status || props.status === BackendSessionStatus.IDLE);
    return { meta, idle };
  },
});
</script>

<style scoped>
.session-status__icon--accent {
  color: var(--as-accent-solid);
}
</style>
