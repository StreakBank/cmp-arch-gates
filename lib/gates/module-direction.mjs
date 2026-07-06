// Gate: the Gradle module graph is a layered DAG.
//   1. no core/* → feature|data|domain (core is the foundation; never points up)
//   2. no data:api → data:impl (contract must not depend on its implementation)
//   3. no feature → feature (siblings reach through the other feature's data:api)
//   4. no domain → data:impl / feature (domain is below the feature layer and
//      depends only on contracts, never on an implementation module or a feature)
// Layer is inferred from each module's gradle notation via config.layerRules
// (default = suffix-style; prefix-style repos override). The direction rules are
// keyed to the canonical layer names, not to any project's naming.
//
// Edges are read from TWO places: a module's own build.gradle.kts (literal
// project(…) deps) AND the precompiled convention plugins it applies — a
// convention plugin injects deps into every applier, invisible to a literal scan
// (see convention-plugins.mjs). Both edge sets run through the same direction rules.

import { readFileSync } from 'node:fs';
import { discoverModules } from '../walk.mjs';
import { layerOf, DEFAULTS } from '../config.mjs';
import { extractAllProjectRefs } from '../deps.mjs';
import { discoverConventionPlugins, conventionEdgesFor, appliedPluginIds } from '../convention-plugins.mjs';

const name = 'module-direction';
const describe =
  'module graph is a layered DAG (no core→feature/data/domain, no data:api→data:impl, no feature→feature, no domain→data:impl/feature)';

const APP = new Set(['feature', 'data-api', 'data-impl', 'domain']);

/** The forbidden-edge-class check, shared by literal and convention-injected edges. */
function edgeViolation(srclayer, dl) {
  if (srclayer === 'core' && ['feature', 'data-api', 'data-impl', 'domain'].includes(dl)) {
    return `core → ${dl} (core must not depend on a feature/data/domain module)`;
  }
  if (srclayer === 'data-api' && dl === 'data-impl') {
    return 'data:api → data:impl (contract must not depend on its implementation)';
  }
  if (srclayer === 'feature' && dl === 'feature') {
    return "feature → feature (cross-feature reach-through; depend on the other feature's :data:api)";
  }
  if (srclayer === 'domain' && dl === 'data-impl') {
    return 'domain → data:impl (domain must depend on the :data:api contract, never its implementation)';
  }
  if (srclayer === 'domain' && dl === 'feature') {
    return 'domain → feature (domain is below the feature layer; it must not depend up)';
  }
  return '';
}

function run(root, config) {
  const cfg = { ...DEFAULTS, ...(config || {}) };
  const rules = cfg.layerRules;
  const conv = discoverConventionPlugins(root, cfg.conventionPluginDirs);
  const modules = discoverModules(root).filter((m) => !m.mod.endsWith(':test-fixtures'));
  const violations = [];
  let known = 0; // modules classified into any known layer (core + app layers)
  let app = 0; // modules classified into feature/data-api/data-impl/domain
  let suspicious = 0; // 'other' modules whose name LOOKS like feature/data/domain

  for (const { file, rel, mod } of modules) {
    const srclayer = layerOf(mod, rules);
    if (APP.has(srclayer)) {
      app++;
      known++;
    } else if (srclayer === 'core') known++;
    else if (/:(feature|data|domain)(:|$)/.test(mod)) suspicious++;

    const text = readFileSync(file, 'utf8');

    // Literal project(…) edges declared in the module's own build file.
    for (const { notation } of extractAllProjectRefs(text)) {
      const bad = edgeViolation(srclayer, layerOf(notation, rules));
      if (bad) violations.push(`${rel}:  ${mod} → ${notation}   [${bad}]`);
    }

    // Edges injected by the convention plugins this module applies (transitive).
    for (const { notation, via } of conventionEdgesFor(appliedPluginIds(text), conv)) {
      const bad = edgeViolation(srclayer, layerOf(notation, rules));
      if (bad) violations.push(`${rel}:  ${mod} → ${notation}   [via convention plugin ${via}] [${bad}]`);
    }
  }

  // Not-applicable guard: a repo has modules whose names LOOK like feature/data/
  // domain (e.g. :feature:home) but NONE classified into an app layer — the
  // layerRules don't match this repo's convention. Fail loudly rather than report a
  // green built on classifying nothing. A repo that genuinely has no feature/data
  // modules (only :core:* + infra like :app:compose) is NOT flagged — those infra
  // names don't look like feature/data/domain, so `suspicious` stays 0 and the clean
  // DAG passes.
  if (app === 0 && suspicious >= 1) {
    return {
      ok: false,
      scanned: 0,
      violations: [
        `no feature/data/domain module matched the configured layer convention, but ` +
          `${suspicious} module name(s) look like one (e.g. :feature:home). Set ` +
          '"layerRules" in .arch-gates/config.json to match this repo\'s convention.',
      ],
    };
  }
  return { ok: violations.length === 0, violations, scanned: known };
}

export default { name, describe, run };
