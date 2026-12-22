import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const manifestUrl = new URL('../plugins/extensions/echarts/openclaw.plugin.json', import.meta.url);

test('ECharts binds the host persistent data directory to its MCP child process', async () => {
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  const server = manifest.mcpServers?.echarts;

  assert.ok(server, 'ECharts must declare its MCP server');
  assert.deepEqual(server.env, { PLUGIN_DATA: '${PLUGIN_DATA}' });
  assert.deepEqual(server.args, ['./dist/server.cjs']);

  const schema = manifest.configSchema;
  assert.equal(schema?.type, 'object');
  assert.equal(schema?.additionalProperties, false);
  assert.deepEqual(schema?.properties?.dataDirectory, {
    type: 'string',
    minLength: 1,
    maxLength: 4096,
    pattern: '^(?:[A-Za-z]:[\\\\/]|/|\\\\\\\\)',
    description: 'Absolute persistent directory supplied by the host plugin data SDK.',
  });
});
