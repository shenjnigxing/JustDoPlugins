import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.ECHARTS_SERVER_TEST = '1';
process.env.EXCALIDRAW_SERVER_TEST = '1';

const { createChartStore } = await import('../plugins/extensions/echarts/server.ts');
const { createSketchStore } = await import('../plugins/extensions/excalidraw/server.ts');

const chartInput = {
  title: '季度收入',
  chartType: 'bar',
  categories: ['Q1', 'Q2'],
  series: [{ name: '收入', data: [10, 20] }],
};

const sketchInput = {
  title: '订单链路',
  elements: [
    { type: 'rectangle', x: 20, y: 20, width: 120, height: 60, label: '订单' },
    { type: 'arrow', x: 140, y: 50, x2: 220, y2: 50, label: '调用' },
  ],
};

test('ECharts store validates writes, updates metadata and restores persisted charts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'echarts-store-'));
  try {
    let store = createChartStore(directory);
    const created = store.create(chartInput);
    assert.equal(created.chart.title, '季度收入');
    assert.throws(() => store.create({ ...chartInput, series: [] }), /series/i);
    assert.throws(() => store.update({ chartId: 'missing', title: '不存在' }), /Unknown chart/);

    const updated = store.update({ chartId: created.chartId, title: '季度收入（修订）', chartType: 'line' });
    assert.equal(updated.chart.title, '季度收入（修订）');
    assert.equal(updated.chart.chartType, 'line');
    assert.deepEqual(updated.chart.series, created.chart.series);
    store.close();

    store = createChartStore(directory);
    assert.deepEqual(store.get(created.chartId), updated.chart);
    store.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('Excalidraw store validates writes, preserves native scene data and restores sketches', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'excalidraw-store-'));
  try {
    let store = createSketchStore(directory);
    const created = store.create(sketchInput);
    assert.equal(created.sketch.title, '订单链路');
    assert.throws(() => store.create({ elements: [] }), /at least one/i);
    assert.throws(() => store.update({ sketchId: 'missing' }), /Unknown sketch/);

    const sceneJson = JSON.stringify({
      type: 'excalidraw',
      elements: [{ id: 'freehand-1', type: 'freedraw', points: [[0, 0], [2, 3]], isDeleted: false }],
      appState: { viewBackgroundColor: '#fafafa' },
      files: {},
    });
    const updated = store.update({ sketchId: created.sketchId, sceneJson });
    assert.equal(updated.sketch.sceneJson, sceneJson);
    store.close();

    store = createSketchStore(directory);
    assert.deepEqual(store.get(created.sketchId), updated.sketch);
    store.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
