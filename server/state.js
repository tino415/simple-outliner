function nodeKey(node) {
  if (!node) return 'null';
  return JSON.stringify([
    node.id,
    node.parentId,
    node.position,
    node.text,
    node.done,
    node.collapsed,
    node.deleted,
    node.updatedAt
  ]);
}

function sameNode(a, b) {
  return nodeKey(a) === nodeKey(b);
}

function newerNode(a, b) {
  if (!a) return b;
  if (!b) return a;
  const aTime = Date.parse(a.updatedAt) || 0;
  const bTime = Date.parse(b.updatedAt) || 0;
  if (aTime !== bTime) return aTime > bTime ? a : b;
  return nodeKey(a) >= nodeKey(b) ? a : b;
}

export function normalizeNodes(input) {
  if (!Array.isArray(input)) throw new Error('nodes must be an array');
  const ids = new Set();
  const nodes = input.map((node, index) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error(`node ${index} is invalid`);
    const id = typeof node.id === 'string' ? node.id : '';
    if (!id || ids.has(id)) throw new Error(`node ${index} has an invalid or duplicate id`);
    if (typeof node.text !== 'string' || node.text.length > 10000) throw new Error(`node ${id} has invalid text`);
    if (!Number.isFinite(node.position)) throw new Error(`node ${id} has an invalid position`);
    if (typeof node.updatedAt !== 'string' || !Number.isFinite(Date.parse(node.updatedAt))) {
      throw new Error(`node ${id} has an invalid updatedAt`);
    }
    const parentId = node.parentId === null || node.parentId === undefined || node.parentId === ''
      ? null
      : typeof node.parentId === 'string' ? node.parentId : null;
    if (node.parentId !== null && node.parentId !== undefined && node.parentId !== '' && parentId === null) {
      throw new Error(`node ${id} has an invalid parent`);
    }
    ids.add(id);
    return {
      id,
      parentId,
      position: node.position,
      text: node.text,
      done: Boolean(node.done),
      collapsed: Boolean(node.collapsed),
      deleted: Boolean(node.deleted),
      updatedAt: node.updatedAt
    };
  });

  for (const node of nodes) {
    const seen = new Set();
    let current = node;
    while (current.parentId !== null) {
      if (seen.has(current.id)) throw new Error('node hierarchy contains a cycle');
      seen.add(current.id);
      const parent = nodes.find(item => item.id === current.parentId);
      if (!parent) throw new Error(`node ${node.id} has a missing parent`);
      current = parent;
    }
  }
  return nodes;
}

export function mergeNodes(baseInput, localInput, remoteInput) {
  const base = normalizeNodes(baseInput);
  const local = normalizeNodes(localInput);
  const remote = normalizeNodes(remoteInput);
  const baseById = new Map(base.map(node => [node.id, node]));
  const localById = new Map(local.map(node => [node.id, node]));
  const remoteById = new Map(remote.map(node => [node.id, node]));
  const ids = new Set([...baseById.keys(), ...localById.keys(), ...remoteById.keys()]);
  const merged = new Map();

  for (const id of ids) {
    const baseNode = baseById.get(id) ?? null;
    const localNode = localById.get(id) ?? null;
    const remoteNode = remoteById.get(id) ?? null;
    let selected;
    if (sameNode(localNode, remoteNode)) {
      selected = localNode;
    } else if (sameNode(localNode, baseNode)) {
      selected = remoteNode;
    } else if (sameNode(remoteNode, baseNode)) {
      selected = localNode;
    } else {
      selected = newerNode(localNode, remoteNode);
    }
    if (selected) merged.set(id, selected);
  }

  return [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
}
