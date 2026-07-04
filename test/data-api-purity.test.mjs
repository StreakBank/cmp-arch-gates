import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/data-api-purity.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const cfg = { dataApiBannedImports: ['io.ktor', 'kotlinx.serialization'] };
const src = 'home/data/api/src/commonMain/kotlin/Model.kt';

test('flags an io.ktor import in data:api', () => {
  const r = makeRepo({ [src]: 'import io.ktor.client.HttpClient\n\nclass Model' });
  const res = gate.run(r, cfg);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /Model\.kt:1/);
  cleanup(r);
});

test('flags kotlinx.serialization too', () => {
  const r = makeRepo({ [src]: 'import kotlinx.serialization.Serializable' });
  assert.equal(gate.run(r, cfg).ok, false);
  cleanup(r);
});

test('clean data:api passes', () => {
  const r = makeRepo({ [src]: 'import kotlin.collections.List\n\nclass Model' });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('ignores gradle output (build/ as a sibling of src/)', () => {
  const r = makeRepo({
    'home/data/api/build/generated/Model.kt': 'import io.ktor.client.HttpClient',
  });
  assert.equal(gate.run(r, cfg).ok, true); // not under data/api/src/ → not scanned
  cleanup(r);
});

test('scans a source package literally named build (under src/, not gradle output)', () => {
  const r = makeRepo({
    'home/data/api/src/commonMain/kotlin/build/Model.kt': 'import io.ktor.client.HttpClient',
  });
  assert.equal(gate.run(r, cfg).ok, false); // build under src = source pkg → scanned
  cleanup(r);
});

test('ignores non-data:api source', () => {
  const r = makeRepo({
    'home/data/impl/src/commonMain/kotlin/Ktor.kt': 'import io.ktor.client.HttpClient',
  });
  assert.equal(gate.run(r, cfg).ok, true);
  cleanup(r);
});

test('honors a custom banned list', () => {
  const r = makeRepo({ [src]: 'import com.example.forbidden.Thing' });
  assert.equal(gate.run(r, { dataApiBannedImports: ['com.example.forbidden'] }).ok, false);
  cleanup(r);
});
