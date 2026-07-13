// Gate: every module matching a configured pattern ships at least `minFiles` test
// source files. A module with zero tests is a silent coverage hole — nothing fails
// when its logic regresses, and the gap is invisible until an incident. The rule is
// generic (a module in the enforced set must carry tests); WHICH modules are enforced
// is a project fact (config.testPresence.modulePatterns). Test source = any `.kt`
// under the module's `src/<sourceSet>/…` where the source-set segment contains "Test"
// (commonTest, androidUnitTest, androidInstrumentedTest, iosTest, jvmTest, …). The
// allowlist ({module, reason}) is a burn-down ratchet: an entry whose module now ships
// tests (or no longer matches / no longer exists) FAILS as stale, so the list only
// ever shrinks. Config-driven via the optional testPresence block; absent that block
// the gate is skipped (reports a warn, not a silent ok).

import { walk, relOf, commonDirPrune, escapeRe, discoverModules } from '../walk.mjs';

const name = 'test-presence';
const describe = 'every module matching the configured patterns ships at least the minimum number of test source files';

/** Predicate matching a module notation against the configured glob patterns
 *  (`*` = any run of chars; anchored), e.g. `:core:*`, `*:feature`. */
function moduleMatcher(patterns) {
  const res = patterns.map((p) => new RegExp('^' + escapeRe(p).replace(/\\\*/g, '.*') + '$'));
  return (mod) => res.some((re) => re.test(mod));
}

function run(root, config) {
  const block = config?.testPresence;
  if (!block) return { ok: true, violations: [], scanned: 0 }; // key absent → gate skipped (warn: 0 scanned)

  const minFiles = block.minFiles ?? 1;
  const isEnforced = moduleMatcher(block.modulePatterns || []);
  const allow = new Map((block.allowlist ?? []).map((e) => [e.module, e.reason]));
  const allowUsed = new Set();

  const enforced = discoverModules(root).filter((m) => isEnforced(m.mod));

  // Every `.kt` under any enforced module's src/, once — attributed by prefix below.
  const srcPrefixes = enforced.map((m) => ({
    mod: m.mod,
    dir: m.rel.slice(0, -'/build.gradle.kts'.length),
  }));
  const ktFiles = srcPrefixes.length
    ? walk(root, { prune: (rel, base) => commonDirPrune(rel, base) })
        .filter((f) => f.endsWith('.kt'))
        .map((f) => relOf(root, f))
    : [];

  // A file is a TEST source file of module <dir> when it lives at <dir>/src/<sset>/…
  // and <sset> (the first path segment after src/) contains "Test".
  function testFileCount(dir) {
    const prefix = `${dir}/src/`;
    let n = 0;
    for (const rel of ktFiles) {
      if (!rel.startsWith(prefix)) continue;
      const sset = rel.slice(prefix.length).split('/')[0];
      if (sset && sset.includes('Test')) n += 1;
    }
    return n;
  }

  const violations = [];
  for (const { mod, dir } of srcPrefixes) {
    const count = testFileCount(dir);
    if (count >= minFiles) continue;
    if (allow.has(mod)) {
      allowUsed.add(mod);
      continue;
    }
    violations.push(
      `${dir}: ${mod} ships ${count} test source file(s) (min ${minFiles}) — add a test under src/*Test*/ or allowlist with a reason`,
    );
  }

  // Burn-down ratchet: an allowlist entry that no longer suppresses a live violation
  // is stale — the module now has tests, no longer matches a pattern, or was removed.
  for (const [mod] of allow) {
    if (!allowUsed.has(mod)) {
      violations.push(`allowlist entry is stale (module now ships tests, is unmatched, or does not exist): ${mod} — remove it`);
    }
  }

  return { ok: violations.length === 0, violations, scanned: enforced.length };
}

export default { name, describe, run };
