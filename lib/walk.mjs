// Filesystem walk + path helpers shared by every gate. Zero dependencies.
// NOTE: symlinked directories and files are NOT followed (a symlink Dirent is
// neither isDirectory() nor isFile()). This keeps the walk loop-safe by
// construction; source reached only through a symlink is out of scope.

import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

/** POSIX-style path of `full` relative to `root` (forward slashes on every OS). */
export function relOf(root, full) {
  return full.slice(root.length + 1).split(sep).join('/');
}

/**
 * Recursively list files under `root`. `prune(rel, base, isDir)` returning true
 * skips a directory subtree (isDir) or an individual file. Returns absolute paths.
 * Iterative; tolerant of unreadable directories; does not follow symlinks.
 */
export function walk(root, { prune } = {}) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue; // unreadable dir — skip, never throw mid-walk
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      const rel = relOf(root, full);
      if (e.isDirectory()) {
        if (prune && prune(rel, e.name, true)) continue;
        stack.push(full);
      } else if (e.isFile()) {
        if (prune && prune(rel, e.name, false)) continue;
        out.push(full);
      }
    }
  }
  return out;
}

/**
 * Directory noise every gate prunes: VCS/tooling caches and Gradle output. A
 * `build` / `build-logic` segment is pruned only when it is Gradle output — i.e.
 * NOT nested under a `src` segment — so a legitimate source package named `build`
 * (e.g. .../src/main/kotlin/com/x/build/) is still scanned. Gradle `build/` is
 * always a sibling of `src/`, never inside it.
 */
export function commonDirPrune(rel, base) {
  if (base === 'node_modules' || base === '.git' || base === '.gradle' || base === '.idea' || base === '.kotlin') {
    return true;
  }
  const segs = rel.split('/');
  for (const gen of ['build', 'build-logic']) {
    const i = segs.indexOf(gen);
    if (i !== -1 && !segs.slice(0, i).includes('src')) return true;
  }
  return false;
}

/** Escape a string for literal use inside a RegExp. */
export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Discover the Gradle module set: every build.gradle.kts under root except the
 * root aggregator, as { file, rel, mod } (mod = ":a:b" gradle notation).
 */
export function discoverModules(root) {
  return walk(root, { prune: commonDirPrune })
    .map((f) => ({ f, rel: relOf(root, f) }))
    .filter(({ rel }) => rel.endsWith('build.gradle.kts') && rel !== 'build.gradle.kts')
    .map(({ f, rel }) => {
      const modpath = rel.slice(0, -'/build.gradle.kts'.length);
      return { file: f, rel, mod: ':' + modpath.split('/').join(':') };
    });
}
