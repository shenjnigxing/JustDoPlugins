import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, TitleComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

import { applySharedHeader, createApp } from '../../../shared/app-presentation';
import { buildChartOption, convertChartType, describeChart, type ChartSpec, type ChartType } from './chart-spec';
import './app.css';

declare const __APP_VERSION__: string;

echarts.use([BarChart, LineChart, PieChart, ScatterChart, DataZoomComponent, GridComponent, LegendComponent, TitleComponent, TooltipComponent, CanvasRenderer, SVGRenderer]);

const app = createApp({ name: 'ECharts', version: __APP_VERSION__ }, {}, { autoResize: false });
const STRINGS = {
  zh: {
    types: { bar: '柱状图', line: '折线图', area: '面积图', pie: '饼图', scatter: '散点图' },
    themeDark: '深色', themeLight: '浅色', legend: '图例', table: '数据', title: '图表标题',
    rename: '重命名', renameHeading: '重命名图表', renameLabel: '图表标题', save: '保存', saveCopy: '另存为', cancel: '取消', apply: '确定',
    category: '分类', series: '系列', x: 'X', y: 'Y', empty: '等待图表数据', loaded: '图表已加载',
    unsaved: '有未保存的修改', saved: '已保存修改', copySaved: '已另存为新图表',
    copyFailed: '另存副本失败', missingChartId: '未收到新图表编号', saveFailed: '保存失败',
    exportFailed: '导出失败', exportCanceled: '已取消导出', exported: '已导出 {format}',
    typeSwitchFailed: '无法切换到所选图表类型', connectionFailed: '应用连接失败', renderFailed: '图表导出渲染失败',
  },
  en: {
    types: { bar: 'Bar', line: 'Line', area: 'Area', pie: 'Pie', scatter: 'Scatter' },
    themeDark: 'Dark', themeLight: 'Light', legend: 'Legend', table: 'Data', title: 'Chart title',
    rename: 'Rename', renameHeading: 'Rename chart', renameLabel: 'Chart title', save: 'Save', saveCopy: 'Save copy', cancel: 'Cancel', apply: 'Apply',
    category: 'Category', series: 'Series', x: 'X', y: 'Y', empty: 'Waiting for chart data', loaded: 'Chart loaded',
    unsaved: 'Unsaved changes', saved: 'Changes saved', copySaved: 'Saved as a new chart',
    copyFailed: 'Could not save a copy', missingChartId: 'The server did not return a chart ID', saveFailed: 'Could not save changes',
    exportFailed: 'Export failed', exportCanceled: 'Export canceled', exported: 'Exported {format}',
    typeSwitchFailed: 'The selected chart type is not compatible with this data', connectionFailed: 'App connection failed', renderFailed: 'Could not render the chart export',
  },
} as const;
type Locale = keyof typeof STRINGS;
let locale: Locale = 'zh';
let themeOverride = false;
const t = (key: Exclude<keyof typeof STRINGS.zh, 'types'>) => STRINGS[locale][key];
const root = document.createElement('main');
root.id = 'echarts-app';
root.innerHTML = `
  <header data-app-toolbar class="toolbar">
    <input data-app-title aria-label="Chart title" maxlength="160">
    <nav class="types" aria-label="Chart type"></nav>
    <div class="actions">
      <button data-action="theme" type="button" aria-pressed="false">深色</button>
      <button data-action="legend" type="button" aria-pressed="true">图例</button>
      <button data-action="table" type="button" aria-pressed="false">数据</button>
      <button data-action="png" type="button">PNG</button>
      <button data-action="svg" type="button">SVG</button>
      <button data-action="rename" type="button" aria-label="Rename" title="Rename"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.8 2.2 3 3-8.6 8.6-3.5.5.5-3.5 8.6-8.6ZM9.4 3.6l3 3"/></svg></button>
      <button data-action="save" type="button" aria-label="Save" title="Save"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h8l2.5 2.5v8a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3A.5.5 0 0 1 3 2.5Z M5 2.5V6h6V2.5 M5 13.5V9h6v4.5"/></svg></button>
      <button data-action="saveCopy" type="button" aria-label="Save copy" title="Save copy"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.2"/><path d="M3 10.5V4a1 1 0 0 1 1-1h6.5"/></svg></button>
    </div>
    <output id="status" role="status">等待图表数据</output>
  </header>
  <dialog id="rename-dialog" aria-labelledby="rename-heading">
    <form method="dialog">
      <h2 id="rename-heading">Rename chart</h2>
      <label for="rename-input">Chart title</label>
      <input id="rename-input" maxlength="160" required>
      <div class="dialog-actions">
        <button type="submit" value="cancel" formnovalidate>Cancel</button>
        <button type="submit" value="save">Apply</button>
      </div>
    </form>
  </dialog>
  <section id="chart" data-app-content aria-label="Chart"></section>
  <section id="table-wrap" hidden><table id="data-table"></table></section>`;
document.body.replaceChildren(root);

let spec: ChartSpec | undefined;
let chartId = '';
let theme: 'light' | 'dark' = app.getHostContext()?.theme === 'dark' ? 'dark' : 'light';
let showLegend = true;
let showTable = false;
let chart: ReturnType<typeof echarts.init> | undefined;
let svgChart: ReturnType<typeof echarts.init> | undefined;
const status = (message: string) => { root.querySelector<HTMLOutputElement>('#status')!.textContent = message; };
const chartHost = root.querySelector<HTMLElement>('#chart')!;
const types = root.querySelector<HTMLElement>('.types')!;
const title = root.querySelector<HTMLInputElement>('[data-app-title]')!;
const renameDialog = root.querySelector<HTMLDialogElement>('#rename-dialog')!;
const renameInput = root.querySelector<HTMLInputElement>('#rename-input')!;
const table = root.querySelector<HTMLTableElement>('#data-table')!;
const tableWrap = root.querySelector<HTMLElement>('#table-wrap')!;
for (const type of Object.keys(STRINGS.zh.types) as ChartType[]) {
  const button = document.createElement('button'); button.type = 'button'; button.dataset.type = type; types.append(button);
}
function localize() {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-type]')) {
    const type = button.dataset.type as ChartType;
    button.textContent = STRINGS[locale].types[type];
  }
  const labels: Record<string, string> = {
    theme: theme === 'dark' ? t('themeLight') : t('themeDark'),
    legend: t('legend'), table: t('table'), png: 'PNG', svg: 'SVG',
  };
  for (const [action, label] of Object.entries(labels)) {
    const button = root.querySelector<HTMLButtonElement>('[data-action="' + action + '"]');
    if (button) button.textContent = label;
  }
  title.setAttribute('aria-label', t('title'));
  renameInput.setAttribute('aria-label', t('title'));
  root.querySelector<HTMLElement>('#rename-heading')!.textContent = t('renameHeading');
  renameDialog.querySelector<HTMLLabelElement>('label[for="rename-input"]')!.textContent = t('renameLabel');
  const dialogButtons = renameDialog.querySelectorAll<HTMLButtonElement>('button');
  dialogButtons[0].textContent = t('cancel');
  dialogButtons[1].textContent = t('apply');
  for (const action of ['save', 'saveCopy'] as const) {
    const button = root.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!;
    button.title = t(action);
    button.setAttribute('aria-label', t(action));
  }
  root.querySelector<HTMLButtonElement>('[data-action="rename"]')!.title = t('rename');
  root.querySelector<HTMLButtonElement>('[data-action="rename"]')!.setAttribute('aria-label', t('rename'));
  root.querySelector<HTMLButtonElement>('[data-action="theme"]')!.setAttribute('aria-pressed', String(theme === 'dark'));
  root.querySelector<HTMLButtonElement>('[data-action="legend"]')!.setAttribute('aria-pressed', String(showLegend));
  root.querySelector<HTMLButtonElement>('[data-action="table"]')!.setAttribute('aria-pressed', String(showTable));
  if (!spec) status(t('empty'));
}
localize();
function render() {
  if (!spec) return;
  chart ??= echarts.init(chartHost, undefined, { renderer: 'canvas' });
  chart.setOption(buildChartOption(spec, theme, showLegend), true);
  root.querySelectorAll<HTMLButtonElement>('[data-type]').forEach(button => {
    const active = button.dataset.type === spec!.chartType;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  tableWrap.hidden = !showTable;
  root.querySelector<HTMLButtonElement>('[data-action="legend"]')!.setAttribute('aria-pressed', String(showLegend));
  root.querySelector<HTMLButtonElement>('[data-action="table"]')!.setAttribute('aria-pressed', String(showTable));
  table.replaceChildren();
  if (showTable) {
    const head = table.insertRow();
    const columns = spec.chartType === 'scatter' ? [t('series'), t('x'), t('y')] : [t('category'), ...spec.series.map(s => s.name)];
    for (const label of columns) { const th = document.createElement('th'); th.textContent = label; head.append(th); }
    if (spec.chartType === 'scatter') {
      for (const series of spec.series) for (const point of series.data as [number, number][]) {
        const row = table.insertRow(); for (const value of [series.name, ...point]) { const cell = row.insertCell(); cell.textContent = String(value); }
      }
    } else spec.categories.forEach((category, index) => {
      const row = table.insertRow(); row.insertCell().textContent = category;
      for (const series of spec.series) row.insertCell().textContent = String((series.data as number[])[index]);
    });
  }
}
async function exportFile(format: 'png' | 'svg') {
  if (!spec) return;
  try {
    const option = buildChartOption(spec, theme, showLegend);
    let resource: { mimeType: string; blob: string } | { mimeType: string; text: string };
    if (format === 'png') {
      const dataUrl = chart?.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: theme === 'dark' ? '#1f2329' : '#fff' });
      const match = dataUrl?.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) throw new Error(t('renderFailed'));
      resource = { mimeType: 'image/png', blob: match[1] };
    } else {
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:700px';
      document.body.append(host);
      let svg: string;
      try {
        svgChart = echarts.init(host, undefined, { renderer: 'svg', width: 1200, height: 700 });
        svgChart.setOption(option as never, true);
        const element = host.querySelector('svg');
        if (!element) throw new Error(t('renderFailed'));
        svg = new XMLSerializer().serializeToString(element);
      } finally {
        svgChart?.dispose();
        svgChart = undefined;
        host.remove();
      }
      resource = { mimeType: 'image/svg+xml', text: svg };
    }
    const safeName = (spec.title || 'chart').replace(/[\\/:*?"<>|]/g, '_').trim() || 'chart';
    const fileResource = 'blob' in resource
      ? { mimeType: resource.mimeType, blob: resource.blob }
      : { mimeType: resource.mimeType, text: resource.text };
    const result = await app.downloadFile({
      contents: [{
        type: 'resource',
        resource: { uri: `file:///${encodeURIComponent(safeName)}.${format}`, ...fileResource },
      }],
    });
    const { canceled } = (result._meta ?? {}) as { canceled?: unknown };
    if (result.isError && canceled !== true) throw new Error(t('exportFailed'));
    status(canceled === true ? t('exportCanceled') : t('exported').replace('{format}', format.toUpperCase()));
  } catch (error) {
    status(error instanceof Error ? error.message : t('exportFailed'));
  }
}
root.addEventListener('click', event => {
  const target = event.target as HTMLElement;
  const typeButton = target.closest<HTMLButtonElement>('[data-type]');
  if (typeButton && spec) {
    try { spec = convertChartType(spec, typeButton.dataset.type as ChartType); render(); status(t('unsaved')); }
    catch { status(t('typeSwitchFailed')); }
    return;
  }
  const action = target.closest<HTMLButtonElement>('[data-action]')?.dataset.action;
  if (action === 'rename' && spec) { renameInput.value = spec.title; renameDialog.returnValue = ''; renameDialog.showModal(); renameInput.focus(); }
  if (action === 'theme') { theme = theme === 'dark' ? 'light' : 'dark'; themeOverride = true; document.body.dataset.theme = theme; localize(); render(); }
  if (action === 'legend') { showLegend = !showLegend; render(); }
  if (action === 'table') { showTable = !showTable; render(); }
  if (action === 'png' || action === 'svg') void exportFile(action);
  if (action === 'save') void save();
  if (action === 'saveCopy') void saveCopy();
});
renameDialog.addEventListener('close', () => {
  if (renameDialog.returnValue !== 'save' || !spec) return;
  const nextTitle = renameInput.value.trim();
  if (!nextTitle || nextTitle.length > 160) { status(t('saveFailed')); return; }
  spec = { ...spec, title: nextTitle };
  title.value = nextTitle;
  render();
  status(t('unsaved'));
});
title.addEventListener('input', () => { if (spec) { spec = { ...spec, title: title.value }; render(); status(t('unsaved')); } });
async function saveCopy() {
  if (!spec) return;
  try {
    const result = await app.callServerTool({ name: 'create_chart', arguments: spec });
    if (result.isError) throw new Error(t('copyFailed'));
    const created = result.structuredContent as { chartId?: string };
    if (typeof created?.chartId !== 'string') throw new Error(t('missingChartId'));
    chartId = created.chartId;
    status(t('copySaved'));
  } catch (error) { status(error instanceof Error ? error.message : t('copyFailed')); }
}
async function save() {
  if (!spec || !chartId) return;
  try {
    const result = await app.callServerTool({ name: 'update_chart', arguments: { chartId, title: spec.title, chartType: spec.chartType } });
    if (result.isError) throw new Error(t('saveFailed'));
    status(t('saved'));
    const capabilities = app.getHostCapabilities() as { updateModelContext?: unknown } | undefined;
    if (capabilities?.updateModelContext) await app.updateModelContext({ content: [{ type: 'text', text: describeChart(spec) }] });
  } catch (error) { status(error instanceof Error ? error.message : t('saveFailed')); }
}
app.ontoolresult = result => {
  const data = result?.structuredContent as { chartId?: string; chart?: ChartSpec } | undefined;
  if (!data?.chart || typeof data.chartId !== 'string') return;
  chartId = data.chartId; spec = data.chart; title.value = spec.title; status(t('loaded')); render();
};
applySharedHeader(app);
function updateHostContext() {
  const hostLocale = app.getHostContext()?.locale?.toLowerCase();
  locale = !hostLocale || hostLocale.startsWith('zh') ? 'zh' : 'en';
  if (!themeOverride) theme = app.getHostContext()?.theme === 'dark' ? 'dark' : 'light';
  document.body.dataset.theme = theme;
  applySharedHeader(app);
  localize();
  render();
}
app.onhostcontextchanged = updateHostContext;
const resize = new ResizeObserver(() => chart?.resize());
resize.observe(chartHost);
window.addEventListener('pagehide', () => { resize.disconnect(); chart?.dispose(); chart = undefined; svgChart?.dispose(); svgChart = undefined; }, { once: true });
void app.connect().then(updateHostContext).catch(() => status(t('connectionFailed')));
