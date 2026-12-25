import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { assertFreshAppBuild, discoverApps } from '../scripts/apps.mjs';
import { verifyAppContract } from './app-contract-checks.mjs';
import { listenLoopback } from './loopback-host.mjs';

const apps = await discoverApps();
const bundle = async file =>
  (
    await build({
      entryPoints: [file],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
    })
  ).outputFiles[0].text;
const host = await bundle('tests/app-contract-host.ts');
const counterexample = await bundle('tests/fixtures/header-app.ts');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});

async function open(wrapper, search = '') {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (path === '/host.js' || path === '/counterexample.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(path === '/host.js' ? host : counterexample);
    } else if (path === '/wrapper') {
      res.setHeader('Content-Type', 'text/html');
      res.end(wrapper);
    } else if (path === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        '<style>html,body{height:100%;margin:0}iframe{border:0;width:100%;height:100%}</style><iframe></iframe><script type="module" src="/host.js"></script>',
      );
    } else res.writeHead(404).end();
  });
  await listenLoopback(server);
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  const errors = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || ['data:', 'blob:'].includes(url.protocol))
      return route.continue();
    errors.push(`Unexpected public request: ${url.origin}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const close = async () => {
    await context.close();
    await new Promise(resolve => server.close(resolve));
  };
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/${search}`);
    await page.waitForFunction(() => globalThis.appCapabilities, undefined, { timeout: 45000 });
    let frame;
    for (const candidate of page.frames())
      if (await candidate.locator('[data-app-toolbar]').count()) frame = candidate;
    assert.ok(frame, 'Registered App must expose the presentation contract DOM markers');
    return { page, frame, errors, close };
  } catch (error) {
    await close();
    throw error;
  }
}

for (const name of apps) {
  test(
    `${name}: built App satisfies the required presentation contract`,
    { timeout: 90000 },
    async () => {
      await assertFreshAppBuild(name);
      const directory = await mkdtemp(join(tmpdir(), 'app-contract-'));
      const client = new Client({ name: 'App conformance fixture', version: '1' });
      try {
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: [resolve('plugins', 'extensions', name, 'dist/server.cjs')],
            env: { PLUGIN_DATA: directory },
            stderr: 'pipe',
          }),
        );
        const serverInfo = client.getServerVersion();
        assert.equal(serverInfo?.name, name, 'The advertised server name matches the extension identity');
        const { resources } = await client.listResources();
        const uiResources = resources.filter(item => item.mimeType === 'text/html;profile=mcp-app');
        assert.ok(uiResources.length, 'Registered App must publish an actual UI resource');
        const { tools } = await client.listTools();
        const icons = [...(serverInfo.icons ?? []), ...tools.flatMap(tool => tool.icons ?? [])];
        const iconSources = [...new Set(icons.map(icon => icon.src))];
        for (const src of iconSources) {
          assert.match(src, /^data:image\/(?:png|jpeg|gif|webp|svg\+xml)(?:;charset=utf-8)?(?:;base64)?,/i);
          assert.ok(src.length <= 2048, 'The data URI fits the launcher icon budget');
        }
        const uiTools = tools.filter(tool => typeof tool._meta?.ui?.resourceUri === 'string');
        assert.ok(uiTools.length, 'Registered App must expose a tool connected to its UI');
        for (const tool of uiTools) {
          assert.ok(
            uiResources.some(resource => resource.uri === tool._meta.ui.resourceUri),
            'Every App tool must refer to a published UI resource',
          );
        }
        for (const resource of uiResources) {
          const result = await client.readResource({ uri: resource.uri });
          const content = result.contents.find(
            item =>
              item.uri === resource.uri &&
              item.mimeType === resource.mimeType &&
              typeof item.text === 'string',
          );
          assert.ok(content, 'App resource must return matching HTML content and MIME');
          const html = content.text;
          const fixture = await open(html);
          try {
            const sizes = await fixture.page.evaluate(async sources => Promise.all(sources.map(async src => {
              const image = new Image();
              image.src = src;
              await image.decode();
              return [image.naturalWidth, image.naturalHeight];
            })), iconSources);
            assert.ok(sizes.every(([width, height]) => width > 0 && height > 0), 'Declared icons decode in Chrome');
            await verifyAppContract(fixture.page, fixture.frame);
            for (const [action, label] of [['save', 'Save'], ['saveCopy', 'Save copy']]) {
              const button = fixture.frame.locator(`[data-app-toolbar] button[data-action="${action}"]`);
              assert.equal(await button.getAttribute('aria-label'), label);
              assert.equal(await button.getAttribute('title'), label);
              assert.equal(await button.textContent(), '', `${label} should fit the icon toolbar`);
              assert.equal(await button.locator('svg').count(), 1);
              assert.equal(await button.evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
            }
            assert.deepEqual(fixture.errors, []);
            if (name === 'echarts') {
              const created = await client.callTool({
                name: 'create_chart',
                arguments: {
                  title: 'Revenue by quarter',
                  chartType: 'bar',
                  categories: ['Q1', 'Q2'],
                  series: [{ name: 'Online', data: [10, 20] }],
                },
              });
              assert.equal(created.isError, undefined);
              await fixture.page.evaluate(result => globalThis.sendToolResult(result), created);
              await fixture.frame.locator('#chart canvas').waitFor({ state: 'attached' });
              await fixture.frame.locator('#status').filter({ hasText: 'Chart loaded' }).waitFor();

              const tableButton = fixture.frame.locator('[data-action="table"]');
              await tableButton.click();
              assert.equal(await tableButton.getAttribute('aria-pressed'), 'true');
              assert.equal(await fixture.frame.locator('#data-table tr').count(), 3);
              await fixture.frame.locator('[data-type="line"]').click();
              assert.equal(await fixture.frame.locator('[data-type="line"]').getAttribute('aria-pressed'), 'true');
              const legendButton = fixture.frame.locator('[data-action="legend"]');
              await legendButton.click();
              assert.equal(await legendButton.getAttribute('aria-pressed'), 'false');
              await fixture.frame.locator('[data-action="theme"]').click();
              assert.equal(await fixture.frame.locator('body').getAttribute('data-theme'), 'dark');

              await fixture.frame.locator('[data-action="rename"]').click();
              await fixture.frame.locator('#rename-dialog').waitFor({ state: 'visible' });
              await fixture.frame.locator('#rename-input').fill('');
              await fixture.frame.locator('#rename-dialog button[value="cancel"]').click();
              await fixture.frame.locator('#rename-dialog').waitFor({ state: 'hidden' });
              assert.equal(await fixture.frame.locator('[data-app-title]').inputValue(), 'Revenue by quarter');
              await fixture.frame.locator('[data-action="rename"]').click();
              await fixture.frame.locator('#rename-input').fill('Revenue revised');
              await fixture.frame.locator('#rename-dialog button[value="save"]').click();
              assert.equal(await fixture.frame.locator('[data-app-title]').inputValue(), 'Revenue revised');
              assert.match(await fixture.frame.locator('#status').textContent(), /Unsaved changes/);

              await fixture.frame.locator('[data-action="save"]').click();
              await fixture.frame.locator('#status').filter({ hasText: 'Changes saved' }).waitFor();
              await fixture.frame.locator('[data-action="saveCopy"]').click();
              await fixture.frame.locator('#status').filter({ hasText: 'Saved as a new chart' }).waitFor();
              const toolCalls = await fixture.page.evaluate(() => globalThis.toolCalls);
              assert.ok(toolCalls.some(call => call.name === 'update_chart' && call.arguments?.title === 'Revenue revised'));
              assert.ok(toolCalls.some(call => call.name === 'create_chart'));

              await fixture.frame.locator('[data-action="png"]').click();
              await fixture.page.waitForFunction(() => globalThis.downloads?.length >= 1);
              const png = await fixture.page.evaluate(() => globalThis.downloads[0]);
              assert.equal(png.contents[0].resource.mimeType, 'image/png');
              assert.match(png.contents[0].resource.blob, /^[A-Za-z0-9+/=]+$/);

              await fixture.frame.locator('[data-action="svg"]').click();
              await fixture.page.waitForFunction(() => globalThis.downloads?.length >= 2);
              const svg = await fixture.page.evaluate(() => globalThis.downloads[1]);
              assert.equal(svg.contents[0].resource.mimeType, 'image/svg+xml');
              assert.match(svg.contents[0].resource.text, /<svg[\s>]/);

              await fixture.page.evaluate(() => globalThis.updateContext({ locale: 'zh-CN' }));
              await fixture.frame.locator('[data-type="bar"]').filter({ hasText: '柱状图' }).waitFor();
              assert.equal(await fixture.frame.locator('[data-action="save"]').getAttribute('aria-label'), '保存');
              assert.deepEqual(fixture.errors, []);
            }
          } finally {
            await fixture.close();
          }
          for (const hostVersion of ['none', '2']) {
            const legacy = await open(html, `?hostVersion=${hostVersion}`);
            try {
              await legacy.page.evaluate(() =>
                globalThis.updateContext({
                  'ui/shared-header': { height: 44, left: 100, right: 80 },
                }),
              );
              await legacy.frame.evaluate(
                () =>
                  new Promise(resolve =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                  ),
              );
              assert.equal(
                await legacy.frame.locator('[data-app-title]').isVisible(),
                true,
                'Unsupported hosts must keep a complete standalone toolbar',
              );
              assert.equal(
                await legacy.frame.evaluate(() =>
                  document.documentElement.hasAttribute('data-shared-header'),
                ),
                false,
              );
              assert.deepEqual(legacy.errors, []);
            } finally {
              await legacy.close();
            }
          }
        }
      } finally {
        await client.close();
        assert.equal(dirname(directory), tmpdir());
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
}

for (const [failure, reason] of [
  ['no-capability', /advertise/],
  ['declaration-only', /apply the shared layout/],
  ['no-reset', /restore the standalone title/],
  ['shrunk-content', /must not move the editor/],
]) {
  test(`App gate rejects ${failure}`, async () => {
    const fixture = await open(
      '<script type="module" src="/counterexample.js"></script>',
      `?failure=${failure}`,
    );
    try {
      await assert.rejects(() => verifyAppContract(fixture.page, fixture.frame), reason);
    } finally {
      await fixture.close();
    }
  });
}
