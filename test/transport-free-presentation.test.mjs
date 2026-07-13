import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/transport-free-presentation.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const gk = 'build.gradle.kts';
const cfg = {
  transportModules: [':core:network'],
  transportFreePresentation: { bannedImportPrefixes: ['com.streakbank.core.network.'] },
};

// (a) GRADLE-layer violation: a presentation module depends on a transport module.
test('flags a presentation module depending on a transport module (implementation)', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: 'implementation(project(":core:network"))' });
  const res = gate.run(r, cfg);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /:home:feature depends on transport module :core:network/);
  cleanup(r);
});

// GRADLE layer is stricter than implementation-only-modules: ANY configuration is banned.
test('flags a transport dep declared via api() too (any configuration)', () => {
  const r = makeRepo({ [`home/feature/${gk}`]: 'api(project(":core:network"))' });
  assert.equal(gate.run(r, cfg).ok, false);
  cleanup(r);
});

test('a non-presentation module depending on a transport module is ignored', () => {
  const r = makeRepo({ [`home/data/impl/${gk}`]: 'implementation(project(":core:network"))' });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

// (b) SOURCE-layer violation, INCLUDING a test source set.
test('flags a banned import in a presentation module (commonMain)', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/HomeScreen.kt': 'import com.streakbank.core.network.NetworkError\n\nclass HomeScreen',
  });
  const res = gate.run(r, cfg);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /HomeScreen\.kt:1/);
  cleanup(r);
});

test('flags a banned import in a TEST source set (tests must build domain errors too)', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonTest/kotlin/HomeViewModelTest.kt': 'import com.streakbank.core.network.HttpError',
    'home/feature/src/androidUnitTest/kotlin/HomeAndroidTest.kt': 'import com.streakbank.core.network.HttpError',
  });
  const res = gate.run(r, cfg);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 2);
  cleanup(r);
});

test('flags a wildcard import of the banned package', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/X.kt': 'import com.streakbank.core.network.*',
  });
  assert.equal(gate.run(r, cfg).ok, false);
  cleanup(r);
});

// (c) Clean tree with the config present → pass.
test('clean presentation module passes (domain import + data:api dep)', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: 'implementation(project(":home:data:api"))',
    'home/feature/src/commonMain/kotlin/HomeScreen.kt': 'import com.streakbank.home.domain.HomeError\n\nclass HomeScreen',
  });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('a same-prefixed sibling package is not a false positive', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/X.kt': 'import com.streakbank.core.networkutils.Retry',
  });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('a commented-out banned import is ignored', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/X.kt': '// import com.streakbank.core.network.NetworkError',
  });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

// (d) Config absent → gate skipped (ok, 0 scanned) even with a live violation.
test('key absent → skipped (ok, scanned 0) even with a violation present', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: 'implementation(project(":core:network"))',
    'home/feature/src/commonMain/kotlin/X.kt': 'import com.streakbank.core.network.NetworkError',
  });
  const res = gate.run(r, { transportModules: [':core:network'] }); // no transportFreePresentation block
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 0);
  cleanup(r);
});

// (e) Custom presentationModules list is honored — only the listed module is scanned.
test('custom presentationModules list is honored', () => {
  const custom = {
    transportModules: [':core:network'],
    transportFreePresentation: {
      bannedImportPrefixes: ['com.streakbank.core.network.'],
      presentationModules: [':app:ui'],
    },
  };
  const r = makeRepo({
    [`app/ui/${gk}`]: '',
    'app/ui/src/commonMain/kotlin/Shell.kt': 'import com.streakbank.core.network.NetworkError',
    // :home:feature has the identical violation but is NOT in the custom list → ignored.
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/HomeScreen.kt': 'import com.streakbank.core.network.NetworkError',
  });
  const res = gate.run(r, custom);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 1);
  assert.match(res.violations[0], /app\/ui\/src/);
  assert.equal(
    res.violations.some((v) => v.includes('home/feature')),
    false,
  );
  cleanup(r);
});

// The default presentationModules ("ends in :feature") covers a :core:feature module.
test('default presentationModules covers :core:feature', () => {
  const r = makeRepo({
    [`core/feature/${gk}`]: '',
    'core/feature/src/commonMain/kotlin/X.kt': 'import com.streakbank.core.network.NetworkError',
  });
  assert.equal(gate.run(r, cfg).ok, false);
  cleanup(r);
});

// A banned prefix written WITHOUT a trailing dot still matches on a segment boundary.
test('a prefix without a trailing dot matches on a segment boundary', () => {
  const noDot = { transportFreePresentation: { bannedImportPrefixes: ['com.streakbank.core.network'] } };
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/X.kt': 'import com.streakbank.core.network.NetworkError',
  });
  assert.equal(gate.run(r, noDot).ok, false);
  cleanup(r);
});

// Only source under a presentation module's own src/ is scanned (not a data:impl sibling).
test('ignores banned imports outside presentation modules', () => {
  const r = makeRepo({
    [`home/feature/${gk}`]: '',
    'home/feature/src/commonMain/kotlin/Clean.kt': 'import com.streakbank.home.domain.HomeError',
    // The transport import lives in data:impl — where translation legitimately happens.
    [`home/data/impl/${gk}`]: '',
    'home/data/impl/src/commonMain/kotlin/KtorRemote.kt': 'import com.streakbank.core.network.NetworkError',
  });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

// Decoupling: implementationOnlyModules entries protect against api() re-export
// ONLY (the implementation-only-modules gate); they do NOT ban presentation
// dependencies. A module can be never-api() while presentation legitimately
// holds implementation() edges to it (e.g. a session module read by
// signed-out UI). Only transportModules entries carry the presentation ban.
test('implementationOnlyModules entries do not trigger the presentation ban', () => {
  const decoupled = {
    ...cfg,
    transportModules: [':core:network'],
    implementationOnlyModules: [':core:session'],
  };
  const r = makeRepo({
    [`home/feature/${gk}`]: 'implementation(project(":core:session"))',
  });
  assert.equal(gate.run(r, decoupled).ok, true);
  cleanup(r);
});

test('transportModules entries still ban presentation deps after the decoupling', () => {
  const decoupled = {
    ...cfg,
    transportModules: [':core:network'],
    implementationOnlyModules: [':core:session'],
  };
  const r = makeRepo({
    [`home/feature/${gk}`]: 'implementation(project(":core:network"))',
  });
  assert.equal(gate.run(r, decoupled).ok, false);
  cleanup(r);
});
