// Loads per-project configuration from <root>/.arch-gates/config.json (or a
// --config dir). EVERY project-shaped fact the gates need lives here — module
// naming, layer taxonomy, data-layer paths, transport modules, allowlists — so the
// core is genuinely project-agnostic. The defaults match the conventional
// suffix-style KMP layout (:<module>:feature / :<module>:data:api etc.); a repo
// using a different convention (e.g. prefix-style :feature:home) overrides them.
// A missing config file is allowed — the generic gates still run against defaults.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Layer taxonomy: how a gradle module notation maps to a canonical layer name.
// Ordered — first match wins (so :core:feature classifies as core, not feature).
// The layered-DAG direction rules are keyed to the canonical NAMES below; only the
// matching (prefix/suffix/regex) is configurable.
export const DEFAULT_LAYER_RULES = [
  { layer: 'fixtures', suffix: ':test-fixtures' },
  { layer: 'core', prefix: ':core:' },
  { layer: 'feature', suffix: ':feature' },
  { layer: 'data-api', suffix: ':data:api' },
  { layer: 'data-impl', suffix: ':data:impl' },
  { layer: 'domain', suffix: ':domain' },
];

export const DEFAULTS = {
  transportModules: [],
  dataApiBannedImports: ['io.ktor', 'kotlinx.serialization'],
  crossOwnerDataApiAllowlist: [],
  docsRef: null,
  // Type-name suffixes that identify a data-source (datasource-visibility gate).
  dataSourceTypeSuffixes: ['RemoteDataSource', 'LocalDataSource'],
  // Data-layer directory segments (relative, no leading/trailing slash).
  dataApiDir: 'data/api',
  dataImplDir: 'data/impl',
  layerRules: DEFAULT_LAYER_RULES,
};

const STRING_ARRAY_KEYS = ['transportModules', 'dataApiBannedImports', 'dataSourceTypeSuffixes'];

export function loadConfig(root, configDir) {
  const dir = configDir || join(root, '.arch-gates');
  const path = join(dir, 'config.json');
  let raw = {};
  let found = false;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
    found = true;
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`cmp-arch-gates: invalid ${path}: ${e.message}`);
  }

  for (const k of [...STRING_ARRAY_KEYS, 'crossOwnerDataApiAllowlist', 'layerRules']) {
    if (k in raw && !Array.isArray(raw[k])) throw new Error(`cmp-arch-gates: config key "${k}" must be an array`);
  }
  for (const k of STRING_ARRAY_KEYS) {
    if (k in raw && !raw[k].every((x) => typeof x === 'string')) {
      throw new Error(`cmp-arch-gates: config key "${k}" must be an array of strings`);
    }
  }
  for (const entry of raw.crossOwnerDataApiAllowlist || []) {
    if (!entry || typeof entry.owner !== 'string' || typeof entry.dep !== 'string') {
      throw new Error('cmp-arch-gates: each crossOwnerDataApiAllowlist entry needs string "owner" and "dep"');
    }
  }
  for (const rule of raw.layerRules || []) {
    if (!rule || typeof rule.layer !== 'string' || !(rule.prefix || rule.suffix || rule.regex)) {
      throw new Error('cmp-arch-gates: each layerRules entry needs a string "layer" and one of prefix/suffix/regex');
    }
    if (rule.regex) {
      try {
        new RegExp(rule.regex);
      } catch (e) {
        throw new Error(`cmp-arch-gates: invalid layerRules regex "${rule.regex}": ${e.message}`);
      }
    }
  }

  return { ...DEFAULTS, ...raw, _found: found, _path: path };
}

/** Classify a gradle module notation into a canonical layer via the config rules. */
export function layerOf(mod, rules = DEFAULT_LAYER_RULES) {
  for (const r of rules) {
    if (
      (r.prefix && mod.startsWith(r.prefix)) ||
      (r.suffix && mod.endsWith(r.suffix)) ||
      (r.regex && new RegExp(r.regex).test(mod))
    ) {
      return r.layer;
    }
  }
  return 'other';
}
