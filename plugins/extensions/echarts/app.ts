import { App } from '@modelcontextprotocol/ext-apps';
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

import './app.css';
import {
  ECHARTS_UPDATE_TOOL,
  buildChartOption,
  describeChart,
  type ChartSpec,
  type ChartType,
} from './chart-spec';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  DataZoomComponent,
  CanvasRenderer,
  SVGRenderer,
]);

const STRINGS = {
  zh: {
    types: { bar: '柱状图', line: '折线图', area: '面积图', pie: '饼图', scatter: '散点图' },
    theme: '深色',
    themeLight: '浅色',
    legend: '图例',
    table: '数据',
    category: '分类',
    png: 'PNG',
    svg: 'SVG',
    apply: '保存修改',
    empty: '等待图表数据',
    saved: '已保存修改',
    exported: '已导出 {name}',
    failed: '操作失败',
    unsaved: '有未保存的修改',
  },
  en: {
    types: { bar: 'Bar', line: 'Line', area: 'Area', pie: 'Pie', scatter: 'Scatter' },
    theme: 'Dark',
    themeLight: 'Light',
    legend: 'Legend',
    table: 'Data',
    category: 'Category',
    png: 'PNG',
    svg: 'SVG',
    apply: 'Save',
    empty: 'Waiting for chart data',
    saved: 'Chart updated',
    exported: 'Exported {name}',
    failed: 'Action failed',
    unsaved: 'Unsaved changes',
  },
} as const;

type Locale = keyof typeof STRINGS;

const locale = (): Locale =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')
    ? 'zh'
    : 'en';

const app = new App(
  { name: 'echarts', version: '0.1.0' },
  { experimental: { 'ui/shared-header': { version: 1 } } },
);

const root = document.createElement('div');
root.id = 'echarts-app';
document.body.append(root);

let strings = STRINGS[locale()];
let chart: ReturnType<typeof echarts.init> | undefined;
let spec: ChartSpec | undefined;
let chartId = '';
let theme: 'light' | 'dark' = 'light';
let showLegend = true;
let showTable = false;

/**
 * The optional shared header lets the host own the title row. When it is
 * present the app keeps its controls in the middle band and leaves the
 * reserved space untouched.
 */
const applySharedHeader = () => {
  const context = app.getHostContext() as
    | { 'ui/shared-header'?: { height?: number; left?: number; right?: number } | null }
    | undefined;
  const header = context?.['ui/shared-header'];
  const element = document.documentElement;
  if (header && typeof header.height === 'number') {
    element.style.setProperty('--host-header-height', `${header.height}px`);
    element.style.setProperty('--host-header-left', `${header.left ?? 0}px`);
    element.style.setProperty('--host-header-right', `${header.right ?? 0}px`);
    element.dataset['sharedHeader'] = 'true';
    return;
  }
  element.removeProperty('--host-header-height');
  element.removeProperty('--host-header-left');
  element.removeProperty('--host-header-right');
  delete element.dataset['sharedHeader'];
};

const status = (message: string) => {
  const element = root.querySelector<HTMLElement>('#status');
  if (element) element.textContent = message;
};

const markActiveType = () => {
  root.querySelectorAll<HTMLButtonElement>('button[data-type]').forEach(button => {
    button.classList.toggle('active', button.dataset.type === spec?.chartType);
  });
};

const renderTable = () => {
  const wrapper = root.querySelector<HTMLElement>('#table-wrap');
  const table = root.querySelector<HTMLTableElement>('#data-table');
  if (!wrapper || !table) return;
  wrapper.hidden = !showTable;
  table.replaceChildren();
  if (!showTable || !spec) return;
  const head = table.insertRow();
  if (spec.chartType === 'scatter') {
    for (const label of ['Series', 'X', 'Y']) {
      const cell = document.createElement('th');
      cell.textContent = label;
      head.append(cell);
    }
    for (const series of spec.series) {
      if (!Array.isArray(series.data[0])) continue;
      for (const point of series.data as [number, number][]) {
        const row = table.insertRow();
        for (const value of [series.name, point[0], point[1]]) {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          row.append(cell);
        }
      }
    }
    return;
  }
  const headCell = document.createElement('th');
  headCell.textContent = strings.category;
  head.append(headCell);
  for (const series of spec.series) {
    const cell = document.createElement('th');
    cell.textContent = series.name;
    head.append(cell);
  }
  spec.categories.forEach((category, index) => {
    const row = table.insertRow();
    const label = document.createElement('td');
    label.textContent = category;
    row.append(label);
    for (const series of spec.series) {
      const cell = document.createElement('td');
      cell.textContent = String(series.data[index] ?? '');
      row.append(cell);
    }
  });
};

const renderChart = () => {
  if (!spec) return;
  const container = root.querySelector<HTMLElement>('#chart');
  if (!container) return;
  if (!chart) {
    chart = echarts.init(container, undefined, { renderer: 'canvas' });
    const observer = new ResizeObserver(() => chart?.resize());
    observer.observe(container);
  }
  chart.setOption(buildChartOption(spec, { theme, showLegend }), true);
};

const publishContext = async () => {
  if (!spec) return;
  const capabilities = app.getHostCapabilities() as { updateModelContext?: unknown } | undefined;
  if (!capabilities?.updateModelContext) return;
  try {
    await app.updateModelContext({
      content: [{ type: 'text', text: describeChart(spec, locale()) }],
    });
  } catch {
    // The host may reject context updates; the chart stays usable.
  }
};

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Unreadable export'));
    reader.readAsDataURL(blob);
  });

const exportChart = async (kind: 'png' | 'svg') => {
  if (!chart || !spec) return;
  const name = `${spec.title.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) || 'chart'}.${kind}`;
  let blob: Blob;
  if (kind === 'png') {
    const source = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: theme === 'dark' ? '#1F2329' : '#FFFFFF',
    });
    blob = await (await fetch(source)).blob();
  } else {
    const container = root.querySelector<HTMLElement>('#chart');
    const svgChart = echarts.init(null, undefined, {
      renderer: 'svg',
      ssr: true,
      width: Math.max(1, Math.round(container?.clientWidth ?? 800)),
      height: Math.max(1, Math.round(container?.clientHeight ?? 480)),
    });
    try {
      svgChart.setOption(buildChartOption(spec, { theme, showLegend }), true);
      blob = new Blob([svgChart.renderToSVGString()], { type: 'image/svg+xml' });
    } finally {
      svgChart.dispose();
    }
  }
  const capabilities = app.getHostCapabilities() as { downloadFile?: unknown } | undefined;
  if (capabilities?.downloadFile && typeof app.downloadFile === 'function') {
    const result = await app.downloadFile({
      contents: [
        {
          type: 'resource',
          resource: {
            uri: `file:///${encodeURIComponent(name)}`,
            mimeType: kind === 'png' ? 'image/png' : 'image/svg+xml',
            blob: await toBase64(blob),
          },
        },
      ],
    });
    if (!result.isError) {
      status(strings.exported.replace('{name}', name));
      return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
  status(strings.exported.replace('{name}', name));
};

const applyChanges = async () => {
  if (!spec || !chartId) return;
  try {
    const result = await app.callServerTool({
      name: ECHARTS_UPDATE_TOOL,
      arguments: { chartId, chartType: spec.chartType, title: spec.title },
    });
    if (result.isError) {
      status(strings.failed);
      return;
    }
    status(strings.saved);
    await publishContext();
  } catch {
    status(strings.failed);
  }
};

const setTheme = (next: 'light' | 'dark') => {
  theme = next;
  document.body.dataset['theme'] = theme;
  const button = root.querySelector<HTMLButtonElement>('button[data-action="theme"]');
  if (button) button.textContent = theme === 'dark' ? strings.themeLight : strings.theme;
  renderChart();
};

const buildUi = () => {
  root.innerHTML = [
    '<div class="toolbar">',
    '<div class="types" id="types"></div>',
    '<div class="actions">',
    '<button type="button" data-action="theme"></button>',
    '<button type="button" data-action="legend"></button>',
    '<button type="button" data-action="table"></button>',
    '<button type="button" data-action="png"></button>',
    '<button type="button" data-action="svg"></button>',
    '<button type="button" data-action="apply" class="primary"></button>',
    '</div>',
    '<span class="status" id="status" role="status"></span>',
    '</div>',
    '<div class="chart" id="chart"></div>',
    '<div class="table-wrap" id="table-wrap" hidden><table id="data-table"></table></div>',
  ].join('');

  const types = root.querySelector<HTMLElement>('#types');
  for (const type of ['bar', 'line', 'area', 'pie', 'scatter'] as ChartType[]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.type = type;
    button.textContent = strings.types[type];
    types?.append(button);
  }
  const label = (action: string, text: string) => {
    const button = root.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
    if (button) button.textContent = text;
  };
  label('theme', strings.theme);
  label('legend', strings.legend);
  label('table', strings.table);
  label('png', strings.png);
  label('svg', strings.svg);
  label('apply', strings.apply);

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const typeButton = target?.closest<HTMLButtonElement>('button[data-type]');
    if (typeButton && spec) {
      spec = { ...spec, chartType: typeButton.dataset.type as ChartType };
      markActiveType();
      renderChart();
      void publishContext();
      status(strings.unsaved);
      return;
    }
    const actionButton = target?.closest<HTMLButtonElement>('button[data-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    if (action === 'theme') setTheme(theme === 'dark' ? 'light' : 'dark');
    else if (action === 'legend') {
      showLegend = !showLegend;
      renderChart();
    } else if (action === 'table') {
      showTable = !showTable;
      renderTable();
    } else if (action === 'png') void exportChart('png');
    else if (action === 'svg') void exportChart('svg');
    else if (action === 'apply') void applyChanges();
  });
};

buildUi();
status(strings.empty);
applySharedHeader();
app.onhostcontextchanged = applySharedHeader;

app.ontoolresult = async result => {
  const content = result?.structuredContent as
    | { chartId?: string; chart?: ChartSpec }
    | undefined;
  if (!content?.chart) return;
  chartId = content.chartId ?? '';
  spec = content.chart;
  markActiveType();
  renderChart();
  renderTable();
  status(strings.saved);
  await publishContext();
};
