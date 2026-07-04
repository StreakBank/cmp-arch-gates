// Regression tests for the 2026-07 adversarial-audit fixes. Each test pins a
// previously-evading input (now caught) or a previously-crashing/greenwashing
// invocation (now handled).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRepo, cleanup } from './helpers.mjs';
import md from '../lib/gates/module-direction.mjs';
import io from '../lib/gates/implementation-only-modules.mjs';
import co from '../lib/gates/cross-owner-dataapi.mjs';
import dp from '../lib/gates/data-api-purity.mjs';
import ds from '../lib/gates/datasource-visibility.mjs';

const TM = { transportModules: [':core:network'] };
const NOALLOW = { crossOwnerDataApiAllowlist: [] };
const DS_DIR = 'home/data/impl/src/commonMain/kotlin';

// ---- B: graph-gate notation evasions now caught ----

test('impl-only: whitespace api(project(":core:network" )) caught', () => {
  const r = makeRepo({ 'core/events/build.gradle.kts': 'api(project(":core:network" ))' });
  assert.equal(io.run(r, TM).ok, false);
  cleanup(r);
});

test('impl-only: multi-line api(...) caught', () => {
  const r = makeRepo({ 'core/events/build.gradle.kts': 'api(\n  project(":core:network")\n)' });
  assert.equal(io.run(r, TM).ok, false);
  cleanup(r);
});

test('impl-only: type-safe accessor api(projects.core.network) caught', () => {
  const r = makeRepo({ 'core/events/build.gradle.kts': 'api(projects.core.network)' });
  assert.equal(io.run(r, TM).ok, false);
  cleanup(r);
});

test('module-direction: named-arg project(path = …) caught', () => {
  const r = makeRepo({ 'core/appstate/build.gradle.kts': 'implementation(project(path = ":home:feature"))' });
  const res = md.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:appstate → :home:feature/);
  cleanup(r);
});

test('module-direction: type-safe accessor core→feature caught', () => {
  const r = makeRepo({ 'core/appstate/build.gradle.kts': 'implementation(projects.home.feature)' });
  assert.equal(md.run(r).ok, false);
  cleanup(r);
});

test('module-direction: commented-out illegal dep is NOT flagged (comment stripping)', () => {
  const r = makeRepo({
    'browse/feature/build.gradle.kts':
      'implementation(project(":browse:data:api"))\n// implementation(project(":home:feature"))',
  });
  assert.equal(md.run(r).ok, true); // the commented feature→feature must be ignored
  cleanup(r);
});

test('cross-owner: whitespace + camelCase + kebab dep names caught', () => {
  const r = makeRepo({
    'home/data/api/build.gradle.kts':
      'api(project(":userProfile:data:api" ))\napi(project(":order-history:data:api"))',
  });
  const res = co.run(r, NOALLOW);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 2);
  cleanup(r);
});

// ---- C: gate coverage gaps ----

test('data-api-purity: fully-qualified @kotlinx.serialization reference (no import) caught', () => {
  const r = makeRepo({
    'home/data/api/src/commonMain/kotlin/M.kt': '@kotlinx.serialization.Serializable\ndata class M(val id: String)',
  });
  assert.equal(dp.run(r).ok, false);
  cleanup(r);
});

test('datasource-visibility: sealed/data/typealias/@annotation default-public all caught', () => {
  const r = makeRepo({
    [`${DS_DIR}/A.kt`]: 'sealed class HomeLocalDataSource',
    [`${DS_DIR}/B.kt`]: 'data class SnapLocalDataSource(val x: Int)',
    [`${DS_DIR}/C.kt`]: 'typealias AliasRemoteDataSource = Int',
    [`${DS_DIR}/D.kt`]: '@Single class KoinRemoteDataSource',
  });
  const res = ds.run(r);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 4);
  cleanup(r);
});

test('datasource-visibility: internal/private variants of those still pass', () => {
  const r = makeRepo({
    [`${DS_DIR}/A.kt`]: 'internal sealed class HomeLocalDataSource',
    [`${DS_DIR}/B.kt`]: 'private data class SnapLocalDataSource(val x: Int)',
    [`${DS_DIR}/C.kt`]: 'internal typealias AliasRemoteDataSource = Int',
  });
  assert.equal(ds.run(r).ok, true);
  cleanup(r);
});

// ---- D: born-generic config-ization ----

test('datasource-visibility: config suffix override (NetworkDataSource)', () => {
  const r = makeRepo({ [`${DS_DIR}/N.kt`]: 'public interface HomeNetworkDataSource' });
  assert.equal(ds.run(r).ok, true); // default suffixes don't match
  assert.equal(ds.run(r, { dataSourceTypeSuffixes: ['NetworkDataSource'] }).ok, false);
  cleanup(r);
});

test('data-api-purity: dataApiDir override scans a custom layer path', () => {
  const r = makeRepo({ 'home/contract/src/commonMain/kotlin/M.kt': 'import io.ktor.client.HttpClient' });
  assert.equal(dp.run(r).ok, true); // default data/api → not scanned
  assert.equal(dp.run(r, { dataApiDir: 'contract' }).ok, false);
  cleanup(r);
});

test('module-direction: not-applicable guard FAILS when layerRules do not match (prefix-style, unconfigured)', () => {
  const r = makeRepo({
    'feature/home/build.gradle.kts': 'implementation(project(":feature:browse"))',
    'feature/browse/build.gradle.kts': 'implementation(project(":core:x"))',
  });
  const res = md.run(r); // default suffix rules — nothing app-classifies
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /no feature\/data\/domain module matched/);
  cleanup(r);
});

test('module-direction: prefix-style layerRules override catches the inversions', () => {
  const rules = [
    { layer: 'core', prefix: ':core:' },
    { layer: 'feature', prefix: ':feature:' },
  ];
  const r = makeRepo({
    'core/designsystem/build.gradle.kts': 'implementation(project(":feature:home"))', // core→feature
    'feature/home/build.gradle.kts': 'implementation(project(":feature:browse"))', // feature→feature
    'feature/browse/build.gradle.kts': '',
  });
  const res = md.run(r, { layerRules: rules });
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => /:core:designsystem → :feature:home/.test(v)));
  assert.ok(res.violations.some((v) => /:feature:home → :feature:browse/.test(v)));
  cleanup(r);
});

// ---- A + CLI robustness (real process invocations) ----

const BIN = fileURLToPath(new URL('../bin/cmp-arch-gates.mjs', import.meta.url));
const cli = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('CLI: unknown/mistyped flag → exit 2 (no silent green)', () => {
  const r = makeRepo({ 'core/x/build.gradle.kts': '' });
  const res = cli(['check', '--roott', r]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /unknown option/);
  cleanup(r);
});

test('CLI: root with no Gradle modules → exit 2', () => {
  const r = makeRepo({ 'README.md': 'x' });
  const res = cli(['check', '--root', r]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /no Gradle modules/);
  cleanup(r);
});

test('CLI: nonexistent root → exit 2', () => {
  const res = cli(['check', '--root', '/no/such/dir/xyz-archgates']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /does not exist/);
});

test('CLI: malformed config (non-string array element) → exit 2, not a raw crash', () => {
  const r = makeRepo({
    'core/x/build.gradle.kts': '',
    '.arch-gates/config.json': JSON.stringify({ transportModules: [123] }),
  });
  const res = cli(['check', '--root', r, '--only', 'implementation-only-modules']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /must be an array of strings/);
  cleanup(r);
});

test('CLI: root-is-a-module (leading-slash) still catches a top-level data:api violation', () => {
  const r = makeRepo({
    'data/api/build.gradle.kts': '',
    'data/api/src/commonMain/kotlin/M.kt': 'import io.ktor.client.HttpClient',
  });
  const res = cli(['check', '--root', r, '--only', 'data-api-purity']);
  assert.equal(res.status, 1);
  assert.match(res.stdout + res.stderr, /io\.ktor/);
  cleanup(r);
});
