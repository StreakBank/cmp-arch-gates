import { test } from 'node:test';
import assert from 'node:assert/strict';
import gate from '../lib/gates/datasource-visibility.mjs';
import { makeRepo, cleanup } from './helpers.mjs';

const dir = 'home/data/impl/src/commonMain/kotlin';

test('flags a default-public RemoteDataSource', () => {
  const r = makeRepo({ [`${dir}/HomeRemoteDataSource.kt`]: 'interface HomeRemoteDataSource' });
  const res = gate.run(r);
  assert.equal(res.ok, false);
  assert.match(res.violations[0], /HomeRemoteDataSource/);
  cleanup(r);
});

test('flags a default-public LocalDataSource impl (class)', () => {
  const r = makeRepo({ [`${dir}/InMemoryHomeLocalDataSource.kt`]: 'class InMemoryHomeLocalDataSource' });
  assert.equal(gate.run(r).ok, false);
  cleanup(r);
});

test('allows internal / private', () => {
  const r = makeRepo({
    [`${dir}/KtorHomeRemoteDataSource.kt`]: 'internal class KtorHomeRemoteDataSource',
    [`${dir}/CacheLocalDataSource.kt`]: 'private class CacheLocalDataSource',
  });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});

test('excludes test source sets and test-fixtures', () => {
  const r = makeRepo({
    'home/data/impl/src/commonTest/kotlin/FakeRemoteDataSource.kt': 'class FakeRemoteDataSource',
    'home/data/impl/src/androidUnitTest/kotlin/StubLocalDataSource.kt': 'class StubLocalDataSource',
    'home/data/api/test-fixtures/src/commonMain/kotlin/FakeRemoteDataSource.kt': 'class FakeRemoteDataSource',
  });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});

test('ignores non-datasource types', () => {
  const r = makeRepo({ [`${dir}/HomeRepositoryImpl.kt`]: 'class HomeRepositoryImpl' });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});

// The extracted gate tightens the original (which anchored on the keyword and so
// missed an explicit `public`): explicit `public` is now flagged, `internal`/
// `private` still pass. Sanctioned on extraction (owner decision); zero-false-
// positive on the origin repo.
test('flags an explicit `public` data source (tightened beyond the original)', () => {
  const r = makeRepo({ [`${dir}/HomeRemoteDataSource.kt`]: 'public interface HomeRemoteDataSource' });
  assert.equal(gate.run(r).ok, false);
  cleanup(r);
});

test('still allows `public` on a non-datasource type', () => {
  const r = makeRepo({ [`${dir}/HomeRepositoryImpl.kt`]: 'public class HomeRepositoryImpl' });
  assert.equal(gate.run(r).ok, true);
  cleanup(r);
});
