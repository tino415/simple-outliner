import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addNode,
  childrenOf,
  deleteSubtree,
  findNode,
  indentNode,
  moveNode,
  moveNodeRelative,
  outdentNode
} from '../public/tree.js';

function ids(nodes, parentId) {
  return childrenOf(nodes, parentId).map(node => node.id);
}

test('adds nested nodes in position order', () => {
  let nodes = addNode([], { text: 'Root', id: 'root' });
  nodes = addNode(nodes, { parentId: 'root', text: 'Child', id: 'child' });
  nodes = addNode(nodes, { parentId: 'root', text: 'Second', id: 'second' });
  assert.deepEqual(ids(nodes, null), ['root']);
  assert.deepEqual(ids(nodes, 'root'), ['child', 'second']);
  assert.deepEqual(childrenOf(nodes, 'root').map(node => node.position), [0, 1]);
});

test('indents and outdents without losing hierarchy', () => {
  let nodes = addNode([], { text: 'Root', id: 'root' });
  nodes = addNode(nodes, { parentId: 'root', text: 'A', id: 'a' });
  nodes = addNode(nodes, { parentId: 'root', text: 'B', id: 'b' });
  nodes = indentNode(nodes, 'b');
  assert.equal(findNode(nodes, 'b').parentId, 'a');
  assert.deepEqual(ids(nodes, 'root'), ['a']);
  assert.deepEqual(ids(nodes, 'a'), ['b']);
  nodes = outdentNode(nodes, 'b');
  assert.equal(findNode(nodes, 'b').parentId, 'root');
  assert.deepEqual(ids(nodes, 'root'), ['a', 'b']);
});

test('moves siblings and supports drag placements', () => {
  let nodes = addNode([], { text: 'Root', id: 'root' });
  for (const id of ['a', 'b', 'c']) nodes = addNode(nodes, { parentId: 'root', text: id, id });
  nodes = moveNode(nodes, 'c', -1);
  assert.deepEqual(ids(nodes, 'root'), ['a', 'c', 'b']);
  nodes = moveNodeRelative(nodes, 'a', 'b', 'after');
  assert.deepEqual(ids(nodes, 'root'), ['c', 'b', 'a']);
  nodes = moveNodeRelative(nodes, 'a', 'c', 'inside');
  assert.equal(findNode(nodes, 'a').parentId, 'c');
  assert.deepEqual(ids(nodes, 'c'), ['a']);
  const before = nodes;
  nodes = moveNodeRelative(nodes, 'c', 'a', 'inside');
  assert.equal(nodes, before);
});

test('deletes a subtree with tombstones', () => {
  let nodes = addNode([], { text: 'Root', id: 'root' });
  nodes = addNode(nodes, { parentId: 'root', text: 'A', id: 'a' });
  nodes = addNode(nodes, { parentId: 'a', text: 'Child', id: 'child' });
  nodes = deleteSubtree(nodes, 'a');
  assert.equal(findNode(nodes, 'a').deleted, true);
  assert.equal(findNode(nodes, 'child').deleted, true);
  assert.deepEqual(ids(nodes, 'root'), []);
});
