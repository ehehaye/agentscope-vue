<template>
  <div>
    <Collapsible
      :open="open"
      stretch
      trigger-class="tw-text-muted-foreground"
      @update:open="onOpenChange"
    >
      <template #trigger>
        <div class="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
          <span
            class="tool-group-title"
            :class="{ shimmer: hasRunningCall }"
            >{{ title }}</span
          >
          <DiffStats
            :insertions="insertions"
            :deletions="deletions"
          />
          <span class="tw-flex tw-shrink-0 tw-items-center tw-gap-2 tw-text-xs">
            <span
              v-if="stats.error"
              class="tw-font-medium tw-text-red-600 dark:tw-text-red-400"
              >{{ stats.error }} 失败</span
            >
            <span
              v-if="stats.denied"
              class="tw-text-muted-foreground"
              >{{ stats.denied }} 拒绝</span
            >
            <span
              v-if="stats.interrupted"
              class="tw-text-muted-foreground"
              >{{ stats.interrupted }} 中断</span
            >
            <StateMeta
              v-if="hasRunningCall || (!stats.error && !stats.denied && !stats.interrupted)"
              class="tw-shrink-0"
              :class="hasRunningCall ? 'tw-text-muted-foreground' : 'tw-text-emerald-600 dark:tw-text-emerald-400'"
              :state="hasRunningCall ? 'running' : 'success'"
              :label="`${stats.success}/${stats.total}`"
            />
          </span>
        </div>
      </template>
      <div class="tw-mt-2 tw-flex tw-flex-col tw-gap-2 tw-rounded-md tw-bg-muted tw-p-2">
        <ToolCallRow
          v-for="pair in calls"
          :key="pair.call.id"
          :pair="pair"
        />
      </div>
    </Collapsible>
  </div>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import { useAutoOpen } from '@/composables/useAutoOpen';
import Collapsible from '@/components/ui/Collapsible.vue';
import ToolCallRow from './ToolCallRow.vue';
import StateMeta from './StateMeta.vue';
import DiffStats from './DiffStats.vue';
import { summarizeToolGroup, summarizeToolGroupStatus, countDiffStats, getResultDiff } from './tool-utils';

export default defineComponent({
  name: 'ToolCallGroup',
  components: { Collapsible, ToolCallRow, StateMeta, DiffStats },
  props: {
    calls: { type: Array, required: true },
  },
  setup(props) {
    const title = computed(() => summarizeToolGroup(props.calls));
    const stats = computed(() => summarizeToolGroupStatus(props.calls));
    const hasRunningCall = computed(() => stats.value.running > 0);

    // 运行中或有失败的组自动展开，干净结束后自动收起；用户手动点过之后以用户为准
    const { open, onOpenChange } = useAutoOpen(computed(() => hasRunningCall.value || stats.value.error > 0));

    const insertions = computed(() => diffStats.value.insertions);
    const deletions = computed(() => diffStats.value.deletions);
    const diffStats = computed(() => {
      let ins = 0;
      let del = 0;
      for (const { call, result } of props.calls) {
        if (call.name === 'Edit' || call.name === 'Write') {
          const diff = result ? getResultDiff(result) : undefined;
          if (diff) {
            const stats = countDiffStats(diff);
            ins += stats.insertions;
            del += stats.deletions;
          }
        }
      }
      return { insertions: ins, deletions: del };
    });

    return {
      title,
      hasRunningCall,
      stats,
      open,
      onOpenChange,
      insertions,
      deletions,
    };
  },
});
</script>

<style lang="less" scoped>
// 中文汇总标题在逗号处换行，避免把词拆到两行（如「任 / 务」）
.tool-group-title {
  word-break: keep-all;
}
</style>
