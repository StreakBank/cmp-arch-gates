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
  // Generic alias for transportModules (the never-api() protected-module list). The
  // implementation-only-modules gate's invariant is generic ("depend on these with
  // implementation(), never api()"); `transportModules` names the common motivating
  // case (a transport module leaking its surface). Both keys are accepted and unioned
  // — `transportModules` stays for back-compat; `implementationOnlyModules` reads
  // cleanly for a foundation module that isn't transport-shaped.
  implementationOnlyModules: [],
  dataApiBannedImports: ['io.ktor', 'kotlinx.serialization'],
  crossOwnerDataApiAllowlist: [],
  docsRef: null,
  // Type-name suffixes that identify a data-source (datasource-visibility gate).
  dataSourceTypeSuffixes: ['RemoteDataSource', 'LocalDataSource'],
  // Data-layer directory segments (relative, no leading/trailing slash).
  dataApiDir: 'data/api',
  dataImplDir: 'data/impl',
  layerRules: DEFAULT_LAYER_RULES,
  // Gradle-standard included-build directories that hold precompiled convention
  // plugins (module-direction attributes their project() edges to appliers). These
  // are Gradle conventions, not a project fact; override for a differently-named
  // included build.
  conventionPluginDirs: ['build-logic', 'buildSrc'],
  // Optional Compose-stability-config block { file, allowlist:[{module,reason}],
  // composeCompilerMarkers:[…] }. Absent → the stability-config gate is skipped.
  stabilityConfig: null,
  // Optional presentation-transport-isolation block { bannedImportPrefixes:[…],
  // presentationModules?:[…] }. Absent → the transport-free-presentation gate is skipped.
  transportFreePresentation: null,
  // Optional *Screen-file-contract block { presentationModules?, sourceSets?,
  // screenFileSuffix?, exemptFileSuffixes?, maxScreenComposables?, maxScreenLines?,
  // maxSectionLines?, allowlist:[{file,reason}] }. Absent → the
  // presentation-file-shape gate is skipped.
  presentationFileShape: null,
  // Optional test-presence block { modulePatterns:[…], minFiles?, allowlist:[{module,reason}] }.
  // Absent → the test-presence gate is skipped.
  testPresence: null,
  // Optional no-created-at-start block { tokens?:[…], allowlist:[{file,reason}] }.
  // Absent → the no-created-at-start gate is skipped.
  noCreatedAtStart: null,
  // Optional stale-doc-refs block { sourceExtensions?:[…], allowPatterns?:[regex…],
  // excludePatterns?:[regex…], allowlist:[{ref,reason}] }. Absent → the stale-doc-refs
  // gate is skipped.
  staleDocRefs: null,
};

const STRING_ARRAY_KEYS = ['transportModules', 'implementationOnlyModules', 'dataApiBannedImports', 'dataSourceTypeSuffixes', 'conventionPluginDirs'];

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
  if ('stabilityConfig' in raw && raw.stabilityConfig !== null) {
    const sc = raw.stabilityConfig;
    if (typeof sc !== 'object' || Array.isArray(sc)) {
      throw new Error('cmp-arch-gates: config key "stabilityConfig" must be an object (or null)');
    }
    if (typeof sc.file !== 'string') {
      throw new Error('cmp-arch-gates: stabilityConfig.file must be a string (the stability-config file path)');
    }
    if ('allowlist' in sc) {
      if (!Array.isArray(sc.allowlist)) throw new Error('cmp-arch-gates: stabilityConfig.allowlist must be an array');
      for (const e of sc.allowlist) {
        if (!e || typeof e.module !== 'string') {
          throw new Error('cmp-arch-gates: each stabilityConfig.allowlist entry needs a string "module"');
        }
      }
    }
    if ('composeCompilerMarkers' in sc) {
      if (!Array.isArray(sc.composeCompilerMarkers) || !sc.composeCompilerMarkers.every((x) => typeof x === 'string')) {
        throw new Error('cmp-arch-gates: stabilityConfig.composeCompilerMarkers must be an array of strings');
      }
    }
  }
  if ('transportFreePresentation' in raw && raw.transportFreePresentation !== null) {
    const tfp = raw.transportFreePresentation;
    if (typeof tfp !== 'object' || Array.isArray(tfp)) {
      throw new Error('cmp-arch-gates: config key "transportFreePresentation" must be an object (or null)');
    }
    // bannedImportPrefixes is required within the block — a package prefix can't be
    // derived from a module path, so there's no safe default.
    if (
      !Array.isArray(tfp.bannedImportPrefixes) ||
      tfp.bannedImportPrefixes.length === 0 ||
      !tfp.bannedImportPrefixes.every((x) => typeof x === 'string')
    ) {
      throw new Error(
        'cmp-arch-gates: transportFreePresentation.bannedImportPrefixes must be a non-empty array of strings',
      );
    }
    if ('presentationModules' in tfp) {
      if (!Array.isArray(tfp.presentationModules) || !tfp.presentationModules.every((x) => typeof x === 'string')) {
        throw new Error('cmp-arch-gates: transportFreePresentation.presentationModules must be an array of strings');
      }
    }
  }
  if ('presentationFileShape' in raw && raw.presentationFileShape !== null) {
    const pfs = raw.presentationFileShape;
    if (typeof pfs !== 'object' || Array.isArray(pfs)) {
      throw new Error('cmp-arch-gates: config key "presentationFileShape" must be an object (or null)');
    }
    for (const k of ['presentationModules', 'sourceSets', 'exemptFileSuffixes']) {
      if (k in pfs && (!Array.isArray(pfs[k]) || !pfs[k].every((x) => typeof x === 'string'))) {
        throw new Error(`cmp-arch-gates: presentationFileShape.${k} must be an array of strings`);
      }
    }
    for (const k of ['maxScreenComposables', 'maxScreenLines', 'maxSectionLines']) {
      if (k in pfs && (!Number.isInteger(pfs[k]) || pfs[k] < 1)) {
        throw new Error(`cmp-arch-gates: presentationFileShape.${k} must be a positive integer`);
      }
    }
    if ('screenFileSuffix' in pfs && typeof pfs.screenFileSuffix !== 'string') {
      throw new Error('cmp-arch-gates: presentationFileShape.screenFileSuffix must be a string');
    }
    if ('allowlist' in pfs) {
      if (!Array.isArray(pfs.allowlist)) throw new Error('cmp-arch-gates: presentationFileShape.allowlist must be an array');
      for (const e of pfs.allowlist) {
        if (!e || typeof e.file !== 'string' || typeof e.reason !== 'string') {
          throw new Error('cmp-arch-gates: each presentationFileShape.allowlist entry needs string "file" and "reason"');
        }
      }
    }
  }

  if ('testPresence' in raw && raw.testPresence !== null) {
    const tp = raw.testPresence;
    if (typeof tp !== 'object' || Array.isArray(tp)) {
      throw new Error('cmp-arch-gates: config key "testPresence" must be an object (or null)');
    }
    // modulePatterns is required within the block — there is no safe default for
    // "which modules must ship tests" (matching everything would be surprising).
    if (
      !Array.isArray(tp.modulePatterns) ||
      tp.modulePatterns.length === 0 ||
      !tp.modulePatterns.every((x) => typeof x === 'string')
    ) {
      throw new Error('cmp-arch-gates: testPresence.modulePatterns must be a non-empty array of strings');
    }
    if ('minFiles' in tp && (!Number.isInteger(tp.minFiles) || tp.minFiles < 1)) {
      throw new Error('cmp-arch-gates: testPresence.minFiles must be a positive integer');
    }
    if ('allowlist' in tp) {
      if (!Array.isArray(tp.allowlist)) throw new Error('cmp-arch-gates: testPresence.allowlist must be an array');
      for (const e of tp.allowlist) {
        if (!e || typeof e.module !== 'string' || typeof e.reason !== 'string') {
          throw new Error('cmp-arch-gates: each testPresence.allowlist entry needs string "module" and "reason"');
        }
      }
    }
  }
  if ('noCreatedAtStart' in raw && raw.noCreatedAtStart !== null) {
    const nc = raw.noCreatedAtStart;
    if (typeof nc !== 'object' || Array.isArray(nc)) {
      throw new Error('cmp-arch-gates: config key "noCreatedAtStart" must be an object (or null)');
    }
    if ('tokens' in nc && (!Array.isArray(nc.tokens) || nc.tokens.length === 0 || !nc.tokens.every((x) => typeof x === 'string'))) {
      throw new Error('cmp-arch-gates: noCreatedAtStart.tokens must be a non-empty array of strings');
    }
    if ('allowlist' in nc) {
      if (!Array.isArray(nc.allowlist)) throw new Error('cmp-arch-gates: noCreatedAtStart.allowlist must be an array');
      for (const e of nc.allowlist) {
        if (!e || typeof e.file !== 'string' || typeof e.reason !== 'string') {
          throw new Error('cmp-arch-gates: each noCreatedAtStart.allowlist entry needs string "file" and "reason"');
        }
      }
    }
  }
  if ('staleDocRefs' in raw && raw.staleDocRefs !== null) {
    const sd = raw.staleDocRefs;
    if (typeof sd !== 'object' || Array.isArray(sd)) {
      throw new Error('cmp-arch-gates: config key "staleDocRefs" must be an object (or null)');
    }
    for (const k of ['sourceExtensions', 'allowPatterns', 'excludePatterns']) {
      if (k in sd && (!Array.isArray(sd[k]) || !sd[k].every((x) => typeof x === 'string'))) {
        throw new Error(`cmp-arch-gates: staleDocRefs.${k} must be an array of strings`);
      }
    }
    for (const k of ['allowPatterns', 'excludePatterns']) {
      for (const p of sd[k] || []) {
        try {
          new RegExp(p);
        } catch (e) {
          throw new Error(`cmp-arch-gates: invalid staleDocRefs.${k} regex "${p}": ${e.message}`);
        }
      }
    }
    if ('allowlist' in sd) {
      if (!Array.isArray(sd.allowlist)) throw new Error('cmp-arch-gates: staleDocRefs.allowlist must be an array');
      for (const e of sd.allowlist) {
        if (!e || typeof e.ref !== 'string' || typeof e.reason !== 'string') {
          throw new Error('cmp-arch-gates: each staleDocRefs.allowlist entry needs string "ref" and "reason"');
        }
      }
    }
  }

  return { ...DEFAULTS, ...raw, _found: found, _path: path };
}

/**
 * The effective never-api() protected-module list for the implementation-only-modules
 * gate (and the transport-free-presentation Gradle layer, which shares it): the
 * deduped union of the legacy `transportModules` key and its generic alias
 * `implementationOnlyModules`. Either or both may be set; both are honored.
 */
export function implementationOnlyModulesOf(config) {
  const a = config?.transportModules || [];
  const b = config?.implementationOnlyModules || [];
  return [...new Set([...a, ...b])];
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
