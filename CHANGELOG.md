# Changelog

All notable changes to `cmp-arch-gates` are recorded here. Versioning is semver;
the changelog is the load-bearing artifact (the CLI does not enforce semver).

## 0.4.0

One additive gate from a CMP screen-file-contract campaign (census + git
archaeology across a production multi-module app). Generic; every project fact
stays in the consumer's `.arch-gates/config.json`. Purely additive — existing
consumers are unaffected until they opt in (semver-minor).

### Added

- **New gate `presentation-file-shape`** — the *Screen file contract. Screen files
  (`*Screen.kt` by default) hold the entry+dispatch tier only: ≤ `maxScreenComposables`
  (default 4) `@Composable` declarations AND ≤ `maxScreenLines` (default 400) lines;
  any other composable-bearing presentation file is a section file and stays ≤
  `maxSectionLines` (default 400) lines. Composable-free files and
  `exemptFileSuffixes` (default `ViewModel.kt`) are skipped. Counting runs over
  comment-and-string-blanked source (commented-out composables never count) and
  covers both the annotation-on-own-line and inline `@Composable fun` forms. The
  `allowlist` (`{file, reason}`) is a **burn-down ratchet**: an entry whose file no
  longer violates (or was moved/deleted) fails as stale, so the list only shrinks.
  Skipped (warn, never silent ok) when the `presentationFileShape` config block is
  absent. Rationale observed in the extraction run: screen-file extraction is
  event-driven, never size-driven — files accreted to 1,055/3,775 lines with no
  mechanism to shed mass.

## 0.3.0

One additive gate from a CMP presentation-integrity audit. Generic; every project
fact stays in the consumer's `.arch-gates/config.json`. Purely additive — existing
consumers are unaffected until they opt in (semver-minor).

### Added

- **New gate `transport-free-presentation`** — presentation modules must consume
  errors (and any wire concern) as a *domain* type; transport→domain translation
  happens once at the data boundary, behind the repository contract. The gate
  enforces two layers: (1) **Gradle** — no presentation module declares a
  `project(…)` dependency, in *any* configuration (not just `api()`), on a
  configured `transportModules` entry; (2) **source** — no `.kt` under a
  presentation module's `src/` (every source set, tests included — tests must build
  domain errors too) imports a banned transport package. Config-driven via a new
  optional `transportFreePresentation` block (`{ bannedImportPrefixes:[…],
  presentationModules?:[…] }`). `bannedImportPrefixes` is required within the block
  (a package prefix can't be derived from a module path); `presentationModules`
  defaults to every module whose notation ends in `:feature` (covers `:core:feature`)
  and accepts `*` wildcards. Absent the block the gate is skipped (reports a `warn`,
  not a silent `ok`). Import prefixes match on a dotted-segment boundary, so a
  wildcard import of the banned package is caught while a same-prefixed sibling
  package (`…networkutils`) is not a false positive.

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
