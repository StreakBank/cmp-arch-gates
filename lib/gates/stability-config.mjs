// Gate: the Compose stability configuration file is TRUTHFUL.
// A stability-config file lists fully-qualified types the Compose compiler should
// treat as stable (so strong-skipping applies to composables taking them). Two ways
// it silently lies, each disabling stability coverage without any build failure:
//
//   1. A listed FQN no longer resolves to a real declaration — a class was renamed
//      or moved package, and the stale entry now marks nothing stable. The compiler
//      doesn't error on an unresolved config line; it just ignores it.
//   2. A module applies the Compose compiler plugin DIRECTLY but never wires the
//      stability configuration file, so its composables recompose without the
//      annotations the config was meant to supply.
//
// This gate makes both loud. It is entirely config-driven (stabilityConfig block in
// .arch-gates/config.json); absent that block it is skipped (0 candidates scanned).
// Nothing here is project-specific — the config file path, the direct-application
// markers, and the wiring-exempt module allowlist are all supplied by the consumer.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { walk, relOf, commonDirPrune, escapeRe, discoverModules } from '../walk.mjs';
import { stripComments, stripNonCode } from '../deps.mjs';
import { DEFAULTS } from '../config.mjs';

const name = 'stability-config';
const describe =
  'Compose stability config is truthful (every listed FQN resolves; every direct compose-compiler module wires it)';

// How a module applies the Compose compiler plugin DIRECTLY (vs inheriting it from
// a convention plugin). Canonical Gradle id + the `kotlin("plugin.compose")`
// accessor. A repo using a version-catalog alias (`alias(libs.plugins.…)`) sets its
// own marker via stabilityConfig.composeCompilerMarkers.
const DEFAULT_COMPOSE_COMPILER_MARKERS = ['org.jetbrains.kotlin.plugin.compose', 'kotlin("plugin.compose")'];

const PKG_RE = /^\s*package\s+([\w.]+)/m;

/** Parse one stability-config line → null (blank/comment) | {wildcard} | {pkg, classes[]} | {bad}. */
function parseEntry(raw) {
  const line = raw.replace(/\/\/.*$/, '').trim(); // strip `//` comment + surrounding ws
  if (!line) return null;
  if (line.includes('*')) {
    // Package wildcard (`com.x.*`, `com.x.**`): everything before the first `*`.
    const prefix = line.slice(0, line.indexOf('*')).replace(/\.$/, '').trim();
    return { text: line, wildcard: true, prefix };
  }
  const pkg = [];
  const classes = [];
  for (const seg of line.split('.')) {
    if (/^[A-Z]/.test(seg)) classes.push(seg);
    else if (classes.length === 0) pkg.push(seg);
    // a lowercase segment AFTER the class chain started is a member ref — ignored
  }
  if (classes.length === 0) return { text: line, bad: 'no class segment (not a fully-qualified type)' };
  return { text: line, wildcard: false, pkg: pkg.join('.'), classes };
}

/** Index every Kotlin source file by its declared package: Map<pkg, code[]>. */
function indexByPackage(root) {
  const files = walk(root, {
    prune: (rel, base) => commonDirPrune(rel, base),
  }).filter((f) => f.endsWith('.kt'));
  const byPkg = new Map();
  const packages = new Set();
  for (const f of files) {
    const code = stripNonCode(readFileSync(f, 'utf8')); // blank strings+comments so decls/pkg match real code only
    const m = PKG_RE.exec(code);
    const pkg = m ? m[1] : '';
    packages.add(pkg);
    if (!byPkg.has(pkg)) byPkg.set(pkg, []);
    byPkg.get(pkg).push(code);
  }
  return { byPkg, packages };
}

function resolvesEntry(entry, index) {
  if (entry.wildcard) {
    // The wildcard resolves if any package equals or is nested under the prefix.
    for (const pkg of index.packages) {
      if (pkg === entry.prefix || pkg.startsWith(entry.prefix + '.')) return true;
    }
    return false;
  }
  const candidates = index.byPkg.get(entry.pkg) || [];
  const decls = entry.classes.map((n) => new RegExp(`(?:class|interface|object)\\s+${escapeRe(n)}\\b`));
  // Nested classes: all segments of the chain must appear in the SAME file.
  return candidates.some((code) => decls.every((re) => re.test(code)));
}

function run(root, config) {
  const c = { ...DEFAULTS, ...(config || {}) };
  const sc = c.stabilityConfig;
  if (!sc) return { ok: true, violations: [], scanned: 0 }; // block absent → gate skipped (warn: 0 scanned)

  const violations = [];
  const configPath = join(root, sc.file);
  let entries = [];
  if (!existsSync(configPath)) {
    violations.push(`stability config file not found: ${sc.file} (stabilityConfig.file)`);
  } else {
    entries = readFileSync(configPath, 'utf8')
      .split('\n')
      .map(parseEntry)
      .filter((e) => e !== null);
    const index = indexByPackage(root);
    for (const e of entries) {
      if (e.bad) {
        violations.push(`${sc.file}: unparseable entry "${e.text}" — ${e.bad}`);
      } else if (!resolvesEntry(e, index)) {
        violations.push(
          `${sc.file}: dead entry "${e.text}" — no matching Kotlin declaration found (renamed or moved?)`,
        );
      }
    }
  }

  // Check 2: direct compose-compiler appliers must wire the config (or be allowlisted).
  const markers =
    sc.composeCompilerMarkers && sc.composeCompilerMarkers.length
      ? sc.composeCompilerMarkers
      : DEFAULT_COMPOSE_COMPILER_MARKERS;
  const allowSet = new Set((sc.allowlist || []).map((a) => a.module));
  let directAppliers = 0;
  for (const { file, rel, mod } of discoverModules(root)) {
    const code = stripComments(readFileSync(file, 'utf8')); // keep strings (markers live in id("…")); blank comments
    const applies = code
      .split('\n')
      .some((ln) => markers.some((mk) => ln.includes(mk)) && !/\bapply\s+false\b/.test(ln));
    if (!applies) continue;
    directAppliers++;
    if (allowSet.has(mod)) continue;
    if (!code.includes('stabilityConfigurationFile')) {
      violations.push(
        `${rel}: module ${mod} applies the Compose compiler plugin directly but does not wire ` +
          `stabilityConfigurationFile — wire it, or add ${mod} to stabilityConfig.allowlist with a reason`,
      );
    }
  }

  return { ok: violations.length === 0, violations, scanned: entries.length + directAppliers };
}

export default { name, describe, run };
