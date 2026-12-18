module.exports = {
  root: true,
  env: {
    browser: true,
    node: true,
    jest: true,
  },
  parserOptions: {
    // ESLint 6 不支持 'latest'，代码最高只用到 ES2020（?. / ??）
    ecmaVersion: 2020,
    sourceType: 'module',
  },
  // 社区主流基线：
  // - eslint:recommended：JS 正确性规则（未定义变量、重复声明、不可达代码等）
  // - plugin:vue/essential：Vue SFC 正确性规则（v-for key、v-if/v-for 冲突、计算属性副作用等）
  // 不含任何格式规则，格式继续交给 Prettier，避免两套工具互相打架。
  extends: ['eslint:recommended', 'plugin:vue/essential'],
  globals: {
    // ESLint 6 的 env 尚不识别 globalThis
    globalThis: 'readonly',
  },
  rules: {
    'no-unused-vars': [
      'error',
      {
        args: 'after-used',
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrors: 'none',
        ignoreRestSiblings: true,
      },
    ],
    // 空 catch 在流式/轮询降级逻辑中是有意为之
    'no-empty': ['error', { allowEmptyCatch: true }],
    // 内部 UI 原语（Icon/Badge/Panel 等）沿用单词命名，重命名收益低于改动成本
    'vue/multi-word-component-names': 'off',
  },
};
