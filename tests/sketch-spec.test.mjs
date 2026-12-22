import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildSceneAppState,
  buildSceneElements,
  buildSceneFiles,
  describeSketch,
  normalizeSketchInput,
  toSketchElements,
} from '../plugins/extensions/excalidraw/sketch-spec.ts';

const request = {
  title: '订单服务',
  elements: [
    { type: 'rectangle', x: 40, y: 40, width: 160, height: 80, label: '订单服务' },
    { type: 'arrow', x: 200, y: 80, x2: 320, y2: 80, label: '调用' },
  ],
};

test('normalizes a valid sketch request', () => {
  const spec = normalizeSketchInput(request);
  assert.equal(spec.title, '订单服务');
  assert.equal(spec.elements.length, 2);
  assert.equal(spec.elements[0].type, 'rectangle');
  assert.equal(spec.elements[1].type, 'arrow');
});

test('rejects invalid sketches', () => {
  assert.throws(() => normalizeSketchInput(undefined), /object/i);
  assert.throws(() => normalizeSketchInput({ elements: [] }), /at least one/);
  assert.throws(
    () => normalizeSketchInput({ elements: [{ type: 'rectangle', x: 0, y: 0, width: 0, height: 10 }] }),
    /greater than 0/,
  );
  assert.throws(
    () => normalizeSketchInput({ elements: [{ type: 'rectangle', x: 0, y: 0, width: 10, height: 10, background: 'red' }] }),
    /#rrggbb/,
  );
  assert.throws(
    () => normalizeSketchInput({ elements: [{ type: 'rectangle', x: 'a', y: 0, width: 10, height: 10 }] }),
    /finite number/,
  );
  assert.throws(
    () =>
      normalizeSketchInput({
        elements: [{ type: 'rectangle', x: 0, y: 0, width: 10, height: 10, unknown: 1 }],
      }),
    /unknown field/,
  );
  assert.throws(
    () =>
      normalizeSketchInput({
        elements: Array.from({ length: 201 }, () => ({
          type: 'rectangle',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
        })),
      }),
    /at most 200/,
  );
});

test('allows an empty scene only when explicitly normalizing an update', () => {
  assert.throws(() => normalizeSketchInput({ elements: [] }), /at least one/);
  assert.deepEqual(normalizeSketchInput({ elements: [] }, { allowEmpty: true }).elements, []);
});

test('builds deterministic scene elements with bound labels', () => {
  const spec = normalizeSketchInput(request);
  const elements = buildSceneElements(spec);
  assert.equal(elements[0].id, 'sketch-0');
  assert.equal(elements[0].type, 'rectangle');
  assert.deepEqual(elements[0].boundElements, [{ type: 'text', id: 'sketch-0-text' }]);
  assert.equal(elements[1].id, 'sketch-0-text');
  assert.equal(elements[2].id, 'sketch-1');
  assert.equal(elements[2].type, 'arrow');
  assert.deepEqual(buildSceneElements(spec), elements);
});

test('converts edited canvas elements back into the declarative format', () => {
  const spec = normalizeSketchInput(request);
  const elements = buildSceneElements(spec);
  const round = toSketchElements(elements);
  assert.equal(round.length, 2);
  assert.equal(round[0].type, 'rectangle');
  assert.equal(round[0].label, '订单服务');
  assert.equal(round[1].type, 'arrow');
  assert.equal(round[1].label, '调用');
  assert.deepEqual(normalizeSketchInput({ elements: round }).elements.length, 2);
});

test('round-trips native free-draw and image scene data without dropping editor elements', () => {
  const sceneJson = JSON.stringify({
    type: 'excalidraw',
    elements: [{ id: 'freehand-1', type: 'freedraw', points: [[0, 0], [4, 6]], isDeleted: false }],
    appState: { viewBackgroundColor: '#fafafa' },
    files: { image1: { dataURL: 'data:image/png;base64,AA==', mimeType: 'image/png' } },
  });
  const spec = normalizeSketchInput({ ...request, sceneJson }, { allowEmpty: true });
  assert.equal(buildSceneElements(spec)[0].type, 'freedraw');
  assert.match(describeSketch(spec, 'zh'), /自由绘制/);
  assert.equal(buildSceneAppState(spec).viewBackgroundColor, '#fafafa');
  assert.equal(buildSceneFiles(spec).image1.mimeType, 'image/png');
  assert.throws(() => normalizeSketchInput({ ...request, sceneJson: '{bad json' }, { allowEmpty: true }), /valid JSON/);
});

test('rejects malformed native scene identifiers and unsafe image references', () => {
  const scene = elements => JSON.stringify({ type: 'excalidraw', elements, appState: {}, files: {} });
  const element = { id: 'shape-1', type: 'rectangle', x: 0, y: 0, width: 20, height: 10 };
  assert.throws(
    () => normalizeSketchInput({ ...request, sceneJson: scene([element, { ...element }]) }, { allowEmpty: true }),
    /duplicate element id/,
  );
  assert.throws(
    () => normalizeSketchInput({
      ...request,
      sceneJson: JSON.stringify({
        type: 'excalidraw',
        elements: [{ ...element, id: 'shape-2' }],
        files: { image1: { dataURL: 'https://example.com/image.png' } },
      }),
    }, { allowEmpty: true }),
    /base64 image data URL/,
  );
  assert.throws(
    () => normalizeSketchInput({
      ...request,
      sceneJson: JSON.stringify({
        type: 'other-editor',
        elements: [element],
      }),
    }, { allowEmpty: true }),
    /valid bounded Excalidraw scene/,
  );
});

test('describes the sketch for the model context', () => {
  const spec = normalizeSketchInput(request);
  assert.match(describeSketch(spec, 'zh'), /订单服务/);
  assert.match(describeSketch(spec, 'en'), /Sketch "订单服务"/);
});
