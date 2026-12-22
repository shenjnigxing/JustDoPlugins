import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { prepareAppDataDirectory } from '../../../shared/data-directory.ts';
import { SqliteRecordStore } from '../../../shared/record-store.ts';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

import {
  CHART_TYPES,
  ECHARTS_CHART_TOOL,
  ECHARTS_SERVER,
  ECHARTS_UI_RESOURCE,
  ECHARTS_UPDATE_TOOL,
  MAX_CATEGORIES,
  MAX_LABEL_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_POINTS,
  MAX_SERIES,
  MAX_TITLE_LENGTH,
  MAX_UNIT_LENGTH,
  describeChart,
  normalizeChartInput,
  type ChartSpec,
} from './chart-spec.ts';

const MIME = 'text/html;profile=mcp-app';
const MAX_CHARTS = 64;
const ICONS = [
  {
    src:
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#4C7CF3"/><g fill="#fff"><rect x="7" y="16" width="4" height="9"/><rect x="14" y="10" width="4" height="15"/><rect x="21" y="13" width="4" height="12"/></g></svg>',
      ),
    mimeType: 'image/svg+xml',
    sizes: ['32x32'],
  },
];

export interface StoredChart {
  chartId: string;
  chart: ChartSpec;
}

/** Chart state lives in the MCP process; the native runtime owns the transcript. */
export function createChartStore(dataDirectory?: string) {
  const durable = dataDirectory
    ? new SqliteRecordStore<ChartSpec>(path.join(dataDirectory, 'charts.sqlite'), 'echarts')
    : undefined;
  const charts = new Map<string, ChartSpec>(
    (durable?.values() ?? []).map(([id, value]) => [id, normalizeChartInput(value)]),
  );
  return {
    create(args: unknown): StoredChart {
      const chart = normalizeChartInput(args);
      const chartId = `chart-${randomUUID()}`;
      if (charts.size >= MAX_CHARTS) {
        const oldest = charts.keys().next().value as string;
        charts.delete(oldest);
        durable?.delete(oldest);
      }
      charts.set(chartId, chart);
      durable?.set(chartId, chart);
      return { chartId, chart };
    },
    update(args: unknown): StoredChart {
      const input = (args ?? {}) as Record<string, unknown>;
      const chartId = typeof input.chartId === 'string' ? input.chartId : '';
      const current = charts.get(chartId);
      if (!current) throw new Error('Unknown chart. Create a chart before updating it.');
      const next = normalizeChartInput({
        title: input.title ?? current.title,
        chartType: input.chartType ?? current.chartType,
        categories: current.categories,
        series: current.series,
        unit: current.unit,
        note: current.note,
        horizontal: current.horizontal,
        stacked: current.stacked,
        smooth: current.smooth,
      });
      charts.set(chartId, next);
      durable?.set(chartId, next);
      return { chartId, chart: next };
    },
    get(chartId: string): ChartSpec | undefined {
      return charts.get(chartId);
    },
    close() {
      durable?.close();
    },
  };
}

export function createChartServer(
  openResource: () => Promise<{ read: () => Promise<unknown> }>,
  dataDirectory?: string,
) {
  const store = createChartStore(dataDirectory);
  let resource: Promise<{ read: () => Promise<unknown> }> | undefined;
  let closed = false;

  const server = new Server(
    { name: ECHARTS_SERVER, title: 'ECharts', version: '0.1.0', icons: ICONS },
    {
      capabilities: { tools: {}, resources: {} },
      instructions:
        'Render offline charts with create_chart. Supply categories and numeric series for category charts, or [x, y] pairs for scatter charts; the plugin owns rendering, the legend, the theme and PNG/SVG export. The result embeds an interactive chart the user can switch, restyle and export.',
    },
  );

  server.onclose = () => {
    if (closed) return;
    closed = true;
    store.close();
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: ECHARTS_CHART_TOOL,
        title: 'ECharts',
        icons: ICONS,
        description:
          'Create an interactive offline chart in the conversation. Use for trends, comparisons, distributions and KPI breakdowns. Provide categories and numeric series for bar, line, area or pie charts, or [x, y] pairs for scatter charts; the plugin renders the chart and lets the user switch type, theme and export PNG/SVG. Chinese labels are supported.',
        inputSchema: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              maxLength: MAX_TITLE_LENGTH,
              description: 'Short chart title in the user language.',
            },
            chartType: {
              type: 'string',
              enum: [...CHART_TYPES],
              description: 'Chart type. Defaults to bar.',
            },
            categories: {
              type: 'array',
              maxItems: MAX_CATEGORIES,
              items: { type: 'string', maxLength: MAX_LABEL_LENGTH },
              description: 'Ordered category labels for bar, line, area and pie charts. Omit for scatter charts.',
            },
            series: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_SERIES,
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', maxLength: MAX_LABEL_LENGTH },
                  data: {
                    type: 'array',
                    items: {
                      oneOf: [
                        { type: 'number' },
                        { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
                      ],
                    },
                  },
                },
                required: ['name', 'data'],
                additionalProperties: false,
              },
              description: 'For category charts, provide one number per category. For scatter charts, provide [x, y] pairs.',
            },
            unit: {
              type: 'string',
              maxLength: MAX_UNIT_LENGTH,
              description: 'Unit shown on the value axis, such as 万元 or ms.',
            },
            note: {
              type: 'string',
              maxLength: MAX_NOTE_LENGTH,
              description: 'Short caption stored with the chart.',
            },
            horizontal: { type: 'boolean', description: 'Swap the axes.' },
            stacked: { type: 'boolean', description: 'Stack the series.' },
            smooth: { type: 'boolean', description: 'Smooth line charts.' },
          },
          required: ['series'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: { ui: { resourceUri: ECHARTS_UI_RESOURCE } },
      },
      {
        name: ECHARTS_UPDATE_TOOL,
        title: 'ECharts',
        icons: ICONS,
        description:
          'Apply the chart type or title edits made in the interactive chart view back to the stored chart. Called by the chart view itself.',
        inputSchema: {
          type: 'object',
          properties: {
            chartId: { type: 'string', description: 'Identifier of the chart to update.' },
            chartType: { type: 'string', enum: [...CHART_TYPES] },
            title: { type: 'string', maxLength: MAX_TITLE_LENGTH },
          },
          required: ['chartId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: { ui: { resourceUri: ECHARTS_UI_RESOURCE, visibility: ['app'] } },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name === ECHARTS_UPDATE_TOOL) {
      try {
        const updated = store.update(params.arguments);
        return {
          content: [{ type: 'text', text: `Updated chart: ${updated.chart.title}` }],
          structuredContent: { ...updated, summary: describeChart(updated.chart) },
        };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: (error as Error).message }] };
      }
    }
    if (params.name !== ECHARTS_CHART_TOOL) throw new Error('Unknown tool');
    try {
      const created = store.create(params.arguments);
      return {
        content: [{ type: 'text', text: `Created chart: ${created.chart.title}` }],
        structuredContent: { ...created, summary: describeChart(created.chart) },
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: (error as Error).message }] };
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{ uri: ECHARTS_UI_RESOURCE, name: 'ECharts', mimeType: MIME }],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri.startsWith('echarts://chart/')) {
      const chartId = params.uri.slice('echarts://chart/'.length);
      const chart = store.get(chartId);
      if (!chart) throw new Error('Unknown chart.');
      return {
        contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(chart) }],
      };
    }
    if (params.uri !== ECHARTS_UI_RESOURCE) throw new Error('Unknown resource');
    if (closed) throw new Error('Chart service is closed');
    resource ??= openResource().catch(error => {
      resource = undefined;
      throw error;
    });
    const view = await resource;
    if (closed) throw new Error('Chart service is closed');
    return (await view.read()) as {
      contents: { uri: string; mimeType: string; text: string }[];
    };
  });

  return server;
}

/** Serve the built, self-contained chart view. */
export async function createAppResource(directory: string) {
  const html = await readFile(path.join(directory, 'app.html'), 'utf8');
  return {
    close: () => {},
    read: async () => ({
      contents: [{ uri: ECHARTS_UI_RESOURCE, mimeType: MIME, text: html }],
    }),
  };
}

export async function main() {
  const dataDirectory = await prepareAppDataDirectory('echarts');
  const server = createChartServer(() => createAppResource(__dirname), dataDirectory);
  const close = () => void server.close();
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  process.stdin.once('end', close);
  await server.connect(new StdioServerTransport());
}

if (process.env.ECHARTS_SERVER_TEST !== '1')
  main().catch(() => {
    console.error('[ECharts] Startup failed');
    process.exitCode = 1;
  });
