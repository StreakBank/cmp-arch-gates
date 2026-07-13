// Gate: a comment that names a `.md` doc must name one that actually exists.
// Comments rot independently of code — a `// see docs/FOO.md` outlives the doc it
// points at, and the next reader chases a dead reference. This gate scans comment
// context in tracked source for `*.md` tokens and fails any that resolves to no file
// in the repo. Existence is checked against the on-disk source tree (build output and
// VCS caches pruned) — a filesystem walk, not a shell-out to `git ls-files`, so the
// gate stays zero-dependency and runs identically against a fixture tree and a real
// checkout. Two regex escape hatches keep it generic:
//   - allowPatterns: refs that legitimately don't resolve locally (cross-repo doc
//     names — a `.claude/rules/*.md` that lives in a sibling workspace repo).
//   - excludePatterns: tokens that merely LOOK like a doc ref but aren't (a design-
//     token accessor such as `Spacing.md` mentioned in KDoc).
// Comment context = a line whose trimmed start is `//`, `*`, or `/*` (block/KDoc);
// inline trailing comments are deliberately out of scope. The allowlist ({ref, reason})
// is a burn-down ratchet for a specific known-broken ref pending cleanup: an entry
// whose ref no longer violates FAILS as stale. Config-driven via the optional
// staleDocRefs block; absent that block the gate is skipped (warn, not silent ok).

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { walk, relOf, commonDirPrune } from '../walk.mjs';

const name = 'stale-doc-refs';
const describe = 'comment references to *.md docs resolve to a file that exists in the repo';

// A doc-ref token: a run of path-ish chars ending in `.md`. Greedy so `docs/a/B.md`
// is one token (path form), while a bare `README.md` is also matched (basename form).
const RE_MD = /[\w./-]+\.md\b/g;

/** A comment-context line: trimmed start is `//`, `*` (KDoc/continuation), or `/*`. */
function isCommentLine(line) {
  const t = line.trimStart();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

function run(root, config) {
  const block = config?.staleDocRefs;
  if (!block) return { ok: true, violations: [], scanned: 0 }; // key absent → gate skipped (warn: 0 scanned)

  const sourceExts = block.sourceExtensions ?? ['.kt'];
  const allowRes = (block.allowPatterns ?? []).map((p) => new RegExp(p));
  const excludeRes = (block.excludePatterns ?? []).map((p) => new RegExp(p));
  const allow = new Map((block.allowlist ?? []).map((e) => [e.ref, e.reason]));
  const allowUsed = new Set();

  const allFiles = walk(root, { prune: (rel, base) => commonDirPrune(rel, base) }).map((f) => relOf(root, f));

  // Existing docs: full rel path set + basename set. A ref resolves when its exact rel
  // path exists, when some existing path ends with `/<ref>` (a path-suffix ref), or
  // (fallback) when a file with the ref's basename exists anywhere — lenient by design,
  // since "the doc exists somewhere" is the property we care about; excludePatterns
  // handle the reverse (tokens that shouldn't be treated as docs at all).
  const docRels = new Set(allFiles.filter((rel) => rel.endsWith('.md')));
  const docBases = new Set([...docRels].map((rel) => basename(rel)));
  const exists = (ref) =>
    docRels.has(ref) ||
    [...docRels].some((rel) => rel.endsWith('/' + ref)) ||
    docBases.has(basename(ref));

  const sourceFiles = allFiles.filter((rel) => sourceExts.some((ext) => rel.endsWith(ext)));

  const violations = [];
  for (const rel of sourceFiles) {
    const lines = readFileSync(root + '/' + rel, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!isCommentLine(line)) return;
      for (const m of line.matchAll(RE_MD)) {
        const ref = m[0];
        if (excludeRes.some((re) => re.test(ref))) continue; // not a doc ref (false positive)
        if (exists(ref)) continue;
        if (allowRes.some((re) => re.test(ref))) continue; // cross-repo doc, permanently allowed
        if (allow.has(ref)) {
          allowUsed.add(ref);
          continue;
        }
        violations.push(`${rel}:${i + 1}: references missing doc '${ref}' — fix the path, or add an allowPattern (cross-repo) / allowlist entry`);
      }
    });
  }

  // Burn-down ratchet: an allowlist entry that no longer suppresses a live missing-doc
  // ref is stale — the doc was created, the ref removed, or it now matches a pattern.
  for (const [ref] of allow) {
    if (!allowUsed.has(ref)) {
      violations.push(`allowlist entry is stale (ref now resolves, was removed, or matches a pattern): ${ref} — remove it`);
    }
  }

  return { ok: violations.length === 0, violations, scanned: sourceFiles.length };
}

export default { name, describe, run };
