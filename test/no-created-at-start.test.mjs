import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/no-created-at-start.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const src = (name) => `core/di/src/commonMain/kotlin/com/x/${name}.kt`;
const cfg = (extra = {}) => ({ noCreatedAtStart: { ...extra } });

// --- gate skipped when the block is absent -----------------------------------

test('absent noCreatedAtStart block → skipped (ok, 0 scanned)', () => {
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: 'single(createdAtStart = true) { Foo() }' });
  const res = gate.run(r, {});
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- pass / fail -------------------------------------------------------------

test('source free of the token → ok', () => {
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: 'package com.x\nsingle { Foo() }\n' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 1);
  cleanup(r);
});

test('createdAtStart usage → fails with file:line', () => {
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: 'package com.x\nsingle(createdAtStart = true) { Eager() }\n' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /Module\.kt:2: 'createdAtStart' usage/);
  cleanup(r);
});

test('token inside a comment or string never counts', () => {
  const body =
    'package com.x\n' +
    '// createdAtStart is banned; register explicitly\n' +
    'val doc = "see createdAtStart docs"\n' +
    '/* createdAtStart */\n';
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: body });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('whole-identifier match — a same-substring identifier does not fire', () => {
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: 'package com.x\nval myCreatedAtStartFlag = false\n' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('custom tokens override the default', () => {
  const r = makeRepo({ [`core/di/${gk}`]: '', [src('Module')]: 'package com.x\neager { Foo() }\n' });
  const res = gate.run(r, cfg({ tokens: ['eager'] }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /'eager' usage/); // message names the matched token
  cleanup(r);
});

// --- allowlist ratchet -------------------------------------------------------

test('allowlisted file → ok; stale allowlist entry → fails', () => {
  const file = src('Module');
  const r = makeRepo({ [`core/di/${gk}`]: '', [file]: 'package com.x\nsingle(createdAtStart = true) { Foo() }\n' });
  const ok = gate.run(r, cfg({ allowlist: [{ file, reason: 'legacy eager bootstrap; scheduled' }] }));
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));

  const stale = gate.run(r, cfg({ allowlist: [{ file, reason: 'x' }, { file: src('Gone'), reason: 'y' }] }));
  assert.equal(stale.ok, false);
  assert.equal(stale.violations.length, 1);
  assert.match(stale.violations[0], /stale.*Gone/);
  cleanup(r);
});

test('allowlist entry for a file that no longer uses the token → stale', () => {
  const file = src('Module');
  const r = makeRepo({ [`core/di/${gk}`]: '', [file]: 'package com.x\nsingle { Foo() }\n' });
  const res = gate.run(r, cfg({ allowlist: [{ file, reason: 'was eager' }] }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /stale.*Module/);
  cleanup(r);
});
