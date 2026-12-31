<template>
  <Collapsible
    :expandable="expandable"
    :open="open"
    stretch
    @update:open="onOpenChange"
  >
    <template #trigger>
      <div class="tw-group tw-flex tw-items-center tw-gap-2 tw-min-w-0">
        <span class="tw-shrink-0">{{ displayName }}</span>
        <span
          v-if="arg"
          class="tw-min-w-0 tw-truncate tw-font-medium"
          >{{ arg }}</span
        >
        <StateMeta
          :state="pair.result?.state"
          :duration="durationText"
        />
      </div>
    </template>
    <div class="tw-mt-2">
      <component
        :is="renderer"
        :pair="pair"
      />
    </div>
  </Collapsible>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import { useAutoOpen } from '@/composables/useAutoOpen';
import Collapsible from '@/components/ui/Collapsible.vue';
import StateMeta from './StateMeta.vue';
import { parseInput, tryGetFileName, tryGetFilePath, getCallDuration, getWaitDuration } from './tool-utils';
import { formatDuration } from '@/utils/common';
import { getRenderer } from './tool-renderers/index';
import DefaultRenderer from './tool-renderers/DefaultRenderer.vue';

export default defineComponent({
  name: 'ToolCallRow',
  components: { Collapsible, StateMeta },
  props: {
    pair: { type: Object, required: true },
  },
  setup(props) {
    const displayName = computed(() => props.pair.call.name);
    const input = computed(() => parseInput(props.pair.call.input));
    const arg = computed(() => {
      if (props.pair.call.name === 'Bash') return input.value.command;
      if (['Read', 'Write', 'Edit'].includes(props.pair.call.name)) {
        return tryGetFileName(props.pair.call.input);
      }
      if (props.pair.call.name === 'Grep') return input.value.pattern;
      if (props.pair.call.name === 'Glob') return input.value.pattern;
      if (props.pair.call.name === 'TaskCreate') return input.value.subject;
      if (props.pair.call.name === 'TeamAssign') return input.value.member;
      return '';
    });
    const filePath = computed(() => tryGetFilePath(props.pair.call.input));
    const renderer = computed(() => getRenderer(props.pair.call.name) || DefaultRenderer);
    const isTeamAssign = computed(() => props.pair.call.name === 'TeamAssign');
    const expandable = computed(() => isTeamAssign.value || !!props.pair.result);

    /**
     * TeamAssign 参数生成阶段就展开，让 prompt 随 TOOL_CALL_DELTA 逐字出现；
     * 展开后保持展开（成员执行、结束都能直接看输出），用户手动点过之后以用户为准。
     * 其它工具保持默认折叠，避免执行中大量工具行一起弹开。
     */
    const { open, onOpenChange } = useAutoOpen(
      computed(() => isTeamAssign.value && (!props.pair.call.finished_at || props.pair.result?.state === 'running')),
      { latch: true },
    );
    const durationText = computed(() => {
      // 拒绝 / 中断没有执行耗时，改为展示等了多久才做出决定
      const wait = getWaitDuration(props.pair);
      if (wait !== undefined) return `等待 ${formatDuration(wait)}`;
      const ms = getCallDuration(props.pair);
      return ms === undefined ? '' : formatDuration(ms);
    });

    return { displayName, arg, filePath, expandable, open, onOpenChange, renderer, durationText };
  },
});
</script>
