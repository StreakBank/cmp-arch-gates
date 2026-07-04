#!/usr/bin/env node
// cmp-arch-gates — deterministic architecture gates for KMP / Compose Multiplatform.
//
//   cmp-arch-gates check [--root <dir>] [--config <dir>] [--only <gate>]
//   cmp-arch-gates init  [--root <dir>] [--detect] [--force]
//   cmp-arch-gates list
//
// Exit 0 = all selected gates pass; 1 = a gate failed; 2 = usage / config error.
// Project facts come from <root>/.arch-gates/config.json (or --config <dir>);
// the core carries none.

import { resolve } from 'node:path';
import { statSync } from 'node:fs';
import { loadConfig } from '../lib/config.mjs';
import { GATES } from '../lib/gates/registry.mjs';
import { initConfig } from '../lib/init.mjs';
import { discoverModules } from '../lib/walk.mjs';

const VALUE_FLAGS = new Set(['--root', '--config', '--only']);

function parseArgs(argv) {
  const args = { _: [], unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.has(a)) {
      const v = argv[i + 1];
      if (v === undefined || v === '' || v.startsWith('-')) {
        args.unknown.push(`${a} (missing value)`);
        continue;
      }
      args[a.slice(2)] = v;
      i++;
    } else if (a === '--detect') args.detect = true;
    else if (a === '--force') args.force = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else if (a.startsWith('-')) args.unknown.push(a);
    else args._.push(a);
  }
  return args;
}

const USAGE = `cmp-arch-gates — architecture gates for KMP / Compose Multiplatform

Usage:
  cmp-arch-gates check [--root <dir>] [--config <dir>] [--only <gate>]
  cmp-arch-gates init  [--root <dir>] [--detect] [--force]
  cmp-arch-gates list

Options:
  --root <dir>     Repo root to scan (default: cwd)
  --config <dir>   Config dir holding config.json (default: <root>/.arch-gates)
  --only <gate>    (check) run a single gate by name
  --detect         (init) scan the repo and report candidate config facts
  --force          (init) overwrite an existing .arch-gates/config.json
`;

function die(msg, code = 2) {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'check';

if (args.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}
if (args.unknown.length) die(`unknown option(s): ${args.unknown.join(', ')}\n\n${USAGE}`);

if (cmd === 'list') {
  for (const g of GATES) console.log(`${g.name}\n    ${g.describe}`);
  process.exit(0);
}

const root = resolve(args.root || process.cwd());
try {
  if (!statSync(root).isDirectory()) die(`--root is not a directory: ${root}`);
} catch {
  die(`--root does not exist: ${root}`);
}

if (cmd === 'init') {
  const res = initConfig(root, { detect: args.detect, force: args.force });
  (res.ok ? console.log : console.error)(res.message);
  process.exit(res.ok ? 0 : 2);
}

if (cmd !== 'check') die(`unknown command: ${cmd}\n\n${USAGE}`);

// Refuse to report PASS on a tree with no Gradle modules (typo'd --root, wrong
// cwd, sparse checkout) — a gate that scanned nothing must not read as green.
if (discoverModules(root).length === 0) {
  die(`no Gradle modules (build.gradle.kts) found under ${root} — refusing to report PASS on an empty scan.`);
}

let config;
try {
  config = loadConfig(root, args.config);
} catch (e) {
  die(e.message);
}

const selected = args.only ? GATES.filter((g) => g.name === args.only) : GATES;
if (args.only && selected.length === 0) {
  die(`unknown gate: ${args.only}\nrun "cmp-arch-gates list" for the gate names.`);
}
if (!config._found) console.error(`note: no config at ${config._path} — running with defaults.\n`);

let failed = 0;
for (const g of selected) {
  let res;
  try {
    res = g.run(root, config);
  } catch (e) {
    die(`ERROR[${g.name}]: ${e.message}`);
  }
  if (!res.ok) {
    failed++;
    console.error(`FAIL[${g.name}]: ${g.describe}`);
    for (const v of res.violations) console.error(`  ${v}`);
    if (config.docsRef) console.error(`  see ${config.docsRef}`);
  } else {
    if (res.scanned === 0) {
      console.error(`warn[${g.name}]: 0 candidate files scanned — is this gate applicable to your layout?`);
    }
    console.log(`ok[${g.name}]`);
  }
}

if (failed) {
  console.error(`\nARCH GATES FAILED (${failed}/${selected.length})`);
  process.exit(1);
}
console.log(`\nALL ARCH GATES PASSED (${selected.length})`);
process.exit(0);
