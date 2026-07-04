# cmp-arch-gates

Deterministic **architecture gates** for KMP / Compose Multiplatform codebases — a
layered-module-DAG + boundary/visibility linter you run in CI or locally. It fails the
build when the module graph or layer boundaries drift, so an accumulated-drift class of
regression (a `core → feature` inversion, a transport type leaking into a `data:api`
contract, a data-source going public) can't silently return.

**Project-agnostic core, per-project config.** The CLI hardcodes no module names, no
allowlists, no doc paths. Every project fact lives in the consuming repo's
`.arch-gates/config.json`. Point the CLI at any KMP repo that follows the
`:<module>:feature` / `:<module>:data:api` / `:<module>:data:impl` / `:core:*`
convention and it works.

## Install

```sh
npx cmp-arch-gates@<version> check          # no install; pin the version in CI
# or
npm i -D cmp-arch-gates
```

Requires Node ≥ 18. Zero runtime dependencies.

## Use

```sh
cmp-arch-gates check                        # scan cwd, config from ./.arch-gates/config.json
cmp-arch-gates check --root path/to/repo    # scan a specific repo root
cmp-arch-gates check --only module-direction
cmp-arch-gates list                         # print the gates
```

Exit `0` = all pass, `1` = a gate failed, `2` = usage/config error.

## Onboard a new repo

```sh
cmp-arch-gates init --detect
```

Scaffolds a starter `.arch-gates/config.json` and scans the repo for **candidate**
facts — `:core:*` modules that depend on Ktor (transport candidates), existing
cross-owner `data:api` `api()` edges (allowlist-with-a-reason or remove), and
whether the config-independent gates already pass. It prints them for you to
confirm; it never silently writes a module name or auto-allowlists an existing
edge (that would make the gate green by hiding drift). Fill in the 1–2 confirmed
facts, add the CI line, done. `init` refuses to overwrite an existing config
without `--force`.

## The gates

| Gate | Fails when | Config |
|------|-----------|--------|
| `module-direction` | `core → feature/data/domain`, `data:api → data:impl`, or `feature → feature` edge exists | — (structural) |
| `implementation-only-modules` | a configured module is `api()`-exported instead of `implementation()` | `transportModules` |
| `data-api-purity` | a `*/data/api` source file imports a banned transport/serialization prefix | `dataApiBannedImports` |
| `datasource-visibility` | a `*(Remote\|Local)DataSource` type in `*/data/impl` isn't `internal`/`private` | — (naming convention) |
| `cross-owner-dataapi` | a `*/data/api` `api()`-re-exports another owner's `data:api` and it isn't allowlisted | `crossOwnerDataApiAllowlist` |

Layer is inferred from the Gradle-notation suffix; `build/`, `build-logic/`, VCS/IDE
caches, and `test-fixtures` are excluded; `datasource-visibility` also skips every
`*Test*` source set.

## Configure

`.arch-gates/config.json` in the consuming repo:

```json
{
  "$schema": "https://raw.githubusercontent.com/StreakBank/cmp-arch-gates/main/schema/config.schema.json",
  "transportModules": [":core:network"],
  "dataApiBannedImports": ["io.ktor", "kotlinx.serialization"],
  "crossOwnerDataApiAllowlist": [
    { "owner": "catalog/data/api", "dep": ":pricing:data:api", "reason": "documented carve-out" }
  ],
  "docsRef": "docs/ARCHITECTURE.md"
}
```

All keys are optional. Omitted: `transportModules` → that gate is a no-op;
`dataApiBannedImports` → the `io.ktor` / `kotlinx.serialization` default;
`crossOwnerDataApiAllowlist` → zero tolerance (any cross-owner re-export fails);
`docsRef` → no pointer in failure output.

## Adapting to a different module layout

The defaults assume the conventional suffix-style KMP layout (`:<module>:feature`,
`:<module>:data:api`, `:<module>:data:impl`), `(Remote|Local)DataSource` naming, and
`data/api` / `data/impl` directories. Repos that differ configure it — nothing is
hardcoded in the core:

```json
{
  "layerRules": [
    { "layer": "core", "prefix": ":core:" },
    { "layer": "feature", "prefix": ":feature:" },
    { "layer": "data-api", "suffix": ":data:api" },
    { "layer": "data-impl", "suffix": ":data:impl" }
  ],
  "dataSourceTypeSuffixes": ["NetworkDataSource", "LocalDataSource"],
  "dataApiDir": "data/api",
  "dataImplDir": "data/impl"
}
```

- **`layerRules`** — ordered rules mapping a Gradle notation to a canonical layer
  (`core`/`feature`/`data-api`/`data-impl`/`domain`/`fixtures`) by `prefix`, `suffix`,
  or `regex`; first match wins. This is how a **prefix-style** repo (`:feature:home`,
  à la Now-in-Android) opts in. If the configured rules classify **no** feature/data
  module, `module-direction` **fails loudly** rather than greenwash — a mismatched
  convention is never mistaken for a clean graph.
- **`dataSourceTypeSuffixes`** — type-name suffixes the visibility gate treats as a
  data source (default `RemoteDataSource`/`LocalDataSource`).
- **`dataApiDir`** / **`dataImplDir`** — the data-layer directory segments.

A config-independent gate that scans **zero** candidate files prints a `warn` (not a
silent `ok`), so "not applicable to this layout" is always visibly distinct from
"clean."

## CI

Pin an exact version and call it from any CI system:

```yaml
- run: npx cmp-arch-gates@<version> check
```

## Develop

```sh
npm test        # node --test test/*.test.mjs — fixture-driven, zero deps
```

Each gate is a pure `run(root, config) → { ok, violations }` module under `lib/gates/`.
Adding a gate: add the module, register it in `lib/gates/registry.mjs`, add a fixture
test. Keep every project fact in config, never in the gate.
