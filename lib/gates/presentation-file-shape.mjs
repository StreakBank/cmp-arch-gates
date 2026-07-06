// Gate: presentation files keep the *Screen file contract.
// A `*Screen.kt` holds a screen's ENTRY + DISPATCH tier only — route root, chrome
// dispatcher, body/loading dispatchers. Section composables (header blocks, heroes,
// cards, selector rows, inline error views, per-section shimmers) live in
// per-destination views/ files, one cohesive section per file. Without a mechanical
// ceiling both file classes accrete without bound — extraction in real codebases is
// event-driven (a feature commit) and never size-driven (observed: a 1,055-line
// Screen file with 16 composables, a 3,775-line one before anyone split it, and an
// extracted views file that grew from 600 to 932 lines because no split rule
// existed). Two checks, entirely config-driven via the optional
// presentationFileShape block (absent → gate skipped, reported as warn not ok):
//   1. SCREEN files (basename ends in screenFileSuffix, default "Screen.kt"):
//      <= maxScreenComposables (default 4) AND <= maxScreenLines (default 400).
//   2. Any other scanned .kt declaring >= 1 composable: <= maxSectionLines
//      (default 400).
// Files whose basename ends in an exemptFileSuffixes entry (default
// ["ViewModel.kt"]) are skipped — VM size is a different concern. The allowlist
// (file + reason) is a burn-down ratchet: an entry whose file no longer violates
// (or no longer exists) FAILS as stale, so the list only ever shrinks.

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune, escapeRe, discoverModules } from '../walk.mjs';
import { stripNonCode } from '../deps.mjs';

const name = 'presentation-file-shape';
const describe =
  '*Screen.kt files hold the entry+dispatch tier only (composable + line ceilings); section files stay one-section-sized';

/** Predicate matching a module notation against the configured presentation patterns
 *  (`*` = any run of chars; anchored). Default (no patterns): notation ends in `:feature`. */
function presentationMatcher(patterns) {
  if (!patterns || patterns.length === 0) return (mod) => mod.endsWith(':feature');
  const res = patterns.map((p) => new RegExp('^' + escapeRe(p).replace(/\\\*/g, '.*') + '$'));
  return (mod) => res.some((re) => re.test(mod));
}

/** Count @Composable fun DECLARATIONS: a bare `@Composable` annotation line, other
 *  annotation lines allowed in between, consumed by the next fun declaration. Runs
 *  over comment-and-string-blanked text so commented-out code and string literals
 *  never count. (Annotation-on-its-own-line is the dominant Kotlin style; an inline
 *  `@Composable fun` is also counted via the combined form below.) */
function countComposables(blanked) {
  let pend = false;
  let tot = 0;
  for (const line of blanked.split('\n')) {
    if (/^\s*@Composable\s*$/.test(line)) {
      pend = true;
      continue;
    }
    if (/^\s*@Composable\s+(?:(?:private|internal|public|protected)\s+)?(?:inline\s+)?fun\s/.test(line)) {
      tot += 1;
      pend = false;
      continue;
    }
    if (/^\s*@[A-Za-z]/.test(line)) continue;
    if (/^\s*(?:(?:private|internal|public|protected)\s+)?(?:inline\s+)?fun\s/.test(line)) {
      if (pend) tot += 1;
      pend = false;
      continue;
    }
    if (/^\s*$/.test(line)) continue;
    pend = false;
  }
  return tot;
}

function run(root, config) {
  const block = config?.presentationFileShape;
  if (!block) return { ok: true, violations: [], scanned: 0 }; // key absent → gate skipped (warn: 0 scanned)

  const maxScreenComposables = block.maxScreenComposables ?? 4;
  const maxScreenLines = block.maxScreenLines ?? 400;
  const maxSectionLines = block.maxSectionLines ?? 400;
  const screenSuffix = block.screenFileSuffix ?? 'Screen.kt';
  const exempt = block.exemptFileSuffixes ?? ['ViewModel.kt'];
  const sourceSets = block.sourceSets ?? ['commonMain'];
  const isPresentation = presentationMatcher(block.presentationModules);
  const allow = new Map((block.allowlist ?? []).map((e) => [e.file, e.reason]));
  const allowUsed = new Set();

  const presModules = discoverModules(root).filter((m) => isPresentation(m.mod));
  const srcPrefixes = presModules.flatMap((m) => {
    const dir = m.rel.slice(0, -'/build.gradle.kts'.length);
    return sourceSets.map((s) => `${dir}/src/${s}/`);
  });

  const files = srcPrefixes.length
    ? walk(root, { prune: (rel, base) => commonDirPrune(rel, base) })
        .filter((f) => f.endsWith('.kt'))
        .filter((f) => {
          const rel = relOf(root, f);
          return srcPrefixes.some((d) => rel.startsWith(d));
        })
        .filter((f) => !exempt.some((suf) => f.endsWith(suf)))
    : [];

  const violations = [];
  let scanned = 0;
  for (const f of files) {
    const rel = relOf(root, f);
    const text = readFileSync(f, 'utf8');
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    const comps = countComposables(stripNonCode(text));

    let reason = null;
    if (f.endsWith(screenSuffix)) {
      scanned += 1;
      const parts = [];
      if (comps > maxScreenComposables) parts.push(`${comps} composables (max ${maxScreenComposables})`);
      if (lines > maxScreenLines) parts.push(`${lines} lines (max ${maxScreenLines})`);
      if (parts.length) reason = `Screen file: ${parts.join(' and ')}`;
    } else {
      if (comps === 0) continue; // data/model/helper file — not a presentation surface
      scanned += 1;
      if (lines > maxSectionLines) {
        reason = `section file: ${lines} lines (max ${maxSectionLines}) — split by cohesive section`;
      }
    }

    if (reason) {
      if (allow.has(rel)) {
        allowUsed.add(rel);
        continue;
      }
      violations.push(`${rel}: ${reason}`);
    }
  }

  // Burn-down ratchet: an allowlist entry that no longer suppresses a live
  // violation is stale — the file was fixed, moved, or deleted. Remove the entry.
  for (const [file] of allow) {
    if (!allowUsed.has(file)) {
      violations.push(`allowlist entry is stale (file passes, was moved, or does not exist): ${file} — remove it`);
    }
  }

  return { ok: violations.length === 0, violations, scanned };
}

export default { name, describe, run };
