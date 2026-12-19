function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function timestamp() {
  return new Date().toISOString();
}

export function createNode(text = '', parentId = null, id = makeId()) {
  return {
    id,
    parentId,
    position: 0,
    text,
    done: false,
    collapsed: false,
    deleted: false,
    updatedAt: timestamp()
  };
}

export function findNode(nodes, id) {
  return nodes.find(node => node.id === id);
}

export function childrenOf(nodes, parentId) {
  return nodes
    .filter(node => !node.deleted && node.parentId === parentId)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

export function descendantIds(nodes, id) {
  const ids = [id];
  const visit = parentId => {
    for (const node of nodes) {
      if (node.parentId === parentId && !ids.includes(node.id)) {
        ids.push(node.id);
        visit(node.id);
      }
    }
  };
  visit(id);
  return ids;
}

export function isDescendant(nodes, ancestorId, nodeId) {
  let current = findNode(nodes, nodeId);
  const seen = new Set();
  while (current?.parentId && !seen.has(current.id)) {
    if (current.parentId === ancestorId) return true;
    seen.add(current.id);
    current = findNode(nodes, current.parentId);
  }
  return false;
}

export function renumber(nodes, parentId) {
  const positions = new Map(childrenOf(nodes, parentId).map((node, index) => [node.id, index]));
  let changed = false;
  const next = nodes.map(node => {
    if (!positions.has(node.id)) return node;
    const position = positions.get(node.id);
    if (node.position === position) return node;
    changed = true;
    return { ...node, position, updatedAt: timestamp() };
  });
  return changed ? next : nodes;
}

export function placeNode(nodes, id, parentId, index) {
  const node = findNode(nodes, id);
  if (!node || node.deleted) return nodes;
  if (parentId !== null && (parentId === id || isDescendant(nodes, id, parentId))) return nodes;

  const oldParentId = node.parentId;
  let remaining = nodes.filter(item => item.id !== id);
  remaining = renumber(remaining, oldParentId);
  if (parentId !== oldParentId) remaining = renumber(remaining, parentId);

  const siblings = childrenOf(remaining, parentId);
  const targetIndex = Math.max(0, Math.min(index, siblings.length));
  siblings.splice(targetIndex, 0, { ...node, parentId });
  const positions = new Map(siblings.map((item, position) => [item.id, position]));

  const next = remaining.map(item => {
    if (!positions.has(item.id)) return item;
    const position = positions.get(item.id);
    return item.position === position ? item : { ...item, position, updatedAt: timestamp() };
  });
  next.push({ ...node, parentId, position: targetIndex, updatedAt: timestamp() });
  return next;
}

export function addNode(nodes, { parentId = null, afterId = null, text = '', id = makeId() } = {}) {
  if (afterId !== null) {
    const after = findNode(nodes, afterId);
    if (!after || after.deleted) return nodes;
    parentId = after.parentId;
    const siblings = childrenOf(nodes, parentId);
    const index = siblings.findIndex(node => node.id === afterId) + 1;
    const node = createNode(text, parentId, id);
    return placeNode([...nodes, node], id, parentId, index);
  }

  const index = childrenOf(nodes, parentId).length;
  const node = createNode(text, parentId, id);
  return placeNode([...nodes, node], id, parentId, index);
}

export function updateNode(nodes, id, patch) {
  return nodes.map(node => node.id === id ? { ...node, ...patch, updatedAt: timestamp() } : node);
}

export function deleteSubtree(nodes, id) {
  const ids = new Set(descendantIds(nodes, id));
  return nodes.map(node => ids.has(node.id) && !node.deleted
    ? { ...node, deleted: true, updatedAt: timestamp() }
    : node);
}

export function indentNode(nodes, id) {
  const node = findNode(nodes, id);
  if (!node) return nodes;
  const siblings = childrenOf(nodes, node.parentId);
  const index = siblings.findIndex(item => item.id === id);
  if (index <= 0) return nodes;
  const previous = siblings[index - 1];
  return placeNode(nodes, id, previous.id, childrenOf(nodes, previous.id).length);
}

export function outdentNode(nodes, id) {
  const node = findNode(nodes, id);
  if (!node?.parentId) return nodes;
  const parent = findNode(nodes, node.parentId);
  if (!parent) return nodes;
  const siblings = childrenOf(nodes, parent.parentId);
  const index = siblings.findIndex(item => item.id === parent.id);
  return placeNode(nodes, id, parent.parentId, index + 1);
}

export function moveNode(nodes, id, direction) {
  const node = findNode(nodes, id);
  if (!node) return nodes;
  const siblings = childrenOf(nodes, node.parentId);
  const index = siblings.findIndex(item => item.id === id);
  const target = index + direction;
  if (target < 0 || target >= siblings.length) return nodes;
  return placeNode(nodes, id, node.parentId, target);
}

export function moveNodeRelative(nodes, id, targetId, placement) {
  if (id === targetId) return nodes;
  const node = findNode(nodes, id);
  const target = findNode(nodes, targetId);
  if (!node || !target || node.deleted || target.deleted) return nodes;

  if (placement === 'inside') {
    return placeNode(nodes, id, targetId, childrenOf(nodes, targetId).length);
  }

  const siblings = childrenOf(nodes, target.parentId);
  const targetIndex = siblings.findIndex(item => item.id === targetId);
  const nodeIndex = siblings.findIndex(item => item.id === id);
  let index;
  if (node.parentId === target.parentId) {
    if (placement === 'before') {
      index = targetIndex > nodeIndex ? targetIndex - 1 : targetIndex;
    } else {
      index = targetIndex >= nodeIndex ? targetIndex : targetIndex + 1;
    }
  } else {
    index = targetIndex + (placement === 'after' ? 1 : 0);
  }
  return placeNode(nodes, id, target.parentId, index);
}
