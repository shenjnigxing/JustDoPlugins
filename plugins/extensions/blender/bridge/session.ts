import { readdir, readFile } from 'node:fs/promises';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import {
  type BridgeInfo,
  type NodeTreeSummary,
  nodeTreeSummarySchema,
  type ObjectDetail,
  objectDetailSchema,
  type ObjectSummary,
  objectSummarySchema,
  type SceneOperation,
  type SceneOperationResult,
  sceneOperationResultSchema,
  type SceneSummary,
  sceneSummarySchema,
  type ViewportPreview,
  viewportPreviewSchema,
} from '../scene-model';
import { BlenderBridgeClient } from './client';
import { BRIDGE_DEFAULT_PORT, BridgeError } from './protocol';

/** Descriptor the Blender add-on publishes so the server can find the socket. */
export const bridgeDescriptorSchema = z.object({
  version: z.literal(1),
  port: z.number().int().positive().max(65535),
  token: z.string().min(16).max(256),
  startedAt: z.string().min(1).max(64),
  pid: z.number().int().positive(),
});
export type BridgeDescriptor = z.infer<typeof bridgeDescriptorSchema>;

function sanitizeUser(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64) || 'user';
}

/** The add-on writes this file into the OS temporary directory. */
export function bridgeDescriptorPath(): string {
  // An explicit path keeps isolated runs and tests deterministic.
  const configured = process.env['BLENDER_BRIDGE_DESCRIPTOR'];
  if (configured) return configured;
  let user = 'user';
  try {
    user = sanitizeUser(userInfo().username);
  } catch {
    user = 'user';
  }
  return join(tmpdir(), `blender-bridge-${user}.json`);
}

async function parseDescriptor(raw: string): Promise<BridgeDescriptor | undefined> {
  try {
    const parsed = bridgeDescriptorSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export async function readBridgeDescriptor(): Promise<BridgeDescriptor | undefined> {
  try {
    const raw = await readFile(bridgeDescriptorPath(), 'utf8');
    const parsed = await parseDescriptor(raw);
    if (parsed) return parsed;
  } catch {
    // Fall through to the temporary directory scan below.
  }
  // The add-on and the server may disagree on the user name of the machine.
  // Fall back to the newest descriptor that the add-on published.
  try {
    const entries = await readdir(tmpdir(), { withFileTypes: true });
    const candidates = entries
      .filter(entry => entry.isFile() && /^blender-bridge-.+\.json$/.test(entry.name))
      .map(entry => join(tmpdir(), entry.name));
    let best: BridgeDescriptor | undefined;
    let bestTime = 0;
    for (const candidate of candidates) {
      const descriptor = await parseDescriptor(await readFile(candidate, 'utf8')).catch(() => undefined);
      if (!descriptor) continue;
      const started = Date.parse(descriptor.startedAt);
      const time = Number.isFinite(started) ? started : 0;
      if (!best || time > bestTime) {
        best = descriptor;
        bestTime = time;
      }
    }
    return best;
  } catch {
    return undefined;
  }
}

/**
 * Typed access to the running Blender session.
 *
 * The MCP server owns this session; the App never talks to Blender directly.
 */
export class BlenderSession {
  private client: BlenderBridgeClient | undefined;

  constructor(private readonly descriptor?: BridgeDescriptor) {}

  get available(): boolean {
    return this.descriptor !== undefined;
  }

  get connection(): BridgeDescriptor | undefined {
    return this.descriptor;
  }

  private async bridge(): Promise<BlenderBridgeClient> {
    if (!this.descriptor)
      throw new BridgeError(
        'unavailable',
        'No Blender bridge is running. Enable the bridge in the Blender add-on preferences.',
      );
    this.client ??= new BlenderBridgeClient({
      host: '127.0.0.1',
      port: this.descriptor.port,
      token: this.descriptor.token,
    });
    return this.client;
  }

  private async call(
    command: string,
    params: Record<string, unknown> = {},
    options: { readOnly?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const client = await this.bridge();
    try {
      return await client.request(command, params, { readOnly: options.readOnly });
    } catch (error) {
      if (error instanceof BridgeError && error.kind === 'closed' && options.readOnly) {
        // A read-only call may be retried once on a fresh connection.
        this.client?.close();
        this.client = undefined;
        const retry = await this.bridge();
        return retry.request(command, params, { readOnly: true });
      }
      throw error;
    }
  }

  async info(): Promise<BridgeInfo> {
    const result = await this.call('ping', {}, { readOnly: true });
    return z
      .object({
        blenderVersion: z.string(),
        addonVersion: z.string(),
        protocolVersion: z.number().int(),
        startedAt: z.string(),
      })
      .parse(result);
  }

  async sceneSummary(): Promise<SceneSummary> {
    const result = await this.call('scene_summary', {}, { readOnly: true });
    return sceneSummarySchema.parse(result);
  }

  async objects(offset = 0, limit = 200): Promise<{ objects: ObjectSummary[]; total: number }> {
    const result = await this.call(
      'objects_list',
      { offset: Math.max(0, Math.trunc(offset)), limit: Math.min(500, Math.max(1, Math.trunc(limit))) },
      { readOnly: true },
    );
    return {
      objects: z.array(objectSummarySchema).parse(result.objects ?? []),
      total: z.number().int().nonnegative().parse(result.total ?? 0),
    };
  }

  async objectDetail(name: string): Promise<ObjectDetail> {
    const result = await this.call('object_detail', { name }, { readOnly: true });
    return objectDetailSchema.parse(result);
  }

  async materials(offset = 0, limit = 200): Promise<{ materials: unknown[]; total: number }> {
    const result = await this.call(
      'materials_list',
      { offset: Math.max(0, Math.trunc(offset)), limit: Math.min(500, Math.max(1, Math.trunc(limit))) },
      { readOnly: true },
    );
    return {
      materials: z.array(z.unknown()).parse(result.materials ?? []),
      total: z.number().int().nonnegative().parse(result.total ?? 0),
    };
  }

  async nodeTree(name: string): Promise<NodeTreeSummary> {
    const result = await this.call('node_tree_summary', { name }, { readOnly: true });
    return nodeTreeSummarySchema.parse(result);
  }

  async preview(
    source: 'viewport' | 'camera',
    width = 960,
    height = 600,
  ): Promise<ViewportPreview> {
    const result = await this.call(
      'capture_viewport',
      { source, width, height },
      { readOnly: true },
    );
    return viewportPreviewSchema.parse(result);
  }

  async applyOperations(operations: SceneOperation[]): Promise<SceneOperationResult[]> {
    const result = await this.call('apply_operations', { operations });
    return z.array(sceneOperationResultSchema).parse(result.results ?? []);
  }

  async runPython(code: string): Promise<{ result: unknown }> {
    const result = await this.call('run_python', { code });
    return { result: result.result ?? null };
  }

  async saveFile(path?: string): Promise<{ path: string; saved: boolean }> {
    const result = await this.call('save_file', path ? { path } : {});
    return {
      path: z.string().parse(result.path),
      saved: z.boolean().parse(result.saved),
    };
  }

  async exportGltf(path: string): Promise<{ path: string; exported: boolean }> {
    const result = await this.call('export_gltf', { path });
    return {
      path: z.string().parse(result.path),
      exported: z.boolean().parse(result.exported),
    };
  }

  close(): void {
    this.client?.close();
    this.client = undefined;
  }
}

export { BRIDGE_DEFAULT_PORT };
