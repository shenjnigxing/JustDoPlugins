import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, TitleComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

import { applySharedHeader, createApp } from '../../../shared/app-presentation';
import { buildChartOption, convertChartType, describeChart, type ChartSpec, type ChartType } from './chart-spec';
import './app.css';\n\ndeclare const __APP_VERSION__: string;

echarts.use([BarChart, LineChart, PieChart, ScatterChart, DataZoomComponent, GridComponent, LegendComponent, TitleComponent, TooltipComponent, CanvasRenderer, SVGRenderer]);

const app = createApp({ name: 'ECharts', version: __APP_VERSION__ }, {}, { autoResize: false });
const root = document.createElement('main');
root.id = 'echarts-app';
root.innerHTML = `
  <header data-app-toolbar class="toolbar">
    <input data-app-title aria-label="Chart title" maxlength="160">
    <nav class="types" aria-label="Chart type"></nav>
    <div class="actions">
      <button data-action="theme" type="button">深色</button>
      <button data-action="legend" type="button">图例</button>
      <button data-action="table" type="button">数据</button>
      <button data-action="png" type="button">PNG</button>
      <button data-action="svg" type="button">SVG</button>
      <button data-action="save" type="button" aria-label="Save" title="Save"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h8l2.5 2.5v8a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3A.5.5 0 0 1 3 2.5Z M5 2.5V6h6V2.5 M5 13.5V9h6v4.5"/></svg></button>\n      <button data-action="saveCopy" type="button" aria-label="Save copy" title="Save copy"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.2"/><path d="M3 10.5V4a1 1 0 0 1 1-1h6.5"/></svg></button>
    </div>
    <output id="status" role="status">等待图表数据</output>
  </header>
  <section id="chart" data-app-content aria-label="Chart"></section>
  <section id="table-wrap" hidden><table id="data-table"></table></section>`;
document.body.replaceChildren(root);

let spec: ChartSpec | undefined;
let chartId = '';
let theme: 'light' | 'dark' = 'light';
let showLegend = true;
let showTable = false;
let chart: ReturnType<typeof echarts.init> | undefined;
let svgChart: ReturnType<typeof echarts.init> | undefined;
const status = (message: string) => { root.querySelector<HTMLOutputElement>('#status')!.textContent = message; };
const chartHost = root.querySelector<HTMLElement>('#chart')!;
const types = root.querySelector<HTMLElement>('.types')!;
const title = root.querySelector<HTMLInputElement>('[data-app-title]')!;
const table = root.querySelector<HTMLTableElement>('#data-table')!;
const tableWrap = root.querySelector<HTMLElement>('#table-wrap')!;
const labels: Record<ChartType, string> = { bar: '柱状图', line: '折线图', area: '面积图', pie: '饼图', scatter: '散点图' };
for (const type of Object.keys(labels) as ChartType[]) {
  const button = document.createElement('button'); button.type = 'button'; button.dataset.type = type; button.textContent = labels[type]; types.append(button);
}
function render() {
  if (!spec) return;
  chart ??= echarts.init(chartHost, undefined, { renderer: 'canvas' });
  chart.setOption(buildChartOption(spec, theme, showLegend), true);
  root.querySelectorAll<HTMLButtonElement>('[data-type]').forEach(button => button.classList.toggle('active', button.dataset.type === spec!.chartType));
  tableWrap.hidden = !showTable;
  table.replaceChildren();
  if (showTable) {
    const head = table.insertRow();
    const columns = spec.chartType === 'scatter' ? ['系列','X','Y'] : ['分类', ...spec.series.map(s => s.name)];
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
function exportFile(format: 'png' | 'svg') {
  if (!spec) return;
  const option = buildChartOption(spec, theme, showLegend);
  let url: string;
  if (format === 'png') url = chart?.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: theme === 'dark' ? '#1f2329' : '#fff' }) ?? '';
  else {
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:700px';
    document.body.append(host);
    try {
      svgChart = echarts.init(host, undefined, { renderer: 'svg', width: 1200, height: 700 });
      svgChart.setOption(option, true);
      const svg = host.querySelector('svg');
      if (!svg) throw new Error('SVG renderer did not produce an image.');
      url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    } finally { svgChart?.dispose(); svgChart = undefined; host.remove(); }
  }
  if (!url) { status('导出失败'); return; }
  const link = document.createElement('a'); link.href = url; link.download = `${(spec.title || 'chart').replace(/[\\/:*?"<>|]/g, '_')}.${format}`; link.click();
  if (format === 'svg') URL.revokeObjectURL(url);
  status(`已导出 ${format.toUpperCase()}`);
}
root.addEventListener('click', event => {
  const target = event.target as HTMLElement;
  const typeButton = target.closest<HTMLButtonElement>('[data-type]');
  if (typeButton && spec) {
    try { spec = convertChartType(spec, typeButton.dataset.type as ChartType); render(); status('有未保存的修改'); }
    catch (error) { status(error instanceof Error ? error.message : '图表类型切换失败'); }
    return;
  }
  const action = target.closest<HTMLButtonElement>('[data-action]')?.dataset.action;
  if (action === 'theme') { theme = theme === 'dark' ? 'light' : 'dark'; document.body.dataset.theme = theme; render(); }
  if (action === 'legend') { showLegend = !showLegend; render(); }
  if (action === 'table') { showTable = !showTable; render(); }
  if (action === 'png' || action === 'svg') exportFile(action);
  if (action === 'save') void save();\n  if (action === 'saveCopy') void saveCopy();
});
title.addEventListener('input', () => { if (spec) { spec = { ...spec, title: title.value }; render(); status('有未保存的修改'); } });
async function saveCopy() {\n  if (!spec) return;\n  try {\n    const result = await app.callServerTool({ name: 'create_chart', arguments: spec });\n    if (result.isError) throw new Error('另存副本失败');\n    const created = result.structuredContent as { chartId?: string };\n    if (typeof created?.chartId !== 'string') throw new Error('未收到新图表编号');\n    chartId = created.chartId;\n    status('已另存为新图表');\n  } catch (error) { status(error instanceof Error ? error.message : '另存副本失败'); }\n}\nasync function save() {
  if (!spec || !chartId) return;
  try {
    const result = await app.callServerTool({ name: 'update_chart', arguments: { chartId, title: spec.title, chartType: spec.chartType } });
    if (result.isError) throw new Error('保存失败');
    status('已保存修改');
    const capabilities = app.getHostCapabilities() as { updateModelContext?: unknown } | undefined;
    if (capabilities?.updateModelContext) await app.updateModelContext({ content: [{ type: 'text', text: describeChart(spec) }] });
  } catch (error) { status(error instanceof Error ? error.message : '保存失败'); }
}
app.ontoolresult = result => {
  const data = result?.structuredContent as { chartId?: string; chart?: ChartSpec } | undefined;
  if (!data?.chart || typeof data.chartId !== 'string') return;
  chartId = data.chartId; spec = data.chart; title.value = spec.title; status('图表已加载'); render();
};
applySharedHeader(app);
app.onhostcontextchanged = () => applySharedHeader(app);
const resize = new ResizeObserver(() => chart?.resize());
resize.observe(chartHost);
window.addEventListener('pagehide', () => { resize.disconnect(); chart?.dispose(); chart = undefined; svgChart?.dispose(); svgChart = undefined; }, { once: true });
void app.connect().then(() => applySharedHeader(app)).catch(error => status(`应用连接失败：${error instanceof Error ? error.message : '未知错误'}`));
