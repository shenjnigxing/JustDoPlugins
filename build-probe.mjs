import { build } from 'esbuild';
import { browserPlugins } from './plugins/extensions/excalidraw/build.mjs';

const result = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['plugins/extensions/excalidraw/app.ts'],
  bundle: true,
  write: false,
  outfile: 'app.js',
  format: 'esm',
  platform: 'browser',
  target: 'chrome132',
  minify: true,
  loader: { '.wasm': 'base64', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { __APP_VERSION__: JSON.stringify('0.1.0'), 'process.env.NODE_ENV': '"production"' },
  metafile: true,
  plugins: browserPlugins(),
});
const js = result.outputFiles.find(file => file.path.endsWith('.js')).text;
const pattern = /<(?:script|link)[^>]+(?:src|href)=["']https?:/i;
let match;
let count = 0;
while ((match = pattern.exec(js))) {
  count++;
  if (count <= 6) console.log('---', JSON.stringify(js.slice(Math.max(0, match.index - 160), match.index + 160)));
}
console.log('total matches in js:', count);
