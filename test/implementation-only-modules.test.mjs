import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/implementation-only-modules.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const cfg = { transportModules: [':core:network'] };

test('flags api(project(":core:network"))', () => {
  const r = makeRepo({ [`core/events/${gk}`]: 'api(project(":core:network"))' });
  const res = gate.run(r, cfg);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /api-exports :core:network/);
  cleanup(r);
});

test('allows implementation(project(":core:network"))', () => {
  const r = makeRepo({ [`core/events/${gk}`]: 'implementation(project(":core:network"))' });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('tolerates whitespace inside project("...")', () => {
  const r = makeRepo({ [`core/events/${gk}`]: 'api(project(" :core:network "))' });
  assert.equal(gate.run(r, cfg).ok, false);
  cleanup(r);
});

test('empty transportModules → no-op even with an api() export', () => {
  const r = makeRepo({ [`core/events/${gk}`]: 'api(project(":core:network"))' });
  assert.equal(gate.run(r, { transportModules: [] }).ok, true);
  cleanup(r);
});
