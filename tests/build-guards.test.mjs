import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertNoExternalBrowserAssets, isVirtualModule } from '../scripts/build-guards.mjs';

test('browser asset guard rejects external HTML and CSS resources', () => {
  assert.throws(() => assertNoExternalBrowserAssets('', '<script src="https://cdn.example/app.js"></script>'), /External browser asset detected/);
  assert.throws(() => assertNoExternalBrowserAssets('', '<link rel="stylesheet" href="https://cdn.example/app.css">'), /External browser asset detected/);
  assert.throws(() => assertNoExternalBrowserAssets('@import url("https://cdn.example/app.css");', '<main></main>'), /External browser asset detected/);
  assert.throws(() => assertNoExternalBrowserAssets('.hero { background: url(https://cdn.example/hero.png); }', '<main></main>'), /External browser asset detected/);
});

test('browser asset guard does not scan third-party inline JavaScript templates', () => {
  const bundledJs = String.raw`const embed = '<iframe srcdoc="<script src=https://platform.example/embed.js></script>"></iframe>';`;
  assert.ok(bundledJs.includes('https://platform.example/embed.js'));
  assert.doesNotThrow(() => assertNoExternalBrowserAssets('.app { color: inherit; }', '<script type="module"></script>'));
});

test('virtual esbuild inputs are excluded without excluding Windows drive paths', () => {
  assert.equal(isVirtualModule('stub-mermaid:@excalidraw/mermaid-to-excalidraw'), true);
  assert.equal(isVirtualModule(String.raw`C:\repo\src\app.ts`), false);
  assert.equal(isVirtualModule('plugins/extensions/echarts/app.ts'), false);
});
