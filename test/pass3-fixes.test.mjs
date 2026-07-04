// Regression tests for the THIRD (scanner-focused) audit pass over deps.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractAllProjectRefs, extractApiProjectRefs } from '../lib/deps.mjs';

// #1 / #6 — a project()/config-call inside a Kotlin raw (triple-quoted) string is NOT a dep
test('project() inside a raw string is not harvested', () => {
  assert.deepEqual(extractAllProjectRefs('val d = """use api(project(":core:network")) here"""'), []);
  assert.deepEqual(
    extractAllProjectRefs('tasks.register("h") { doLast { println("""add implementation(project(":home:feature"))""") } }'),
    [],
  );
});

// #4 — a projects.x accessor inside a plain string literal is NOT a dep
test('projects.x inside a string literal is not harvested', () => {
  assert.deepEqual(extractAllProjectRefs('val help = "add implementation(projects.home.feature) to build"'), []);
});

// #2 — DependencyHandler.add("cfg", project(...)) IS a dep (and api is detected)
test('add("implementation", project(":x")) is a dependency; add("api", …) is an api export', () => {
  const d = extractAllProjectRefs('dependencies { add("implementation", project(":home:feature")) }');
  assert.equal(d.length, 1);
  assert.equal(d[0].notation, ':home:feature');
  const a = extractApiProjectRefs('add("api", project(":core:network"))');
  assert.equal(a.length, 1);
  assert.equal(a[0].notation, ':core:network');
});

// #3 — string-invoke "cfg"(project(...)) IS a dep
test('"implementation"(project(":x")) is a dependency; "api"(…) is an api export', () => {
  assert.equal(extractAllProjectRefs('"implementation"(project(":home:feature"))')[0].notation, ':home:feature');
  assert.equal(extractApiProjectRefs('"api"(project(":core:network"))').length, 1);
});

// #5 — extra project() args (configuration=/path=) and trailing commas ARE deps
test('project(path=…, configuration=…) and trailing comma are dependencies', () => {
  assert.equal(extractAllProjectRefs('implementation(project(":core:x", configuration = "default"))')[0].notation, ':core:x');
  assert.equal(
    extractAllProjectRefs('implementation(project(path = ":core:x", configuration = "testFixtures"))')[0].notation,
    ':core:x',
  );
  assert.equal(extractAllProjectRefs('implementation(project(":core:x"),)')[0].notation, ':core:x');
});

// Regression guards: idiomatic deps still work; chained task wiring still excluded
test('idiomatic deps still extracted; chained task wiring still excluded', () => {
  assert.equal(extractAllProjectRefs('implementation(project(":home:feature"))')[0].notation, ':home:feature');
  assert.equal(extractApiProjectRefs('api(project(":core:network"))')[0].notation, ':core:network');
  assert.deepEqual(extractAllProjectRefs('from(project(":home:feature").layout.buildDirectory)'), []);
});
