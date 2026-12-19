import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeNodes, normalizeNodes } from '../server/state.js';

function node(id, overrides = {}) {
  return {
    id,
    parentId: null,
    position: 0,
    text: id,
    done: false,
    collapsed: false,
    deleted: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

function byId(nodes) {
  return new Map(nodes.map(item => [item.id, item]));
}

test('merges independent edits from local and remote clients', () => {
  const base = [node('a'), node('b')];
  const local = [node('a', { text: 'local a', updatedAt: '2026-01-02T00:00:00.000Z' }), node('b')];
  const remote = [node('a'), node('b', { text: 'remote b', updatedAt: '2026-01-03T00:00:00.000Z' })];
  const merged = byId(mergeNodes(base, local, remote));
  assert.equal(merged.get('a').text, 'local a');
  assert.equal(merged.get('b').text, 'remote b');
});

test('uses the newest edit for conflicting changes to one node', () => {
  const base = [node('a', { text: 'base' })];
  const local = [node('a', { text: 'local', updatedAt: '2026-01-02T00:00:00.000Z' })];
  const remote = [node('a', { text: 'remote', updatedAt: '2026-01-03T00:00:00.000Z' })];
  assert.equal(mergeNodes(base, local, remote)[0].text, 'remote');
  const newerLocal = [node('a', { text: 'local', updatedAt: '2026-01-04T00:00:00.000Z' })];
  assert.equal(mergeNodes(base, newerLocal, remote)[0].text, 'local');
});

test('preserves deletion tombstones during merge', () => {
  const base = [node('a')];
  const local = [node('a', { deleted: true, updatedAt: '2026-01-02T00:00:00.000Z' })];
  const merged = mergeNodes(base, local, base);
  assert.equal(merged[0].deleted, true);
});

test('rejects missing parents and cycles', () => {
  assert.throws(() => normalizeNodes([node('a', { parentId: 'missing' })]), /missing parent/);
  assert.throws(() => normalizeNodes([
    node('a', { parentId: 'b' }),
    node('b', { parentId: 'a' })
  ]), /cycle/);
});
