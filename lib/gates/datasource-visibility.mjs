// Gate: data-source types in the data-impl layer are internal.
// The data-source interfaces + impls are an internal repo↔transport/cache
// contract; default-public un-seals the repository's Cached/Resource state
// machine to outside callers. A declaration is a violation unless its modifier run
// contains `internal` or `private`. Covers class/interface/object/typealias with
// any leading modifiers (sealed/data/open/enum/annotation/value/expect/actual…) and
// same-line annotations. The type-name suffixes and the data-impl path are
// configurable; the invariant is generic.

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune, escapeRe } from '../walk.mjs';
import { stripNonCode } from '../deps.mjs';
import { DEFAULTS } from '../config.mjs';

const name = 'datasource-visibility';
const describe =
  'data-source types in the data-impl layer are internal (repo↔transport/cache contract)';

const isTestSourceSet = (rel) => /\/src\/[^/]*Test[^/]*\//.test(rel + '/');

function run(root, config) {
  const c = { ...DEFAULTS, ...(config || {}) };
  const suffixAlt = (c.dataSourceTypeSuffixes || []).map(escapeRe).join('|');
  if (!suffixAlt) return { ok: true, violations: [], scanned: 0 };
  // Modifier run (annotations + keywords) → declaration keyword → a name that ENDS
  // in a configured suffix (optional trailing `Impl`), anchored so a mere substring
  // collaborator (RemoteDataSourceFactory / RemoteDataSourceModule) is NOT flagged
  // while a real `…RemoteDataSourceImpl` still is.
  const DECL = new RegExp(
    '^((?:@[\\w.]+(?:\\([^)]*\\))?\\s+|[A-Za-z]+\\s+)*)(class|interface|object|typealias)\\s+[A-Za-z0-9_]*(' +
      suffixAlt +
      ')(Impl)?(?![A-Za-z0-9_])',
  );
  const seg = `/${c.dataImplDir}/src/`;

  const files = walk(root, {
    prune: (rel, base) => commonDirPrune(rel, base) || rel.includes('test-fixtures') || isTestSourceSet(rel),
  }).filter((f) => ('/' + relOf(root, f)).includes(seg) && f.endsWith('.kt'));

  const violations = [];
  for (const f of files) {
    const rel = relOf(root, f);
    const lines = stripNonCode(readFileSync(f, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      const m = DECL.exec(line);
      if (m && !/\b(internal|private)\b/.test(m[1])) violations.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  return { ok: violations.length === 0, violations, scanned: files.length };
}

export default { name, describe, run };
