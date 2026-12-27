<template>
  <div class="tw-flex tw-h-full tw-w-full tw-gap-2 tw-p-2">
    <!-- 左侧列表 -->
    <main
      class="tw-flex tw-h-full tw-min-h-0 tw-min-w-0 tw-flex-1 tw-flex-col tw-overflow-hidden tw-rounded-2xl tw-border tw-border-border tw-bg-card tw-shadow-panel"
    >
      <div class="tw-border-b tw-border-border tw-px-6 tw-pt-5 tw-pb-4">
        <div class="tw-text-2xl tw-font-semibold">频道</div>
        <div class="tw-mt-1 tw-text-sm tw-text-muted-foreground">管理消息通道与路由规则</div>
      </div>

      <div class="tw-flex-1 tw-overflow-y-auto tw-px-6 tw-py-6">
        <div
          v-if="loading"
          class="tw-grid tw-grid-cols-1 tw-gap-4 md:tw-grid-cols-2 lg:tw-grid-cols-3 xl:tw-grid-cols-4"
        >
          <el-skeleton
            v-for="i in 4"
            :key="i"
            :rows="3"
            animated
          />
        </div>

        <template v-else>
          <el-empty
            v-if="channels.length === 0"
            description="暂无频道"
          >
            <template slot="image">
              <Icon
                icon="lucide:cable"
                class="tw-mx-auto tw-h-12 tw-w-12 tw-text-muted-foreground"
              />
            </template>
          </el-empty>

          <section v-else>
            <div class="tw-mb-4 tw-flex tw-items-center tw-gap-2">
              <span class="tw-text-xs tw-font-semibold tw-uppercase tw-tracking-wide tw-text-muted-foreground"
                >已启用</span
              >
              <el-tag
                size="mini"
                type="info"
                >{{ channels.length }}</el-tag
              >
            </div>

            <div class="tw-grid tw-grid-cols-1 tw-gap-4 md:tw-grid-cols-2 lg:tw-grid-cols-3 xl:tw-grid-cols-4">
              <div
                v-for="ch in channels"
                :key="ch.id"
                class="tw-group tw-cursor-pointer tw-rounded-xl tw-border tw-border-border tw-bg-card tw-p-4 tw-shadow-panel tw-transition hover:tw-border-ring/40"
                @click="selectedId = ch.id"
              >
                <div class="tw-mb-3 tw-flex tw-items-start tw-justify-between tw-gap-3">
                  <div class="tw-flex tw-min-w-0 tw-flex-1 tw-items-center tw-gap-3">
                    <TypeAvatar
                      :type="typeOf(ch.channel_type)"
                      class="tw-h-9 tw-w-9 tw-rounded-lg"
                    />
                    <div class="tw-min-w-0 tw-flex-1">
                      <div class="tw-truncate tw-text-sm tw-font-semibold">
                        {{ ch.name?.trim() || typeOf(ch.channel_type)?.display_name || ch.channel_type }}
                      </div>
                      <div class="tw-truncate tw-font-mono tw-text-xs tw-text-muted-foreground">
                        {{ typeOf(ch.channel_type)?.display_name || ch.channel_type }}
                      </div>
                    </div>
                  </div>
                  <el-switch
                    :value="ch.enabled"
                    @click.stop
                    @change="(v) => toggleEnabled(ch, v)"
                  />
                </div>

                <div class="tw-space-y-1 tw-text-xs">
                  <div class="tw-flex tw-items-center tw-justify-between tw-gap-2">
                    <span class="tw-text-muted-foreground">助手</span>
                    <span class="tw-truncate">{{ agentName(lastBinding(ch)?.agent_id) }}</span>
                  </div>
                  <div class="tw-flex tw-items-center tw-justify-between tw-gap-2">
                    <span class="tw-text-muted-foreground">路由</span>
                    <span class="tw-font-mono">{{ ch.routing?.bindings?.length || 0 }} 条规则</span>
                  </div>
                  <div
                    v-if="ch.session?.chat_model_config?.model"
                    class="tw-flex tw-items-center tw-justify-between tw-gap-2"
                  >
                    <span class="tw-text-muted-foreground">模型</span>
                    <span class="tw-truncate tw-font-mono">{{ ch.session.chat_model_config.model }}</span>
                  </div>
                  <div class="tw-flex tw-items-center tw-justify-between tw-gap-2">
                    <span class="tw-text-muted-foreground">状态</span>
                    <ChannelStatusBadge
                      :enabled="ch.enabled"
                      :status="statuses[ch.id]"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div class="tw-my-8 tw-flex tw-items-center tw-gap-4">
            <span
              class="tw-flex tw-items-center tw-gap-2 tw-text-xs tw-font-semibold tw-uppercase tw-tracking-wide tw-text-muted-foreground"
            >
              <Icon
                icon="lucide:plus"
                class="tw-h-3.5 tw-w-3.5 tw-text-primary"
              />
              添加频道
            </span>
            <div class="tw-flex-1 tw-border-t tw-border-dashed tw-border-border" />
          </div>

          <div class="tw-grid tw-grid-cols-1 tw-gap-3 sm:tw-grid-cols-2 lg:tw-grid-cols-3 2xl:tw-grid-cols-4">
            <button
              v-for="ct in types"
              :key="ct.channel_type"
              class="tw-group tw-flex tw-items-start tw-gap-3 tw-rounded-xl tw-border tw-border-border tw-bg-card tw-p-4 tw-text-left tw-shadow-panel tw-transition hover:tw-border-ring/40"
              @click="openCreate(ct.channel_type)"
            >
              <TypeAvatar
                :type="ct"
                class="tw-h-10 tw-w-10 tw-rounded-lg"
              />
              <div class="tw-min-w-0 tw-flex-1">
                <div class="tw-truncate tw-text-sm tw-font-semibold">{{ ct.display_name }}</div>
                <div
                  v-if="ct.description"
                  class="tw-mt-0.5 tw-line-clamp-2 tw-text-xs tw-text-muted-foreground"
                >
                  {{ ct.description }}
                </div>
                <div
                  v-else
                  class="tw-font-mono tw-text-xs tw-text-muted-foreground"
                >
                  {{ ct.channel_type }}
                </div>
              </div>
              <Icon
                icon="lucide:plus"
                class="tw-h-4 tw-w-4 tw-shrink-0 tw-text-muted-foreground tw-opacity-0 tw-transition group-hover:tw-opacity-100"
              />
            </button>
          </div>
        </template>
      </div>
    </main>

    <!-- 右侧详情 -->
    <ChannelDetailPanel
      :visible.sync="detailOpen"
      :channel="selected"
      :type="selectedType"
      :status="statuses[selected?.id]"
      :agent-name="agentName"
      @edit="editOpen = true"
      @delete="handleDelete"
    />

    <CreateChannelDialog
      :visible.sync="createOpen"
      :initial-type="createDefaultType"
      :agents="agents"
      @created="onCreated"
    />

    <EditChannelDialog
      v-if="selected"
      :visible.sync="editOpen"
      :channel="selected"
      :agents="agents"
      @updated="onUpdated"
    />
  </div>
</template>

<script>
import { defineComponent, ref, computed, watch } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import { channelApi } from '@/api';
import { useChannels } from '@/composables/useChannels';
import { useAgents } from '@/composables/useAgents';
import { useIntervalFn } from '@/composables/useIntervalFn';
import { useForeground } from '@/composables/useForeground';
import { useLatestWins } from '@/composables/useLatestWins';
import TypeAvatar from './TypeAvatar.vue';
import ChannelStatusBadge from './ChannelStatusBadge.vue';
import ChannelDetailPanel from './ChannelDetailPanel.vue';
import CreateChannelDialog from './CreateChannelDialog.vue';
import EditChannelDialog from './EditChannelDialog.vue';
import { confirmDialog } from '@/utils/common';

export default defineComponent({
  name: 'ChannelPage',
  components: {
    Icon,
    TypeAvatar,
    ChannelStatusBadge,
    ChannelDetailPanel,
    CreateChannelDialog,
    EditChannelDialog,
  },
  setup() {
    const { channels, loading, refetch, remove, enable, disable } = useChannels();
    const { agents } = useAgents();

    const types = ref([]);
    const statuses = ref({});
    const selectedId = ref(null);
    const createOpen = ref(false);
    const createDefaultType = ref('');
    const editOpen = ref(false);

    const selected = computed(() => channels.value.find((c) => c.id === selectedId.value) || null);
    const selectedType = computed(() => (selected.value ? typeOf(selected.value.channel_type) : null));

    function typeOf(channelType) {
      return types.value.find((ct) => ct.channel_type === channelType);
    }

    function agentName(agentId) {
      return agents.value.find((a) => a.id === agentId)?.data?.name || agentId?.slice(0, 8) || '—';
    }

    function lastBinding(ch) {
      return ch?.routing?.bindings?.[ch.routing.bindings.length - 1];
    }

    function openCreate(type) {
      createDefaultType.value = type;
      createOpen.value = true;
    }

    function onCreated() {
      selectedId.value = channels.value[0]?.id || null;
    }

    function onUpdated() {
      // 列表已自动刷新
    }

    async function toggleEnabled(ch, v) {
      try {
        if (v) await enable(ch.id);
        else await disable(ch.id);
      } catch {
        // api 层已 toast
      }
    }

    async function handleDelete() {
      const ch = selected.value;
      if (!ch) return;
      const name =
        ch.name?.trim() || `${typeOf(ch.channel_type)?.display_name || ch.channel_type} · ${ch.id.slice(0, 8)}`;
      await confirmDialog({
        message: `确定删除频道「${name}」吗？删除后无法恢复。`,
        onSubmit: async () => {
          await remove(ch.id);
          selectedId.value = null;
        },
      });
    }

    const detailOpen = computed({
      get: () => !!selectedId.value,
      set: (v) => {
        if (!v) selectedId.value = null;
      },
    });

    // 加载 channel types
    async function loadTypes() {
      try {
        const res = await channelApi.listTypes();
        types.value = res || [];
      } catch {
        // 忽略加载失败
      }
    }
    loadTypes();

    // 轮询已启用 channel 状态：前台每 10s 一次，页面隐藏 / keep-alive 收起即暂停
    async function fetchStatus(id) {
      try {
        const s = await channelApi.status(id);
        return [id, s];
      } catch {
        return null;
      }
    }
    const pollStatuses = useLatestWins(async (isLatest) => {
      if (document.hidden) return;
      const ids = channels.value.filter((c) => c.enabled).map((c) => c.id);
      if (ids.length === 0) {
        statuses.value = {};
        return;
      }
      const results = await Promise.all(ids.map((id) => fetchStatus(id)));
      if (!isLatest()) return; // 已有更新的一轮在跑：丢弃过期响应
      const next = {};
      for (const r of results) if (r) next[r[0]] = r[1];
      statuses.value = next;
    });

    const { pause, resume } = useIntervalFn(pollStatuses, 10000);
    useForeground({
      onForeground: () => {
        pollStatuses();
        resume();
      },
      onBackground: pause,
    });
    watch(
      () => channels.value.map((c) => c.id + ':' + c.enabled).join(','),
      () => {
        pollStatuses();
        resume();
      },
      { immediate: true },
    );

    return {
      channels,
      loading,
      agents,
      types,
      statuses,
      selectedId,
      selected,
      selectedType,
      createOpen,
      createDefaultType,
      editOpen,
      detailOpen,
      typeOf,
      agentName,
      lastBinding,
      openCreate,
      onCreated,
      onUpdated,
      toggleEnabled,
      handleDelete,
      refetch,
    };
  },
});
</script>
