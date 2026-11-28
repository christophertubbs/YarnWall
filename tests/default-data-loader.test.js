import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

import {loadDefaultSourceData, loadGraphDocument} from '../src/default-data.js';

const fixture = readFileSync(new URL('../public/data/default_jgf_data.json', import.meta.url), 'utf8');

test('the default fetch requests the migrated public sample', async () => {
  const data = await loadDefaultSourceData(async url => {
    assert.equal(url, './data/default_jgf_data.json');
    return {ok: true, text: async () => fixture};
  });
  assert.equal(data.graphs[0].nodes.length, 115);
  assert.ok(data.graphs[0].nodes[0].metadata.description);
  assert.ok(data.graphs[0].links[0].metadata.description);
  assert.deepEqual(data.warnings, []);
});

test('HTTP failures are reported before parsing the response', async () => {
  await assert.rejects(loadDefaultSourceData(async () => ({
    ok: false,
    status: 404,
    text: async () => assert.fail('Do not parse an HTTP error as graph data')
  })), /404/);
});

test('network, JSON and JGF shape errors are reported to callers', async () => {
  await assert.rejects(loadDefaultSourceData(async () => { throw new Error('Network unavailable'); }), /Network unavailable/);
  await assert.rejects(loadGraphDocument('fixture', {}, async () => ({ok: true, text: async () => '{'})), /malformed JSON/);
  await assert.rejects(loadGraphDocument('fixture', {}, async () => ({ok: true, text: async () => '[]'})), /expected an object/);
  assert.deepEqual((await loadGraphDocument('fixture', {}, async () => ({
    ok: true, text: async () => '{"graphs":[]}'
  }))).graphs, []);
});
