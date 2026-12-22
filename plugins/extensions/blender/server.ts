import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { createAppUiResource } from '../../../shared/assets';
import { BlenderSession, readBridgeDescriptor } from './bridge/session';
import { BridgeError } from './bridge/protocol';
import {
  MAX_NAME_LENGTH,
  MAX_PREVIEW_BYTES,
  MAX_SCENE_OBJECTS,
  type SceneOperation,
  sceneOperationSchema,
} from './scene-model';

declare const __APP_VERSION__: string;

const SERVER_NAME = 'blender';
const UI_RESOURCE = 'ui://blender/app.html';
const PREVIEW_PREFIX = 'blender://preview/';
const MAX_PREVIEWS = 8;

const ICONS = (['light', 'dark'] as const).map(theme => ({
  src:
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${theme === 'dark' ? '#2a3f5f' : '#ea7600'}"/><g fill="none" stroke="${theme === 'dark' ? '#f6a02c' : '#ffffff'}" stroke-width="2" stroke-linejoin="round"><path d="M12 8l4 4 4-4 4 4-4 4 4 4-4 4-4-4-4 4-4-4 4-4-4-4z"/></g></svg>`,
    ),
  mimeType: 'image/svg+xml',
  sizes: ['32x32'],
  theme,
}));

interface PreviewRecord {
  id: string;
  uri: string;
  source: 'viewport' | 'camera';
  width: number;
  height: number;
  bytes: number;
  data: string;
}

/** Keeps the running Blender session reachable and the preview cache bounded. */
class BlenderService {
  private session: BlenderSession | undefined;
  private key = '';
  private readonly previews = new Map<string, PreviewRecord>();

  async connect(): Promise<BlenderSession> {
    const descriptor = await readBridgeDescriptor();
    if (!descriptor)
      throw new BridgeError(
        'unavailable',
        'The Blender bridge is not running. Enable the OpenClaw Blender Bridge add-on in Blender and start it from the 3D viewport sidebar.',
      );
    const key = `${descriptor.port}:${descriptor.token}`;
    if (!this.session || this.key !== key) {
      this.session?.close();
      this.session = new BlenderSession(descriptor);
      this.key = key;
    }
    return this.session;
  }

  storePreview(record: Omit<PreviewRecord, 'id' | 'uri'>): PreviewRecord {
    const id = `preview-${Date.now().toString(36)}-${this.previews.size + 1}`;
    const stored: PreviewRecord = {
      ...record,
      id,
      uri: `${PREVIEW_PREFIX}${id}`,
    };
    this.previews.set(id, stored);
    while (this.previews.size > MAX_PREVIEWS) {
      const oldest = this.previews.keys().next().value;
      if (oldest === undefined) break;
      this.previews.delete(oldest);
    }
    return stored;
  }

  preview(id: string): PreviewRecord | undefined {
    return this.previews.get(id);
  }

  close(): void {
    this.session?.close();
    this.session = undefined;
    this.previews.clear();
  }
}

const service = new BlenderService();

const objectNameSchema = z.string().min(1).max(MAX_NAME_LENGTH);
const pageSchema = {
  offset: z.number().int().nonnegative().default(0),
  limit: z.number().int().min(1).max(500).default(200),
};

function failureText(error: unknown): string {
  if (error instanceof BridgeError) {
    switch (error.kind) {
      case 'unavailable':
        return `${error.message} Start the OpenClaw Blender Bridge add-on in Blender, then try again.`;
      case 'timeout':
        return `${error.message} The Blender session may be busy or busy-blocked by a modal dialog.`;
      case 'protocol':
        return `${error.message} The bridge connection was reset.`;
      case 'rejected':
        return `Blender refused the request: ${error.message}`;
      default:
        return `${error.message}`;
    }
  }
  return error instanceof Error ? error.message : 'The Blender request failed.';
}

function toolError(error: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: failureText(error) }],
  };
}

const tools = [
  {
    name: 'blender_status',
    title: 'Blender',
    description:
      'Check the Blender bridge: whether a Blender session is reachable, its version, the open file and whether the scene has unsaved changes. Use this first when Blender is not answering.',
    schema: z.object({}).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    run: async () => {
      const session = await service.connect();
      const info = await session.info();
      const scene = await session.sceneSummary();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ ...info, scene }) }],
        structuredContent: { connected: true, ...info, scene },
      };
    },
  },
  {
    name: 'describe_scene',
    title: 'Blender',
    description:
      'Describe the open Blender scene: the render engine, frame range, collections, object count and the objects themselves with their transforms, dimensions, polygon counts and materials. Inspect the scene before changing it.',
    schema: z.object({ ...pageSchema }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    ui: true,
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const scene = await session.sceneSummary();
      const objects = await session.objects(Number(input.offset), Number(input.limit));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ scene, ...objects }) }],
        structuredContent: { scene, ...objects },
      };
    },
  },
  {
    name: 'list_objects',
    title: 'Blender',
    description:
      'List the objects of the open Blender scene with their type, visibility, transform, dimensions and material names. Use offset and limit to page through large scenes.',
    schema: z.object({ ...pageSchema }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const objects = await session.objects(Number(input.offset), Number(input.limit));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(objects) }],
        structuredContent: objects,
      };
    },
  },
  {
    name: 'describe_object',
    title: 'Blender',
    description:
      'Read one Blender object in detail: its transform, modifiers, material slots, custom properties and the mesh data it uses.',
    schema: z.object({ name: objectNameSchema }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const object = await session.objectDetail(String(input.name));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(object) }],
        structuredContent: object,
      };
    },
  },
  {
    name: 'list_materials',
    title: 'Blender',
    description:
      'List the materials of the open Blender file with their user counts, node usage and base colour.',
    schema: z.object({ ...pageSchema }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const materials = await session.materials(Number(input.offset), Number(input.limit));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(materials) }],
        structuredContent: materials,
      };
    },
  },
  {
    name: 'describe_node_tree',
    title: 'Blender',
    description:
      'Read a Blender node tree by name: its nodes, their types and sockets, and the links between them. Use it for geometry node setups, material graphs and world shaders.',
    schema: z.object({ name: objectNameSchema }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const tree = await session.nodeTree(String(input.name));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(tree) }],
        structuredContent: tree,
      };
    },
  },
  {
    name: 'capture_viewport',
    title: 'Blender',
    description:
      'Capture the Blender 3D viewport or the camera view as a PNG and show it in the scene view. Use it to check the result of a change before saving.',
    schema: z.object({
      source: z.enum(['viewport', 'camera']).default('viewport'),
      width: z.number().int().min(64).max(1600).default(960),
      height: z.number().int().min(64).max(1600).default(600),
    }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    ui: true,
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const preview = await session.preview(
        input.source as 'viewport' | 'camera',
        Number(input.width),
        Number(input.height),
      );
      if (preview.bytes > MAX_PREVIEW_BYTES)
        throw new Error('The preview is larger than the allowed preview size.');
      const stored = service.storePreview({
        source: preview.source,
        width: preview.width,
        height: preview.height,
        bytes: preview.bytes,
        data: preview.data,
      });
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify({ preview: stored.id, source: stored.source, bytes: stored.bytes }) },
        ],
        structuredContent: {
          preview: {
            id: stored.id,
            uri: stored.uri,
            source: stored.source,
            width: stored.width,
            height: stored.height,
            bytes: stored.bytes,
          },
        },
      };
    },
  },
  {
    name: 'apply_scene_operations',
    title: 'Blender',
    description:
      'Apply whitelisted scene operations to the open Blender file: rename an object, set its location, rotation or scale, change its visibility, assign a material, switch the render engine or change the active object. Read the scene first and give each change its own call.',
    schema: z.object({
      operations: z.array(sceneOperationSchema).min(1).max(64),
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    ui: true,
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const operations = (input.operations as SceneOperation[]) ?? [];
      const results = await session.applyOperations(operations);
      const scene = await session.sceneSummary();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ results, scene }) }],
        structuredContent: { results, scene },
      };
    },
  },
  {
    name: 'save_blend_file',
    title: 'Blender',
    description:
      'Save the open Blender file. Without a path the current file is overwritten; with an absolute path a copy is written to that path. Confirm the target directory with the user before writing a copy.',
    schema: z.object({
      path: z.string().min(1).max(4096).optional(),
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const path = typeof input.path === 'string' ? input.path : undefined;
      const saved = await session.saveFile(path);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(saved) }],
        structuredContent: saved,
      };
    },
  },
  {
    name: 'export_gltf',
    title: 'Blender',
    description:
      'Export the open Blender scene as a GLB file to an absolute path. The export writes a new file and never changes the open Blender file.',
    schema: z.object({
      path: z.string().min(1).max(4096),
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const exported = await session.exportGltf(String(input.path));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(exported) }],
        structuredContent: exported,
      };
    },
  },
  {
    name: 'run_blender_python',
    title: 'Blender',
    description:
      'Run Python inside the running Blender session only after the user explicitly enables Allow arbitrary Python execution in the Blender add-on preferences. Scripts run with the Blender process user permissions; the bridge guard is not a sandbox. Prefer whitelisted scene operations.',
    schema: z.object({
      code: z.string().min(1).max(200000),
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: async (input: Record<string, unknown>) => {
      const session = await service.connect();
      const result = await session.runPython(String(input.code));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  },
  {
    name: 'open_blender_editor',
    title: 'Blender',
    description: 'Open the Blender scene view without a model request.',
    schema: z.object({}).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    ui: true,
    entrypoint: true,
    run: async () => {
      const session = await service.connect();
      const scene = await session.sceneSummary();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ scene }) }],
        structuredContent: { scene },
      };
    },
  },
];

const enabled = tools.filter(tool => {
  if (tool.name !== 'run_blender_python') return true;
  return process.env['BLENDER_DISABLE_PYTHON'] !== '1';
});

export async function main() {
  const assets = await createAppUiResource(__dirname, UI_RESOURCE);
  const server = new Server(
    { name: SERVER_NAME, title: 'Blender', version: __APP_VERSION__, icons: ICONS },
    {
      capabilities: { tools: {}, resources: {} },
      instructions: [
        'The Blender extension drives the Blender session that the user has open.',
        'Inspect the scene with describe_scene, list_objects, describe_object, list_materials and describe_node_tree before changing anything.',
        'Apply ordinary changes with apply_scene_operations; every operation is checked by the plugin.',
        'Use run_blender_python only when the user has explicitly enabled it and no whitelisted operation covers the task. Explain the exact script effects and obtain user confirmation before execution.',
        'Capture the viewport with capture_viewport to check a result, then save with save_blend_file when the user asked for it.',
        'Blender may be busy or blocked by a modal dialog. Read the current state again after an uncertain change instead of repeating it.',
      ].join(' '),
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: enabled.map(tool => ({
      name: tool.name,
      title: tool.title,
      icons: ICONS,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.schema, { target: 'draft-7' }),
      annotations: tool.annotations,
      ...(tool.ui
        ? {
            _meta: {
              ui: { resourceUri: UI_RESOURCE, ...(tool.entrypoint ? { visibility: ['app'] } : {}) },
              ...(tool.entrypoint
                ? { 'openai/ui': { entrypoints: [{ type: 'global' }] } }
                : {}),
            },
          }
        : {}),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = enabled.find(item => item.name === params.name);
    if (!tool) throw new Error('Unknown tool.');
    try {
      return (await tool.run(tool.schema.strict().parse(params.arguments ?? {}))) as {
        content: { type: 'text'; text: string }[];
        structuredContent?: Record<string, unknown>;
      };
    } catch (error) {
      return toolError(error);
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      { uri: UI_RESOURCE, name: 'Blender', mimeType: 'text/html;profile=mcp-app' },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri.startsWith(PREVIEW_PREFIX)) {
      const record = service.preview(params.uri.slice(PREVIEW_PREFIX.length));
      if (!record) throw new Error('The preview is no longer available. Capture it again.');
      return {
        contents: [{ uri: record.uri, mimeType: 'image/png', blob: record.data }],
      };
    }
    if (params.uri !== UI_RESOURCE) throw new Error('Unknown resource.');
    return assets.read();
  });

  const close = () => {
    service.close();
    void assets.close();
    void server.close();
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  process.stdin.once('end', close);
  await server.connect(new StdioServerTransport());
}

main().catch(error => {
  console.error('[Blender] Startup failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
