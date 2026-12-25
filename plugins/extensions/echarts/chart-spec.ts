export const CHART_TYPES = ['bar', 'line', 'area', 'pie', 'scatter'] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export interface ChartSeries { name: string; data: number[] | [number, number][] }
export interface ChartSpec {
  title: string;
  chartType: ChartType;
  categories: string[];
  series: ChartSeries[];
  unit?: string;
  note?: string;
  horizontal: boolean;
  stacked: boolean;
  smooth: boolean;
}
export const LIMITS = { categories: 120, series: 8, points: 600, title: 160, label: 80, note: 2000, unit: 24 } as const;
const palette = ['#4c7cf3', '#2fa36b', '#e08a3c', '#b45bc4', '#d9534f', '#3fa9c9', '#8a8f98', '#c2a33c'];
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
function text(value: unknown, field: string, max: number, fallback?: string) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max)
    throw new Error(`${field} must be a non-empty string of at most ${max} characters.`);
  return value.trim();
}
function bool(value: unknown, field: string) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new Error(`${field} must be boolean.`);
  return value;
}
export function normalizeChartInput(value: unknown): ChartSpec {
  if (!object(value)) throw new Error('Chart input must be an object.');
  const allowed = new Set(['title', 'chartType', 'categories', 'series', 'unit', 'note', 'horizontal', 'stacked', 'smooth']);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error('Chart input contains unsupported fields.');
  const chartType = value.chartType === undefined ? 'bar' : value.chartType;
  if (typeof chartType !== 'string' || !CHART_TYPES.includes(chartType as ChartType))
    throw new Error(`chartType must be one of ${CHART_TYPES.join(', ')}.`);
  const scatter = chartType === 'scatter';
  const categories = scatter && value.categories === undefined ? [] : value.categories;
  if (!Array.isArray(categories) || (!scatter && categories.length === 0) || categories.length > LIMITS.categories)
    throw new Error(`categories must contain 1-${LIMITS.categories} labels (scatter uses no categories).`);
  const labels = categories.map((entry, i) => {
    if (typeof entry !== 'string' || !entry.trim() || entry.length > LIMITS.label)
      throw new Error(`categories[${i}] is invalid.`);
    return entry.trim();
  });
  if (scatter && labels.length) throw new Error('Scatter charts use numeric [x, y] pairs, not categories.');
  if (!Array.isArray(value.series) || value.series.length < 1 || value.series.length > LIMITS.series)
    throw new Error(`series must contain 1-${LIMITS.series} entries.`);
  let count = 0;
  const series = value.series.map((entry, i): ChartSeries => {
    if (!object(entry)) throw new Error(`series[${i}] must be an object.`);
    const name = text(entry.name, `series[${i}].name`, LIMITS.label)!;
    if (Object.keys(entry).some(key => !['name', 'data'].includes(key))) throw new Error(`series[${i}] contains unsupported fields.`);
    if (!Array.isArray(entry.data) || entry.data.length === 0) throw new Error(`series[${i}].data must be a non-empty array.`);
    count += entry.data.length;
    if (count > LIMITS.points) throw new Error(`Chart data exceeds ${LIMITS.points} points.`);
    if (scatter) {
      const data = entry.data.map((point, j): [number, number] => {
        if (!Array.isArray(point) || point.length !== 2 || point.some(n => typeof n !== 'number' || !Number.isFinite(n)))
          throw new Error(`series[${i}].data[${j}] must be a finite [x, y] pair.`);
        return [point[0] as number, point[1] as number];
      });
      return { name, data };
    }
    if (entry.data.length !== labels.length) throw new Error(`series[${i}] must have one value per category.`);
    const data = entry.data.map((n, j) => {
      if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`series[${i}].data[${j}] must be finite.`);
      return n;
    });
    return { name, data };
  });
  if (chartType === 'pie' && series.length !== 1) throw new Error('Pie charts require exactly one series.');
  if (chartType === 'pie' && (series[0].data as number[]).some(value => value < 0))
    throw new Error('Pie chart values must be non-negative.');
  const horizontal = bool(value.horizontal, 'horizontal');
  const stacked = bool(value.stacked, 'stacked');
  const smooth = bool(value.smooth, 'smooth');
  if (horizontal && chartType !== 'bar') throw new Error('horizontal is supported only for bar charts.');
  if (stacked && !['bar', 'line', 'area'].includes(chartType)) throw new Error('stacked is not supported for this chart type.');
  if (smooth && !['line', 'area'].includes(chartType)) throw new Error('smooth is supported only for line and area charts.');
  const unit = text(value.unit, 'unit', LIMITS.unit);
  const note = text(value.note, 'note', LIMITS.note);
  return {
    title: text(value.title, 'title', LIMITS.title, 'Chart')!,
    chartType: chartType as ChartType, categories: labels, series,
    ...(unit ? { unit } : {}), ...(note ? { note } : {}),
    horizontal, stacked, smooth,
  };
}
export function convertChartType(spec: ChartSpec, chartType: ChartType): ChartSpec {
  if (!CHART_TYPES.includes(chartType)) throw new Error('Unsupported chart type.');
  if (chartType === 'pie' && spec.series.length !== 1) throw new Error('Pie charts require exactly one series.');
  let categories = spec.categories;
  let series: ChartSeries[];
  if (chartType === 'scatter' && spec.chartType !== 'scatter') {
    series = spec.series.map(s => ({ name: s.name, data: (s.data as number[]).map((y, x) => [x, y] as [number, number]) }));
    categories = [];
  } else if (spec.chartType === 'scatter' && chartType !== 'scatter') {
    const first = spec.series[0]?.data as [number, number][];
    if (!first?.length) throw new Error('Scatter chart has no points.');
    const xs = first.map(p => p[0]);
    if (spec.series.some(s => {
      const points = s.data as [number, number][];
      return points.length !== xs.length || points.some((p, i) => p[0] !== xs[i]);
    })) throw new Error('Scatter series must share X coordinates before conversion.');
    categories = xs.map(String);
    series = spec.series.map(s => ({ name: s.name, data: (s.data as [number, number][]).map(p => p[1]) }));
  } else series = spec.series.map(s => ({ name: s.name, data: [...s.data] as number[] | [number, number][] }));
  return normalizeChartInput({ ...spec, chartType, categories, series,
    horizontal: chartType === 'bar' && spec.horizontal,
    stacked: ['bar', 'line', 'area'].includes(chartType) && spec.stacked,
    smooth: ['line', 'area'].includes(chartType) && spec.smooth,
  });
}
export function buildChartOption(spec: ChartSpec, theme: 'light' | 'dark' = 'light', showLegend = true): Record<string, unknown> {
  const dark = theme === 'dark';
  const foreground = dark ? '#e7e9ec' : '#23262b';
  const axis = dark ? '#3c424a' : '#d8dce1';
  const grid = dark ? '#2a2f36' : '#edeff2';
  const background = dark ? '#1f2329' : '#ffffff';
  const legendVisible = showLegend && (spec.chartType === 'pie' || spec.series.length > 1);
  const option: Record<string, unknown> = {
    backgroundColor: background, color: palette, animationDuration: 250,
    textStyle: { color: foreground, fontFamily: 'system-ui, sans-serif' },
    title: { text: spec.title, subtext: spec.note, left: 'center', top: 8, textStyle: { color: foreground, fontSize: 15 }, subtextStyle: { color: foreground } },
    tooltip: { trigger: spec.chartType === 'scatter' ? 'item' : 'axis', confine: true },
    legend: { show: legendVisible, top: 34, textStyle: { color: foreground } },
  };
  if (spec.chartType === 'pie') {
    option.series = [{ type: 'pie', radius: ['38%', '68%'], center: ['50%', '56%'],
      data: spec.categories.map((name, i) => ({ name, value: (spec.series[0].data as number[])[i] })),
      label: { color: foreground }, itemStyle: { borderColor: background, borderWidth: 2 } }];
    return option;
  }
  const isScatter = spec.chartType === 'scatter';
  const categoryAxis = { type: 'category', data: spec.categories, axisLabel: { color: foreground, hideOverlap: true }, axisLine: { lineStyle: { color: axis } }, axisTick: { show: false } };
  const valueAxis = { type: 'value', name: spec.unit, axisLabel: { color: foreground }, splitLine: { lineStyle: { color: grid } } };
  option.grid = { left: 16, right: 20, top: 64, bottom: 38, containLabel: true };
  option.xAxis = isScatter ? valueAxis : (spec.horizontal ? valueAxis : categoryAxis);
  option.yAxis = isScatter ? valueAxis : (spec.horizontal ? categoryAxis : valueAxis);
  option.series = spec.series.map((s, i) => ({
    name: s.name, type: isScatter ? 'scatter' : spec.chartType === 'area' ? 'line' : spec.chartType,
    data: s.data, smooth: spec.smooth, stack: spec.stacked ? 'total' : undefined,
    areaStyle: spec.chartType === 'area' ? { opacity: 0.22 } : undefined,
    itemStyle: { color: palette[i % palette.length] },
    emphasis: { focus: 'series' },
  }));
  if (spec.chartType === 'bar') option.dataZoom = [{ type: 'inside' }, { type: 'slider', height: 16, bottom: 4 }];
  return option;
}
export function describeChart(spec: ChartSpec) {
  return `${spec.title}: ${spec.chartType}; ${spec.series.length} series; ${spec.chartType === 'scatter' ? spec.series.reduce((n, s) => n + s.data.length, 0) : spec.categories.length} points.`;
}
