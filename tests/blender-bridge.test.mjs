import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { assertFreshAppBuild } from '../scripts/apps.mjs';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const SCENE = {
  blenderVersion: '4.2.0',
  filePath: 'C:/work/scene.blend',
  fileName: 'scene.blend',
  dirty: false,
  engine: 'BLENDER_EEVEE_NEXT',
  availableEngines: ['BLENDER_EEVEE_NEXT', 'CYCLES'],
  frameCurrent: 1,
  frameStart: 1,
  frameEnd: 250,
  objectCount: 2,
  visibleObjectCount: 1,
  materialCount: 1,
  collectionNames: ['Collection'],
  activeObject: 'Cube',
};

const OBJECT = {
  name: 'Cube',
  type: 'MESH',
  visible: true,
  hiddenInRender: false,
  selected: true,
  active: true,
  parent: null,
  collections: ['Collection'],
  location: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 },
  dimensions: { x: 2, y: 2, z: 2 },
  vertexCount: 8,
  polygonCount: 6,
  modifierCount: 0,
  materialNames: ['Material'],
};

function startFakeBlender({ token, rejectToken = false }) {
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    let buffer = '';
    socket.on('data', chunk => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        const request = JSON.parse(line);
        const respond = payload => socket.write(JSON.stringify(payload) + '\n');
        if (rejectToken || request.token !== token) {
          respond({
            id: request.id,
            version: 1,
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'The bridge token does not match.' },
          });
          continue;
        }
        const result = {
          ping: { blenderVersion: '4.2.0', addonVersion: '0.1.0', protocolVersion: 1, startedAt: '2026-01-01T00:00:00Z' },
          scene_summary: SCENE,
          objects_list: { objects: [OBJECT], total: 1 },
          object_detail: { ...OBJECT, modifiers: [], materialSlots: [{ name: 'Material', linked: false }], customProperties: [], dataName: 'Cube' },
          materials_list: {
            materials: [{ name: 'Material', users: 1, useNodes: true, nodeCount: 2, diffuse: [0.8, 0.8, 0.8, 1] }],
            total: 1,
          },
          node_tree_summary: { name: 'Material', kind: 'material', nodes: [], links: [] },
          capture_viewport: {
            source: request.params?.source ?? 'viewport',
            width: request.params?.width ?? 960,
            height: request.params?.height ?? 600,
            mimeType: 'image/png',
            data: PNG.toString('base64'),
            bytes: PNG.length,
          },
          apply_operations: {
            results: [{ operation: { type: 'set_active_object', name: 'Cube' }, applied: true, message: 'Made Cube active.' }],
          },
          save_file: { path: 'C:/work/scene.blend', saved: true },
          export_gltf: { path: 'C:/work/scene.glb', exported: true },
        }[request.command] ?? {};
        respond({ id: request.id, version: 1, ok: true, result });
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        port,
        descriptor: { version: 1, port, token, startedAt: new Date().toISOString(), pid: process.pid },
        close: () =>
          new Promise(done => {
            for (const socket of sockets) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}

let directory;
let descriptorPath;
const clients = [];

before(async () => {
  await assertFreshAppBuild('blender');
  directory = await mkdtemp(join(tmpdir(), 'blender-bridge-'));
  descriptorPath = join(directory, 'bridge.json');
});

after(async () => {
  for (const instance of clients) await instance.close().catch(() => undefined);
  await rm(directory, { recursive: true, force: true });
});

async function connect(descriptor) {
  await writeFile(descriptorPath, JSON.stringify(descriptor));
  const instance = new Client({ name: 'Blender bridge fixture', version: '1' });
  clients.push(instance);
  await instance.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve('plugins', 'extensions', 'blender', 'dist', 'server.cjs')],
      env: { PLUGIN_DATA: directory, BLENDER_BRIDGE_DESCRIPTOR: descriptorPath },
      stderr: 'pipe',
    }),
  );
  return instance;
}

test('the built server publishes the Blender tools and its UI resource', async () => {
  const fake = await startFakeBlender({ token: 'token-token-token-token-token-1234' });
  const client = await connect(fake.descriptor);
  const { tools } = await client.listTools();
  const names = tools.map(tool => tool.name).sort();
  assert.deepEqual(names, [
    'apply_scene_operations',
    'blender_status',
    'capture_viewport',
    'describe_node_tree',
    'describe_object',
    'describe_scene',
    'export_gltf',
    'list_materials',
    'list_objects',
    'open_blender_editor',
    'run_blender_python',
    'save_blend_file',
  ]);
  for (const tool of tools) {
    if (!['describe_scene', 'capture_viewport', 'apply_scene_operations', 'open_blender_editor'].includes(tool.name))
      continue;
    assert.equal(typeof tool._meta?.ui?.resourceUri, 'string');
  }
  const { resources } = await client.listResources();
  assert.ok(resources.some(resource => resource.uri === 'ui://blender/app.html'));
  await fake.close();
});

test('the server reads the live scene through the bridge', async () => {
  const fake = await startFakeBlender({ token: 'token-token-token-token-token-1234' });
  const client = await connect(fake.descriptor);
  const status = await client.callTool({ name: 'blender_status', arguments: {} });
  assert.equal(status.isError, undefined);
  assert.equal(status.structuredContent.connected, true);
  assert.equal(status.structuredContent.scene.objectCount, 2);

  const scene = await client.callTool({ name: 'describe_scene', arguments: { offset: 0, limit: 10 } });
  assert.equal(scene.structuredContent.objects.length, 1);
  assert.equal(scene.structuredContent.objects[0].name, 'Cube');

  const detail = await client.callTool({ name: 'describe_object', arguments: { name: 'Cube' } });
  assert.equal(detail.structuredContent.polygonCount, 6);
  await fake.close();
});

test('a viewport capture is published as a readable PNG resource', async () => {
  const fake = await startFakeBlender({ token: 'token-token-token-token-token-1234' });
  const client = await connect(fake.descriptor);
  const capture = await client.callTool({ name: 'capture_viewport', arguments: { source: 'viewport' } });
  const uri = capture.structuredContent.preview.uri;
  assert.match(uri, /^blender:\/\/preview\//);
  const resource = await client.readResource({ uri });
  const content = resource.contents.find(entry => entry.uri === uri);
  assert.equal(content.mimeType, 'image/png');
  assert.equal(Buffer.from(content.blob, 'base64').length, PNG.length);
  await fake.close();
});

test('capture_viewport forwards requested dimensions to the bridge', async () => {
  const fake = await startFakeBlender({ token: 'token-token-token-token-token-1234' });
  const client = await connect(fake.descriptor);
  const result = await client.callTool({
    name: 'capture_viewport',
    arguments: { source: 'camera', width: 800, height: 450 },
  });
  assert.equal(result.structuredContent.preview.source, 'camera');
  assert.equal(result.structuredContent.preview.width, 800);
  assert.equal(result.structuredContent.preview.height, 450);
  await fake.close();
});

test('whitelisted edits and writes report their own result', async () => {
  const fake = await startFakeBlender({ token: 'token-token-token-token-token-1234' });
  const client = await connect(fake.descriptor);
  const applied = await client.callTool({
    name: 'apply_scene_operations',
    arguments: { operations: [{ type: 'set_active_object', name: 'Cube' }] },
  });
  assert.equal(applied.structuredContent.results[0].applied, true);

  const saved = await client.callTool({ name: 'save_blend_file', arguments: {} });
  assert.equal(saved.structuredContent.saved, true);

  const exported = await client.callTool({
    name: 'export_gltf',
    arguments: { path: 'C:/work/scene.glb' },
  });
  assert.equal(exported.structuredContent.exported, true);
  await fake.close();
});

test('a bridge that rejects the token produces a readable failure', async () => {
  const fake = await startFakeBlender({ token: 'a-different-token-a-different-token', rejectToken: true });
  const client = await connect(fake.descriptor);
  const result = await client.callTool({ name: 'blender_status', arguments: {} });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /token does not match/i);
  await fake.close();
});

test('a missing bridge reports that Blender is not reachable', async () => {
  await writeFile(descriptorPath, JSON.stringify({ version: 1, port: 1, token: 'x'.repeat(32), startedAt: new Date().toISOString(), pid: 1 }));
  const client = await connect({ version: 1, port: 1, token: 'x'.repeat(32), startedAt: new Date().toISOString(), pid: 1 });
  const result = await client.callTool({ name: 'blender_status', arguments: {} });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /bridge|Blender/i);
});

test('a missing descriptor reports that the add-on is not running', async () => {
  await rm(descriptorPath, { force: true });
  const client = await connect({ version: 1, port: 1, token: 'x'.repeat(32), startedAt: new Date().toISOString(), pid: 1 });
  await rm(descriptorPath, { force: true });
  const result = await client.callTool({ name: 'blender_status', arguments: {} });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /add-on|bridge is not running/i);
});
