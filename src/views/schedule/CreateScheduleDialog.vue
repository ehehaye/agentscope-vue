<template>
  <el-dialog
    append-to-body
    :visible.sync="dialogVisible"
    :title="'创建日程'"
    width="640px"
    :close-on-click-modal="false"
    @open="resetForm"
  >
    <p class="tw-text-sm tw-text-muted-foreground">为智能体设置定时或一次性的计划任务。</p>
    <!-- 双列压缩高度；滚动交给全局 .el-dialog__body（头尾固定），表单自身不再套滚动容器，
         否则 max-h-75vh 的内滚与 body 外滚叠加成嵌套双滚动条。 -->
    <el-form
      ref="formRef"
      :model="form"
      label-position="left"
      label-width="100px"
      class="tw-mt-4 schedule-form--cols"
    >
      <el-form-item
        label="名称"
        class="schedule-form__item--wide"
      >
        <el-input
          v-model="form.name"
          placeholder="例如：每日报告"
        />
      </el-form-item>

      <el-form-item
        label="描述"
        class="schedule-form__item--wide"
      >
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="4"
          placeholder="描述这个计划任务的用途..."
        />
      </el-form-item>

      <el-form-item
        label="日期"
        class="schedule-form__item--wide"
      >
        <div class="tw-flex tw-gap-3">
          <el-date-picker
            v-model="form.date"
            type="date"
            placeholder="选择日期"
            value-format="yyyy-MM-dd"
          />
          <el-time-picker
            v-model="form.time"
            placeholder="选择时间"
            value-format="HH:mm:ss"
            class="tw-w-40"
          />
        </div>
      </el-form-item>

      <el-form-item label="时区">
        <TimezoneSelect
          :value="form.timezone"
          @change="(v) => (form.timezone = v)"
        />
      </el-form-item>

      <el-form-item label="频率">
        <el-select
          v-model="form.freq"
          filterable
          class="tw-w-full"
        >
          <el-option
            value="once"
            label="一次"
          />
          <el-option
            value="daily"
            label="每天"
          />
          <el-option
            value="weekly"
            label="每周"
          />
          <el-option
            value="monthly"
            label="每月"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="结束日期">
        <el-date-picker
          v-model="form.endDate"
          type="date"
          placeholder="选择日期"
          value-format="yyyy-MM-dd"
          :disabled="form.freq === 'once'"
          class="tw-w-full"
        />
      </el-form-item>

      <el-form-item label="智能体">
        <AgentSelect
          :agents="agents"
          :value="form.agentId"
          placeholder="选择智能体"
          class="tw-w-full"
          @change="(id) => (form.agentId = id)"
        />
      </el-form-item>

      <el-form-item label="模型">
        <LlmSelect
          :value="form.chatModelConfig"
          @change="(v) => (form.chatModelConfig = v)"
        />
      </el-form-item>

      <el-form-item label="权限模式">
        <PermissionModeSelect
          :value="form.permissionMode"
          @change="(v) => (form.permissionMode = v)"
        />
      </el-form-item>

      <el-form-item class="schedule-form__item--wide">
        <div class="tw-flex tw-w-full tw-items-center tw-justify-between">
          <div class="tw-flex tw-flex-col tw-gap-0.5">
            <span class="tw-text-sm tw-font-medium">有状态</span>
            <span class="tw-text-xs tw-text-muted-foreground"
              >开启后，每次触发复用同一个会话以累积上下文；关闭则每次触发都创建新会话。</span
            >
          </div>
          <el-switch v-model="form.stateful" />
        </div>
      </el-form-item>

      <p
        v-if="error"
        class="tw-text-sm tw-text-destructive schedule-form__item--wide"
      >
        {{ error }}
      </p>
    </el-form>

    <span
      slot="footer"
      class="tw-dialog-footer"
    >
      <el-button
        size="small"
        @click="dialogVisible = false"
        :disabled="loading"
        >取消</el-button
      >
      <el-button
        size="small"
        type="primary"
        :loading="loading"
        :disabled="!isValid"
        @click="handleSubmit"
      >
        {{ loading ? '创建中…' : '创建' }}
      </el-button>
    </span>
  </el-dialog>
</template>

<script>
import { defineComponent, ref, computed, watch } from '@/composables/vue';
import AgentSelect from '@/components/select/AgentSelect.vue';
import LlmSelect from '@/components/select/LlmSelect.vue';
import PermissionModeSelect from '@/components/select/PermissionModeSelect.vue';
import TimezoneSelect from '@/components/select/TimezoneSelect.vue';

export default defineComponent({
  name: 'CreateScheduleDialog',
  components: { AgentSelect, LlmSelect, PermissionModeSelect, TimezoneSelect },
  props: {
    visible: { type: Boolean, default: false },
    agents: { type: Array, default: () => [] },
  },
  setup(props, { emit }) {
    const formRef = ref(null);
    const loading = ref(false);
    const error = ref('');

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const form = ref({
      name: '',
      description: '',
      freq: 'daily',
      date: todayStr,
      time: `${hh}:${mm}:00`,
      endDate: '',
      agentId: '',
      chatModelConfig: null,
      permissionMode: 'dont_ask',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      stateful: false,
    });

    const isValid = computed(() => {
      return (
        form.value.name.trim() && form.value.date && form.value.time && form.value.agentId && form.value.chatModelConfig
      );
    });

    function resetForm() {
      const n = new Date();
      const h = String(n.getHours()).padStart(2, '0');
      const m = String(n.getMinutes()).padStart(2, '0');
      const t = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
      form.value = {
        name: '',
        description: '',
        freq: 'daily',
        date: t,
        time: `${h}:${m}:00`,
        endDate: '',
        agentId: props.agents[0]?.id || '',

        chatModelConfig: null,
        permissionMode: 'dont_ask',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        stateful: false,
      };
      error.value = '';
    }

    watch(
      () => props.visible,
      (open) => {
        if (open) resetForm();
      },
    );

    function buildCronExpr(freq, time, dateStr) {
      const [h, m] = time.split(':').map(Number);
      switch (freq) {
        case 'daily':
          return `${m} ${h} * * *`;
        case 'weekly': {
          const d = dateStr ? new Date(dateStr) : new Date();
          const weekday = d.getDay();
          return `${m} ${h} * * ${weekday}`;
        }
        case 'monthly': {
          const d = dateStr ? new Date(dateStr) : new Date();
          const monthDay = d.getDate();
          return `${m} ${h} ${monthDay} * *`;
        }
        default:
          return '';
      }
    }

    async function handleSubmit() {
      if (!isValid.value) return;
      error.value = '';
      loading.value = true;
      try {
        const d = new Date(form.value.date);
        const [h, m] = form.value.time.split(':').map(Number);
        d.setHours(h, m, 0, 0);

        let cronExpression;
        if (form.value.freq === 'once') {
          cronExpression = `${m} ${h} ${d.getDate()} ${d.getMonth() + 1} *`;
        } else {
          cronExpression = buildCronExpr(form.value.freq, form.value.time, form.value.date);
        }

        await emit('submit', {
          name: form.value.name.trim(),
          description: form.value.description.trim(),
          cron_expression: cronExpression,
          timezone: form.value.timezone,
          agent_id: form.value.agentId,
          chat_model_config: form.value.chatModelConfig,
          enabled: true,
          stateful: form.value.stateful,
          permission_mode: form.value.permissionMode,
          ended_at: form.value.endDate || null,
        });
        dialogVisible.value = false;
      } catch (e) {
        error.value = e?.message || String(e);
      } finally {
        loading.value = false;
      }
    }

    const dialogVisible = computed({
      get: () => props.visible,
      set: (v) => emit('update:visible', v),
    });

    return {
      formRef,
      form,
      loading,
      error,
      isValid,
      dialogVisible,
      resetForm,
      handleSubmit,
    };
  },
});
</script>

<style lang="less">
/* 双列压缩弹窗高度；名称/描述/日期对/开关项跨整行。窄视口下随全局 max-width 收缩回落单列。 */
.schedule-form--cols {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;

  .schedule-form__item--wide {
    grid-column: 1 / -1;
  }

  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
}
</style>
