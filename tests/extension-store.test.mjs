import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ECHARTS_SERVER_TEST = '1';
process.env.EXCALIDRAW_SERVER_TEST = '1';
const { createChartStore } = await import('../plugins/extensions/echarts/server.ts');
const { createSketchStore } = await import('../plugins/extensions/excalidraw/server.ts');

function temporaryDirectory(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'openclaw-extension-store-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('ECharts chart records survive store recreation', t => {
  const directory = temporaryDirectory(t);
  const first = createChartStore(directory);
  const created = first.create({
    title: 'Revenue',
    categories: ['Jan', 'Feb'],
    series: [{ name: 'Sales', data: [10, 12] }],
  });
  first.close();

  const reopened = createChartStore(directory);
  assert.deepEqual(reopened.get(created.chartId), created.chart);
  reopened.close();
});

test('Excalidraw sketch records survive store recreation and can be cleared', t => {
  const directory = temporaryDirectory(t);
  const first = createSketchStore(directory);
  const created = first.create({
    title: 'Architecture',
    elements: [{ type: 'rectangle', x: 0, y: 0, width: 100, height: 60 }],
  });
  first.close();

  const reopened = createSketchStore(directory);
  assert.deepEqual(reopened.get(created.sketchId), created.sketch);
  const nativeScene = JSON.stringify({
    type: 'excalidraw',
    elements: [{ id: 'freehand-1', type: 'freedraw', points: [[0, 0], [5, 8]], isDeleted: false }],
    appState: { viewBackgroundColor: '#fefefe' },
    files: {},
  });
  const cleared = reopened.update({ sketchId: created.sketchId, elements: [], sceneJson: nativeScene });
  assert.deepEqual(cleared.sketch.elements, []);
  assert.equal(JSON.parse(cleared.sketch.sceneJson).elements[0].type, 'freedraw');
  reopened.close();

  const restored = createSketchStore(directory);
  assert.deepEqual(restored.get(created.sketchId)?.elements, []);
  assert.equal(JSON.parse(restored.get(created.sketchId).sceneJson).elements[0].type, 'freedraw');
  restored.close();
});
