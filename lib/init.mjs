// `cmp-arch-gates init` — scaffold a starter .arch-gates/config.json for a new
// consuming repo, and (with --detect) print CANDIDATE facts discovered by scanning
// the repo. Detect never auto-writes module names or an allowlist: silently
// allowlisting existing edges would make the gate green by hiding drift. It
// reports; the human confirms.

import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { discoverModules, relOf } from './walk.mjs';
import { GATES } from './gates/registry.mjs';
import { DEFAULTS } from './config.mjs';
import { extractApiProjectRefs } from './deps.mjs';

const STARTER = {
  $schema: 'https://raw.githubusercontent.com/StreakBank/cmp-arch-gates/main/schema/config.schema.json',
  transportModules: [],
  dataApiBannedImports: ['io.ktor', 'kotlinx.serialization'],
  crossOwnerDataApiAllowlist: [],
  docsRef: null,
};

// `\bktor\b` catches both the literal coordinate (`io.ktor:…`) and the common
// version-catalog alias (`libs.ktor.client.core`) while excluding the `ktorm` ORM
// substring (no word boundary). Advisory only — the human confirms every candidate.
const KTOR = /\bktor\b/;

export function initConfig(root, { detect = false, force = false } = {}) {
  const dir = join(root, '.arch-gates');
  const path = join(dir, 'config.json');
  if (existsSync(path) && !force) {
    return { ok: false, message: `${relOf(root, path)} already exists — pass --force to overwrite.`, path };
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, JSON.stringify(STARTER, null, 2) + '\n');

  const lines = [`wrote ${relOf(root, path)}`];
  if (detect) {
    lines.push('', 'detected candidates (confirm before adding — nothing below was auto-written):', ...detectFacts(root));
  } else {
    lines.push(
      'next: set transportModules, review crossOwnerDataApiAllowlist, set docsRef.',
      'run `cmp-arch-gates init --detect` to scan this repo for candidates.',
    );
  }
  return { ok: true, message: lines.join('\n'), path };
}

function detectFacts(root) {
  const modules = discoverModules(root);
  const out = [];

  // 1) transport candidates: :core:* modules whose build depends on Ktor.
  const transport = modules
    .filter((m) => m.mod.startsWith(':core:') && KTOR.test(readFileSync(m.file, 'utf8')))
    .map((m) => m.mod);
  out.push(`  transportModules candidates (:core:* depending on Ktor): ${transport.length ? transport.join(', ') : '(none)'}`);

  // 2) existing cross-owner data:api api() edges — allowlist w/ a reason OR remove.
  const edges = [];
  for (const m of modules.filter((m) => m.rel.endsWith('/data/api/build.gradle.kts'))) {
    const ownerpath = m.rel.slice(0, -'/build.gradle.kts'.length);
    const ownermod = ':' + ownerpath.split('/').join(':');
    for (const { notation } of extractApiProjectRefs(readFileSync(m.file, 'utf8'))) {
      if (/:data:api$/.test(notation) && notation !== ownermod) {
        edges.push(`    { "owner": "${ownerpath}", "dep": "${notation}", "reason": "TODO" }`);
      }
    }
  }
  out.push(`  cross-owner data:api api() edges: ${edges.length ? '' : '(none)'}`, ...edges);

  // 3) adoption readiness — the config-independent gates run with defaults.
  out.push('  adoption readiness (config-independent gates):');
  const configDriven = new Set([
    'implementation-only-modules',
    'cross-owner-dataapi',
    'stability-config',
    'test-presence',
    'no-created-at-start',
    'stale-doc-refs',
  ]);
  for (const g of GATES) {
    if (configDriven.has(g.name)) continue;
    out.push(`    ${g.run(root, { ...DEFAULTS }).ok ? 'PASS' : 'FAIL'}  ${g.name}`);
  }
  return out;
}
