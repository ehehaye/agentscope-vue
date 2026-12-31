<template>
  <span
    class="tw-inline-flex"
    @click.stop
  >
    <ExportButton
      type="word"
      :loader="loadSections"
      :filename="filename"
    />
  </span>
</template>

<script>
import { defineComponent, computed } from '@/composables/vue';
import ExportButton from '@/components/exports/ExportButton.vue';
import { sopApi } from '@/api';
import { buildRunSubmissionSections, buildSopExportFilename } from '@/utils/sop';

export default defineComponent({
  name: 'SopRunExportButton',
  components: { ExportButton },
  props: {
    run: { type: Object, default: null },
    title: { type: String, default: '' },
  },
  setup(props) {
    const filename = computed(() => buildSopExportFilename(props.run, { title: props.title }));

    // 列表行可能不带完整运行状态，缺省时再取一次运行详情。
    async function resolveRun() {
      if (props.run?.state?.steps) return props.run;
      return sopApi.getRun(props.run.id);
    }

    // 点击时才解析交付内容：列表页不需要为每一行预先处理。
    async function loadSections() {
      const run = await resolveRun();
      return buildRunSubmissionSections(run);
    }

    return { filename, loadSections };
  },
});
</script>
