import Vue from 'vue';
import VueRouter from 'vue-router';
import store from '@/store';

Vue.use(VueRouter);

// setup 门禁 + AppLayout 壳 + 开发态验证页（仅 NODE_ENV=development 注册）；业务页见下方 routes。
const routes = [
  {
    path: '/setup',
    name: 'setup',
    component: () => import('@/views/setup/index.vue'),
    meta: { public: true, title: '初始化设置' },
  },
  {
    path: '/',
    component: () => import('@/components/layout/AppLayout.vue'),
    children: [
      { path: '', redirect: '/chat' },
      {
        path: 'chat',
        name: 'chat',
        component: () => import('@/views/chat/index.vue'),
        meta: { title: '聊天' },
      },
      {
        path: 'credential',
        name: 'credential',
        component: () => import('@/views/credential/index.vue'),
        meta: { title: '凭证' },
      },
      {
        path: 'channel',
        name: 'channel',
        component: () => import('@/views/channel/index.vue'),
        meta: { title: '频道' },
      },
      {
        path: 'schedule',
        name: 'schedule',
        component: () => import('@/views/schedule/index.vue'),
        meta: { title: '日程' },
      },
      {
        path: 'sop',
        name: 'sop',
        component: () => import('@/views/sop/index.vue'),
        meta: { title: 'SOP' },
      },
      {
        path: 'sop/:sopId',
        name: 'sop-detail',
        component: () => import('@/views/sop/SopDetailView.vue'),
        meta: { title: 'SOP' },
      },
      {
        path: 'sop/:sopId/runs/:runId',
        name: 'sop-run',
        component: () => import('@/views/sop/SopRunView.vue'),
        meta: { title: 'SOP 运行' },
      },
      {
        path: 'knowledge',
        name: 'knowledge',
        component: () => import('@/views/knowledge/index.vue'),
        meta: { title: '知识库' },
      },
      {
        path: 'knowledge/:kbId',
        name: 'knowledge-detail',
        component: () => import('@/views/knowledge/index.vue'),
        meta: { title: '知识库' },
      },
      {
        path: 'mcp',
        name: 'mcp',
        component: () => import('@/views/mcp/index.vue'),
        meta: { title: 'MCP' },
      },
      {
        path: 'mcp/:hubId',
        name: 'mcp-hub',
        component: () => import('@/views/mcp/index.vue'),
        meta: { title: 'MCP' },
      },
      {
        path: 'skill',
        name: 'skill',
        component: () => import('@/views/skill/index.vue'),
        meta: { title: '技能' },
      },
      {
        path: 'skill/:hubId',
        name: 'skill-hub',
        component: () => import('@/views/skill/index.vue'),
        meta: { title: '技能' },
      },
      ...(process.env.NODE_ENV === 'development'
        ? [
            {
              path: 'dev/markdown',
              name: 'dev-markdown',
              component: () => import('@/views/dev/MarkdownDevPage.vue'),
              meta: { title: 'Markdown 渲染验证' },
            },
            {
              path: 'dev/benchmark',
              name: 'dev-benchmark',
              component: () => import('@/views/dev/benchmark.vue'),
              meta: { title: 'SSE 回放渲染基准' },
            },
          ]
        : []),
    ],
  },
  { path: '*', redirect: '/' },
];

const router = new VueRouter({
  mode: 'history',
  // 子路径部署（如 GitHub Pages 的 /<repo>/）时与 VUE_APP_PUBLIC_PATH 保持同值
  base: process.env.VUE_APP_PUBLIC_PATH || '/',
  routes,
});

// setup 门禁：未配置服务器地址/用户名时一律重定向 /setup。
router.beforeEach((to, _from, next) => {
  const ready = store.getters['app/setupComplete'];
  if (!ready && to.path !== '/setup') {
    next('/setup');
  } else {
    next();
  }
});

router.afterEach((to) => {
  if (to.meta?.title) document.title = `${to.meta.title} · AgentScope - Vue`;
});

export default router;
