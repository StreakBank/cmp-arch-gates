// Gate: no undocumented cross-owner data:api api() re-export.
// A resource's data:api must not be projected/re-exported through ANOTHER owner's
// data:api — that rides one owner's whole contract onto every consumer (a
// module-level server-side-projection coupling). Deliberate carve-outs are
// allowlisted per project; the invariant is generic. Uses the shared dep extractor
// (whitespace / named-arg / multi-line / accessor) and accepts any valid Gradle
// module name (kebab / camel / digit), not just lowercase.

import { readFileSync } from 'node:fs';
import { walk, relOf, commonDirPrune } from '../walk.mjs';
import { extractApiProjectRefs } from '../deps.mjs';

const name = 'cross-owner-dataapi';
const describe = 'no undocumented cross-owner data:api api() re-export (module-level ownership)';

// A data:api gradle notation with a valid (possibly nested / hyphen / camel) owner path.
const IS_DATA_API = /^:[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)*:data:api$/;

function run(root, config) {
  const allow = new Set((config?.crossOwnerDataApiAllowlist || []).map((a) => `${a.owner} -> ${a.dep}`));
  const files = walk(root, {
    prune: (rel, base) => commonDirPrune(rel, base) || rel.includes('test-fixtures'),
  }).filter((f) => relOf(root, f).endsWith('/data/api/build.gradle.kts'));

  const violations = [];
  for (const f of files) {
    const rel = relOf(root, f);
    const ownerpath = rel.slice(0, -'/build.gradle.kts'.length); // e.g. home/data/api
    const ownermod = ':' + ownerpath.split('/').join(':'); //          :home:data:api
    for (const { notation } of extractApiProjectRefs(readFileSync(f, 'utf8'))) {
      if (!IS_DATA_API.test(notation) || notation === ownermod) continue;
      if (!allow.has(`${ownerpath} -> ${notation}`)) {
        violations.push(`${rel}:  ${ownermod} api-exports ${notation}   [cross-owner data:api projection]`);
      }
    }
  }
  return { ok: violations.length === 0, violations, scanned: files.length };
}

export default { name, describe, run };
