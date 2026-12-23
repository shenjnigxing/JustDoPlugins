import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const pluginRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(pluginRoot, '..', '..', '..');
const studio = 'plugins/extensions/studio3d/vendor/everything-3d/src';
const bridge = join(pluginRoot, 'worker-bridge.ts');

/**
 * Worker entries run off the main thread. They are bundled here and inlined
 * into the application, which starts them from blob URLs.
 */
const WORKERS = [
  ['volume/vdbworker', `${studio}/volume/vdbworker.ts`],
  ['tracking/worker', `${studio}/tracking/worker.ts`],
  ['tracking/solve/worker', `${studio}/tracking/solve/worker.ts`],
];

const loaders = {
  '.wasm': 'base64',
  '.woff': 'dataurl',
  '.woff2': 'dataurl',
  '.ttf': 'dataurl',
  '.svg': 'dataurl',
  '.png': 'dataurl',
};

/**
 * The upstream studio was built with Vite, which understands two import
 * suffixes esbuild does not know: `?url` (an asset URL) and `?raw` (file
 * contents as text). Both are resolved here; the assets keep the build's
 * inlining loaders, so nothing is fetched at runtime.
 */
function viteQueries() {
  return {
    name: 'studio3d-vite-queries',
    setup(builder) {
      builder.onResolve({ filter: /\?raw$/ }, async args => {
        const resolved = await builder.resolve(args.path.replace(/\?raw$/, ''), {
          kind: args.kind,
          resolveDir: args.resolveDir,
          importer: args.importer,
        });
        return { path: resolved.path, namespace: 'studio3d-raw' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'studio3d-raw' }, async args => ({
        contents: await readFile(args.path, 'utf8'),
        loader: 'text',
      }));
      builder.onResolve({ filter: /\?url$/ }, async args => {
        const resolved = await builder.resolve(args.path.replace(/\?url$/, ''), {
          kind: args.kind,
          resolveDir: args.resolveDir,
          importer: args.importer,
        });
        return { path: resolved.path };
      });
    },
  };
}

/** One worker entry, bundled on its own so it can run as a module worker. */
async function bundleWorker(entry) {
  const result = await build({
    absWorkingDir: repositoryRoot,
    entryPoints: [entry],
    bundle: true,
    write: false,
    outfile: 'worker.js',
    format: 'esm',
    platform: 'browser',
    target: 'chrome132',
    minify: true,
    loader: loaders,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [viteQueries()],
    logLevel: 'silent',
  });
  return result.outputFiles.find(file => file.path.endsWith('.js')).text;
}

export function browserPlugins() {
  const sources = new Map();
  return [
    viteQueries(),
    {
      name: 'studio3d-workers',
      setup(builder) {
        builder.onStart(async () => {
          for (const [name, entry] of WORKERS) sources.set(name, await bundleWorker(entry));
        });
        builder.onResolve({ filter: /^studio3d-worker:(.+)$/ }, args => ({
          path: args.path.slice('studio3d-worker:'.length),
          namespace: 'studio3d-worker',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'studio3d-worker' }, args => {
          const source = sources.get(args.path);
          if (!source) throw new Error(`Unknown studio worker: ${args.path}`);
          return {
            contents:
              `import { registerWorkerSource } from './worker-bridge.ts';\n` +
              `registerWorkerSource(${JSON.stringify(args.path)}, ${JSON.stringify(source)});\n`,
            loader: 'js',
            resolveDir: pluginRoot,
          };
        });
      },
    },
  ];
}

export async function buildAdditionalAssets(root, output) {
  // The upstream licence and attribution files travel with the plugin.
  const notices = ['vendor/everything-3d/LICENSE', 'vendor/everything-3d/THIRD_PARTY_NOTICES.md'];
  const assets = [];
  for (const file of notices) {
    const target = file.replace('vendor/everything-3d/', 'upstream-');
    await (await import('node:fs/promises')).copyFile(join(root, 'plugins/extensions/studio3d', file), join(output, target));
    assets.push(target);
  }
  return { assets, inputs: [] };
}
