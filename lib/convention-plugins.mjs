// Precompiled convention plugins (Gradle build-logic / buildSrc) inject module
// dependencies that never appear in an applying module's own build.gradle.kts —
// they are declared once in `<build-logic>/src/main/kotlin/<id>.gradle.kts` and
// attached to every module whose `plugins { }` block applies that id. A pure
// literal-project()-edge scan of module build files is BLIND to them, so a
// convention plugin can inject a layering-violating edge (e.g. a core module
// applying a plugin that adds a feature dep) with nothing flagging it.
//
// This module discovers those plugins, reads each one's project() edges + the
// convention plugins IT applies, and resolves — transitively, cycle-guarded — the
// full set of edges a given set of applied plugin ids contributes. The
// module-direction gate attributes these to the applying module and runs the same
// direction rules on them.
//
// Plugin id derivation follows Gradle's precompiled-script-plugin rule: the id is
// the file path relative to the Kotlin/Groovy source root, minus the
// `.gradle[.kts]` extension, with directory separators as dots — so a flat
// `foo.bar.gradle.kts` is id `foo.bar` and `com/x/y.gradle.kts` is `com.x.y`
// (a well-formed project's package declaration matches that path, so path-derived
// == package-derived).
//
// Known limits: convention plugins applied via a type-safe accessor (backtick or
// `alias(libs.plugins.…)`) rather than `id("…")` aren't attributed; and included
// builds under a non-standard directory name need `conventionPluginDirs` set.

import { join, sep } from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { walk, relOf } from './walk.mjs';
import { extractAllProjectRefs, stripComments } from './deps.mjs';

const SRC_ROOTS = ['src/main/kotlin', 'src/main/groovy'];

/** Convention-plugin id from a file path relative to its `src/main/{kotlin,groovy}` root. */
function pluginIdFor(relFromSrcRoot) {
  return relFromSrcRoot
    .replace(/\.gradle\.kts$/, '')
    .replace(/\.gradle$/, '')
    .split('/')
    .join('.');
}

/** Plugin ids a build script applies via `id("…")` / `id('…')` (comment-aware). */
export function appliedPluginIds(text) {
  const kept = stripComments(text); // notation lives in a string literal — keep strings, blank comments
  const ids = [];
  for (const m of kept.matchAll(/\bid\s*\(\s*["']([^"']+)["']\s*\)/g)) ids.push(m[1]);
  return ids;
}

/**
 * Discover convention plugins under the configured included-build directories.
 * Returns Map<pluginId, { rel, projectEdges: string[], appliedPlugins: string[] }>.
 */
export function discoverConventionPlugins(root, dirs = ['build-logic', 'buildSrc']) {
  const map = new Map();
  for (const d of dirs) {
    const base = join(root, d);
    try {
      if (!statSync(base).isDirectory()) continue;
    } catch {
      continue; // directory absent — nothing to scan
    }
    const files = walk(base, {
      prune: (rel, b) => b === 'build' || b === '.gradle' || b === 'node_modules' || b === '.git',
    });
    for (const f of files) {
      if (!/\.gradle(\.kts)?$/.test(f)) continue;
      const bn = f.split(sep).pop();
      if (bn === 'build.gradle.kts' || bn === 'build.gradle') continue; // the build-logic module's OWN script, not a plugin
      const relFromBase = relOf(base, f);
      const srcRoot = SRC_ROOTS.find((s) => relFromBase.startsWith(s + '/'));
      if (!srcRoot) continue; // only precompiled scripts under a recognized source root
      const id = pluginIdFor(relFromBase.slice(srcRoot.length + 1));
      const text = readFileSync(f, 'utf8');
      map.set(id, {
        rel: relOf(root, f),
        projectEdges: extractAllProjectRefs(text).map((e) => e.notation),
        appliedPlugins: appliedPluginIds(text),
      });
    }
  }
  return map;
}

/**
 * Transitively resolve the convention-plugin-injected edges for a set of applied
 * plugin ids. Returns [{ notation, via }] where `via` is the plugin id that
 * declared the edge. Cycle-guarded; ids not in the map (external / built-in Gradle
 * plugins) contribute nothing.
 */
export function conventionEdgesFor(appliedIds, map) {
  const out = [];
  const seen = new Set();
  const stack = [...appliedIds];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const node = map.get(id);
    if (!node) continue;
    for (const notation of node.projectEdges) out.push({ notation, via: id });
    for (const applied of node.appliedPlugins) if (!seen.has(applied)) stack.push(applied);
  }
  return out;
}
