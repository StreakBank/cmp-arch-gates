// Gate: data:api modules are pure contract — no transport / wire-format references.
// data:api holds domain models + repository interfaces consumable by any layer;
// Ktor (transport) and serialization internals belong in data:impl, behind the
// contract. Catches both `import <banned>` lines AND fully-qualified references
// (e.g. `@kotlinx.serialization.Serializable`, an `io.ktor.*` type in a signature).
// Banned prefixes and the data:api directory are configurable; the invariant is generic.

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune, escapeRe } from '../walk.mjs';
import { stripNonCode } from '../deps.mjs';
import { DEFAULTS } from '../config.mjs';

const name = 'data-api-purity';
const describe = 'data:api modules are pure contract (no transport / serialization references)';

function run(root, config) {
  const c = { ...DEFAULTS, ...(config || {}) };
  const banned = c.dataApiBannedImports || [];
  if (banned.length === 0) return { ok: true, violations: [], scanned: 0 };
  // Match a banned prefix as a whole dotted token — covers `import io.ktor...`,
  // `@kotlinx.serialization.X`, and inline FQ types — but not `myio.ktor`.
  const re = new RegExp(`(?<![\\w.])(${banned.map(escapeRe).join('|')})\\b`);
  const seg = `/${c.dataApiDir}/src/`; // leading slash → works when a module is at --root

  const files = walk(root, {
    prune: (rel, base) => commonDirPrune(rel, base) || rel.includes('test-fixtures'),
  }).filter((f) => ('/' + relOf(root, f)).includes(seg) && f.endsWith('.kt'));

  const violations = [];
  for (const f of files) {
    const rel = relOf(root, f);
    const lines = stripNonCode(readFileSync(f, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      if (re.test(line)) violations.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  return { ok: violations.length === 0, violations, scanned: files.length };
}

export default { name, describe, run };
