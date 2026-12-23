import './app.css';

import { z } from 'zod';

import { mountApp, type Editor } from '../../../shared/ui';
import { base64FromBytes } from '../../../shared/file-contracts';
import { setHostBridge } from './vendor/everything-3d/src/assistant/ai';
import { app as studioApp } from './vendor/everything-3d/src/app/app';
import {
  currentName,
  decodeProject,
  encodeProject,
  exportFormats,
  exportScene,
  importAsProject,
  objectDescription,
  runSceneScript,
  sceneDescription,
} from './studio';

const applySchema = z
  .object({
    script: z.string().min(1).max(20000),
    description: z.string().max(200).optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();

const querySchema = z
  .object({
    kind: z.enum(['scene', 'object']).default('scene'),
    name: z.string().min(1).max(120).optional(),
  })
  .strict();

const toolSchema = z.object({}).strict();

const CONTEXT_LIMIT = 16000;
const exportChoices: { value: string; zh: string; en: string }[] = [];

/**
 * The studio is one instance for the whole page: it owns the scene, the
 * viewport and the undo history. Opening another project moves the running
 * studio into the new stage instead of starting a second one.
 */
let studioRoot: HTMLElement | undefined;
let studioReady: Promise<void> | undefined;
let toolsRegistered = false;
let notifyChanged: (() => void) | undefined;
let notifyContext: (() => void) | undefined;

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Start the vendored studio inside the app's editor area. */
async function bootStudio(container: HTMLElement, signal: AbortSignal) {
  if (!studioRoot) {
    studioRoot = document.createElement('div');
    studioRoot.id = 'app';
    // The plugin opens a specific saved project, so the studio's own crash
    // recovery must not replace it.
    (globalThis as unknown as { __studio3dOptions?: { recover?: boolean } }).__studio3dOptions = {
      recover: false,
    };
    studioReady = import('./vendor/everything-3d/src/main').then(() => undefined);
  }
  // Moving the root keeps the running studio when another project is opened.
  container.append(studioRoot);
  await studioReady;
  signal.throwIfAborted();
}

mountApp(
  '3D Studio',
  async (container, changed, app, initialDocument, requestContext, runAction, signal) => {
    await bootStudio(container, signal);
    notifyChanged = changed;
    notifyContext = requestContext;

    if (!toolsRegistered) {
      toolsRegistered = true;
      // The host's model works on the scene through the studio's tools. The
      // in-app assistant hands its request to the conversation instead of
      // calling a model service of its own.
      setHostBridge({
        supported: () => Boolean(app.getHostCapabilities()?.updateModelContext?.text),
        publish: async (text, requestSignal) => {
          const bounded = text.length > CONTEXT_LIMIT ? text.slice(0, CONTEXT_LIMIT) : text;
          await app.updateModelContext({ content: [{ type: 'text', text: bounded }] });
          requestSignal?.throwIfAborted();
        },
      });
      studioApp.subscribe(() => {
        notifyChanged?.();
        notifyContext?.();
      });

      app.registerTool(
        'studio_get_scene',
        {
          description:
            'Read the current 3D scene: every object with its type, transform, size, materials and modifiers. Use this before changing the scene.',
          inputSchema: toolSchema,
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        },
        async () => ({ content: [], structuredContent: { scene: sceneDescription() } }),
      );

      app.registerTool(
        'studio_get_object',
        {
          description:
            'Read one object of the current 3D scene in full: transform, size, bounds, mesh statistics, material slots, modifiers and constraints.',
          inputSchema: z.object({ name: z.string().min(1).max(120) }).strict(),
          annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        },
        async input => {
          const name = String((input as { name?: string }).name ?? '');
          return { content: [], structuredContent: { name, detail: objectDescription(name) } };
        },
      );

      app.registerTool(
        'studio_run_script',
        {
          description:
            'Run a script against the 3D studio scripting API to build or change the scene: objects, transforms, mesh edits, modifiers, materials and shader nodes, lights, cameras, keyframes, world and render settings. The script is one undo step for the user, and a script that throws is rolled back.',
          inputSchema: z
            .object({
              code: z.string().min(1).max(20000),
              description: z.string().max(200).optional(),
              dryRun: z.boolean().optional(),
            })
            .strict(),
          annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        },
        async (input, extra) => {
          const args = input as { code: string; description?: string; dryRun?: boolean };
          const result = await runSceneScript(
            args.code,
            args.description ?? 'Change the 3D scene',
            args.dryRun === true,
            extra?.mcpReq?.signal,
          );
          return { content: [], structuredContent: { result } };
        },
      );
    }

    exportChoices.splice(
      0,
      exportChoices.length,
      ...exportFormats().map(format => ({ value: format.value, zh: format.label, en: format.label })),
    );

    const editor: Editor = {
      async load(document, loadSignal) {
        const data = document.data as { bytes?: string };
        decodeProject(data.bytes ? bytesFromBase64(data.bytes) : new Uint8Array(), document.title);
        loadSignal.throwIfAborted();
      },
      async snapshot() {
        // The document data: the studio project with the scene summary beside it.
        return {
          format: 'everything-3d-project',
          version: 1,
          bytes: base64FromBytes(encodeProject()),
          summary: sceneDescription(4000),
        };
      },
      async describe(snapshot) {
        const value = (snapshot ?? {}) as { summary?: string };
        return {
          filename: currentName(),
          format: '3D scene',
          summary: value.summary ?? sceneDescription(2000),
        };
      },
      async apply(patch, unchanged) {
        const parsed = applySchema.parse(patch);
        if (!unchanged()) throw new Error('CONFLICT: The scene changed before the change was applied. Read again.');
        await runSceneScript(parsed.script, parsed.description ?? 'Change the 3D scene', parsed.dryRun === true);
        if (!unchanged()) throw new Error('CONFLICT: The scene changed while the change was applied. Read again.');
      },
      async query(input) {
        const parsed = querySchema.parse(input);
        if (parsed.kind === 'object' && parsed.name) {
          return { name: parsed.name, detail: objectDescription(parsed.name) };
        }
        return { scene: sceneDescription() };
      },
      async exportFile(format) {
        const chosen = format ?? exportChoices[0]?.value ?? 'gltf';
        const result = await exportScene(chosen);
        return {
          blob: base64FromBytes(result.bytes),
          extension: result.ext,
          mimeType: result.mime,
        };
      },
      async dispose() {
        // The studio keeps running for the page; another project moves it.
        notifyChanged = undefined;
        notifyContext = undefined;
      },
    };

    void initialDocument;
    void runAction;
    return editor;
  },
  {
    kind: 'studio3d',
    accept: '.p3d,.blend,.glb,.gltf,.obj,.fbx,.stl,.ply,.abc,.usd,.usda,.usdc,.usdz,.svg,.bvh',
    importFile: async (file, signal) => {
      const bytes = await importAsProject(file, signal);
      return {
        data: {
          format: 'everything-3d-project',
          version: 1,
          bytes: base64FromBytes(bytes),
          summary: sceneDescription(4000),
        },
      };
    },
    applySchema,
    querySchema,
    exportFormats: exportChoices,
  },
);
