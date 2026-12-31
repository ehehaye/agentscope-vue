const MAX_NATURAL_WIDTH = 520;
const TALL_CHART_TYPES = new Set(['graph', 'tree', 'treemap', 'sunburst', 'sankey', 'chord']);

const toArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function cellSizeOf(cal) {
  const cs = cal.cellSize;
  if (Array.isArray(cs)) return num(cs[1]) ?? num(cs[0]);
  return num(cs);
}

function scaleNumericFields(obj, keys, scale) {
  for (const key of keys) {
    if (Array.isArray(obj[key])) {
      obj[key] = obj[key].map((v) => (num(v) !== null ? Math.round(v * scale * 10) / 10 : v));
    } else if (num(obj[key]) !== null) {
      obj[key] = Math.round(obj[key] * scale * 10) / 10;
    }
  }
}

/**
 * 固定像素坐标系按实际容器宽度等比缩小，避免横向裁切；不修改入参，返回的副本供高度推导使用
 */
export function fitPixelLayouts(option, containerWidth = MAX_NATURAL_WIDTH) {
  if (!option || typeof option !== 'object') return option;
  const maxW = num(containerWidth) > 0 ? containerWidth : MAX_NATURAL_WIDTH;
  let next = option;

  if (option.matrix !== undefined) {
    const rawList = toArray(option.matrix);
    let changed = false;
    const list = rawList.map((raw) => {
      const width = num(raw.width);
      if (width === null) return raw;
      const left = num(raw.left);
      const naturalW = left !== null ? left + width : width + 160;
      if (naturalW <= maxW) return raw;
      changed = true;
      const m = { ...raw };
      scaleNumericFields(m, ['left', 'top', 'width', 'height'], maxW / naturalW);
      return m;
    });
    if (changed) {
      next = { ...next, matrix: Array.isArray(option.matrix) ? list : list[0] };
    }
  }

  if (option.calendar !== undefined) {
    const rawCals = toArray(option.calendar);
    let maxRight = 0;
    for (const c of rawCals) {
      const left = num(c.left);
      const cs = cellSizeOf(c);
      const width = num(c.width) ?? (cs !== null ? cs * 7 + 50 : null);
      if (left !== null && width !== null) maxRight = Math.max(maxRight, left + width);
    }
    if (maxRight > maxW) {
      const scale = maxW / maxRight;
      const cals = rawCals.map((raw) => {
        const c = { ...raw, cellSize: Array.isArray(raw.cellSize) ? raw.cellSize.slice() : raw.cellSize };
        scaleNumericFields(c, ['left', 'top', 'width', 'height', 'cellSize'], scale);
        return c;
      });
      next = { ...next, calendar: Array.isArray(option.calendar) ? cals : cals[0] };
    }
  }
  return next;
}

/**
 * 按 option 中的像素布局、多行网格与图形类型推导图表高度（px 字符串）
 */
export function resolveChartHeight(option, { minHeight = 360, maxHeight = 540 } = {}) {
  const fallback = `${Math.round(minHeight)}px`;
  if (!option || typeof option !== 'object') return fallback;
  let h = Math.max(380, minHeight);

  for (const m of toArray(option.matrix)) {
    const height = num(m.height);
    if (height !== null) h = Math.max(h, (num(m.top) ?? 50) + height + 60);
  }

  for (const c of toArray(option.calendar)) {
    const cs = cellSizeOf(c);
    const blockH = cs !== null ? cs * 7 + 90 : 260;
    h = Math.max(h, (num(c.top) ?? 40) + blockH + (num(c.bottom) ?? 40));
  }

  const grids = toArray(option.grid);
  for (const g of grids) {
    const top = num(g.top) || 0;
    const bottom = num(g.bottom) || 0;
    const height = num(g.height);
    if (top || bottom || height !== null) {
      h = Math.max(h, top + (height !== null ? height : 280) + bottom);
    }
  }

  // 百分比多行网格（如散点矩阵）：按行数保证每格最小像素高
  const pctGrids = grids.filter((g) => typeof g.top === 'string' && g.top.includes('%'));
  const rowCount = new Set(pctGrids.map((g) => Math.round(parseFloat(g.top) * 10))).size;
  if (pctGrids.length > 1 && rowCount >= 2) {
    h = Math.max(h, option.parallel ? rowCount * 110 + 280 : 120 + rowCount * 130);
  }

  const series = toArray(option.series);
  if (
    series.some((s) => s && s.type === 'heatmap') &&
    !Array.isArray(option.yAxis) &&
    Array.isArray(option.yAxis?.data)
  ) {
    h = Math.max(h, option.yAxis.data.length * 28 + 120);
  }
  if (series.some((s) => s && TALL_CHART_TYPES.has(s.type))) h = Math.max(h, 440);

  return `${Math.min(maxHeight, Math.max(minHeight, Math.round(h)))}px`;
}
