import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/stale-doc-refs.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const src = 'core/x/src/commonMain/kotlin/com/x/Foo.kt';
const cfg = (extra = {}) => ({ staleDocRefs: { ...extra } });
const kt = (comment) => `package com.x\n${comment}\nclass Foo\n`;

// --- gate skipped when the block is absent -----------------------------------

test('absent staleDocRefs block → skipped (ok, 0 scanned)', () => {
  const r = makeRepo({ [src]: kt('// see docs/GONE.md') });
  const res = gate.run(r, {});
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// --- pass / fail -------------------------------------------------------------

test('comment ref to an existing doc → ok', () => {
  const r = makeRepo({ 'docs/ARCHITECTURE.md': '# arch', [src]: kt('// see docs/ARCHITECTURE.md') });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  assert.equal(res.scanned, 1);
  cleanup(r);
});

test('bare basename ref resolves against an existing doc anywhere', () => {
  const r = makeRepo({ 'docs/ARCHITECTURE.md': '# arch', [src]: kt(' * @see ARCHITECTURE.md') });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

test('comment ref to a missing doc → fails with file:line and the ref', () => {
  const r = makeRepo({ 'docs/ARCHITECTURE.md': '# arch', [src]: kt('// see docs/GONE.md for details') });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /Foo\.kt:2: references missing doc 'docs\/GONE\.md'/);
  cleanup(r);
});

test('a .md token in non-comment code (a string literal) is not scanned', () => {
  const r = makeRepo({ [src]: 'package com.x\nval p = "docs/GONE.md"\n' });
  const res = gate.run(r, cfg());
  assert.equal(res.ok, true, JSON.stringify(res.violations));
  cleanup(r);
});

// --- excludePatterns (false positives) ---------------------------------------

test('excludePatterns suppress a token that looks like a doc but is not', () => {
  const r = makeRepo({ [src]: kt('// reads from the Spacing.md token accessor') });
  const miss = gate.run(r, cfg());
  assert.equal(miss.ok, false); // without the exclude, it reads as a missing doc

  const hit = gate.run(r, cfg({ excludePatterns: ['^Spacing\\.md$'] }));
  assert.equal(hit.ok, true, JSON.stringify(hit.violations));
  cleanup(r);
});

// --- allowPatterns (cross-repo, permanent) -----------------------------------

test('allowPatterns permit a cross-repo doc ref that does not resolve locally', () => {
  const r = makeRepo({ [src]: kt('// canonical policy: .claude/rules/foo.md (workspace repo)') });
  const miss = gate.run(r, cfg());
  assert.equal(miss.ok, false);

  const hit = gate.run(r, cfg({ allowPatterns: ['^\\.claude/rules/'] }));
  assert.equal(hit.ok, true, JSON.stringify(hit.violations));
  cleanup(r);
});

// --- allowlist ratchet -------------------------------------------------------

test('allowlisted missing ref → ok; stale allowlist entry → fails', () => {
  const r = makeRepo({ [src]: kt('// see docs/GONE.md') });
  const ok = gate.run(r, cfg({ allowlist: [{ ref: 'docs/GONE.md', reason: 'doc migration in flight' }] }));
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));

  const stale = gate.run(
    r,
    cfg({ allowlist: [{ ref: 'docs/GONE.md', reason: 'x' }, { ref: 'docs/NEVER.md', reason: 'y' }] }),
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.violations.length, 1);
  assert.match(stale.violations[0], /stale.*docs\/NEVER\.md/);
  cleanup(r);
});

test('allowlist entry whose doc now exists → stale', () => {
  const r = makeRepo({ 'docs/NOWHERE.md': '# created', [src]: kt('// see docs/NOWHERE.md') });
  const res = gate.run(r, cfg({ allowlist: [{ ref: 'docs/NOWHERE.md', reason: 'was missing' }] }));
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /stale.*docs\/NOWHERE\.md/);
  cleanup(r);
});

// --- custom source extensions ------------------------------------------------

test('sourceExtensions widens the scan (e.g. .kts)', () => {
  const r = makeRepo({ 'build.gradle.kts': '// see docs/GONE.md' });
  const kt = gate.run(r, cfg()); // default [".kt"] — .kts is not scanned
  assert.equal(kt.ok, true);
  const kts = gate.run(r, cfg({ sourceExtensions: ['.kts'] }));
  assert.equal(kts.ok, false);
  cleanup(r);
});
