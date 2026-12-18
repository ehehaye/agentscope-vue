/**
 * Playwright E2E 配置。
 *
 * 两条 webServer 并行启动：
 * 1. tests/e2e/fake-server.js —— 独立端口 8900 的假后端（REST + SSE），
 *    由 DEV_PROXY_TARGET 注入到 devServer 的 `/proxy`，不占用真实后端常用的 8000；
 * 2. vue-cli-service serve --port 5174 —— 独立端口的应用与代理入口，
 *    避免复用本机正在运行的普通 dev server（其代理目标可能指向真实后端）。
 *
 * 用例内把 `as-server_url` 写成 `http://127.0.0.1:5173/proxy`，走与应用同源的
 * 开发代理，既避免 CORS，又能顺带验证代理转发（含 SSE）链路。
 */
const { defineConfig, devices } = require('@playwright/test');

const APP_PORT = 5174;
const FAKE_API_PORT = 8900;
const BASE_URL = `http://127.0.0.1:${APP_PORT}`;

module.exports = defineConfig({
  testDir: './tests/e2e',
  // 假后端按会话保存 SSE 连接，先串行跑，后续按用例拆分独立会话再放开并行
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node tests/e2e/fake-server.js',
      url: `http://127.0.0.1:${FAKE_API_PORT}/health`,
      env: { FAKE_API_PORT: String(FAKE_API_PORT) },
      // 必须新起：复用已有进程会让代理目标与假后端端口失控
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: `pnpm exec vue-cli-service serve --port ${APP_PORT}`,
      url: `${BASE_URL}/setup`,
      env: { DEV_PROXY_TARGET: `http://127.0.0.1:${FAKE_API_PORT}` },
      reuseExistingServer: false,
      timeout: 180000,
    },
  ],
});
