<template>
  <Collapsible
    :expandable="expandable"
    :open="open"
    @update:open="onOpenChange"
  >
    <template #trigger>
      <div class="tw-group tw-flex tw-items-center tw-gap-2 tw-min-w-0 tw-flex-1">
        <span class="tw-shrink-0">{{ displayName }}</span>
        <span
          v-if="arg"
          class="tw-min-w-0 tw-truncate tw-font-medium"
          >{{ arg }}</span
        >
        <ToolStateIcon :state="pair.result?.state" />
        <span
          v-if="durationText"
          class="tw-shrink-0 tw-text-xs tw-text-gray-400 tw-tabular-nums"
          >{{ durationText }}</span
        >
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
import { defineComponent, computed, ref, watch } from '@/composables/vue';
import Collapsible from '@/components/ui/Collapsible.vue';
import ToolStateIcon from './ToolStateIcon.vue';
import {
  parseInput,
  tryGetFileName,
  tryGetFilePath,
  getCallDuration,
  getWaitDuration,
  formatDuration,
} from './tool-utils';
import { getRenderer } from './tool-renderers/index';
import DefaultRenderer from './tool-renderers/DefaultRenderer.vue';

export default defineComponent({
  name: 'ToolCallRow',
  components: { Collapsible, ToolStateIcon },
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
    const autoOpen = computed(
      () => isTeamAssign.value && (!props.pair.call.finished_at || props.pair.result?.state === 'running'),
    );
    const latchedOpen = ref(false);
    watch(
      autoOpen,
      (active) => {
        if (active) latchedOpen.value = true;
      },
      { immediate: true },
    );
    const manualOpen = ref(null);
    const open = computed(() => (manualOpen.value === null ? latchedOpen.value : manualOpen.value));
    function onOpenChange(value) {
      manualOpen.value = value;
    }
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
