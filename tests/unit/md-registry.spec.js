import { registerCodeBlockComp, registerTagComp, resolveRenderer } from '@/components/md/registry';
import { fitPixelLayouts, resolveChartHeight } from '@/components/echarts/layout';
import store from '@/store';
// 注册实际 echarts 代码块渲染器，验证其 resolve 对上游数据的容错
import '@/plugins/md-components';

/** 构造 htmlparser2 风格的 code block 节点 */
const codeNode = (lang, code, { complete = '1' } = {}) => ({
  type: 'tag',
  tagName: 'div',
  attribs: { 'data-lang': lang, 'data-complete': complete },
  children: [
    {
      type: 'tag',
      tagName: 'code',
      attribs: {},
      children: [{ type: 'text', data: code }],
    },
  ],
});

describe('resolveRenderer - 边界', () => {
  it('非 tag 节点或空节点返回 null', () => {
    expect(resolveRenderer(null)).toBeNull();
    expect(resolveRenderer({ type: 'text', data: 'x' })).toBeNull();
  });

  it('未注册的标签返回 null', () => {
    expect(resolveRenderer({ type: 'tag', tagName: 'div', attribs: {} })).toBeNull();
  });
});

describe('registerCodeBlockComp', () => {
  it('已完成的代码块解析为组件与 props', () => {
    const component = { name: 'FakeChart' };
    registerCodeBlockComp('test-echarts', {
      component,
      resolve: ({ lang, code }) => ({ option: JSON.parse(code), lang }),
    });

    const result = resolveRenderer(codeNode('test-echarts', '{"a":1}'));
    expect(result).toEqual({ component, props: { option: { a: 1 }, lang: 'test-echarts' } });
  });

  it('data-complete 非 1 时 filter 拦截', () => {
    registerCodeBlockComp('test-partial', {
      component: { name: 'X' },
      resolve: () => ({ ok: true }),
    });

    expect(resolveRenderer(codeNode('test-partial', 'code', { complete: '0' }))).toBeNull();
    // 注意：解构默认值对 undefined 生效，故用 null 表示“无 data-complete 属性”
    expect(resolveRenderer(codeNode('test-partial', 'code', { complete: null }))).toBeNull();
  });

  it('resolve 返回 null 时回退原生渲染', () => {
    registerCodeBlockComp('test-invalid', {
      component: { name: 'X' },
      resolve: () => null,
    });
    expect(resolveRenderer(codeNode('test-invalid', 'not json'))).toBeNull();
  });

  it('resolve 抛错时被捕获并回退原生渲染', () => {
    registerCodeBlockComp('test-throw', {
      component: { name: 'X' },
      resolve: () => {
        throw new Error('boom');
      },
    });
    expect(() => resolveRenderer(codeNode('test-throw', 'code'))).not.toThrow();
    expect(resolveRenderer(codeNode('test-throw', 'code'))).toBeNull();
  });

  it('重复注册同一 lang 覆盖旧配置', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    registerCodeBlockComp('test-override', { component: { name: 'First' }, resolve: () => ({ v: 1 }) });
    registerCodeBlockComp('test-override', { component: { name: 'Second' }, resolve: () => ({ v: 2 }) });

    const result = resolveRenderer(codeNode('test-override', 'code'));
    expect(result.component.name).toBe('Second');
    expect(result.props).toEqual({ v: 2 });
    warn.mockRestore();
  });

  it('重复注册同一 lang 时输出 warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    registerCodeBlockComp('test-warn-code', { component: { name: 'First' } });
    expect(warn).not.toHaveBeenCalled();

    registerCodeBlockComp('test-warn-code', { component: { name: 'Second' } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('test-warn-code');
    warn.mockRestore();
  });
});

describe('registerTagComp', () => {
  it('自定义标签解析为组件，resolve 收到 node 与 attribs', () => {
    const component = { name: 'MyWidget' };
    registerTagComp('my-widget', {
      component,
      resolve: ({ attribs }) => ({ label: attribs['data-label'] }),
    });

    const node = { type: 'tag', tagName: 'my-widget', attribs: { 'data-label': 'hi' } };
    expect(resolveRenderer(node)).toEqual({ component, props: { label: 'hi' } });
  });

  it('未提供 resolve 时默认透传 attribs', () => {
    const component = { name: 'Bare' };
    registerTagComp('bare-tag', { component });
    const node = { type: 'tag', tagName: 'bare-tag', attribs: { id: 'x' } };
    expect(resolveRenderer(node)).toEqual({ component, props: { id: 'x' } });
  });

  it('filter 返回 false 时不渲染', () => {
    registerTagComp('filtered-tag', {
      component: { name: 'X' },
      filter: ({ attribs }) => attribs.show === 'yes',
    });
    expect(resolveRenderer({ type: 'tag', tagName: 'filtered-tag', attribs: {} })).toBeNull();
    expect(resolveRenderer({ type: 'tag', tagName: 'filtered-tag', attribs: { show: 'yes' } })?.component).toBeTruthy();
  });

  it('filter 抛错时被捕获', () => {
    registerTagComp('filter-throw-tag', {
      component: { name: 'X' },
      filter: () => {
        throw new Error('boom');
      },
    });
    expect(resolveRenderer({ type: 'tag', tagName: 'filter-throw-tag', attribs: {} })).toBeNull();
  });

  it('data-comp 语义标记优先于 tagName 匹配', () => {
    registerTagComp('comp-priority', { component: { name: 'ByComp' }, resolve: () => ({ v: 'comp' }) });
    registerTagComp('tag-priority', { component: { name: 'ByTag' }, resolve: () => ({ v: 'tag' }) });

    const node = { type: 'tag', tagName: 'tag-priority', attribs: { 'data-comp': 'comp-priority' } };
    expect(resolveRenderer(node).component.name).toBe('ByComp');
  });

  it('data-comp 未注册时回落 tagName 匹配', () => {
    registerTagComp('comp-fallback', { component: { name: 'ByTag' } });

    const node = { type: 'tag', tagName: 'comp-fallback', attribs: { 'data-comp': 'not-registered' } };
    expect(resolveRenderer(node).component.name).toBe('ByTag');
  });

  it('重复注册同一 tag 时输出 warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    registerTagComp('test-warn-tag', { component: { name: 'First' } });
    expect(warn).not.toHaveBeenCalled();

    registerTagComp('test-warn-tag', { component: { name: 'Second' } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('test-warn-tag');
    warn.mockRestore();
  });

  it('代码块注册优先于同名标签注册', () => {
    registerTagComp('dual', { component: { name: 'TagComp' }, resolve: () => ({ from: 'tag' }) });
    registerCodeBlockComp('dual', { component: { name: 'CodeComp' }, resolve: () => ({ from: 'code' }) });

    const viaCode = resolveRenderer(codeNode('dual', 'code'));
    expect(viaCode.component.name).toBe('CodeComp');
    expect(viaCode.props).toEqual({ from: 'code' });

    // 同样是 dual 标签，但无 data-lang → 走标签注册
    const viaTag = resolveRenderer({ type: 'tag', tagName: 'dual', attribs: {} });
    expect(viaTag.component.name).toBe('TagComp');
  });
});

describe('md-components - echarts resolve', () => {
  it('上游少转义一层时字符串字面量内的换行被还原', () => {
    // JSON 里只有 \n，解析后 formatter 源码的字符串字面量内是真实换行
    const code = JSON.stringify({
      series: [{ label: { formatter: "function (p) { return p.name + '\n' + p.value.toFixed(2); }" } }],
    });

    const result = resolveRenderer(codeNode('echarts', code));
    expect(result).not.toBeNull();
    const formatter = result.props.option.series[0].label.formatter;
    expect(typeof formatter).toBe('function');
    expect(formatter({ name: '规模', value: 1.5 })).toBe('规模\n1.50');
  });

  it('多行函数体中的换行保持原样', () => {
    const code = JSON.stringify({
      series: [{ label: { formatter: 'function (p) {\n  return p.value * 2;\n}' } }],
    });

    const result = resolveRenderer(codeNode('echarts', code));
    expect(result.props.option.series[0].label.formatter({ value: 21 })).toBe(42);
  });

  it('resolve 透传解析后的 option 并随全局深浅色模式下发 theme', () => {
    const code = JSON.stringify({ matrix: { left: 240, top: 50, width: 720, height: 720 } });
    const prevDark = store.state.app.dark;
    try {
      store.state.app.dark = false;
      const lightProps = resolveRenderer(codeNode('echarts', code)).props;
      expect(lightProps).toEqual({ option: JSON.parse(code), theme: undefined });
      expect(lightProps.height).toBeUndefined();

      store.state.app.dark = true;
      expect(resolveRenderer(codeNode('echarts', code)).props.theme).toBe('dark');
    } finally {
      store.state.app.dark = prevDark;
    }
  });
});

describe('echarts/layout - 宽度自适应布局与高度推导', () => {
  it('fitPixelLayouts 按传入容器宽度等比缩小 matrix 且不修改入参', () => {
    const option = { matrix: { left: 240, top: 50, width: 720, height: 720 } };
    const fitted = fitPixelLayouts(option, 360);
    expect(fitted.matrix.left).toBeCloseTo(90, 1);
    expect(fitted.matrix.width).toBeCloseTo(270, 1);
    expect(fitted.matrix.left + fitted.matrix.width).toBeCloseTo(360, 1);
    expect(resolveChartHeight(fitted)).toBe('380px');
    expect(option.matrix).toEqual({ left: 240, top: 50, width: 720, height: 720 });
  });

  it('容器更宽时宽屏不缩、窄屏缩小；calendar 统一缩放 cellSize', () => {
    const cal = [
      { left: 20, top: 20, cellSize: 40 },
      { left: 460, top: 350, cellSize: 40 },
    ];
    const wide = fitPixelLayouts({ calendar: cal }, 1200);
    expect(wide.calendar[0].cellSize).toBe(40);

    const narrow = fitPixelLayouts({ calendar: cal }, 480);
    expect(narrow.calendar[0].cellSize).toBe(narrow.calendar[1].cellSize);
    expect(narrow.calendar[1].left + narrow.calendar[1].cellSize * 7).toBeLessThanOrEqual(480);
    expect(parseInt(resolveChartHeight(narrow, { maxHeight: 2000 }), 10)).toBeLessThan(545);
    expect(parseInt(resolveChartHeight(narrow), 10)).toBeLessThanOrEqual(540);
  });

  it('grid 固定像素边距计入高度，普通图表默认 380px', () => {
    expect(resolveChartHeight({ series: [{ type: 'line' }] })).toBe('380px');
    expect(resolveChartHeight({ grid: { top: 120, bottom: 80 } })).toBe('480px');
  });

  it('默认上限 540px、下限受 minHeight 控制，支持参数覆盖', () => {
    expect(resolveChartHeight({ matrix: { top: 50, width: 400, height: 2000 } })).toBe('540px');
    expect(resolveChartHeight({ grid: { top: 10, bottom: 10 } })).toBe('380px');
    expect(resolveChartHeight({ matrix: { top: 50, width: 400, height: 2000 } }, { maxHeight: 800 })).toBe('800px');
    expect(resolveChartHeight({}, { minHeight: 420 })).toBe('420px');
    expect(resolveChartHeight(null, { minHeight: 420 })).toBe('420px');
  });
});
