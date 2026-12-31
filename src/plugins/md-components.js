/**
 * Markdown 自定义渲染注册
 */
import { registerCodeBlockComp, registerTagComp } from '@/components/md/registry';
import { escapeRawNewlinesInLiterals, extractCode, stringToFunction } from '@/utils/ast';
import store from '@/store';

registerTagComp('code-block', {
  component: () => import('@/components/md/MdCodeBlock.vue'),
  resolve({ node, attribs }) {
    return {
      lang: attribs['data-lang'] || '',
      complete: attribs['data-complete'] || '0',
      code: extractCode(node),
    };
  },
  toDocx({ code }, api) {
    return [api.codeBlock(code)];
  },
});

registerCodeBlockComp('echarts', {
  component: () => import('@/components/echarts/VChart.vue'),
  resolve({ code }) {
    try {
      const option = JSON.parse(code?.trim(), (key, value) => {
        // 还原 formatter 等函数式配置
        if (typeof value === 'string' && (value.includes('function') || value.includes('=>'))) {
          return stringToFunction(escapeRawNewlinesInLiterals(value));
        }
        return value;
      });
      return { option, theme: store.state.app.dark ? 'dark' : undefined };
    } catch (err) {
      // JSON 不合法，回退默认代码块渲染
      return null;
    }
  },
  toDocx({ option }, ctx) {
    return ctx.renderEcharts(option);
  },
});
