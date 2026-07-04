import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/module-direction.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';

test('flags core → feature (the PA-11 inversion)', () => {
  const r = makeRepo({ [`core/appstate/${gk}`]: 'implementation(project(":home:feature"))' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:appstate → :home:feature/);
  cleanup(r);
});

test('flags data:api → data:impl', () => {
  const r = makeRepo({ [`home/data/api/${gk}`]: 'implementation(project(":home:data:impl"))' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:home:data:api → :home:data:impl/);
  cleanup(r);
});

test('flags feature → feature', () => {
  const r = makeRepo({ [`browse/feature/${gk}`]: 'implementation(project(":home:feature"))' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  cleanup(r);
});

test('allows feature → core / data:api / domain and data:api → core', () => {
  const r = makeRepo({
    [`browse/feature/${gk}`]:
      'implementation(project(":core:network")); implementation(project(":home:data:api")); implementation(project(":browse:domain"))',
    [`home/data/api/${gk}`]: 'api(project(":core:model"))',
  });
  const res = gate.run(r);
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('excludes test-fixtures as an edge source', () => {
  const r = makeRepo({
    [`analytics/test-fixtures/${gk}`]: 'implementation(project(":home:feature"))',
  });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});

test('skips the root aggregator build.gradle.kts', () => {
  const r = makeRepo({ [gk]: 'implementation(project(":home:feature"))' }); // root-level
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});
