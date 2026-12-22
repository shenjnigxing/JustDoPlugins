/**
 * Sketch specification contract shared by the MCP server and the browser app.
 *
 * The specification stays declarative on purpose: a caller describes shapes,
 * labels and connectors, and this plugin owns every rendering detail. That
 * keeps sketches deterministic, fully offline and free of executable payloads.
 */

export const EXCALIDRAW_SERVER = 'excalidraw';
export const EXCALIDRAW_UI_RESOURCE = 'ui://excalidraw/sketch';
export const EXCALIDRAW_SKETCH_TOOL = 'create_sketch';
export const EXCALIDRAW_UPDATE_TOOL = 'update_sketch';

export const SHAPE_KINDS = ['rectangle', 'ellipse', 'diamond'] as const;
export const SKETCH_ELEMENT_KINDS = [
  'rectangle',
  'ellipse',
  'diamond',
  'text',
  'arrow',
  'line',
] as const;

export const MAX_ELEMENTS = 200;
export const MAX_NATIVE_ELEMENTS = 1000;
export const MAX_SCENE_LENGTH = 1_000_000;
export const MAX_TITLE_LENGTH = 160;
export const MAX_LABEL_LENGTH = 500;
export const MAX_COORDINATE = 100000;
export const MAX_DIMENSION = 20000;
export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 8;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 96;
export const MAX_RADIUS = 100;

export const DEFAULT_STROKE_COLOR = '#1e1e1e';
export const DEFAULT_BACKGROUND_COLOR = 'transparent';
export const DEFAULT_LABEL_FONT_SIZE = 16;
export const DEFAULT_TEXT_FONT_SIZE = 20;
export const DEFAULT_SHAPE_WIDTH = 160;
export const DEFAULT_SHAPE_HEIGHT = 80;
/** Fixed timestamp so repeated builds produce byte identical scenes. */
export const SCENE_TIMESTAMP = 1735689600000;

export const SHAPE_FIELDS = [
  'type',
  'x',
  'y',
  'width',
  'height',
  'label',
  'background',
  'stroke',
  'strokeWidth',
  'radius',
] as const;
export const TEXT_FIELDS = ['type', 'x', 'y', 'text', 'fontSize', 'color'] as const;
export const ARROW_FIELDS = [
  'type',
  'x',
  'y',
  'x2',
  'y2',
  'label',
  'stroke',
  'strokeWidth',
  'startArrow',
  'endArrow',
] as const;
export const LINE_FIELDS = ['type', 'x', 'y', 'x2', 'y2', 'stroke', 'strokeWidth'] as const;

export type ShapeKind = (typeof SHAPE_KINDS)[number];
export type SketchElementKind = (typeof SKETCH_ELEMENT_KINDS)[number];

export interface SketchShapeElement {
  type: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  background?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
}

export interface SketchTextElement {
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontSize?: number;
  color?: string;
}

export interface SketchArrowElement {
  type: 'arrow';
  x: number;
  y: number;
  x2: number;
  y2: number;
  label?: string;
  stroke?: string;
  strokeWidth?: number;
  startArrow?: boolean;
  endArrow?: boolean;
}

export interface SketchLineElement {
  type: 'line';
  x: number;
  y: number;
  x2: number;
  y2: number;
  stroke?: string;
  strokeWidth?: number;
}

export type SketchElement =
  | SketchShapeElement
  | SketchTextElement
  | SketchArrowElement
  | SketchLineElement;

export interface SketchSpec {
  title: string;
  background: string;
  elements: SketchElement[];
  /** Complete native Excalidraw scene, preserving free-draw, images and other editor elements. */
  sceneJson?: string;
}

export interface SketchSceneElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: string;
  strokeWidth: number;
  strokeStyle: string;
  roughness: number;
  opacity: number;
  groupIds: string[];
  frameId: string | null;
  index: string | null;
  roundness: null | { type: number; value?: number };
  seed: number;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  boundElements: null | { type: string; id: string }[];
  updated: number;
  created: number;
  link: string | null;
  locked: boolean;
  [key: string]: unknown;
}

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const TRANSPARENT = 'transparent';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWideCharacter = (character: string) => {
  const code = character.codePointAt(0) ?? 0;
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  );
};

function assertKnownFields(
  entry: Record<string, unknown>,
  allowed: readonly string[],
  prefix: string,
) {
  for (const key of Object.keys(entry)) {
    if (!allowed.includes(key))
      throw new Error(`${prefix} has an unknown field "${key}".`);
  }
}

function readText(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > maxLength)
    throw new Error(`${field} must be at most ${maxLength} characters.`);
  return text;
}

function readBoolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw new Error(`${field} must be a boolean.`);
  return value;
}

function readColor(
  value: unknown,
  field: string,
  allowTransparent: boolean,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`${field} must be a color string.`);
  const color = value.trim();
  if (!color) return undefined;
  if (allowTransparent && color.toLowerCase() === TRANSPARENT) return TRANSPARENT;
  if (!COLOR_PATTERN.test(color)) throw new Error(`${field} must be a #rrggbb color.`);
  return color;
}

function readCoordinate(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${field} must be a finite number.`);
  if (value < -MAX_COORDINATE || value > MAX_COORDINATE)
    throw new Error(`${field} must be between -${MAX_COORDINATE} and ${MAX_COORDINATE}.`);
  return value;
}

function readDimension(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${field} must be a finite number.`);
  if (value <= 0) throw new Error(`${field} must be greater than 0.`);
  if (value > MAX_DIMENSION)
    throw new Error(`${field} must be at most ${MAX_DIMENSION}.`);
  return value;
}

function readStrokeWidth(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${field} must be a finite number.`);
  if (
    !Number.isInteger(value) ||
    value < MIN_STROKE_WIDTH ||
    value > MAX_STROKE_WIDTH
  )
    throw new Error(
      `${field} must be an integer between ${MIN_STROKE_WIDTH} and ${MAX_STROKE_WIDTH}.`,
    );
  return value;
}

function readFontSize(value: unknown, field: string, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${field} must be a finite number.`);
  if (!Number.isInteger(value) || value < MIN_FONT_SIZE || value > MAX_FONT_SIZE)
    throw new Error(
      `${field} must be an integer between ${MIN_FONT_SIZE} and ${MAX_FONT_SIZE}.`,
    );
  return value;
}

function readRadius(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${field} must be a finite number.`);
  if (value < 0 || value > MAX_RADIUS)
    throw new Error(`${field} must be between 0 and ${MAX_RADIUS}.`);
  return value;
}

function normalizeShape(
  entry: Record<string, unknown>,
  index: number,
  kind: ShapeKind,
): SketchShapeElement {
  const prefix = `elements[${index}]`;
  return {
    type: kind,
    x: readCoordinate(entry.x, `${prefix}.x`),
    y: readCoordinate(entry.y, `${prefix}.y`),
    width: readDimension(entry.width, `${prefix}.width`),
    height: readDimension(entry.height, `${prefix}.height`),
    label: readText(entry.label, `${prefix}.label`, MAX_LABEL_LENGTH),
    background: readColor(entry.background, `${prefix}.background`, true),
    stroke: readColor(entry.stroke, `${prefix}.stroke`, false),
    strokeWidth: readStrokeWidth(entry.strokeWidth, `${prefix}.strokeWidth`),
    radius: readRadius(entry.radius, `${prefix}.radius`),
  };
}

function normalizeText(entry: Record<string, unknown>, index: number): SketchTextElement {
  const prefix = `elements[${index}]`;
  return {
    type: 'text',
    x: readCoordinate(entry.x, `${prefix}.x`),
    y: readCoordinate(entry.y, `${prefix}.y`),
    text: readText(entry.text, `${prefix}.text`, MAX_LABEL_LENGTH) ?? '',
    fontSize: readFontSize(entry.fontSize, `${prefix}.fontSize`, DEFAULT_TEXT_FONT_SIZE),
    color: readColor(entry.color, `${prefix}.color`, false),
  };
}

function normalizeArrow(
  entry: Record<string, unknown>,
  index: number,
): SketchArrowElement {
  const prefix = `elements[${index}]`;
  return {
    type: 'arrow',
    x: readCoordinate(entry.x, `${prefix}.x`),
    y: readCoordinate(entry.y, `${prefix}.y`),
    x2: readCoordinate(entry.x2, `${prefix}.x2`),
    y2: readCoordinate(entry.y2, `${prefix}.y2`),
    label: readText(entry.label, `${prefix}.label`, MAX_LABEL_LENGTH),
    stroke: readColor(entry.stroke, `${prefix}.stroke`, false),
    strokeWidth: readStrokeWidth(entry.strokeWidth, `${prefix}.strokeWidth`),
    startArrow: readBoolean(entry.startArrow, `${prefix}.startArrow`, false),
    endArrow: readBoolean(entry.endArrow, `${prefix}.endArrow`, true),
  };
}

function normalizeLine(
  entry: Record<string, unknown>,
  index: number,
): SketchLineElement {
  const prefix = `elements[${index}]`;
  return {
    type: 'line',
    x: readCoordinate(entry.x, `${prefix}.x`),
    y: readCoordinate(entry.y, `${prefix}.y`),
    x2: readCoordinate(entry.x2, `${prefix}.x2`),
    y2: readCoordinate(entry.y2, `${prefix}.y2`),
    stroke: readColor(entry.stroke, `${prefix}.stroke`, false),
    strokeWidth: readStrokeWidth(entry.strokeWidth, `${prefix}.strokeWidth`),
  };
}

/** Validate a caller supplied sketch request and return the canonical specification. */
export function normalizeSketchInput(
  args: unknown,
  options: { allowEmpty?: boolean } = {},
): SketchSpec {
  if (!isPlainObject(args)) throw new Error('Sketch input must be an object.');
  assertKnownFields(args, ['title', 'background', 'elements', 'sceneJson'], 'sketch');
  const title = readText(args.title, 'title', MAX_TITLE_LENGTH) ?? 'Sketch';
  const background =
    readColor(args.background, 'background', true) ?? DEFAULT_BACKGROUND_COLOR;
  if (!Array.isArray(args.elements)) throw new Error('elements must be an array.');
  if (args.elements.length === 0 && options.allowEmpty !== true)
    throw new Error('elements must contain at least one shape.');
  if (args.elements.length > MAX_ELEMENTS)
    throw new Error(`elements must contain at most ${MAX_ELEMENTS} entries.`);
  const elements = args.elements.map((entry: unknown, index: number) => {
    if (!isPlainObject(entry)) throw new Error(`elements[${index}] must be an object.`);
    const kind = entry.type;
    if (typeof kind !== 'string' || !SKETCH_ELEMENT_KINDS.includes(kind as SketchElementKind))
      throw new Error(
        `elements[${index}].type must be one of: ${SKETCH_ELEMENT_KINDS.join(', ')}.`,
      );
    if (SHAPE_KINDS.includes(kind as ShapeKind)) {
      assertKnownFields(entry, SHAPE_FIELDS, `elements[${index}]`);
      return normalizeShape(entry, index, kind as ShapeKind);
    }
    if (kind === 'text') {
      assertKnownFields(entry, TEXT_FIELDS, `elements[${index}]`);
      return normalizeText(entry, index);
    }
    if (kind === 'arrow') {
      assertKnownFields(entry, ARROW_FIELDS, `elements[${index}]`);
      return normalizeArrow(entry, index);
    }
    assertKnownFields(entry, LINE_FIELDS, `elements[${index}]`);
    return normalizeLine(entry, index);
  });
  const sceneJson = args.sceneJson;
  if (sceneJson !== undefined) {
    if (typeof sceneJson !== 'string' || sceneJson.length > MAX_SCENE_LENGTH)
      throw new Error(`sceneJson must be a JSON string of at most ${MAX_SCENE_LENGTH} characters.`);
    let nativeScene: unknown;
    try { nativeScene = JSON.parse(sceneJson); }
    catch { throw new Error('sceneJson must contain valid JSON.'); }
    if (!isPlainObject(nativeScene) || !Array.isArray(nativeScene.elements) ||
        nativeScene.elements.length > MAX_NATIVE_ELEMENTS ||
        (nativeScene.type !== undefined && nativeScene.type !== 'excalidraw') ||
        (nativeScene.appState !== undefined && !isPlainObject(nativeScene.appState)) ||
        (nativeScene.files !== undefined && !isPlainObject(nativeScene.files)))
      throw new Error('sceneJson must contain a valid bounded Excalidraw scene.');

    const identifiers = new Set<string>();
    for (const [index, element] of nativeScene.elements.entries()) {
      if (!isPlainObject(element) ||
          typeof element.id !== 'string' || !element.id.trim() || element.id.length > 255 ||
          typeof element.type !== 'string' || !element.type.trim() || element.type.length > 32)
        throw new Error(`sceneJson.elements[${index}] must have a bounded id and type.`);
      if (identifiers.has(element.id))
        throw new Error(`sceneJson contains duplicate element id "${element.id}".`);
      identifiers.add(element.id);
      for (const field of ['x', 'y', 'width', 'height'] as const) {
        const value = element[field];
        if (value !== undefined &&
            (typeof value !== 'number' || !Number.isFinite(value) ||
             (field === 'width' || field === 'height' ? value < 0 || value > MAX_DIMENSION : Math.abs(value) > MAX_COORDINATE)))
          throw new Error(`sceneJson.elements[${index}].${field} must be a finite in-range number.`);
      }
    }

    if (nativeScene.files !== undefined) {
      for (const [fileId, file] of Object.entries(nativeScene.files)) {
        if (!fileId || fileId.length > 255 || !isPlainObject(file))
          throw new Error('sceneJson.files must contain bounded image file records.');
        const dataURL = file.dataURL;
        if (dataURL !== undefined &&
            (typeof dataURL !== 'string' ||
             !/^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]*={0,2}$/.test(dataURL)))
          throw new Error(`sceneJson.files["${fileId}"].dataURL must be a supported base64 image data URL.`);
      }
    }
  }
  const sceneLength = JSON.stringify(elements).length;
  if (sceneLength > MAX_SCENE_LENGTH)
    throw new Error(`Sketch scene must not exceed ${MAX_SCENE_LENGTH} characters.`);
  return { title, background, elements, ...(typeof sceneJson === 'string' ? { sceneJson } : {}) };
}

const baseElement = (
  id: string,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
  index: number,
  overrides: Record<string, unknown> = {},
): SketchSceneElement => ({
  id,
  type,
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: DEFAULT_STROKE_COLOR,
  backgroundColor: DEFAULT_BACKGROUND_COLOR,
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  index: null,
  roundness: null,
  seed: 1 + index * 7919,
  version: 2,
  versionNonce: 100000 + index * 104729,
  isDeleted: false,
  boundElements: null,
  updated: SCENE_TIMESTAMP,
  created: SCENE_TIMESTAMP,
  link: null,
  locked: false,
  ...overrides,
});

const measureText = (text: string, fontSize: number) => {
  const lines = String(text).split('\n');
  let width = 0;
  for (const line of lines) {
    let lineWidth = 0;
    for (const character of line) {
      lineWidth += isWideCharacter(character) ? fontSize : fontSize * 0.55;
    }
    width = Math.max(width, lineWidth);
  }
  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, lines.length * fontSize * 1.25),
  };
};

const buildShape = (entry: SketchShapeElement, index: number): SketchSceneElement[] => {
  const id = `sketch-${index}`;
  const label = entry.label ?? '';
  const background = entry.background ?? DEFAULT_BACKGROUND_COLOR;
  const hasFill = background !== DEFAULT_BACKGROUND_COLOR;
  const element = baseElement(id, entry.type, entry.x, entry.y, entry.width, entry.height, index, {
    strokeColor: entry.stroke ?? DEFAULT_STROKE_COLOR,
    backgroundColor: background,
    fillStyle: hasFill ? 'solid' : 'hachure',
    strokeWidth: entry.strokeWidth ?? 2,
    roundness:
      entry.type === 'ellipse' ? { type: 2 } : entry.radius ? { type: 2 } : null,
    boundElements: label ? [{ type: 'text', id: `sketch-${index}-text` }] : null,
  });
  if (!label) return [element];
  const size = measureText(label, DEFAULT_LABEL_FONT_SIZE);
  return [
    element,
    baseElement(
      `sketch-${index}-text`,
      'text',
      entry.x + (entry.width - size.width) / 2,
      entry.y + (entry.height - size.height) / 2,
      size.width,
      size.height,
      index,
      {
        strokeColor: entry.stroke ?? DEFAULT_STROKE_COLOR,
        backgroundColor: DEFAULT_BACKGROUND_COLOR,
        fillStyle: 'solid',
        strokeWidth: 1,
        roughness: 0,
        fontSize: DEFAULT_LABEL_FONT_SIZE,
        fontFamily: 5,
        text: label,
        originalText: label,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: id,
        lineHeight: 1.25,
        autoResize: true,
      },
    ),
  ];
};

const buildArrow = (entry: SketchArrowElement, index: number): SketchSceneElement[] => {
  const id = `sketch-${index}`;
  const label = entry.label ?? '';
  const dx = entry.x2 - entry.x;
  const dy = entry.y2 - entry.y;
  const element = baseElement(
    id,
    'arrow',
    Math.min(entry.x, entry.x2),
    Math.min(entry.y, entry.y2),
    Math.abs(dx),
    Math.abs(dy),
    index,
    {
      strokeColor: entry.stroke ?? DEFAULT_STROKE_COLOR,
      backgroundColor: DEFAULT_BACKGROUND_COLOR,
      fillStyle: 'solid',
      strokeWidth: entry.strokeWidth ?? 2,
      points: [
        [0, 0],
        [dx, dy],
      ],
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: entry.startArrow ? 'arrow' : null,
      endArrowhead: entry.endArrow ? 'arrow' : null,
      boundElements: label ? [{ type: 'text', id: `sketch-${index}-text` }] : null,
    },
  );
  if (!label) return [element];
  const size = measureText(label, DEFAULT_LABEL_FONT_SIZE);
  const middleX = (entry.x + entry.x2) / 2;
  const middleY = (entry.y + entry.y2) / 2;
  return [
    element,
    baseElement(
      `sketch-${index}-text`,
      'text',
      middleX - size.width / 2,
      middleY - size.height / 2,
      size.width,
      size.height,
      index,
      {
        strokeColor: entry.stroke ?? DEFAULT_STROKE_COLOR,
        backgroundColor: DEFAULT_BACKGROUND_COLOR,
        fillStyle: 'solid',
        strokeWidth: 1,
        roughness: 0,
        fontSize: DEFAULT_LABEL_FONT_SIZE,
        fontFamily: 5,
        text: label,
        originalText: label,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: id,
        lineHeight: 1.25,
        autoResize: true,
      },
    ),
  ];
};

const buildLine = (entry: SketchLineElement, index: number): SketchSceneElement[] => {
  const dx = entry.x2 - entry.x;
  const dy = entry.y2 - entry.y;
  return [
    baseElement(
      `sketch-${index}`,
      'line',
      Math.min(entry.x, entry.x2),
      Math.min(entry.y, entry.y2),
      Math.abs(dx),
      Math.abs(dy),
      index,
      {
        strokeColor: entry.stroke ?? DEFAULT_STROKE_COLOR,
        backgroundColor: DEFAULT_BACKGROUND_COLOR,
        fillStyle: 'solid',
        strokeWidth: entry.strokeWidth ?? 2,
        points: [
          [0, 0],
          [dx, dy],
        ],
        lastCommittedPoint: null,
        startBinding: null,
        endBinding: null,
        startArrowhead: null,
        endArrowhead: null,
      },
    ),
  ];
};

const buildText = (entry: SketchTextElement, index: number): SketchSceneElement[] => {
  const size = measureText(entry.text, entry.fontSize ?? DEFAULT_TEXT_FONT_SIZE);
  return [
    baseElement(
      `sketch-${index}`,
      'text',
      entry.x,
      entry.y,
      size.width,
      size.height,
      index,
      {
        strokeColor: entry.color ?? DEFAULT_STROKE_COLOR,
        backgroundColor: DEFAULT_BACKGROUND_COLOR,
        fillStyle: 'solid',
        strokeWidth: 1,
        roughness: 0,
        fontSize: entry.fontSize ?? DEFAULT_TEXT_FONT_SIZE,
        fontFamily: 5,
        text: entry.text,
        originalText: entry.text,
        textAlign: 'left',
        verticalAlign: 'top',
        containerId: null,
        lineHeight: 1.25,
        autoResize: true,
      },
    ),
  ];
};

/** Build the Excalidraw scene elements for a canonical specification. */
export function buildSceneElements(spec: SketchSpec): SketchSceneElement[] {
  if (spec.sceneJson) {
    const scene = JSON.parse(spec.sceneJson) as { elements?: unknown };
    if (Array.isArray(scene.elements)) return scene.elements as SketchSceneElement[];
  }
  const elements: SketchSceneElement[] = [];
  spec.elements.forEach((entry, index) => {
    if (entry.type === 'text') elements.push(...buildText(entry, index));
    else if (entry.type === 'arrow') elements.push(...buildArrow(entry, index));
    else if (entry.type === 'line') elements.push(...buildLine(entry, index));
    else elements.push(...buildShape(entry, index));
  });
  return elements;
}

const SKETCH_KIND_NAMES: Record<string, Record<string, string>> = {
  zh: {
    rectangle: '矩形',
    ellipse: '椭圆',
    diamond: '菱形',
    text: '文本',
    arrow: '箭头',
    line: '连线',
    freedraw: '自由绘制',
    image: '图片',
    frame: '画框',
  },
  en: {
    rectangle: 'rectangle',
    ellipse: 'ellipse',
    diamond: 'diamond',
    text: 'text',
    arrow: 'arrow',
    line: 'line',
    freedraw: 'free-draw',
    image: 'image',
    frame: 'frame',
  },
};

/** Short, locale aware description used for the model context. */
export function buildSceneAppState(spec: SketchSpec): Record<string, unknown> {
  if (spec.sceneJson) {
    const scene = JSON.parse(spec.sceneJson) as { appState?: unknown };
    if (isPlainObject(scene.appState)) return scene.appState;
  }
  return { viewBackgroundColor: spec.background };
}

export function buildSceneFiles(spec: SketchSpec): Record<string, unknown> {
  if (spec.sceneJson) {
    const scene = JSON.parse(spec.sceneJson) as { files?: unknown };
    if (isPlainObject(scene.files)) return scene.files;
  }
  return {};
}

export function describeSketch(spec: SketchSpec, locale = 'en'): string {
  const names = SKETCH_KIND_NAMES[locale] ?? SKETCH_KIND_NAMES.en;
  const native = spec.sceneJson
    ? (JSON.parse(spec.sceneJson) as { elements?: Array<{ type?: unknown; isDeleted?: unknown }> }).elements
        ?.filter(element => element.isDeleted !== true)
        .map(element => String(element.type ?? 'element'))
    : undefined;
  const kinds = native ?? spec.elements.map(entry => entry.type);
  const counts = new Map<string, number>();
  for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const summary = [...counts.entries()]
    .map(([kind, count]) => `${count} ${names[kind] ?? kind}`)
    .join('、');
  return locale === 'zh'
    ? `草图「${spec.title}」：共 ${kinds.length} 个元素（${summary}）。`
    : `Sketch "${spec.title}": ${kinds.length} elements (${summary}).`;
}

const clampCoordinate = (value: number) =>
  Math.min(MAX_COORDINATE, Math.max(-MAX_COORDINATE, Math.round(value)));

const readSceneColor = (value: unknown) =>
  typeof value === 'string' && COLOR_PATTERN.test(value.trim()) ? value.trim() : undefined;

/**
 * Convert edited canvas elements back into the declarative sketch format so the
 * stored sketch stays small, portable and valid for the normalizer.
 */
export function toSketchElements(elements: unknown): SketchElement[] {
  if (!Array.isArray(elements)) return [];
  const records = elements.filter(isPlainObject);
  const boundLabels = new Map<string, string>();
  for (const element of records) {
    if (element.type === 'text' && typeof element.containerId === 'string')
      boundLabels.set(element.containerId, String(element.text ?? ''));
  }
  const result: SketchElement[] = [];
  for (const element of records) {
    if (element.isDeleted === true) continue;
    if (element.type === 'text') {
      if (element.containerId) continue;
      const text = String(element.text ?? '').trim();
      if (!text) continue;
      result.push({
        type: 'text',
        x: clampCoordinate(Number(element.x) || 0),
        y: clampCoordinate(Number(element.y) || 0),
        text: text.slice(0, MAX_LABEL_LENGTH),
        fontSize: Math.min(
          MAX_FONT_SIZE,
          Math.max(MIN_FONT_SIZE, Math.round(Number(element.fontSize) || DEFAULT_TEXT_FONT_SIZE)),
        ),
        color: readSceneColor(element.strokeColor),
      });
      continue;
    }
    const label = typeof element.id === 'string' ? boundLabels.get(element.id) : undefined;
    if (SHAPE_KINDS.includes(element.type as ShapeKind)) {
      const width = Math.round(Number(element.width) || 0);
      const height = Math.round(Number(element.height) || 0);
      if (width <= 0 || height <= 0) continue;
      result.push({
        type: element.type as ShapeKind,
        x: clampCoordinate(Number(element.x) || 0),
        y: clampCoordinate(Number(element.y) || 0),
        width: Math.min(MAX_DIMENSION, width),
        height: Math.min(MAX_DIMENSION, height),
        label: label ? label.slice(0, MAX_LABEL_LENGTH) : undefined,
        background: readSceneColor(element.backgroundColor),
        stroke: readSceneColor(element.strokeColor),
        strokeWidth: Math.min(
          MAX_STROKE_WIDTH,
          Math.max(MIN_STROKE_WIDTH, Math.round(Number(element.strokeWidth) || 2)),
        ),
        radius: element.roundness ? 1 : undefined,
      });
      continue;
    }
    if (element.type === 'arrow' || element.type === 'line') {
      const points = Array.isArray(element.points) ? element.points : [];
      const last = points[points.length - 1];
      const x = Number(element.x) || 0;
      const y = Number(element.y) || 0;
      const x2 = x + (Array.isArray(last) ? Number(last[0]) || 0 : 0);
      const y2 = y + (Array.isArray(last) ? Number(last[1]) || 0 : 0);
      if (element.type === 'line') {
        result.push({
          type: 'line',
          x: clampCoordinate(x),
          y: clampCoordinate(y),
          x2: clampCoordinate(x2),
          y2: clampCoordinate(y2),
          stroke: readSceneColor(element.strokeColor),
          strokeWidth: Math.min(
            MAX_STROKE_WIDTH,
            Math.max(MIN_STROKE_WIDTH, Math.round(Number(element.strokeWidth) || 2)),
          ),
        });
        continue;
      }
      result.push({
        type: 'arrow',
        x: clampCoordinate(x),
        y: clampCoordinate(y),
        x2: clampCoordinate(x2),
        y2: clampCoordinate(y2),
        label: label ? label.slice(0, MAX_LABEL_LENGTH) : undefined,
        stroke: readSceneColor(element.strokeColor),
        strokeWidth: Math.min(
          MAX_STROKE_WIDTH,
          Math.max(MIN_STROKE_WIDTH, Math.round(Number(element.strokeWidth) || 2)),
        ),
        startArrow: element.startArrowhead === 'arrow',
        endArrow: element.endArrowhead !== null,
      });
    }
  }
  return result.slice(0, MAX_ELEMENTS);
}
