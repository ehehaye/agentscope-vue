/**
 * E2E fixtures：统一写入连接配置，绕过 /setup 门禁。
 *
 * 键名与 src/constants/app-state.js 的 AppStorageKeys 保持一致（E2E 为 CommonJS，
 * 不引入应用别名）；`as-server_url` 指向同源开发代理，见 vue.config.js#DEV_PROXY。
 */
const { test: base, expect } = require('@playwright/test');

const SERVER_URL = 'http://127.0.0.1:5174/proxy';

const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript((serverUrl) => {
      try {
        localStorage.setItem('as-server_url', serverUrl);
        localStorage.setItem('as-username', 'e2e');
        localStorage.setItem('as-verified', 'true');
      } catch {
        // about:blank 等无 origin 的上下文访问 localStorage 会抛错，忽略即可
      }
    }, SERVER_URL);
    await use(page);
  },
});

module.exports = { test, expect };
