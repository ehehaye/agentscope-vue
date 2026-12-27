import Vue from 'vue';
import CompositionApi from '@vue/composition-api';

// 全局安装组合式 API：部分组件（如 TextNodeRenderer）依赖 setup 返回渲染函数。
Vue.use(CompositionApi);

// jsdom 的 crypto 没有 randomUUID，而 SDK 的 UserMsg 等构造器在未传 id 时会调用它。
if (typeof globalThis.crypto?.randomUUID !== 'function') {
  globalThis.crypto.randomUUID = require('crypto').randomUUID;
}

// jsdom 不提供 TextEncoder/TextDecoder，而 SSE 解析（api/session.js#readEventBatches）依赖它们。
if (typeof globalThis.TextEncoder !== 'function') {
  const { TextEncoder, TextDecoder } = require('util');
  globalThis.TextEncoder = TextEncoder;
  globalThis.TextDecoder = TextDecoder;
}
