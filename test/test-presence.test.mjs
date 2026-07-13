import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/test-presence.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const cfg = (extra = {}) => ({ testPresence: { modulePatterns: [':core:*'], ...extra } });
const main = (mod, name) => `${mod}/src/commonMain/kotlin/com/x/${name}.kt`;
const testSrc = (mod, sset, name) => `${mod}/src/${sset}/kotlin/com/x/${name}.kt`;

// --- gate skipped when the block is absent -----------------------------------

test('absent testPresence block → skipped (ok, 0 scanned)', () => {
  const r = makeRepo({ [`core/model/${gk}`]: '', [main('core/model', 'Foo')]: 'package com.x' });
  const res = gate.run(r, {});
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- pass / fail -------------------------------------------------------------

test('enforced module WITH a test source file → ok', () => {
  const r = makeRepo({
    [`core/model/${gk}`]: '',
    [main('core/model', 'Foo')]: 'package com.x',
    [testSrc('core/model', 'commonTest', 'FooTest')]: 'package com.x',
  });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 1);
  cleanup(r);
});

test('enforced module WITHOUT any test source file → fails', () => {
  const r = makeRepo({ [`core/model/${gk}`]: '', [main('core/model', 'Foo')]: 'package com.x' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:core:model ships 0 test source file\(s\) \(min 1\)/);
  cleanup(r);
});

test('any *Test* source set counts (androidUnitTest, iosTest, …)', () => {
  const r = makeRepo({
    [`core/a/${gk}`]: '',
    [testSrc('core/a', 'androidUnitTest', 'AT')]: 'package com.x',
    [`core/b/${gk}`]: '',
    [testSrc('core/b', 'iosTest', 'IT')]: 'package com.x',
  });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 2);
  cleanup(r);
});

test('minFiles threshold respected', () => {
  const r = makeRepo({
    [`core/model/${gk}`]: '',
    [testSrc('core/model', 'commonTest', 'OneTest')]: 'package com.x',
  });
  const res = gate.run(r, cfg({ minFiles: 2 }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /ships 1 test source file\(s\) \(min 2\)/);
  cleanup(r);
});

// --- scoping -----------------------------------------------------------------

test('non-matching modules are ignored (scanned reflects only enforced modules)', () => {
  const r = makeRepo({
    [`core/model/${gk}`]: '',
    [testSrc('core/model', 'commonTest', 'T')]: 'package com.x',
    [`home/feature/${gk}`]: '', // not matched by :core:* → ignored even with no tests
    [main('home/feature', 'HomeScreen')]: 'package com.x',
  });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 1);
  cleanup(r);
});

test('no module matches → 0 scanned, ok (warn territory)', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: '', [main('home/feature', 'S')]: 'package com.x' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- allowlist ratchet -------------------------------------------------------

test('allowlisted test-less module → ok; stale allowlist entry → fails', () => {
  const r = makeRepo({ [`core/model/${gk}`]: '', [main('core/model', 'Foo')]: 'package com.x' });
  const ok = gate.run(r, cfg({ allowlist: [{ module: ':core:model', reason: 'pure data holder, no logic' }] }));
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));

  // Stale: :core:model still violates (so its entry is live), but :core:gone matches
  // no module and can never be a live violation → stale.
  const stale = gate.run(
    r,
    cfg({ allowlist: [{ module: ':core:model', reason: 'x' }, { module: ':core:gone', reason: 'y' }] }),
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.violations.length, 1);
  assert.match(stale.violations[0], /stale.*:core:gone/);
  cleanup(r);
});

test('allowlist entry for a module that now ships tests → stale', () => {
  const r = makeRepo({
    [`core/model/${gk}`]: '',
    [testSrc('core/model', 'commonTest', 'T')]: 'package com.x',
  });
  const res = gate.run(r, cfg({ allowlist: [{ module: ':core:model', reason: 'was test-less' }] }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /stale.*:core:model/);
  cleanup(r);
});
