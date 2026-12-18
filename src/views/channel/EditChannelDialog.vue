<template>
  <el-dialog
    append-to-body
    :visible.sync="dialogVisible"
    title="编辑频道"
    width="560px"
    :close-on-click-modal="false"
    @closed="handleClose"
  >
    <ChannelForm
      v-if="dialogVisible && channel"
      v-model="form"
      mode="edit"
      :agents="agents"
      :channel-types="channelTypes"
    />

    <el-alert
      v-if="error"
      :title="error"
      type="error"
      class="tw-mt-3"
      :closable="false"
      show-icon
    />

    <span
      slot="footer"
      class="tw-dialog-footer"
    >
      <el-button
        size="small"
        @click="dialogVisible = false"
        >取消</el-button
      >
      <el-button
        size="small"
        type="primary"
        :loading="loading"
        :disabled="!valid"
        @click="handleSubmit"
        >保存</el-button
      >
    </span>
  </el-dialog>
</template>

<script>
import { defineComponent, ref, computed, watch } from '@/composables/vue';
import { channelApi } from '@/api';
import ChannelForm, { channelFormFromRecord, isChannelFormValid, toUpdateRequest } from './ChannelForm.vue';

export default defineComponent({
  name: 'EditChannelDialog',
  components: { ChannelForm },
  props: {
    visible: { type: Boolean, default: false },
    channel: { type: Object, default: null },
    agents: { type: Array, default: () => [] },
  },
  setup(props, { emit }) {
    const form = ref(channelFormFromRecord(props.channel || {}));
    const channelTypes = ref([]);
    const loading = ref(false);
    const error = ref('');

    const valid = computed(() => isChannelFormValid(form.value, 'edit'));

    watch(
      () => [props.visible, props.channel],
      async ([open]) => {
        if (!open || !props.channel) return;
        form.value = channelFormFromRecord(props.channel);
        error.value = '';
        channelTypes.value = (await channelApi.listTypes()) || [];
      },
    );

    function handleClose() {
      emit('update:visible', false);
    }

    async function handleSubmit() {
      if (!props.channel) return;
      error.value = '';
      loading.value = true;
      try {
        await channelApi.update(props.channel.id, toUpdateRequest(form.value));
        emit('updated');
        emit('update:visible', false);
      } catch (e) {
        error.value = e?.detail || e?.message || String(e);
      } finally {
        loading.value = false;
      }
    }

    return {
      dialogVisible: computed({ get: () => props.visible, set: (v) => emit('update:visible', v) }),
      form,
      channelTypes,
      loading,
      error,
      valid,
      handleClose,
      handleSubmit,
    };
  },
});
</script>
