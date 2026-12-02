/**
 * .vue 模板转换入口。
 *
 * 项目模板里使用了 `?.` / `??`，必须走 vue-template-babel-compiler；但 vue-jest
 * 只接受编译器对象，而 Jest 并行执行时会把 globals 序列化到 worker，函数会丢失，
 * 退回默认编译器后模板直接解析失败（串行执行不受影响，容易误判为偶发）。
 * 这里在 transformer 进程内注入编译器，保证并行与串行行为一致。
 */
const vueJest = require('@vue/vue2-jest');
const compiler = require('vue-template-babel-compiler');

function withTemplateCompiler(transformOptions) {
  // Jest 29 传给 transformer 的是 { config, ... }，项目配置在其 .config 上
  const projectConfig = transformOptions.config || transformOptions;
  const vueJestConfig = (projectConfig.globals && projectConfig.globals['vue-jest']) || {};
  return {
    ...transformOptions,
    config: {
      ...projectConfig,
      globals: {
        ...projectConfig.globals,
        'vue-jest': {
          ...vueJestConfig,
          templateCompiler: { ...(vueJestConfig.templateCompiler || {}), compiler },
        },
      },
    },
  };
}

module.exports = {
  process(src, filename, config, options) {
    return vueJest.process(src, filename, withTemplateCompiler(config), options);
  },
  getCacheKey(src, filename, config, options) {
    return vueJest.getCacheKey(src, filename, withTemplateCompiler(config), options);
  },
};
