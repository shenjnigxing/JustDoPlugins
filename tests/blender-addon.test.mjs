import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';

import { assertFreshAppBuild } from '../scripts/apps.mjs';

const run = promisify(execFile);

const ADDON = 'plugins/extensions/blender/addon';
const ADDON_FILES = [
  '__init__.py',
  'blender_manifest.toml',
  'bridge.py',
  'guards.py',
  'scene.py',
];

function manifestValue(manifest, key) {
  const match = manifest.match(new RegExp('^' + key + ' = "(.*)"$', 'm'));
  return match?.[1];
}

function listZipEntries(buffer) {
  let end = -1;
  for (let index = buffer.length - 22; index >= 0; index--) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      end = index;
      break;
    }
  }
  assert.ok(end >= 0, 'The add-on package has no end-of-central-directory record.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let index = 0; index < count; index++) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50, 'Invalid central directory header.');
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressedSize = buffer.readUInt32LE(localOffset + 18);
    const method = buffer.readUInt16LE(localOffset + 8);
    const payload = buffer.subarray(dataStart, dataStart + compressedSize);
    entries.push({ name, data: method === 8 ? inflateRawSync(payload) : payload });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

test('the Blender add-on manifest declares a valid extension', async () => {
  const manifest = await readFile(join(ADDON, 'blender_manifest.toml'), 'utf8');
  assert.equal(manifestValue(manifest, 'schema_version'), '1.0.0');
  assert.match(manifestValue(manifest, 'id'), /^[a-z][a-z0-9_]*$/);
  assert.match(manifestValue(manifest, 'version'), /^\d+\.\d+\.\d+$/);
  assert.equal(manifestValue(manifest, 'type'), 'add-on');
  assert.match(manifestValue(manifest, 'blender_version_min'), /^\d+\.\d+\.\d+$/);
  assert.ok(manifestValue(manifest, 'name'));
  assert.ok(manifestValue(manifest, 'maintainer'));
  assert.ok(manifestValue(manifest, 'tagline').length <= 64);
  assert.match(manifest, /license = \["SPDX:[^"]+"\]/);
  assert.match(manifest, /tags = \[[^\]]+\]/);
  const minimum = manifestValue(manifest, 'blender_version_min').split('.').map(Number);
  assert.ok(
    minimum[0] > 4 || (minimum[0] === 4 && minimum[1] >= 2),
    'The extension format requires Blender 4.2 or newer.',
  );
});

test('arbitrary Python execution is disabled until the user opts in', async () => {
  const preferences = await readFile(join(ADDON, '__init__.py'), 'utf8');
  const bridge = await readFile(join(ADDON, 'bridge.py'), 'utf8');
  assert.match(preferences, /allow_python_execution:\s*BoolProperty\([\s\S]*?default=False/);
  assert.match(preferences, /layout\.prop\(self, "allow_python_execution"\)/);
  assert.match(bridge, /getattr\(preferences, "allow_python_execution", False\)/);
  assert.match(bridge, /Arbitrary Python execution is disabled/);
});

test('the Blender add-on sources are valid Python', async () => {
  const files = ADDON_FILES.filter(name => name.endsWith('.py')).map(name => resolve(ADDON, name));
  const script = [
    'import sys, pathlib',
    'for path in sys.argv[1:]:',
    '    source = pathlib.Path(path).read_text(encoding="utf-8")',
    '    compile(source, path, "exec")',
    'print("ok")',
  ].join('\n');
  const { stdout } = await run('python', ['-c', script, ...files], { windowsHide: true });
  assert.match(stdout, /ok/);
});

test('the built package carries every add-on file unchanged', async () => {
  await assertFreshAppBuild('blender');
  const archive = await readFile(resolve('plugins/extensions/blender/dist/blender_bridge.zip'));
  const entries = listZipEntries(archive);
  assert.deepEqual(entries.map(entry => entry.name).sort(), [...ADDON_FILES].sort());
  for (const entry of entries) {
    const source = await readFile(join(ADDON, entry.name));
    assert.deepEqual(entry.data, source, 'The packaged file does not match its source: ' + entry.name);
  }
});
