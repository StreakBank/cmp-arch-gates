import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/cross-owner-dataapi.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';

test('flags an unlisted cross-owner data:api re-export', () => {
  const r = makeRepo({ [`ranks/data/api/${gk}`]: 'api(project(":home:data:api"))' });
  const res = gate.run(r, { crossOwnerDataApiAllowlist: [] });
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:ranks:data:api api-exports :home:data:api/);
  cleanup(r);
});

test('allows an allowlisted edge', () => {
  const r = makeRepo({ [`home/data/api/${gk}`]: 'api(project(":jackpot:data:api"))' });
  const cfg = { crossOwnerDataApiAllowlist: [{ owner: 'home/data/api', dep: ':jackpot:data:api' }] };
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('ignores implementation() (only api() re-exports project the contract)', () => {
  const r = makeRepo({ [`ranks/data/api/${gk}`]: 'implementation(project(":home:data:api"))' });
  assert.equal(gate.run(r, { crossOwnerDataApiAllowlist: [] }).ok, true);
  cleanup(r);
});

test('ignores api() of non-data:api modules (e.g. :core:model)', () => {
  const r = makeRepo({ [`home/data/api/${gk}`]: 'api(project(":core:model"))' });
  assert.equal(gate.run(r, { crossOwnerDataApiAllowlist: [] }).ok, true);
  cleanup(r);
});
