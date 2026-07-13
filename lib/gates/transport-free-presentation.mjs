// Gate: presentation modules are transport-free.
// A presentation module (feature UI + its ViewModel) must consume errors — and any
// wire concern — as a DOMAIN type, never a transport type. Transport→domain
// translation happens once at the data boundary (data:impl), behind the repository
// contract; a presentation module that reaches a transport module or imports a
// transport package re-introduces the leak the boundary exists to prevent. Two
// layers, both generic:
//   1. GRADLE — no presentation module declares a project() dependency (ANY
//      configuration, not just api()) on a configured transportModules entry.
//   2. SOURCE — no .kt under a presentation module's src/ (every source set, tests
//      included — tests must build domain errors too) imports a banned import prefix.
// Entirely config-driven via the optional transportFreePresentation block; absent
// that block the gate is skipped (reports a warn, not a silent ok). presentationModules
// defaults to every module whose notation ends in `:feature` (covers :core:feature).

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune, escapeRe, discoverModules } from '../walk.mjs';
import { stripNonCode, extractAllProjectRefs, canonicalModule } from '../deps.mjs';

const name = 'transport-free-presentation';
const describe =
  'presentation modules never depend on / import transport (errors consumed as a domain type, translated once at the data boundary)';

/** Predicate matching a module notation against the configured presentation patterns
 *  (`*` = any run of chars; anchored). Default (no patterns): notation ends in `:feature`. */
function presentationMatcher(patterns) {
  if (!patterns || patterns.length === 0) return (mod) => mod.endsWith(':feature');
  const res = patterns.map((p) => new RegExp('^' + escapeRe(p).replace(/\\\*/g, '.*') + '$'));
  return (mod) => res.some((re) => re.test(mod));
}

/** The imported fully-qualified path of a Kotlin `import` line, or null. Captures the
 *  wildcard form (`a.b.*`); stops before an ` as ` alias. */
function importPath(line) {
  const m = /^\s*import\s+([\w.]+\*?)/.exec(line);
  return m ? m[1] : null;
}

/** True when `path` is `prefix` or continues it at a dotted-segment boundary — so
 *  `com.x.network.` (or `com.x.network`) matches `import com.x.network.Foo` and
 *  `import com.x.network.*`, but never `import com.x.networkutils.Foo`. */
function underPrefix(path, prefix) {
  const pn = prefix.endsWith('.') ? prefix.slice(0, -1) : prefix;
  return path === pn || path.startsWith(pn + '.');
}

function run(root, config) {
  const block = config?.transportFreePresentation;
  if (!block) return { ok: true, violations: [], scanned: 0 }; // key absent → gate skipped (warn: 0 scanned)

  const banned = block.bannedImportPrefixes || [];
  const isPresentation = presentationMatcher(block.presentationModules);
  // Fold to the accessor spelling so a hyphenated transport module reached via a
  // type-safe accessor (:core:network-transport ↔ projects.core.networkTransport) matches.
  // Reads `transportModules` ONLY — deliberately NOT the implementationOnlyModules
  // union. This gate bans presentation from depending on the listed modules in ANY
  // configuration, which is transport-specific semantics: a module can legitimately
  // be never-api() (implementationOnlyModules) while presentation still holds
  // implementation() edges to it (e.g. a session module read by signed-out UI).
  const transportFolded = new Set((config.transportModules || []).map(canonicalModule));

  const presModules = discoverModules(root).filter((m) => isPresentation(m.mod));
  const violations = [];

  // Layer 1 — GRADLE: a presentation module must not depend on a transport module in
  // ANY configuration (implementation/api/…). This is stricter than the api()-only
  // implementation-only-modules gate: presentation must not touch transport at all.
  for (const { file, rel, mod } of presModules) {
    for (const { notation, line } of extractAllProjectRefs(readFileSync(file, 'utf8'))) {
      if (transportFolded.has(canonicalModule(notation))) {
        violations.push(
          `${rel}:${line}: ${mod} depends on transport module ${notation} — presentation must consume a domain error type, not transport`,
        );
      }
    }
  }

  // Layer 2 — SOURCE: no banned import under any presentation module's src/ (every
  // source set, tests included). Directory prefixes are `<module>/src/`, so a nested
  // module's sources (a sibling subdir, never under this module's src/) are excluded.
  const presSrcDirs = presModules.map((m) => m.rel.slice(0, -'/build.gradle.kts'.length) + '/src/');
  const sourceFiles = presSrcDirs.length
    ? walk(root, { prune: (rel, base) => commonDirPrune(rel, base) })
        .filter((f) => f.endsWith('.kt'))
        .filter((f) => {
          const rel = relOf(root, f);
          return presSrcDirs.some((d) => rel.startsWith(d));
        })
    : [];
  for (const f of sourceFiles) {
    const rel = relOf(root, f);
    const lines = stripNonCode(readFileSync(f, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      const path = importPath(line);
      if (path && banned.some((p) => underPrefix(path, p))) {
        violations.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    });
  }

  return { ok: violations.length === 0, violations, scanned: presModules.length + sourceFiles.length };
}

export default { name, describe, run };
