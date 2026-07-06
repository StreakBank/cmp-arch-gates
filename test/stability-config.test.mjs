import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/stability-config.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const cfgFile = 'app/compose/stability-config.txt';
const src = (name) => `feature/src/commonMain/kotlin/${name}.kt`;
const sc = (extra = {}) => ({ stabilityConfig: { file: cfgFile, ...extra } });

// --- gate skipped when the block is absent -----------------------------------

test('absent stabilityConfig block → skipped (ok, 0 scanned)', () => {
  const r = makeRepo({ [src('Foo')]: 'package com.x\n\nclass Foo' });
  const res = gate.run(r, {});
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- check 1: FQN resolution -------------------------------------------------

test('every FQN resolves → passes (incl. // comment + nested class)', () => {
  const r = makeRepo({
    [cfgFile]: 'com.x.Foo\n// a comment line\ncom.x.Bar.Nested\n\n',
    [src('Foo')]: 'package com.x\n\nclass Foo',
    [src('Bar')]: 'package com.x\n\nclass Bar {\n  data class Nested(val a: Int)\n}',
  });
  const res = gate.run(r, sc());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('dead FQN entry (renamed/moved class) → fails', () => {
  const r = makeRepo({
    [cfgFile]: 'com.x.Foo\ncom.x.Ghost\n',
    [src('Foo')]: 'package com.x\n\nclass Foo',
  });
  const res = gate.run(r, sc());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /dead entry "com\.x\.Ghost"/);
  cleanup(r);
});

test('nested-class entry fails when only the OUTER class exists', () => {
  const r = makeRepo({
    [cfgFile]: 'com.x.Bar.Missing\n',
    [src('Bar')]: 'package com.x\n\nclass Bar',
  });
  assert.equal(gate.run(r, sc()).ok, false);
  cleanup(r);
});

test('right class name in the WRONG package → dead (package-line matching)', () => {
  const r = makeRepo({
    [cfgFile]: 'com.x.Foo\n',
    [src('Foo')]: 'package com.y\n\nclass Foo', // Foo lives in com.y, not com.x
  });
  assert.equal(gate.run(r, sc()).ok, false);
  cleanup(r);
});

test('interface + object declarations resolve', () => {
  const r = makeRepo({
    [cfgFile]: 'com.x.Repo\ncom.x.Const\n',
    [src('Repo')]: 'package com.x\n\ninterface Repo',
    [src('Const')]: 'package com.x\n\nobject Const',
  });
  assert.equal(gate.run(r, sc()).ok, true);
  cleanup(r);
});

test('wildcard entry resolves when the package exists, dead otherwise', () => {
  const ok = makeRepo({ [cfgFile]: 'com.x.*\n', [src('Foo')]: 'package com.x\n\nclass Foo' });
  assert.equal(gate.run(ok, sc()).ok, true);
  cleanup(ok);
  const dead = makeRepo({ [cfgFile]: 'com.absent.*\n', [src('Foo')]: 'package com.x\n\nclass Foo' });
  assert.equal(gate.run(dead, sc()).ok, false);
  cleanup(dead);
});

test('unparseable entry (no class segment) → fails', () => {
  const r = makeRepo({ [cfgFile]: 'justlowercase\n', [src('Foo')]: 'package com.x\n\nclass Foo' });
  const res = gate.run(r, sc());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /unparseable entry/);
  cleanup(r);
});

test('missing stability-config file → fails loudly', () => {
  const r = makeRepo({ [src('Foo')]: 'package com.x\n\nclass Foo' });
  const res = gate.run(r, sc());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /stability config file not found/);
  cleanup(r);
});

// --- check 2: direct compose-compiler appliers wire the config ---------------

const clean = { [cfgFile]: 'com.x.Foo\n', [src('Foo')]: 'package com.x\n\nclass Foo' };

test('unwired direct compose-compiler module → fails', () => {
  const r = makeRepo({
    ...clean,
    [`ui/${gk}`]: 'plugins {\n  id("org.jetbrains.kotlin.plugin.compose")\n}',
  });
  const res = gate.run(r, sc());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /module :ui applies the Compose compiler plugin directly/);
  cleanup(r);
});

test('wired direct compose-compiler module → passes', () => {
  const r = makeRepo({
    ...clean,
    [`ui/${gk}`]:
      'plugins {\n  id("org.jetbrains.kotlin.plugin.compose")\n}\ncomposeCompiler {\n  stabilityConfigurationFile = file("x")\n}',
  });
  assert.equal(gate.run(r, sc()).ok, true);
  cleanup(r);
});

test('allowlisted direct applier → passes with a reason', () => {
  const r = makeRepo({
    ...clean,
    [`app/android/${gk}`]: 'plugins {\n  id("org.jetbrains.kotlin.plugin.compose")\n}',
  });
  const res = gate.run(r, sc({ allowlist: [{ module: ':app:android', reason: 'app shell — no commonMain composables' }] }));
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('`apply false` compose-compiler application is not a direct applier', () => {
  const r = makeRepo({
    ...clean,
    [`ui/${gk}`]: 'plugins {\n  id("org.jetbrains.kotlin.plugin.compose") apply false\n}',
  });
  assert.equal(gate.run(r, sc()).ok, true);
  cleanup(r);
});

test('custom composeCompilerMarkers catches a version-catalog alias form', () => {
  const r = makeRepo({
    ...clean,
    [`ui/${gk}`]: 'plugins {\n  alias(libs.plugins.composeCompiler)\n}', // no wiring
  });
  const res = gate.run(r, sc({ composeCompilerMarkers: ['alias(libs.plugins.composeCompiler)'] }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:ui applies the Compose compiler plugin directly/);
  cleanup(r);
});

test('a module inheriting compose via a convention plugin is NOT a direct applier', () => {
  const r = makeRepo({
    ...clean,
    // applies a convention plugin id, not the compose-compiler id directly
    [`home/feature/${gk}`]: 'plugins {\n  id("conventions.feature")\n}',
  });
  assert.equal(gate.run(r, sc()).ok, true);
  cleanup(r);
});
