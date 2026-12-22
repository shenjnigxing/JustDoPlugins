/**
 * Chart specification contract shared by the MCP server and the browser app.
 *
 * The specification stays declarative on purpose: a caller describes categories
 * and series, and this plugin owns every rendering detail. That keeps charts
 * deterministic, fully offline and free of executable payloads.
 */

export const ECHARTS_SERVER = 'echarts';
export const ECHARTS_UI_RESOURCE = 'ui://echarts/chart';
export const ECHARTS_CHART_TOOL = 'create_chart';
export const ECHARTS_UPDATE_TOOL = 'update_chart';

export const CHART_TYPES = ['bar', 'line', 'area', 'pie', 'scatter'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const MAX_CATEGORIES = 120;
export const MAX_SERIES = 8;
export const MAX_POINTS = 600;
export const MAX_TITLE_LENGTH = 160;
export const MAX_LABEL_LENGTH = 80;
export const MAX_NOTE_LENGTH = 2000;
export const MAX_UNIT_LENGTH = 24;

export interface ChartSeries {
  name: string;
  data: number[] | [number, number][];
}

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

export interface ChartOptionSettings {
  theme?: 'light' | 'dark';
  showLegend?: boolean;
}

const PALETTE = [
  '#4C7CF3',
  '#2FA36B',
  '#E08A3C',
  '#B45BC4',
  '#D9534F',
  '#3FA9C9',
  '#8A8F98',
  '#C2A33C',
];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readText(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > maxLength)
    throw new Error(`${field} must be at most ${maxLength} characters.`);
  return text;
}

function readBoolean(value: unknown, field: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw new Error(`${field} must be a boolean.`);
  return value;
}

function readCategories(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error('categories must be a non-empty array of labels.');
  if (value.length > MAX_CATEGORIES)
    throw new Error(`categories must contain at most ${MAX_CATEGORIES} labels.`);
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !entry.trim())
      throw new Error(`categories[${index}] must be a non-empty string.`);
    if (entry.length > MAX_LABEL_LENGTH)
      throw new Error(`categories[${index}] must be at most ${MAX_LABEL_LENGTH} characters.`);
    return entry.trim();
  });
}

function readSeries(value: unknown, categoryCount: number): ChartSeries[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error('series must be a non-empty array.');
  if (value.length > MAX_SERIES)
    throw new Error(`series must contain at most ${MAX_SERIES} entries.`);
  let points = 0;
  return value.map((entry, index) => {
    if (!isPlainObject(entry)) throw new Error(`series[${index}] must be an object.`);
    const name = readText(entry.name, `series[${index}].name`, MAX_LABEL_LENGTH);
    if (!name) throw new Error(`series[${index}].name is required.`);
    const data = entry.data;
    if (!Array.isArray(data))
      throw new Error(`series[${index}].data must be an array of numbers.`);
    if (data.length !== categoryCount)
      throw new Error(
        `series[${index}].data must contain exactly ${categoryCount} values, one per category.`,
      );
    points += data.length;
    if (points > MAX_POINTS)
      throw new Error(`chart data must not exceed ${MAX_POINTS} values.`);
    const values = data.map((item, valueIndex) => {
      if (typeof item !== 'number' || !Number.isFinite(item))
        throw new Error(`series[${index}].data[${valueIndex}] must be a finite number.`);
      return item;
    });
    return { name, data: values };
  });
}

function readScatterSeries(value: unknown): ChartSeries[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error('series must be a non-empty array.');
  if (value.length > MAX_SERIES)
    throw new Error(`series must contain at most ${MAX_SERIES} entries.`);
  let points = 0;
  return value.map((entry, index) => {
    if (!isPlainObject(entry)) throw new Error(`series[${index}] must be an object.`);
    const name = readText(entry.name, `series[${index}].name`, MAX_LABEL_LENGTH);
    if (!name) throw new Error(`series[${index}].name is required.`);
    if (!Array.isArray(entry.data))
      throw new Error(`series[${index}].data must be an array of [x, y] pairs.`);
    points += entry.data.length;
    if (points > MAX_POINTS)
      throw new Error(`chart data must not exceed ${MAX_POINTS} points.`);
    const data = entry.data.map((point, pointIndex): [number, number] => {
      if (!Array.isArray(point) || point.length !== 2 ||
          point.some(value => typeof value !== 'number' || !Number.isFinite(value)))
        throw new Error(`series[${index}].data[${pointIndex}] must be a pair of finite numbers [x, y].`);
      return [point[0] as number, point[1] as number];
    });
    return { name, data };
  });
}

/** Validate a caller supplied chart request and return the canonical specification. */
export function normalizeChartInput(args: unknown): ChartSpec {
  if (!isPlainObject(args)) throw new Error('Chart input must be an object.');
  const chartType = args.chartType === undefined ? 'bar' : args.chartType;
  if (typeof chartType !== 'string' || !CHART_TYPES.includes(chartType as ChartType))
    throw new Error(`chartType must be one of: ${CHART_TYPES.join(', ')}.`);
  const isScatter = chartType === 'scatter';
  const categories = isScatter && args.categories === undefined
    ? []
    : isScatter && Array.isArray(args.categories) && args.categories.length === 0
      ? []
      : readCategories(args.categories);
  if (isScatter && categories.length)
    throw new Error('Scatter charts use [x, y] data pairs and do not accept categories.');
  const series = isScatter
    ? readScatterSeries(args.series)
    : readSeries(args.series, categories.length);
  if (chartType === 'pie' && series.length > 1)
    throw new Error('A pie chart renders exactly one series; send one series or use a bar chart.');
  const horizontal = readBoolean(args.horizontal, 'horizontal');
  const stacked = readBoolean(args.stacked, 'stacked');
  const smooth = readBoolean(args.smooth, 'smooth');
  if (horizontal && chartType !== 'bar')
    throw new Error('horizontal is supported only by bar charts.');
  if (stacked && !['bar', 'line', 'area'].includes(chartType))
    throw new Error('stacked is supported only by bar, line and area charts.');
  if (smooth && !['line', 'area'].includes(chartType))
    throw new Error('smooth is supported only by line and area charts.');
  return {
    title: readText(args.title, 'title', MAX_TITLE_LENGTH) ?? 'Chart',
    chartType: chartType as ChartType,
    categories,
    series,
    unit: readText(args.unit, 'unit', MAX_UNIT_LENGTH),
    note: readText(args.note, 'note', MAX_NOTE_LENGTH),
    horizontal,
    stacked,
    smooth,
  };
}

/**
 * Convert a chart to another supported type without leaving the series in an
 * incompatible shape. Categorical charts use aligned category/value arrays;
 * scatter charts use explicit [x, y] pairs.
 */
export function convertChartType(spec: ChartSpec, chartType: ChartType): ChartSpec {
  if (spec.chartType === chartType) return spec;
  if (chartType === 'pie' && spec.series.length !== 1)
    throw new Error('A pie chart requires exactly one series. Select one series before switching.');

  let categories = spec.categories;
  let series: ChartSeries[];
  if (chartType === 'scatter') {
    series = spec.series.map(entry => ({
      name: entry.name,
      data: (entry.data as number[]).map((value, index) => [index, value] as [number, number]),
    }));
    categories = [];
  } else if (spec.chartType === 'scatter') {
    const first = spec.series[0]?.data as [number, number][] | undefined;
    if (!first?.length) throw new Error('Scatter chart has no points to convert.');
    const xValues = first.map(point => point[0]);
    for (const entry of spec.series) {
      const points = entry.data as [number, number][];
      if (points.length !== xValues.length || points.some((point, index) => point[0] !== xValues[index]))
        throw new Error('Scatter series must share the same X coordinates before converting to a categorical chart.');
    }
    categories = xValues.map(String);
    series = spec.series.map(entry => ({
      name: entry.name,
      data: (entry.data as [number, number][]).map(point => point[1]),
    }));
  } else {
    series = spec.series.map(entry => ({ name: entry.name, data: [...entry.data] as number[] }));
  }

  return {
    ...spec,
    chartType,
    categories,
    series,
    horizontal: chartType === 'bar' ? spec.horizontal : false,
    stacked: ['bar', 'line', 'area'].includes(chartType) ? spec.stacked : false,
    smooth: ['line', 'area'].includes(chartType) ? spec.smooth : false,
  };
}

/** Build the ECharts option for a canonical specification. */
export function buildChartOption(
  spec: ChartSpec,
  options: ChartOptionSettings = {},
): Record<string, unknown> {
  const theme = options.theme === 'dark' ? 'dark' : 'light';
  const showLegend = options.showLegend !== false && spec.series.length > 1;
  const text = theme === 'dark' ? '#E7E9EC' : '#23262B';
  const axisLine = theme === 'dark' ? '#3C424A' : '#D8DCE1';
  const splitLine = theme === 'dark' ? '#2A2F36' : '#EDEFF2';
  const background = theme === 'dark' ? '#1F2329' : '#FFFFFF';
  const fontFamily =
    'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif';

  const option: Record<string, unknown> = {
    backgroundColor: background,
    color: PALETTE,
    animationDuration: 320,
    textStyle: { color: text, fontFamily },
  };
  if (spec.title)
    option.title = {
      text: spec.title,
      left: 'center',
      top: 4,
      textStyle: { fontSize: 15, fontWeight: 600, color: text },
    };

  if (spec.chartType === 'pie') {
    option.tooltip = { trigger: 'item', confine: true };
    option.legend = { show: showLegend, bottom: 8, type: 'scroll', textStyle: { color: text } };
    option.series = [
      {
        type: 'pie',
        radius: ['42%', '68%'],
        center: ['50%', '52%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: background, borderWidth: 2 },
        label: { color: text, formatter: '{b}\n{c}' },
        data: spec.categories.map((name, index) => ({
          name,
          value: spec.series[0].data[index],
        })),
      },
    ];
    return option;
  }

  const categoryAxis = {
    type: 'category',
    data: spec.categories,
    axisLine: { lineStyle: { color: axisLine } },
    axisTick: { show: false },
    axisLabel: { color: text, hideOverlap: true },
  };
  const valueAxis = {
    type: 'value',
    name: spec.unit,
    nameTextStyle: { color: text },
    axisLine: { show: false },
    axisLabel: { color: text },
    splitLine: { lineStyle: { color: splitLine } },
  };
  const isScatter = spec.chartType === 'scatter';
  const seriesType = spec.chartType === 'area' ? 'line' : spec.chartType;
  option.tooltip = {
    trigger: isScatter ? 'item' : 'axis',
    axisPointer: { type: seriesType === 'bar' ? 'shadow' : 'line' },
    confine: true,
  };
  option.legend = {
    show: showLegend,
    top: spec.title ? 30 : 8,
    type: 'scroll',
    textStyle: { color: text },
  };
  option.grid = {
    left: 12,
    right: 20,
    top: spec.title ? 62 : 40,
    bottom: spec.categories.length > 12 ? 64 : 36,
    containLabel: true,
  };
  option.xAxis = isScatter ? { ...valueAxis, name: 'X' } : spec.horizontal ? valueAxis : categoryAxis;
  option.yAxis = isScatter ? valueAxis : spec.horizontal ? categoryAxis : valueAxis;
  option.series = spec.series.map(entry => {
    const series: Record<string, unknown> = {
      name: entry.name,
      type: seriesType,
      data: entry.data,
    };
    if (spec.stacked && !isScatter) series.stack = 'total';
    if (seriesType === 'bar') {
      series.barMaxWidth = 36;
      series.itemStyle = { borderRadius: [4, 4, 0, 0] };
    }
    if (seriesType === 'line') {
      series.smooth = spec.smooth === true;
      series.symbol = 'circle';
      series.symbolSize = 6;
      series.lineStyle = { width: 2 };
      if (spec.chartType === 'area') series.areaStyle = { opacity: 0.18 };
    }
    if (isScatter) series.symbolSize = 10;
    return series;
  });
  if (spec.categories.length > 12) {
    option.dataZoom = spec.horizontal
      ? [{ type: 'inside', yAxisIndex: 0 }]
      : [
          {
            type: 'slider',
            xAxisIndex: 0,
            height: 18,
            bottom: 8,
            start: 0,
            end: Math.max(8, Math.round((12 / spec.categories.length) * 100)),
          },
        ];
  }
  return option;
}

/** Short, locale aware description used for the model context. */
export function describeChart(spec: ChartSpec, locale = 'en'): string {
  const names: Record<string, Record<string, string>> = {
    en: { bar: 'bar', line: 'line', area: 'area', pie: 'pie', scatter: 'scatter' },
    zh: { bar: '柱状图', line: '折线图', area: '面积图', pie: '饼图', scatter: '散点图' },
  };
  const kind = (names[locale] ?? names.en)[spec.chartType] ?? spec.chartType;
  const series = spec.series.map(entry => entry.name).join(', ');
  const count = spec.chartType === 'scatter'
    ? spec.series.reduce((total, entry) => total + entry.data.length, 0)
    : spec.categories.length;
  const unit = spec.chartType === 'scatter' ? 'points' : 'categories';
  return locale === 'zh'
    ? `图表「${spec.title}」：${kind}，${count} ${spec.chartType === 'scatter' ? '个散点' : '个分类'}，${spec.series.length} 个系列（${series}）。`
    : `Chart "${spec.title}": ${kind}, ${count} ${unit}, ${spec.series.length} series (${series}).`;
}
