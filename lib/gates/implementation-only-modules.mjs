// Gate: configured modules are depended on with implementation(), never api().
// A transport/foundation module that is api()-exported leaks its whole surface
// (e.g. an HTTP-shaped error taxonomy) transitively to every downstream module.
// The protected module list is a project fact (config.transportModules); the
// invariant is generic. Uses the shared dep extractor so whitespace / named-arg /
// multi-line / type-safe-accessor api() forms are all caught.

import { readFileSync } from 'node:fs';
import { discoverModules } from '../walk.mjs';
import { extractApiProjectRefs, canonicalModule } from '../deps.mjs';
import { implementationOnlyModulesOf } from '../config.mjs';

const name = 'implementation-only-modules';
const describe =
  'configured foundation/transport modules are depended on with implementation(), never api()';

function run(root, config) {
  // Union of the legacy `transportModules` key and its generic alias
  // `implementationOnlyModules` — see config.mjs::implementationOnlyModulesOf.
  const configured = implementationOnlyModulesOf(config);
  const modules = discoverModules(root);
  if (configured.length === 0) return { ok: true, violations: [], scanned: modules.length };
  // Compare on the canonical (accessor-folded) spelling so a hyphenated transport
  // module reached via a type-safe accessor (:core:network-transport ↔
  // projects.core.networkTransport) still matches.
  const protectedFolded = new Set(configured.map(canonicalModule));

  const violations = [];
  for (const { file, rel } of modules) {
    for (const { notation, line } of extractApiProjectRefs(readFileSync(file, 'utf8'))) {
      if (protectedFolded.has(canonicalModule(notation))) {
        violations.push(`${rel}:${line}: api-exports ${notation} — depend on it with implementation()`);
      }
    }
  }
  return { ok: violations.length === 0, violations, scanned: modules.length };
}

export default { name, describe, run };
