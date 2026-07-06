# Changelog

All notable changes to `cmp-arch-gates` are recorded here. Versioning is semver;
the changelog is the load-bearing artifact (the CLI does not enforce semver).

## 0.2.0

Three additions from a CMP presentation-integrity audit — a new gate plus two
`module-direction` blind-spot fixes. All generic; every project fact stays in the
consumer's `.arch-gates/config.json`.

### Added

- **New gate `stability-config`** — validates a Compose stability configuration
  file. (1) Every fully-qualified entry must resolve to a real Kotlin declaration
  under the source roots (package-line + `class`/`interface`/`object` matching;
  nested classes and `pkg.*` wildcards supported) — a stale FQN silently disables
  stability coverage for that type. (2) Every module that applies the Compose
  compiler plugin *directly* (not via a convention plugin) must wire
  `stabilityConfigurationFile` or be allowlisted with a reason. Config-driven via a
  new optional `stabilityConfig` block (`{ file, allowlist:[{module,reason}],
  composeCompilerMarkers:[…] }`); absent that block the gate is skipped (reports a
  `warn`, not a silent `ok`).

### Fixed

- **`module-direction` no longer blind to convention-plugin-injected edges.** A
  precompiled convention plugin (Gradle `build-logic` / `buildSrc`) can inject a
  `project(…)` dependency into every module applying its id — invisible to a scan of
  the applying module's own `build.gradle.kts`. The gate now discovers convention
  plugins, reads their `project(…)` edges (and the convention plugins *they* apply,
  transitively), and attributes them to each applier. New optional config key
  `conventionPluginDirs` (default `["build-logic", "buildSrc"]`).
- **`module-direction` now treats `*:domain` modules as an edge source.** A domain
  module must not depend on a `*:data:impl` (depend on the `:data:api` contract) or a
  `*:feature` (domain is below the feature layer). `domain → data:api` / `core` /
  `domain` stay allowed.

## 0.1.0

Initial release — deterministic architecture gates for KMP / Compose Multiplatform:
`module-direction`, `implementation-only-modules`, `data-api-purity`,
`datasource-visibility`, `cross-owner-dataapi`. Project-agnostic core, per-project
config in `.arch-gates/config.json`.
