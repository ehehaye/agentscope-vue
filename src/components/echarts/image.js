/**
 * echarts 图表快照公共参数：导出 / 打印共用，避免两处配置漂移。
 * 排除 toolbox 自身，避免导出图里带上工具栏。
 */
export const toChartDataUrl = (chart, { pixelRatio = 2, backgroundColor = '#fff' } = {}) =>
  chart?.getDataURL({
    type: 'png',
    pixelRatio,
    backgroundColor,
    excludeComponents: ['toolbox'],
  });

/**
 * 用离屏容器把 echarts option 渲染成 PNG dataURL。
 *
 * - 关闭动画，保证返回时已是最终帧；
 * - 强制白色背景，避免深色主题的图表落在白纸/Word 上不可读；
 * - 图表不可见、option 非法等场景返回 null，由调用方降级。
 *
 * echarts 按需动态加载，避免进入首屏包。
 */
export async function renderEchartsDataUrl(
  option,
  { width = 800, height = 400, backgroundColor = '#fff', pixelRatio = 3 } = {},
) {
  if (!option || typeof option !== 'object') return null;
  const echarts = await import('echarts');
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  let chart = null;
  try {
    chart = echarts.init(el, null, { renderer: 'canvas', width, height });
    chart.setOption({ ...option, animation: false, backgroundColor });
    return toChartDataUrl(chart, { pixelRatio, backgroundColor });
  } catch (err) {
    console.warn('[renderEchartsDataUrl] 渲染失败', err);
    return null;
  } finally {
    if (chart) chart.dispose();
    el.remove();
  }
}
