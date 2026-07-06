import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/presentation-file-shape.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const src = (name) => `home/feature/src/commonMain/kotlin/com/x/${name}.kt`;
const cfg = (extra = {}) => ({ presentationFileShape: { ...extra } });

const composable = (name, vis = 'private') => `@Composable\n${vis} fun ${name}() {\n}\n`;
const screenWith = (n) =>
  'package com.x\n\n' + Array.from({ length: n }, (_, i) => composable(`C${i}`)).join('\n');
const longFile = (lines, comps = 1) =>
  'package com.x\n' + composable('Section', 'internal') + Array.from({ length: lines }, () => '// pad').join('\n') + '\n';

// --- gate skipped when the block is absent -----------------------------------

test('absent presentationFileShape block → skipped (ok, 0 scanned)', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: screenWith(9) });
  const res = gate.run(r, {});
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- check 1: Screen files ----------------------------------------------------

test('conformant Screen file (<=4 composables, <=400 lines) → ok', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: screenWith(3) });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 1);
  cleanup(r);
});

test('Screen file with 5 composables → fails on the count axis', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: screenWith(5) });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /5 composables \(max 4\)/);
  cleanup(r);
});

test('Screen file over the line cap → fails on the line axis', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: longFile(500) });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /lines \(max 400\)/);
  cleanup(r);
});

// --- check 2: section files ----------------------------------------------------

test('oversized section file with a composable → fails; composable-free data file of any size → ok', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    [src('views/BigSection')]: longFile(500),
    [src('Models')]: 'package com.x\n' + Array.from({ length: 600 }, () => '// data').join('\n'),
  });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 1);
  assert.match(res.violations[0], /BigSection.*section file: \d+ lines/);
  cleanup(r);
});

test('*ViewModel.kt exempt even when huge and composable-bearing', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooViewModel')]: longFile(900) });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

// --- allowlist ratchet ----------------------------------------------------------

test('allowlisted violation → ok; stale allowlist entry → fails', () => {
  const file = src('FooScreen');
  const r = makeRepo({ [`home/feature/${gk}`]: '', [file]: screenWith(9) });
  const ok = gate.run(r, cfg({ allowlist: [{ file, reason: 'pre-contract, sweep' }] }));
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));

  const stale = gate.run(r, cfg({ allowlist: [{ file, reason: 'x' }, { file: src('Gone'), reason: 'y' }] }));
  assert.equal(stale.ok, false);
  assert.equal(stale.violations.length, 1);
  assert.match(stale.violations[0], /stale.*Gone/);
  cleanup(r);
});

// --- scoping ---------------------------------------------------------------------

test('non-presentation modules and non-configured source sets are ignored', () => {
  const r = makeRepo({
    [`home/data/impl/${gk}`]: '',
    ['home/data/impl/src/commonMain/kotlin/com/x/BigScreen.kt']: screenWith(9),
    [`home/feature/${gk}`]: '',
    ['home/feature/src/androidUnitTest/kotlin/com/x/FixtureScreen.kt']: screenWith(9),
  });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 0);
  cleanup(r);
});

test('presentationModules patterns extend scope (e.g. :app:compose)', () => {
  const r = makeRepo({
    [`app/compose/${gk}`]: '',
    ['app/compose/src/commonMain/kotlin/com/x/ShellScreen.kt']: screenWith(9),
  });
  const miss = gate.run(r, cfg());
  assert.equal(miss.ok, true); // default *:feature does not cover :app:compose
  const hit = gate.run(r, cfg({ presentationModules: ['*:feature', ':app:compose'] }));
  assert.equal(hit.ok, false);
  cleanup(r);
});

test('custom thresholds respected', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: screenWith(3) });
  const res = gate.run(r, cfg({ maxScreenComposables: 2 }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /3 composables \(max 2\)/);
  cleanup(r);
});

// --- counting robustness ----------------------------------------------------------

test('commented-out @Composable funs and string literals never count', () => {
  const body =
    'package com.x\n' +
    composable('Real', 'internal') +
    '// @Composable\n// private fun Ghost() {}\n' +
    '/*\n@Composable\nprivate fun Ghost2() {}\n*/\n' +
    'val s = "@Composable fun InString() {}"\n';
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: body });
  const res = gate.run(r, cfg({ maxScreenComposables: 1 }));
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('inline `@Composable fun` single-line form counts', () => {
  const body = 'package com.x\n@Composable internal fun A() {}\n@Composable fun B() {}\n';
  const r = makeRepo({ [`home/feature/${gk}`]: '', [src('FooScreen')]: body });
  const res = gate.run(r, cfg({ maxScreenComposables: 1 }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /2 composables/);
  cleanup(r);
});
