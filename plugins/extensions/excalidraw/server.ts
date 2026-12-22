import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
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
  EXCALIDRAW_SERVER,
  EXCALIDRAW_SKETCH_TOOL,
  EXCALIDRAW_UI_RESOURCE,
  EXCALIDRAW_UPDATE_TOOL,
  MAX_COORDINATE,
  MAX_DIMENSION,
  MAX_ELEMENTS,
  MAX_FONT_SIZE,
  MAX_LABEL_LENGTH,
  MAX_RADIUS,
  MAX_SCENE_LENGTH,
  MAX_STROKE_WIDTH,
  MAX_TITLE_LENGTH,
  MIN_FONT_SIZE,
  MIN_STROKE_WIDTH,
  SHAPE_KINDS,
  describeSketch,
  normalizeSketchInput,
  type SketchSpec,
} from './sketch-spec.ts';

const MIME = 'text/html;profile=mcp-app';
const MAX_SKETCHES = 64;
const MAX_PORT_ATTEMPTS = 32;
// An OS-assigned port can still be forbidden to the embedded browser (e.g. X11/6000).
// Chromium net/base/port_util.cc plus WHATWG Fetch's additional blocked ports:
// https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/base/port_util.cc
// https://fetch.spec.whatwg.org/#port-blocking
const BROWSER_BLOCKED_PORTS = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);
const FONT_ASSET = /^excalidraw\/fonts\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.woff2$/;

const ICONS = [
  {
    src:
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#6965db"/><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M7 22c4-10 8-12 12-6"/><circle cx="7" cy="22" r="2.5"/><path d="M21 8h6v6"/></g></svg>',
      ),
    mimeType: 'image/svg+xml',
    sizes: ['32x32'],
  },
];

export interface StoredSketch {
  sketchId: string;
  sketch: SketchSpec;
}

const shapeSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: [...SHAPE_KINDS] },
    x: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    width: { type: 'number', exclusiveMinimum: 0, maximum: MAX_DIMENSION },
    height: { type: 'number', exclusiveMinimum: 0, maximum: MAX_DIMENSION },
    label: { type: 'string', maxLength: MAX_LABEL_LENGTH },
    background: {
      type: 'string',
      description: 'Fill color as #rrggbb, or transparent for an open shape.',
    },
    stroke: { type: 'string', description: 'Stroke color as #rrggbb.' },
    strokeWidth: { type: 'integer', minimum: MIN_STROKE_WIDTH, maximum: MAX_STROKE_WIDTH },
    radius: { type: 'number', minimum: 0, maximum: MAX_RADIUS },
  },
  required: ['type', 'x', 'y', 'width', 'height'],
  additionalProperties: false,
};

const textSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['text'] },
    x: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    text: { type: 'string', maxLength: MAX_LABEL_LENGTH },
    fontSize: { type: 'integer', minimum: MIN_FONT_SIZE, maximum: MAX_FONT_SIZE },
    color: { type: 'string', description: 'Text color as #rrggbb.' },
  },
  required: ['type', 'x', 'y'],
  additionalProperties: false,
};

const arrowSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['arrow'] },
    x: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    x2: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y2: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    label: { type: 'string', maxLength: MAX_LABEL_LENGTH },
    stroke: { type: 'string', description: 'Stroke color as #rrggbb.' },
    strokeWidth: { type: 'integer', minimum: MIN_STROKE_WIDTH, maximum: MAX_STROKE_WIDTH },
    startArrow: { type: 'boolean', description: 'Draw an arrow head at the start point.' },
    endArrow: { type: 'boolean', description: 'Draw an arrow head at the end point.' },
  },
  required: ['type', 'x', 'y', 'x2', 'y2'],
  additionalProperties: false,
};

const lineSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['line'] },
    x: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    x2: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    y2: { type: 'number', minimum: -MAX_COORDINATE, maximum: MAX_COORDINATE },
    stroke: { type: 'string', description: 'Stroke color as #rrggbb.' },
    strokeWidth: { type: 'integer', minimum: MIN_STROKE_WIDTH, maximum: MAX_STROKE_WIDTH },
  },
  required: ['type', 'x', 'y', 'x2', 'y2'],
  additionalProperties: false,
};

const elementSchema = {
  type: 'array',
  minItems: 1,
  maxItems: MAX_ELEMENTS,
  items: { oneOf: [shapeSchema, textSchema, arrowSchema, lineSchema] },
};

const editableElementSchema = { ...elementSchema, minItems: 0 };

/** Sketch state lives in the MCP process; the native runtime owns the transcript. */
export function createSketchStore(dataDirectory?: string) {
  const durable = dataDirectory
    ? new SqliteRecordStore<SketchSpec>(path.join(dataDirectory, 'sketches.sqlite'), 'excalidraw')
    : undefined;
  const sketches = new Map<string, SketchSpec>(
    (durable?.values() ?? []).map(([id, value]) => [id, normalizeSketchInput(value, { allowEmpty: true })]),
  );
  return {
    create(args: unknown): StoredSketch {
      const sketch = normalizeSketchInput(args);
      const sketchId = `sketch-${randomUUID()}`;
      if (sketches.size >= MAX_SKETCHES) {
        const oldest = sketches.keys().next().value as string;
        sketches.delete(oldest);
        durable?.delete(oldest);
      }
      sketches.set(sketchId, sketch);
      durable?.set(sketchId, sketch);
      return { sketchId, sketch };
    },
    update(args: unknown): StoredSketch {
      const input = (args ?? {}) as Record<string, unknown>;
      const sketchId = typeof input.sketchId === 'string' ? input.sketchId : '';
      const current = sketches.get(sketchId);
      if (!current) throw new Error('Unknown sketch. Create a sketch before updating it.');
      const next = normalizeSketchInput({
        title: input.title ?? current.title,
        background: input.background ?? current.background,
        elements: input.elements ?? current.elements,
        sceneJson: input.sceneJson ?? current.sceneJson,
      }, { allowEmpty: true });
      sketches.set(sketchId, next);
      durable?.set(sketchId, next);
      return { sketchId, sketch: next };
    },
    get(sketchId: string): SketchSpec | undefined {
      return sketches.get(sketchId);
    },
    close() {
      durable?.close();
    },
  };
}

async function listenForBrowser(http: ReturnType<typeof createServer>) {
  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt++) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        http.removeListener('error', onError);
        http.removeListener('listening', onListening);
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const onListening = () => {
        cleanup();
        resolve();
      };
      http.once('error', onError);
      http.once('listening', onListening);
      try {
        http.listen(0, '127.0.0.1');
      } catch (error) {
        onError(error as Error);
      }
    });
    const address = http.address();
    const valid =
      address && typeof address === 'object' && Number.isInteger(address.port);
    if (valid && !BROWSER_BLOCKED_PORTS.has(address.port)) return address.port;
    await new Promise<void>((resolve, reject) => {
      http.close(error => (error ? reject(error) : resolve()));
      http.closeAllConnections();
    });
    if (!valid) throw new Error('Offline sketch assets did not receive a valid TCP address.');
  }
  throw new Error('Could not allocate a browser-safe port for offline sketch assets.');
}

/**
 * Read-only, capability-scoped font origin for the sketch view. It serves only
 * the bundled Excalidraw font files, never the host file system.
 */
export async function startAssets(directory: string) {
  const token = randomBytes(24).toString('hex');
  let origin = '';
  const http = createServer(async (req, res) => {
    const deny = (code: number) => {
      res.writeHead(code);
      res.end();
    };
    try {
      if (req.headers.host !== new URL(origin).host || !['GET', 'HEAD'].includes(req.method ?? ''))
        return deny(403);
      const url = new URL(req.url ?? '/', origin);
      const prefix = `/${token}/`;
      if (!url.pathname.startsWith(prefix)) return deny(404);
      const relative = decodeURIComponent(url.pathname.slice(prefix.length));
      if (!FONT_ASSET.test(relative)) return deny(404);
      const root = path.resolve(directory);
      const target = path.resolve(root, relative);
      if (!target.startsWith(root + path.sep)) return deny(404);
      const data = await readFile(target);
      res.writeHead(200, {
        'Content-Type': 'font/woff2; charset=utf-8',
        'Content-Length': data.byteLength,
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      deny(404);
    }
  });
  const port = await listenForBrowser(http);
  origin = `http://127.0.0.1:${port}`;
  return { http, origin, base: `${origin}/${token}/excalidraw/` };
}

export function createSketchServer(
  openResource: () => Promise<{ read: () => Promise<unknown> }>,
  dataDirectory?: string,
) {
  const store = createSketchStore(dataDirectory);
  let resource: Promise<{ read: () => Promise<unknown> }> | undefined;
  let closed = false;

  const server = new Server(
    { name: EXCALIDRAW_SERVER, title: 'Excalidraw', version: '0.1.0', icons: ICONS },
    {
      capabilities: { tools: {}, resources: {} },
      instructions:
        'Draw offline sketches with create_sketch. Supply a declarative list of rectangles, ellipses, diamonds, text, arrows and lines; the plugin owns the canvas, the hand-drawn styling and PNG/SVG export. The result embeds an editable Excalidraw board the user can modify and export.',
    },
  );

  server.onclose = () => {
    if (closed) return;
    closed = true;
    store.close();
    void resource?.then(view => view.close()).catch(() => undefined);
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: EXCALIDRAW_SKETCH_TOOL,
        title: 'Excalidraw',
        icons: ICONS,
        description:
          'Create an editable, offline Excalidraw sketch in the conversation. Use for architecture sketches, flow diagrams, mind maps, system overviews and hand-drawn explanations. Provide a declarative list of rectangles, ellipses, diamonds, text, arrows and lines with coordinates; the plugin renders a real Excalidraw board the user can edit and export as PNG or SVG. Chinese labels are supported.',
        inputSchema: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              maxLength: MAX_TITLE_LENGTH,
              description: 'Short sketch title in the user language.',
            },
            background: {
              type: 'string',
              description: 'Canvas background as #rrggbb, or transparent.',
            },
            elements: {
              ...elementSchema,
              description:
                'Ordered sketch elements. Shapes need x, y, width and height; connectors need x, y, x2 and y2.',
            },
          },
          required: ['elements'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: { ui: { resourceUri: EXCALIDRAW_UI_RESOURCE } },
      },
      {
        name: EXCALIDRAW_UPDATE_TOOL,
        title: 'Excalidraw',
        icons: ICONS,
        description:
          'Apply the sketch edits made in the interactive board back to the stored sketch. Called by the sketch view itself.',
        inputSchema: {
          type: 'object',
          properties: {
            sketchId: { type: 'string', description: 'Identifier of the sketch to update.' },
            title: { type: 'string', maxLength: MAX_TITLE_LENGTH },
            background: { type: 'string', description: 'Canvas background as #rrggbb.' },
            elements: editableElementSchema,
            sceneJson: { type: 'string', maxLength: MAX_SCENE_LENGTH, description: 'Complete serialized Excalidraw scene returned by the editor; preserves native elements and embedded files.' },
          },
          required: ['sketchId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: { ui: { resourceUri: EXCALIDRAW_UI_RESOURCE, visibility: ['app'] } },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name === EXCALIDRAW_UPDATE_TOOL) {
      try {
        const updated = store.update(params.arguments);
        return {
          content: [{ type: 'text', text: `Updated sketch: ${updated.sketch.title}` }],
          structuredContent: { ...updated, summary: describeSketch(updated.sketch) },
        };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: (error as Error).message }] };
      }
    }
    if (params.name !== EXCALIDRAW_SKETCH_TOOL) throw new Error('Unknown tool');
    try {
      const created = store.create(params.arguments);
      return {
        content: [{ type: 'text', text: `Created sketch: ${created.sketch.title}` }],
        structuredContent: { ...created, summary: describeSketch(created.sketch) },
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: (error as Error).message }] };
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{ uri: EXCALIDRAW_UI_RESOURCE, name: 'Excalidraw', mimeType: MIME }],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri.startsWith('excalidraw://sketch/')) {
      const sketchId = params.uri.slice('excalidraw://sketch/'.length);
      const sketch = store.get(sketchId);
      if (!sketch) throw new Error('Unknown sketch.');
      return {
        contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(sketch) }],
      };
    }
    if (params.uri !== EXCALIDRAW_UI_RESOURCE) throw new Error('Unknown resource');
    if (closed) throw new Error('Sketch service is closed');
    resource ??= openResource().catch(error => {
      resource = undefined;
      throw error;
    });
    const view = await resource;
    if (closed) throw new Error('Sketch service is closed');
    return (await view.read()) as {
      contents: { uri: string; mimeType: string; text: string }[];
    };
  });

  return server;
}

/** Serve the built sketch view with the runtime font origin injected. */
export async function createAppResource(directory: string) {
  const assets = await startAssets(directory);
  try {
    const html = await readFile(path.join(directory, 'app.html'), 'utf8');
    const withAssetPath = html.replace(
      '</head>',
      `<script>window.EXCALIDRAW_ASSET_PATH=${JSON.stringify(assets.base)};</script></head>`,
    );
    return {
      close: () => {
        assets.http.closeAllConnections();
        assets.http.close();
      },
      read: async () => ({
        contents: [
          {
            uri: EXCALIDRAW_UI_RESOURCE,
            mimeType: MIME,
            text: withAssetPath,
            _meta: {
              ui: {
                prefersBorder: false,
                csp: {
                  resourceDomains: [assets.origin],
                  connectDomains: [assets.origin],
                  frameDomains: [assets.origin],
                },
              },
            },
          },
        ],
      }),
    };
  } catch (error) {
    assets.http.close();
    throw error;
  }
}

export async function main() {
  const dataDirectory = await prepareAppDataDirectory('excalidraw');
  const server = createSketchServer(() => createAppResource(__dirname), dataDirectory);
  const close = () => void server.close();
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  process.stdin.once('end', close);
  await server.connect(new StdioServerTransport());
}

if (process.env.EXCALIDRAW_SERVER_TEST !== '1')
  main().catch(() => {
    console.error('[Excalidraw] Startup failed');
    process.exitCode = 1;
  });
