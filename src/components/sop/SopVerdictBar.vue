<template>
  <div
    class="tw-shrink-0 tw-border-t-2 tw-border-yellow-300 tw-bg-yellow-100 dark:tw-border-yellow-700 dark:tw-bg-yellow-900 tw-px-4 tw-py-3"
  >
    <div class="tw-flex tw-min-w-0 tw-items-baseline tw-gap-2">
      <Icon
        icon="lucide:bell-ring"
        class="tw-h-4 tw-w-4 tw-shrink-0 tw-translate-y-0.5 tw-text-yellow-600 dark:tw-text-yellow-300"
      />
      <span class="tw-shrink-0 tw-text-sm tw-font-medium">人工验收</span>
      <span
        class="tw-min-w-0 tw-truncate tw-text-xs tw-text-muted-foreground"
        :title="question"
      >
        {{ question }}
      </span>
    </div>

    <template v-if="!rejecting">
      <div class="tw-mt-1.5 tw-flex tw-min-w-0 tw-items-center tw-gap-2">
        <el-button
          size="mini"
          type="primary"
          :loading="submitting"
          @click="approve"
        >
          通过，继续下一步
        </el-button>
        <el-button
          size="mini"
          :disabled="submitting"
          @click="startReject"
        >
          驳回，附原因说明
        </el-button>
        <span
          v-if="attempts"
          class="tw-shrink-0 tw-text-xs"
          :class="attempts.current >= attempts.max ? 'tw-text-destructive' : 'tw-text-muted-foreground'"
        >
          第 {{ attempts.current }}/{{ attempts.max }} 次验收
        </span>
        <span class="tw-min-w-0 tw-truncate tw-text-xs tw-text-muted-foreground">
          驳回时需填写原因，会原样交给执行者重做本步骤
        </span>
      </div>
    </template>

    <template v-else>
      <div class="tw-mt-1.5">
        <el-input
          :value="message"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 5 }"
          resize="none"
          placeholder="填写驳回原因 / 补充要求，将原样交给执行者重做本步骤"
          @input="onMessageInput"
        />
      </div>
      <div class="tw-mt-1.5 tw-flex tw-items-center tw-gap-2">
        <el-button
          size="mini"
          type="danger"
          :loading="submitting"
          @click="confirmReject"
        >
          确认驳回
        </el-button>
        <el-button
          size="mini"
          :disabled="submitting"
          @click="cancelReject"
        >
          取消
        </el-button>
        <span
          v-if="rejectHint"
          class="tw-min-w-0 tw-truncate tw-text-xs"
          :class="lastChance ? 'tw-text-destructive' : 'tw-text-muted-foreground'"
        >
          {{ rejectHint }}
        </span>
      </div>
    </template>

    <p
      v-if="localError || error"
      class="tw-mt-1 tw-text-xs tw-text-destructive"
    >
      {{ localError || error }}
    </p>
  </div>
</template>

<script>
import { defineComponent, ref, computed } from '@/composables/vue';
import Icon from '@/components/ui/Icon';

export default defineComponent({
  name: 'SopVerdictBar',
  components: { Icon },
  props: {
    question: { type: String, default: '' },
    // getAttemptProgress 的结果：{ used, current, max }，缺失时为 null。
    attempts: { type: Object, default: null },
    submitting: { type: Boolean, default: false },
    error: { type: String, default: '' },
  },
  setup(props, { emit }) {
    const rejecting = ref(false);
    const message = ref('');
    const localError = ref('');

    const lastChance = computed(() => Boolean(props.attempts && props.attempts.current >= props.attempts.max));

    const rejectHint = computed(() => {
      if (!props.attempts) return '';
      const { current, max } = props.attempts;
      return lastChance.value
        ? `本次驳回将用尽全部次数（${max}/${max}），执行者重做后整轮运行会失败`
        : `驳回后执行者将重做，还剩 ${max - current} 次驳回机会`;
    });

    function approve() {
      // 通过时 message 不生效（官方接口约定），无需填写任何内容。
      localError.value = '';
      emit('submit', { passed: true, message: '' });
    }

    function startReject() {
      localError.value = '';
      rejecting.value = true;
    }

    function onMessageInput(value) {
      message.value = value;
      if (localError.value && value.trim()) localError.value = '';
    }

    function confirmReject() {
      const text = message.value.trim();
      if (!text) {
        localError.value = '驳回时必须填写原因，它会原样交给执行者重做本步骤';
        return;
      }
      localError.value = '';
      emit('submit', { passed: false, message: text });
    }

    function cancelReject() {
      rejecting.value = false;
      message.value = '';
      localError.value = '';
    }

    return {
      rejecting,
      message,
      localError,
      lastChance,
      rejectHint,
      approve,
      startReject,
      onMessageInput,
      confirmReject,
      cancelReject,
    };
  },
});
</script>
