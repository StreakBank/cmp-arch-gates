// Regression tests for the final (bounded) audit pass over the pass-3 extractor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractAllProjectRefs, extractApiProjectRefs } from '../lib/deps.mjs';

// #1 — configuration attribution survives a comment on the api( line (token look-back)
test('api() export with a rationale comment is still detected as an api dep', () => {
  const a = extractApiProjectRefs(
    'api( // exported so downstream can pattern-match the network error taxonomy\n    project(":core:network"))',
  );
  assert.equal(a.length, 1);
  assert.equal(a[0].notation, ':core:network');
  const b = extractApiProjectRefs(
    'api(\n    // exported for the error-taxonomy pattern match used downstream\n    project(":core:network"))',
  );
  assert.equal(b.length, 1);
});

// #2 / #4 — chained task wiring is not a dependency regardless of formatting
test('chained task wiring is excluded across newline / safe-call / space-before-dot', () => {
  assert.deepEqual(extractAllProjectRefs('from(project(":home:feature")\n    .layout.buildDirectory.dir("g"))'), []);
  assert.deepEqual(extractAllProjectRefs('from(project(":home:feature") .layout)'), []);
  assert.deepEqual(extractAllProjectRefs('x(project(":home:feature")?.layout)'), []);
});

// #3 — a stray quoted word before project() must not be read as the configuration
test('stray listOf("api", project(...)) is not tagged as an api export', () => {
  const all = extractAllProjectRefs('val markers = listOf("api", project(":core:network"))');
  assert.equal(all.length, 1);
  assert.equal(all[0].config, null); // not "api"
  assert.deepEqual(extractApiProjectRefs('val markers = listOf("api", project(":core:network"))'), []);
});

// #6 (method-call form) — accessor task wiring via a method call is excluded
test('accessor method-call task wiring is excluded', () => {
  assert.deepEqual(extractAllProjectRefs('dependsOn(projects.home.feature.tasks.named("x"))'), []);
});

// regression — the idiomatic forms still resolve config correctly
test('idiomatic api / add / string-invoke still resolve config', () => {
  assert.equal(extractApiProjectRefs('api(project(":core:network"))')[0].notation, ':core:network');
  assert.equal(extractApiProjectRefs('add("api", project(":core:network"))').length, 1);
  assert.equal(extractApiProjectRefs('"api"(project(":core:network"))').length, 1);
  assert.equal(extractAllProjectRefs('implementation(project(":home:feature"))')[0].config, 'implementation');
});
