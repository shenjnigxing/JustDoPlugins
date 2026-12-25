import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const serverPath = resolve('plugins/extensions/echarts/dist/server.cjs');

async function connect(dataDirectory) {
  const client = new Client({ name: 'echarts-integration-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { ...process.env, PLUGIN_DATA: dataDirectory },
    stderr: 'pipe',
  });
  await client.connect(transport);
  return client;
}

test('ECharts MCP tools validate, update, persist and isolate chart records', { timeout: 30000 }, async () => {
  const dataDirectory = await mkdtemp(resolve(tmpdir(), 'echarts-mcp-'));
  const otherDirectory = await mkdtemp(resolve(tmpdir(), 'echarts-mcp-isolated-'));
  let client;
  let isolatedClient;
  let chartId;
  try {
    client = await connect(dataDirectory);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['create_chart', 'read_chart', 'update_chart']);

    const created = await client.callTool({
      name: 'create_chart',
      arguments: {
        title: 'Quarterly revenue',
        chartType: 'bar',
        categories: ['Q1', 'Q2'],
        series: [{ name: 'Online', data: [10, 20] }],
      },
    });
    assert.equal(created.isError, undefined);
    chartId = created.structuredContent.chartId;
    assert.match(chartId, /^[0-9a-f-]{36}$/i);

    const updated = await client.callTool({
      name: 'update_chart',
      arguments: { chartId, title: 'Quarterly revenue (revised)', chartType: 'line' },
    });
    assert.equal(updated.isError, undefined);
    assert.equal(updated.structuredContent.chart.title, 'Quarterly revenue (revised)');
    assert.equal(updated.structuredContent.chart.chartType, 'line');

    const read = await client.callTool({ name: 'read_chart', arguments: { chartId } });
    assert.equal(read.isError, undefined);
    assert.equal(read.structuredContent.chart.series[0].data[1], 20);

    const invalid = await client.callTool({
      name: 'create_chart',
      arguments: {
        chartType: 'bar',
        categories: ['Q1', 'Q2'],
        series: [{ name: 'Invalid', data: [1] }],
      },
    });
    assert.equal(invalid.isError, true, 'Mismatched category data must be rejected by the server');

    const injection = await client.callTool({
      name: 'create_chart',
      arguments: {
        chartType: 'bar',
        categories: ['Q1'],
        series: [{ name: 'Safe', data: [1] }],
        option: { title: { text: '<img src=x onerror=alert(1)>' } },
      },
    });
    assert.equal(injection.isError, true, 'Undeclared ECharts options must be rejected');

    await client.close();
    client = undefined;
    client = await connect(dataDirectory);
    const reopened = await client.callTool({ name: 'read_chart', arguments: { chartId } });
    assert.equal(reopened.isError, undefined);
    assert.equal(reopened.structuredContent.chart.title, 'Quarterly revenue (revised)');

    isolatedClient = await connect(otherDirectory);
    const isolated = await isolatedClient.callTool({ name: 'read_chart', arguments: { chartId } });
    assert.equal(isolated.isError, true, 'A different plugin data directory must not expose the record');
  } finally {
    await isolatedClient?.close();
    await client?.close();
    await rm(dataDirectory, { recursive: true, force: true });
    await rm(otherDirectory, { recursive: true, force: true });
  }
});
