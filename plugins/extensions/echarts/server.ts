import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { createAppUiResource } from '../../../shared/assets';
import { prepareAppDataDirectory } from '../../../shared/data-directory';
import { appIcons } from '../../../shared/icons';
import { SqliteRecordStore } from '../../../shared/record-store';
import { convertChartType, describeChart, normalizeChartInput, type ChartSpec, type ChartType } from './chart-spec';

declare const __APP_VERSION__: string;

const URI = 'ui://echarts/app.html';
const MIME = 'text/html;profile=mcp-app';
const MAX_CHARTS = 64;
const icons = appIcons(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#4c7cf3"/><g fill="#fff"><rect x="6" y="16" width="5" height="10"/><rect x="14" y="9" width="5" height="17"/><rect x="22" y="12" width="5" height="14"/></g></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#6f9bff"/><g fill="#10131a"><rect x="6" y="16" width="5" height="10"/><rect x="14" y="9" width="5" height="17"/><rect x="22" y="12" width="5" height="14"/></g></svg>',
);
const store = new Map<string, ChartSpec>();
let durable: SqliteRecordStore<ChartSpec> | undefined;
let ui: Awaited<ReturnType<typeof createAppUiResource>> | undefined;
let closed = false;

function loadStore(directory: string) {
  durable = new SqliteRecordStore<ChartSpec>(join(directory, 'echarts-v2.sqlite'), 'echarts-v2');
  for (const [id, value] of durable.values()) store.set(id, normalizeChartInput(value));
  while (store.size > MAX_CHARTS) {
    const oldest = store.keys().next().value;
    if (!oldest) break;
    durable.delete(oldest);
    store.delete(oldest);
  }
}
function save(id: string, chart: ChartSpec) {
  store.set(id, chart);
  durable?.set(id, chart);
}
function create(input: unknown) {
  const chart = normalizeChartInput(input);
  if (store.size >= MAX_CHARTS) {
    const oldest = store.keys().next().value;
    if (oldest) { durable?.delete(oldest); store.delete(oldest); }
  }
  const chartId = randomUUID();
  save(chartId, chart);
  return { chartId, chart, summary: describeChart(chart) };
}
function update(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid update request.');
  const value = input as Record<string, unknown>;
  if (typeof value.chartId !== 'string') throw new Error('chartId is required.');
  const current = store.get(value.chartId);
  if (!current) throw new Error('Chart not found.');
  const chartType = value.chartType === undefined ? current.chartType : value.chartType;
  if (typeof chartType !== 'string') throw new Error('Invalid chart type.');
  const converted = chartType === current.chartType ? current : convertChartType(current, chartType as ChartType);
  const title = value.title === undefined ? current.title : value.title;
  const next = normalizeChartInput({ ...converted, title });
  save(value.chartId, next);
  return { chartId: value.chartId, chart: next, summary: describeChart(next) };
}
function tool(name: string, description: string, properties: Record<string, unknown>, required: string[], view = false, destructive = false) {
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: destructive, openWorldHint: false },
    _meta: { ui: { resourceUri: URI, ...(view ? { visibility: ['app'] } : {}) } }, icons };
}
async function main() {
  const directory = await prepareAppDataDirectory('echarts');
  loadStore(directory);
  ui = await createAppUiResource(__dirname, URI);
  const server = new Server(
    { name: 'echarts', title: 'ECharts', version: __APP_VERSION__, icons },
    { capabilities: { tools: {}, resources: {} }, instructions:
      'Create offline charts with create_chart. Use category labels and numeric series for bar, line, area and pie charts; use [x,y] pairs for scatter charts. The chart view supports type switching, theme, legend, data table and PNG/SVG export.' },
  );
  server.onclose = () => { closed = true; void ui?.close(); durable?.close(); };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [
    tool('create_chart', 'Create and display an interactive chart. Category charts require categories and one numeric value per category in each series. Scatter charts use [x,y] pairs. Supports bar, line, area, pie and scatter.', {
      title: { type: 'string', maxLength: 160 }, chartType: { type: 'string', enum: ['bar','line','area','pie','scatter'] },
      categories: { type: 'array', maxItems: 120, items: { type: 'string', maxLength: 80 } },
      series: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', properties: {
        name: { type: 'string', maxLength: 80 }, data: { type: 'array', items: { oneOf: [
          { type: 'number' }, { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
        ] } },
      }, required: ['name','data'], additionalProperties: false } },
      unit: { type: 'string', maxLength: 24 }, note: { type: 'string', maxLength: 2000 },
      horizontal: { type: 'boolean' }, stacked: { type: 'boolean' }, smooth: { type: 'boolean' },
    }, ['series']),
    tool('update_chart', 'Apply the chart title or type changed in the chart view to its saved chart.', {
      chartId: { type: 'string' }, title: { type: 'string', maxLength: 160 },
      chartType: { type: 'string', enum: ['bar','line','area','pie','scatter'] },
    }, ['chartId'], true, true),
    { name: 'read_chart', title: 'Read chart', description: 'Read the latest saved chart specification by chartId.',
      inputSchema: { type: 'object', properties: { chartId: { type: 'string' } }, required: ['chartId'], additionalProperties: false },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, icons },
  ] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      if (params.name === 'create_chart') return { content: [{ type: 'text', text: 'Chart created.' }], structuredContent: create(params.arguments) };
      if (params.name === 'update_chart') return { content: [{ type: 'text', text: 'Chart updated.' }], structuredContent: update(params.arguments) };
      if (params.name === 'read_chart') {
        const id = (params.arguments as Record<string, unknown> | undefined)?.chartId;
        if (typeof id !== 'string') throw new Error('chartId is required.');
        const chart = store.get(id);
        if (!chart) throw new Error('Chart not found.');
        return { content: [{ type: 'text', text: describeChart(chart) }], structuredContent: { chartId: id, chart } };
      }
      throw new Error('Unknown tool.');
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Chart operation failed.' }] };
    }
  });
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [{ uri: URI, name: 'ECharts App', mimeType: MIME }] }));
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri !== URI || closed || !ui) throw new Error('Unknown or closed UI resource.');
    return ui.read();
  });
  const close = () => { void server.close(); };
  process.once('SIGTERM', close); process.once('SIGINT', close); process.stdin.once('end', close);
  await server.connect(new StdioServerTransport());
}
void main().catch(error => {
  console.error('[echarts] MCP server startup failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
