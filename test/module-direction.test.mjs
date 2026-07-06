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

// --- domain modules as an edge SOURCE (contribution 3) ----------------------

test('flags domain → data:impl', () => {
  const r = makeRepo({ [`auth/domain/${gk}`]: 'implementation(project(":auth:data:impl"))' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:auth:domain → :auth:data:impl/);
  assert.match(res.violations[0], /domain → data:impl/);
  cleanup(r);
});

test('flags domain → feature', () => {
  const r = makeRepo({ [`auth/domain/${gk}`]: 'implementation(project(":home:feature"))' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:auth:domain → :home:feature/);
  assert.match(res.violations[0], /domain → feature/);
  cleanup(r);
});

test('allows domain → data:api / core / domain', () => {
  const r = makeRepo({
    [`auth/domain/${gk}`]:
      'implementation(project(":auth:data:api")); implementation(project(":core:model")); implementation(project(":browse:domain"))',
  });
  assert.equal(gate.run(r).ok, true, JSON.stringify(gate.run(r).violations));
  cleanup(r);
});

// --- convention-plugin-injected edges (contribution 2) ----------------------

const cp = 'build-logic/src/main/kotlin';

test('attributes a convention-plugin edge to the applying module (core → feature via plugin)', () => {
  const r = makeRepo({
    [`${cp}/x.badcore.gradle.kts`]: '"commonMainImplementation"(project(":home:feature"))',
    [`core/appstate/${gk}`]: 'plugins {\n  id("x.badcore")\n}',
  });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:appstate → :home:feature/);
  assert.match(res.violations[0], /via convention plugin x\.badcore/);
  assert.match(res.violations[0], /core → feature/);
  cleanup(r);
});

test('a convention-injected feature → core edge is allowed (no false positive; mirrors real build-logic)', () => {
  const r = makeRepo({
    [`${cp}/x.feature.gradle.kts`]: '"commonMainImplementation"(project(":core:analytics"))',
    [`home/feature/${gk}`]: 'plugins {\n  id("x.feature")\n}\nimplementation(project(":core:model"))',
  });
  assert.equal(gate.run(r).ok, true, JSON.stringify(gate.run(r).violations));
  cleanup(r);
});

test('resolves convention-plugin application transitively (module → A → B injects a bad edge)', () => {
  const r = makeRepo({
    [`${cp}/x.a.gradle.kts`]: 'plugins {\n  id("x.b")\n}',
    [`${cp}/x.b.gradle.kts`]: '"commonMainImplementation"(project(":home:feature"))',
    [`core/appstate/${gk}`]: 'plugins {\n  id("x.a")\n}',
  });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:appstate → :home:feature.*via convention plugin x\.b/);
  cleanup(r);
});

test('convention-plugin ids applied via id() but not present in build-logic contribute nothing', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: 'plugins {\n  id("org.jetbrains.kotlin.plugin.compose")\n}',
  });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});

test('honors a custom conventionPluginDirs (buildSrc-style)', () => {
  const r = makeRepo({
    [`gradle/plugins/src/main/kotlin/x.badcore.gradle.kts`]: '"impl"(project(":home:feature"))',
    [`core/appstate/${gk}`]: 'plugins {\n  id("x.badcore")\n}',
  });
  const res = gate.run(r, { conventionPluginDirs: ['gradle/plugins'] });
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /via convention plugin x\.badcore/);
  cleanup(r);
});
