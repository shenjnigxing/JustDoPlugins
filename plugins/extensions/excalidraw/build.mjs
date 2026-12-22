import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// The Xiaolai family holds the CJK glyphs and is intentionally not shipped.
const FONT_FAMILIES = [
  'Assistant',
  'Cascadia',
  'ComicShanns',
  'Excalifont',
  'Liberation',
  'Lilita',
  'Nunito',
  'Virgil',
];

/**
 * The Excalidraw board can import Mermaid diagrams on paste. That optional
 * renderer pulls in Mermaid, KaTeX and Cytoscape, so the offline board ships a
 * small stub instead of unused third-party code.
 */
const stubMermaid = {
  name: 'stub-mermaid',
  setup(builder) {
    builder.onResolve({ filter: /^@excalidraw\/mermaid-to-excalidraw$/ }, args => ({
      path: args.path,
      namespace: 'stub-mermaid',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'stub-mermaid' }, () => ({
      contents:
        "export const parseMermaidToExcalidraw = async () => { throw new Error('Mermaid import is unavailable in the offline sketch board.'); };",
      loader: 'js',
    }));
  },
};

/**
 * The board keeps a public CDN fallback for its fonts. The offline board serves
 * every shipped font from the loopback origin, so the fallback is rewritten to
 * an address that the host policy blocks.
 */
const OFFLINE_FONT_FALLBACK = 'http://127.0.0.1:1/';

/**
 * The package publishes its stylesheet only under the development and
 * production conditions, so the production stylesheet is resolved explicitly.
 */
const resolveStyles = {
  name: 'excalidraw-styles',
  setup(builder) {
    builder.onResolve({ filter: /^@excalidraw\/excalidraw\/index\.css$/ }, () => ({
      path: path.join(packageRoot('@excalidraw/excalidraw'), 'dist', 'prod', 'index.css'),
    }));
  },
};

export function browserPlugins() {
  return [
    stubMermaid,
    resolveStyles,
    {
      name: 'offline-font-fallback',
      setup(builder) {
        builder.onLoad(
          { filter: /[\\/]@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/].*\.js$/ },
          async args => {
            const contents = await fs.promises.readFile(args.path, 'utf8');
            let rewritten = contents.split('https://esm.sh/').join(OFFLINE_FONT_FALLBACK);
            // Social share templates embed third-party scripts and stylesheets.
            // The offline board never loads them, so they point at a blocked
            // address instead of a public origin.
            rewritten = rewritten.replace(
              /(src|href)=(\\?"?)https:\/\//g,
              (_, attribute, quote) => `${attribute}=${quote}${OFFLINE_FONT_FALLBACK}`,
            );
            if (rewritten === contents) return undefined;
            return { contents: rewritten, loader: 'js' };
          },
        );
      },
    },
  ];
}

/** Locate an installed package root without depending on its export map. */
function packageRoot(name) {
  try {
    return path.dirname(require.resolve(`${name}/package.json`));
  } catch {
    let directory = path.dirname(require.resolve(name));
    for (let depth = 0; depth < 8; depth++) {
      const manifest = path.join(directory, 'package.json');
      if (fs.existsSync(manifest)) {
        const parsed = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        if (parsed.name === name) return directory;
      }
      directory = path.dirname(directory);
    }
    throw new Error(`Cannot resolve the installed package ${name}.`);
  }
}

export async function buildAdditionalAssets(root, output) {
  const source = path.join(packageRoot('@excalidraw/excalidraw'), 'dist', 'prod', 'fonts');
  const target = path.join(output, 'excalidraw', 'fonts');
  fs.mkdirSync(target, { recursive: true });
  const assets = [];
  const inputs = [];
  for (const family of FONT_FAMILIES) {
    const directory = path.join(source, family);
    if (!fs.existsSync(directory)) throw new Error(`Missing bundled font family: ${family}`);
    for (const file of fs.readdirSync(directory)) {
      if (!file.endsWith('.woff2')) continue;
      const from = path.join(directory, file);
      const to = path.join(target, family, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      assets.push(path.posix.join('excalidraw', 'fonts', family, file));
      inputs.push(from);
    }
  }
  return { assets, inputs };
}
