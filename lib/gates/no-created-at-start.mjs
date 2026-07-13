// Gate: no `createdAtStart` usage in tracked Kotlin source outside an allowlist.
// A `createdAtStart = true` eager-singleton (Koin) is created at container start with
// nothing resolving it — so when the flag or the wiring that motivated it is later
// dropped, the side effect it performed dies SILENTLY: no compile error, no unresolved
// reference, just a behavior that quietly stops happening. The visible alternative is
// an explicit initializer registration a caller resolves (an init list, an
// `onStart` hook, an eagerly-observed StateProducer) — a dropped registration then
// fails loudly at its call site. The banned token is generic and overridable
// (config.noCreatedAtStart.tokens, default ["createdAtStart"]); matching runs over
// comment-and-string-blanked source so a mention in a comment or string never counts.
// The allowlist ({file, reason}) is a burn-down ratchet: an entry whose file no longer
// uses the token (or no longer exists) FAILS as stale. Config-driven via the optional
// noCreatedAtStart block; absent that block the gate is skipped (warn, not silent ok).

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune } from '../walk.mjs';
import { stripNonCode } from '../deps.mjs';

const name = 'no-created-at-start';
const describe = 'no createdAtStart eager-singleton usage in Kotlin source (register initializers explicitly instead)';

function run(root, config) {
  const block = config?.noCreatedAtStart;
  if (!block) return { ok: true, violations: [], scanned: 0 }; // key absent → gate skipped (warn: 0 scanned)

  const tokens = block.tokens ?? ['createdAtStart'];
  // Each token matched as a whole identifier (no leading/trailing word char), so
  // `createdAtStart` is caught but `myCreatedAtStartFlag` is not.
  const res = tokens.map((t) => ({
    token: t,
    re: new RegExp(`(?<![\\w])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`),
  }));
  const allow = new Map((block.allowlist ?? []).map((e) => [e.file, e.reason]));
  const allowUsed = new Set();

  const ktFiles = walk(root, { prune: (rel, base) => commonDirPrune(rel, base) }).filter((f) => f.endsWith('.kt'));

  const violations = [];
  for (const f of ktFiles) {
    const rel = relOf(root, f);
    const lines = stripNonCode(readFileSync(f, 'utf8')).split('\n');
    const hits = [];
    lines.forEach((line, i) => {
      const hit = res.find(({ re }) => re.test(line));
      if (hit) hits.push({ line: i + 1, token: hit.token });
    });
    if (hits.length === 0) continue;
    if (allow.has(rel)) {
      allowUsed.add(rel);
      continue;
    }
    for (const { line, token } of hits) {
      violations.push(`${rel}:${line}: '${token}' usage — register the initializer explicitly (a caller must resolve it) instead`);
    }
  }

  // Burn-down ratchet: an allowlist entry that no longer suppresses a live usage is
  // stale — the file was fixed, moved, or deleted. Remove the entry.
  for (const [file] of allow) {
    if (!allowUsed.has(file)) {
      violations.push(`allowlist entry is stale (file no longer uses the token, was moved, or does not exist): ${file} — remove it`);
    }
  }

  return { ok: violations.length === 0, violations, scanned: ktFiles.length };
}

export default { name, describe, run };
