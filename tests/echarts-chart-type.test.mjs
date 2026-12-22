import assert from 'node:assert/strict';
import { test } from 'node:test';

import { convertChartType, normalizeChartInput } from '../plugins/extensions/echarts/chart-spec.ts';

const categorical = normalizeChartInput({
  title: 'Revenue',
  chartType: 'bar',
  categories: ['Jan', 'Feb'],
  series: [{ name: 'Sales', data: [10, 20] }],
});

test('converts category data to scatter points and back without losing values', () => {
  const scatter = convertChartType(categorical, 'scatter');
  assert.deepEqual(scatter.categories, []);
  assert.deepEqual(scatter.series[0].data, [[0, 10], [1, 20]]);
  const line = convertChartType(scatter, 'line');
  assert.deepEqual(line.categories, ['0', '1']);
  assert.deepEqual(line.series[0].data, [10, 20]);
});

test('rejects pie conversion when multiple series would be silently discarded', () => {
  const multi = normalizeChartInput({
    chartType: 'bar',
    categories: ['A', 'B'],
    series: [{ name: 'One', data: [1, 2] }, { name: 'Two', data: [3, 4] }],
  });
  assert.throws(() => convertChartType(multi, 'pie'), /exactly one series/);
});

test('rejects scatter conversion when series use different X coordinates', () => {
  const scatter = normalizeChartInput({
    chartType: 'scatter',
    series: [{ name: 'One', data: [[1, 2], [2, 3]] }, { name: 'Two', data: [[1, 4], [3, 5]] }],
  });
  assert.throws(() => convertChartType(scatter, 'bar'), /same X coordinates/);
});

test('rejects chart options that the selected chart type cannot render', () => {
  assert.throws(() => normalizeChartInput({
    chartType: 'pie', categories: ['A', 'B'], series: [{ name: 'Share', data: [1, 2] }], horizontal: true,
  }), /horizontal is supported only by bar/);
  assert.throws(() => normalizeChartInput({
    chartType: 'scatter', series: [{ name: 'Points', data: [[1, 2]] }], stacked: true,
  }), /stacked is supported only/);
  assert.throws(() => normalizeChartInput({
    chartType: 'bar', categories: ['A'], series: [{ name: 'Value', data: [1] }], smooth: true,
  }), /smooth is supported only/);
});
