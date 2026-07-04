// Regression tests for the FOCUSED second-pass audit (fixes to the fix diffs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRepo, cleanup } from './helpers.mjs';
import md from '../lib/gates/module-direction.mjs';
import io from '../lib/gates/implementation-only-modules.mjs';
import dp from '../lib/gates/data-api-purity.mjs';
import ds from '../lib/gates/datasource-visibility.mjs';
import { extractAllProjectRefs } from '../lib/deps.mjs';
import { loadConfig } from '../lib/config.mjs';

const DS = 'home/data/impl/src/commonMain/kotlin';

// #1 / #13 — string-aware comment stripping (a `/*` inside a glob string is not a comment)
test('glob string with /* does not blank a real dependency', () => {
  const r = makeRepo({
    'core/network/build.gradle.kts':
      'packaging { resources.excludes += setOf("**/*.kotlin_module") }\n' +
      'implementation(project(":home:feature"))\n/* wires the stack */',
  });
  const res = md.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:network → :home:feature/);
  cleanup(r);
});

test('straddling /* and */ across two string literals does not blank code between them', () => {
  const r = makeRepo({
    'core/appstate/build.gradle.kts': 'val a = "path/*glob"\nimplementation(project(":home:feature"))\nval b = "x*/y"',
  });
  assert.equal(md.run(r).ok, false);
  cleanup(r);
});

// #2 — phantom deps from task wiring / string literals
test('task wiring from(project(...).layout) is NOT a dependency', () => {
  const r = makeRepo({
    'core/network/build.gradle.kts':
      'tasks.register<Copy>("x") { from(project(":home:feature").layout.buildDirectory.dir("out")) }',
  });
  assert.equal(md.run(r).ok, true);
  cleanup(r);
});

test('module paths inside string literals are NOT harvested as deps', () => {
  assert.deepEqual(extractAllProjectRefs('description = "aggregates projects.feature.home"'), []);
  assert.deepEqual(extractAllProjectRefs('val doc = """ see project(":home:feature") """'), []);
});

// #3 — accessor camelFold transport match
test('api(projects.core.networkTransport) matches [":core:network-transport"]', () => {
  const r = makeRepo({ 'home/feature/build.gradle.kts': 'api(projects.core.networkTransport)' });
  assert.equal(io.run(r, { transportModules: [':core:network-transport'] }).ok, false);
  cleanup(r);
});

// #4 — datasource suffix anchored at name end (+ optional Impl)
test('datasource: substring collaborators NOT flagged; ...DataSourceImpl IS', () => {
  const r = makeRepo({
    [`${DS}/A.kt`]: 'class RemoteDataSourceFactory',
    [`${DS}/B.kt`]: 'object LocalDataSourceKeys',
    [`${DS}/C.kt`]: 'data class RemoteDataSourceConfig(val n: Int)',
    [`${DS}/D.kt`]: 'class HomeRemoteDataSourceImpl',
  });
  const res = ds.run(r);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 1);
  assert.match(res.violations[0], /HomeRemoteDataSourceImpl/);
  cleanup(r);
});

// #6 — annotation-arg 'internal' no longer suppresses the violation
test('datasource: @Deprecated("internal use") does not mask a public data source', () => {
  const r = makeRepo({ [`${DS}/A.kt`]: '@Deprecated("internal use only") class HomeRemoteDataSource' });
  assert.equal(ds.run(r).ok, false);
  cleanup(r);
});

// #5 — not-applicable guard no longer false-fires
test('module-direction: core + app-only repo (no feature/data) PASSES', () => {
  const r = makeRepo({
    'core/designsystem/build.gradle.kts': '',
    'core/model/build.gradle.kts': '',
    'app/compose/build.gradle.kts': '',
    'app/android/build.gradle.kts': '',
  });
  assert.equal(md.run(r).ok, true);
  cleanup(r);
});

test('module-direction: prefix-style unconfigured STILL fails (feature-looking names)', () => {
  const r = makeRepo({
    'feature/home/build.gradle.kts': '',
    'feature/browse/build.gradle.kts': '',
    'app/android/build.gradle.kts': '',
  });
  const res = md.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /look like one/);
  cleanup(r);
});

// #9 / #11 / #12 — banned token in a string literal is not a purity violation
test('data-api-purity: banned token inside a string literal is NOT flagged (real FQ still is)', () => {
  const r = makeRepo({
    'home/data/api/src/commonMain/kotlin/M.kt': 'interface Repo {\n  val n: String get() = "see io.ktor docs"\n}',
  });
  assert.equal(dp.run(r).ok, true);
  const r2 = makeRepo({ 'home/data/api/src/commonMain/kotlin/N.kt': '@kotlinx.serialization.Serializable\nclass N' });
  assert.equal(dp.run(r2).ok, false);
  cleanup(r);
  cleanup(r2);
});

// #7 — invalid layerRules regex rejected at load
test('config: invalid layerRules regex fails fast at load', () => {
  const r = makeRepo({ '.arch-gates/config.json': JSON.stringify({ layerRules: [{ layer: 'feature', regex: '(feature' }] }) });
  assert.throws(() => loadConfig(r), /invalid layerRules regex/);
  cleanup(r);
});

// #8 — empty --root rejected (not coerced to cwd)
test('CLI: empty --root "" → exit 2', () => {
  const BIN = fileURLToPath(new URL('../bin/cmp-arch-gates.mjs', import.meta.url));
  const res = spawnSync(process.execPath, [BIN, 'check', '--root', ''], { encoding: 'utf8' });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /missing value/);
});
