import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChartStore } from '../plugins/extensions/echarts/server.ts';
import { createSketchStore } from '../plugins/extensions/excalidraw/server.ts';

test('ECharts store persists charts and validates view updates', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'echarts-store-'));
  let store;
  try {
    store = createChartStore(directory);
    const created = store.create({
      title: 'Monthly revenue',
      chartType: 'bar',
      categories: ['Jan', 'Feb'],
      series: [{ name: 'Revenue', data: [10, 20] }],
    });
    assert.match(created.chartId, /^chart-/);
    assert.equal(created.chart.title, 'Monthly revenue');
    store.close();

    store = createChartStore(directory);
    assert.deepEqual(store.get(created.chartId), created.chart);
    const updated = store.update({ chartId: created.chartId, title: 'Quarterly revenue', chartType: 'line' });
    assert.equal(updated.chart.title, 'Quarterly revenue');
    assert.equal(updated.chart.chartType, 'line');
    assert.deepEqual(updated.chart.categories, ['Jan', 'Feb']);
    assert.throws(() => store.update({ chartId: 'missing-chart', title: 'Lost' }), /Unknown chart/);
    assert.throws(() => store.update({ chartId: created.chartId, chartType: 'unsupported' }), /chartType/);
    store.close();
    store = undefined;

    store = createChartStore(directory);
    assert.equal(store.get(created.chartId).title, 'Quarterly revenue');
  } finally {
    store?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('Excalidraw store persists editable scenes and supports an empty saved canvas', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'excalidraw-store-'));
  let store;
  try {
    store = createSketchStore(directory);
    const created = store.create({
      title: 'Order flow',
      elements: [
        { type: 'rectangle', x: 20, y: 20, width: 120, height: 60, label: 'Order' },
        { type: 'arrow', x: 140, y: 50, x2: 220, y2: 50, label: 'submit' },
      ],
    });
    assert.match(created.sketchId, /^sketch-/);
    assert.equal(created.sketch.elements.length, 2);
    store.close();

    store = createSketchStore(directory);
    assert.deepEqual(store.get(created.sketchId), created.sketch);
    const sceneJson = JSON.stringify({
      type: 'excalidraw',
      elements: [{ id: 'freehand-1', type: 'freedraw', points: [[0, 0], [5, 8]], isDeleted: false }],
      appState: { viewBackgroundColor: '#fafafa' },
      files: {},
    });
    const updated = store.update({
      sketchId: created.sketchId,
      title: 'Edited order flow',
      sceneJson,
    });
    assert.equal(updated.sketch.title, 'Edited order flow');
    assert.equal(updated.sketch.sceneJson, sceneJson);
    assert.throws(() => store.update({ sketchId: created.sketchId, sceneJson: '{invalid' }), /valid JSON/);
    assert.throws(
      () => store.update({
        sketchId: created.sketchId,
        sceneJson: JSON.stringify({ elements: Array.from({ length: 1001 }, () => ({})) }),
      }),
      /valid bounded Excalidraw scene/,
    );
    assert.throws(
      () => store.update({ sketchId: created.sketchId, sceneJson: 'x'.repeat(1_000_001) }),
      /at most 1000000 characters/,
    );
    assert.equal(store.get(created.sketchId).sceneJson, sceneJson, 'Rejected updates must not mutate the stored scene');
    assert.throws(() => store.update({ sketchId: 'missing-sketch', title: 'Lost' }), /Unknown sketch/);
    store.close();
    store = undefined;

    store = createSketchStore(directory);
    assert.equal(store.get(created.sketchId).sceneJson, sceneJson);
    const cleared = store.update({ sketchId: created.sketchId, elements: [] });
    assert.deepEqual(cleared.sketch.elements, []);
    store.close();
    store = undefined;

    store = createSketchStore(directory);
    assert.deepEqual(store.get(created.sketchId).elements, []);
  } finally {
    store?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
