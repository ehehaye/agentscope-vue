/**
 * 聊天黄金路径：已配置连接 → 打开已有会话 → 发送消息 → 收到 SSE 回复。
 *
 * 依赖 tests/e2e/fake-server.js 提供的固定数据（agent-1 / session-1）。
 */
const { test, expect } = require('./fixtures');

test.describe('聊天', () => {
  test('打开已有会话并收到流式回复', async ({ page }) => {
    await page.goto('/chat?agentId=agent-1&sessionId=session-1');

    // setup 门禁已绕过，停留在聊天页
    await expect(page).toHaveURL(/\/chat\?/);

    // 侧栏加载出助手、会话，SSE 已连上
    await expect(page.getByRole('textbox', { name: '选择助手' })).toHaveValue('测试助手');
    await expect(page.getByText('测试会话')).toBeVisible();
    await expect(page.getByText('会话已连接')).toBeVisible();

    // 会话配置里的模型回填后输入框可用
    const input = page.getByRole('textbox', { name: '输入消息...' });
    await expect(input).toBeEnabled({ timeout: 10000 });

    await input.fill('你好');
    await page.locator('.send-btn').click();

    // 用户消息上屏 + SSE 回复分帧到达
    await expect(page.getByText('你好', { exact: true }).last()).toBeVisible();
    await expect(page.getByText('我是测试助手。')).toBeVisible({ timeout: 10000 });
  });
});
