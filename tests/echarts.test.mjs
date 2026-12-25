import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildChartOption, convertChartType, normalizeChartInput } from '../plugins/extensions/echarts/chart-spec.ts';
import { SqliteChartStore } from '../plugins/extensions/echarts/chart-store.ts';
const base = { title: '月度销售', chartType: 'bar', categories: ['一月', '二月'], series: [{ name: '线上', data: [10, 20] }] };

test('normalizes valid category chart input', () => {
  const chart = normalizeChartInput(base);
  assert.equal(chart.title, '月度销售');
  assert.deepEqual(chart.categories, ['一月', '二月']);
  assert.equal(buildChartOption(chart).series[0].type, 'bar');
});
test('rejects mismatched category values and non-finite numbers', () => {
  assert.throws(() => normalizeChartInput({ ...base, series: [{ name: 'x', data: [1] }] }));
  assert.throws(() => normalizeChartInput({ ...base, series: [{ name: 'x', data: [NaN, 2] }] }));
});
test('validates scatter point pairs and converts categorical data', () => {
  const scatter = convertChartType(normalizeChartInput(base), 'scatter');
  assert.deepEqual(scatter.series[0].data, [[0, 10], [1, 20]]);
  assert.equal(buildChartOption(scatter).series[0].type, 'scatter');
});
test('rejects pie charts with multiple series and negative values', () => {
  assert.throws(() => normalizeChartInput({ ...base, chartType: 'pie', series: [...base.series, { name: '线下', data: [2, 3] }] }));
  assert.throws(() => normalizeChartInput({ ...base, chartType: 'pie', series: [{ name: '退款', data: [2, -3] }] }));
});
test('enforces category and series bounds', () => {
  assert.throws(() => normalizeChartInput({ ...base, categories: Array.from({ length: 121 }, (_, i) => String(i)), series: [{ name: 'x', data: Array(121).fill(1) }] }));
  assert.throws(() => normalizeChartInput({ ...base, series: Array.from({ length: 9 }, (_, i) => ({ name: String(i), data: [1, 2] })) }));
});

test('rejects executable or undeclared chart fields', () => {
  assert.throws(() => normalizeChartInput({ ...base, option: { series: [] } }));
  assert.throws(() => normalizeChartInput({ ...base, series: [{ ...base.series[0], formatter: 'alert(1)' }] }));
});
test('converts scatter points back only when X coordinates align', () => {
  const scatter = normalizeChartInput({ chartType: 'scatter', series: [{ name: 'A', data: [[1, 2], [3, 4]] }] });
  const line = convertChartType(scatter, 'line');
  assert.deepEqual(line.categories, ['1', '3']);
  assert.deepEqual(line.series[0].data, [2, 4]);
  assert.throws(() => convertChartType(normalizeChartInput({ chartType: 'scatter', series: [
    { name: 'A', data: [[1, 2], [3, 4]] }, { name: 'B', data: [[1, 5], [4, 6]] },
  ] }), 'line'));
});


test('persists chart records in stable creation order and isolates namespaces', () => {
  const directory = mkdtempSync(join(tmpdir(), 'echarts-store-'));
  const database = join(directory, 'charts.sqlite');
  const first = new SqliteChartStore(database, 'first');
  const second = new SqliteChartStore(database, 'second');
  try {
    first.set('z', { title: 'Z' });
    first.set('a', { title: 'A' });
    first.set('z', { title: 'Z updated' });
    second.set('a', { title: 'Other namespace' });
    assert.deepEqual(first.values(), [['z', { title: 'Z updated' }], ['a', { title: 'A' }]]);
    assert.deepEqual(second.values(), [['a', { title: 'Other namespace' }]]);
    first.delete('a');
    assert.deepEqual(first.values(), [['z', { title: 'Z updated' }]]);
  } finally {
    first.close();
    second.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('reopens persisted chart records and rejects operations after close', () => {
  const directory = mkdtempSync(join(tmpdir(), 'echarts-store-'));
  const database = join(directory, 'charts.sqlite');
  const first = new SqliteChartStore(database, 'echarts-v2');
  first.set('chart-1', { title: 'Persisted' });
  first.close();
  const reopened = new SqliteChartStore(database, 'echarts-v2');
  try {
    assert.deepEqual(reopened.values(), [['chart-1', { title: 'Persisted' }]]);
    assert.throws(() => first.values(), /closed/i);
  } finally {
    reopened.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
