import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initConfig } from '../lib/init.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const readCfg = (r) => JSON.parse(readFileSync(join(r, '.arch-gates/config.json'), 'utf8'));

test('init writes a starter .arch-gates/config.json', () => {
  const r = makeRepo({ 'settings.gradle.kts': '' });
  const res = initConfig(r);
  assert.equal(res.ok, true);
  const cfg = readCfg(r);
  assert.match(cfg.$schema, /cmp-arch-gates/);
  assert.deepEqual(cfg.dataApiBannedImports, ['io.ktor', 'kotlinx.serialization']);
  assert.deepEqual(cfg.transportModules, []);
  assert.deepEqual(cfg.crossOwnerDataApiAllowlist, []);
  cleanup(r);
});

test('init refuses to clobber without --force', () => {
  const r = makeRepo({ '.arch-gates/config.json': '{"transportModules":[":core:net"]}' });
  assert.equal(initConfig(r).ok, false);
  assert.match(readFileSync(join(r, '.arch-gates/config.json'), 'utf8'), /:core:net/); // untouched
  assert.equal(initConfig(r, { force: true }).ok, true); // --force overwrites
  cleanup(r);
});

test('init --detect reports candidates but never auto-writes them', () => {
  const r = makeRepo({
    'core/network/build.gradle.kts': 'implementation(libs.ktor.client.core)',
    'ranks/data/api/build.gradle.kts': 'api(project(":home:data:api"))',
  });
  const res = initConfig(r, { detect: true });
  assert.equal(res.ok, true);
  assert.match(res.message, /:core:network/); // transport candidate surfaced
  assert.match(res.message, /ranks\/data\/api/); // cross-owner edge surfaced
  const cfg = readCfg(r);
  assert.deepEqual(cfg.transportModules, []); // detect wrote nothing
  assert.deepEqual(cfg.crossOwnerDataApiAllowlist, []);
  cleanup(r);
});
