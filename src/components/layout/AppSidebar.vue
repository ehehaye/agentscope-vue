<template>
  <aside
    :class="[
      'tw-flex tw-w-14 tw-flex-col tw-items-center tw-gap-1 tw-border-r tw-border-border tw-bg-surface-muted tw-py-2',
      collapsed ? 'md:tw-w-14 md:tw-items-center md:tw-px-0' : 'md:tw-w-56 md:tw-items-stretch md:tw-px-2',
    ]"
  >
    <!-- Logo -->
    <div class="tw-mb-2 tw-flex tw-items-center tw-gap-2 tw-px-1 tw-py-1.5">
      <img
        :src="agentscopeLogo"
        alt="AgentScope"
        class="tw-h-7 tw-w-7 tw-shrink-0"
      />
      <span
        :class="['tw-text-sm tw-font-semibold tw-text-foreground', collapsed ? 'tw-hidden' : 'tw-hidden md:tw-inline']"
        >AgentScope</span
      >
      <a
        :class="[
          'tw-text-xs tw-text-muted-foreground hover:tw-underline',
          collapsed ? 'tw-hidden' : 'tw-hidden md:tw-inline',
        ]"
        :href="`https://docs.agentscope.io/zh/versions/${version}`"
        target="_blank"
        rel="noopener noreferrer"
        >v{{ version }}</a
      >
    </div>

    <!-- 导航 -->
    <nav class="tw-flex tw-flex-col tw-gap-1">
      <router-link
        v-for="item in navItems"
        :key="item.label"
        :to="item.to"
        class="tw-flex tw-items-center tw-gap-3 tw-rounded-md tw-px-2 tw-py-2 tw-text-sm tw-text-muted-foreground tw-transition-colors hover:tw-bg-row-hover hover:tw-text-foreground"
        active-class="tw-bg-accent tw-text-foreground tw-font-medium"
      >
        <el-tooltip
          :content="item.label"
          placement="right"
          :disabled="!collapsed"
          :show-after="100"
        >
          <Icon
            :icon="item.icon"
            class="tw-h-5 tw-w-5 tw-shrink-0"
          />
        </el-tooltip>
        <span :class="collapsed ? 'tw-hidden' : 'tw-hidden md:tw-inline'">{{ item.label }}</span>
      </router-link>
    </nav>

    <div class="tw-flex-1"></div>

    <!-- 服务器信息 -->
    <div class="tw-hidden tw-border-t tw-border-border tw-pt-2 md:tw-block">
      <div
        v-if="!collapsed"
        class="tw-truncate tw-px-2 tw-text-xs tw-text-text-tertiary"
        :title="serverUrl"
      >
        {{ serverUrl }}
      </div>
      <div class="tw-flex tw-items-center tw-gap-2 tw-px-2 tw-py-1 tw-text-xs tw-text-muted-foreground">
        <template v-if="!collapsed">
          <Icon
            icon="lucide:user"
            class="tw-h-3.5 tw-w-3.5"
          />
          <span class="tw-truncate tw-flex-1">{{ username }}</span>
          <el-tooltip
            content="重新设置"
            placement="top"
            :show-after="100"
          >
            <router-link
              :to="{ name: 'setup' }"
              class="tw-text-primary hover:tw-underline"
            >
              <Icon
                icon="lucide:settings"
                class="tw-h-4 tw-w-4"
              />
            </router-link>
          </el-tooltip>
          <!-- 深色模式 -->
          <el-tooltip
            :content="dark ? '切换到浅色模式' : '切换到深色模式'"
            placement="top"
            :show-after="100"
          >
            <button
              type="button"
              :class="['tw-text-primary hover:tw-underline', collapsed ? 'tw-mx-auto' : 'tw-ml-auto']"
              @click="onToggleDark"
            >
              <Icon
                :icon="dark ? 'lucide:moon' : 'lucide:sun'"
                class="tw-h-4 tw-w-4"
              />
            </button>
          </el-tooltip>
        </template>

        <!-- 侧边栏展开/收起 -->
        <el-tooltip
          :content="collapsed ? '展开侧边栏' : '收起侧边栏'"
          placement="top"
          :show-after="100"
        >
          <button
            type="button"
            :class="['tw-text-primary hover:tw-underline', collapsed ? 'tw-mx-auto' : 'tw-ml-auto']"
            @click="toggleCollapsed"
          >
            <Icon
              :icon="collapsed ? 'lucide:chevrons-right' : 'lucide:chevrons-left'"
              class="tw-h-4 tw-w-4"
            />
          </button>
        </el-tooltip>
      </div>
    </div>
  </aside>
</template>

<script>
import { defineComponent } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import agentscopeLogo from '@/assets/imgs/agentscope.svg';
import { AppStorageKeys } from '@/constants/app-state';
import { version } from '@/../package.json';

export default defineComponent({
  name: 'AppSidebar',
  components: { Icon },
  data() {
    const navItems = [
      { to: { name: 'chat' }, icon: 'lucide:message-square', label: '聊天' },
      { to: { name: 'credential' }, icon: 'lucide:key-round', label: '凭证' },
      { to: { name: 'channel' }, icon: 'lucide:cable', label: '频道' },
      { to: { name: 'schedule' }, icon: 'lucide:calendar-clock', label: '日程' },
      { to: { name: 'sop' }, icon: 'lucide:list-checks', label: 'SOP' },
      { to: { name: 'knowledge' }, icon: 'lucide:library', label: '知识库' },
      { to: { name: 'mcp' }, icon: 'lucide:plug', label: 'MCP' },
      { to: { name: 'skill' }, icon: 'lucide:blocks', label: '技能' },
    ];
    if (process.env.NODE_ENV === 'development') {
      navItems.push(
        { to: { name: 'dev-markdown' }, icon: 'lucide:file-text', label: 'Markdown 验证' },
        { to: { name: 'dev-benchmark' }, icon: 'lucide:gauge', label: '回放基准' },
      );
    }
    return {
      agentscopeLogo,
      version,
      collapsed: false,
      navItems,
    };
  },
  mounted() {
    const saved = localStorage.getItem(AppStorageKeys.SIDEBAR_COLLAPSED);
    if (saved !== null) {
      this.collapsed = saved === 'true';
    }
  },
  computed: {
    dark() {
      return this.$store.state.app.dark;
    },
    serverUrl() {
      return this.$store.state.app.serverUrl;
    },
    username() {
      return this.$store.state.app.username;
    },
  },
  methods: {
    onToggleDark() {
      this.$store.dispatch('app/toggleDark');
    },
    toggleCollapsed() {
      this.collapsed = !this.collapsed;
      localStorage.setItem(AppStorageKeys.SIDEBAR_COLLAPSED, String(this.collapsed));
    },
  },
});
</script>
