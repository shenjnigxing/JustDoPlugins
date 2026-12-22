import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createExtensionZip } from './extension-zip.mjs';

const ADDON_FILES = [
  '__init__.py',
  'blender_manifest.toml',
  'bridge.py',
  'guards.py',
  'scene.py',
];

/** Package the Blender add-on so it installs with Blender's own extension flow. */
export async function buildAdditionalAssets(root, output) {
  const source = join(root, 'plugins/extensions/blender/addon');
  const files = [];
  for (const name of ADDON_FILES) {
    files.push({ name, data: await readFile(join(source, name)) });
  }
  await writeFile(join(output, 'blender_bridge.zip'), createExtensionZip(files));
  return {
    assets: ['blender_bridge.zip'],
    inputs: ADDON_FILES.map(name => `plugins/extensions/blender/addon/${name}`),
  };
}
