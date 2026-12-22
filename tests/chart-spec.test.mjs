import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildChartOption,
  describeChart,
  normalizeChartInput,
} from '../plugins/extensions/echarts/chart-spec.ts';

const request = {
  title: '月度销售额',
  chartType: 'bar',
  categories: ['1月', '2月', '3月'],
  series: [
    { name: '线上', data: [120, 150, 180] },
    { name: '门店', data: [80, 70, 65] },
  ],
};

test('normalizes a valid request into a canonical specification', () => {
  assert.deepEqual(normalizeChartInput(request), {
    title: '月度销售额',
    chartType: 'bar',
    categories: ['1月', '2月', '3月'],
    series: [
      { name: '线上', data: [120, 150, 180] },
      { name: '门店', data: [80, 70, 65] },
    ],
    unit: undefined,
    note: undefined,
    horizontal: false,
    stacked: false,
    smooth: false,
  });
});

test('rejects incomplete, inconsistent and oversized requests', () => {
  assert.throws(() => normalizeChartInput(undefined), /object/i);
  assert.throws(() => normalizeChartInput({ ...request, chartType: 'radar' }), /chartType/);
  assert.throws(() => normalizeChartInput({ ...request, categories: [] }), /categories/);
  assert.throws(
    () => normalizeChartInput({ ...request, series: [{ name: '线上', data: [1, 2] }] }),
    /exactly 3 values/,
  );
  assert.throws(
    () => normalizeChartInput({ ...request, series: [{ name: '线上', data: [1, 'x', 3] }] }),
    /finite number/,
  );
  assert.throws(
    () =>
      normalizeChartInput({
        ...request,
        categories: Array.from({ length: 121 }, (_, index) => `c${index}`),
      }),
    /at most 120/,
  );
  assert.throws(
    () =>
      normalizeChartInput({
        ...request,
        series: Array.from({ length: 9 }, (_, index) => ({
          name: `s${index}`,
          data: [1, 2, 3],
        })),
      }),
    /at most 8/,
  );
  assert.throws(() => normalizeChartInput({ ...request, chartType: 'pie' }), /one series/);
});

test('builds a cartesian option with the requested series and legend', () => {
  const option = buildChartOption(normalizeChartInput(request)) as Record<string, any>;
  assert.deepEqual(option.xAxis.data, ['1月', '2月', '3月']);
  assert.equal(option.yAxis.type, 'value');
  assert.equal(option.series.length, 2);
  assert.equal(option.series[0].type, 'bar');
  assert.equal(option.legend.show, true);
  assert.equal(option.tooltip.trigger, 'axis');
});

test('hides the legend for a single series and swaps axes on request', () => {
  const spec = normalizeChartInput({
    ...request,
    series: [request.series[0]],
    horizontal: true,
  });
  const option = buildChartOption(spec) as Record<string, any>;
  assert.equal(option.legend.show, false);
  assert.equal(option.xAxis.type, 'value');
  assert.equal(option.yAxis.type, 'category');
});

test('normalizes scatter data as numeric XY pairs with value axes', () => {
  const spec = normalizeChartInput({
    title: 'Correlation',
    chartType: 'scatter',
    series: [{ name: 'Samples', data: [[1, 2], [3.5, 4.25]] }],
  });
  assert.deepEqual(spec.categories, []);
  assert.deepEqual(spec.series[0].data, [[1, 2], [3.5, 4.25]]);
  assert.match(describeChart(spec, 'zh'), /2 个散点/);
  const option = buildChartOption(spec) as Record<string, any>;
  assert.equal(option.xAxis.type, 'value');
  assert.equal(option.yAxis.type, 'value');
  assert.equal(option.series[0].type, 'scatter');
  assert.deepEqual(option.series[0].data, [[1, 2], [3.5, 4.25]]);
  assert.throws(() => normalizeChartInput({
    chartType: 'scatter', series: [{ name: 'Bad', data: [[1, Number.NaN]] }],
  }), /finite numbers/);
  assert.throws(() => normalizeChartInput({
    chartType: 'scatter', categories: ['A'], series: [{ name: 'Bad', data: [[1, 2]] }],
  }), /do not accept categories/);
});

test('builds a pie option from the single series', () => {
  const spec = normalizeChartInput({
    ...request,
    chartType: 'pie',
    series: [request.series[0]],
  });
  const option = buildChartOption(spec) as Record<string, any>;
  assert.equal(option.series[0].type, 'pie');
  assert.deepEqual(option.series[0].data, [
    { name: '1月', value: 120 },
    { name: '2月', value: 150 },
    { name: '3月', value: 180 },
  ]);
  assert.equal(option.xAxis, undefined);
});

test('renders the dark theme and stacked series', () => {
  const option = buildChartOption(normalizeChartInput({ ...request, stacked: true }), {
    theme: 'dark',
  }) as Record<string, any>;
  assert.equal(option.backgroundColor, '#1F2329');
  assert.equal(option.series[0].stack, 'total');
});

test('describes the chart for the model context in both languages', () => {
  const spec = normalizeChartInput(request);
  assert.match(describeChart(spec, 'zh'), /月度销售额/);
  assert.match(describeChart(spec, 'en'), /Chart "月度销售额"/);
});
