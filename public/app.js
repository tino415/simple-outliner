import {
  addNode,
  updateNode,
  deleteSubtree,
  indentNode,
  outdentNode,
  moveNode,
  moveNodeRelative,
  childrenOf,
  findNode
} from './tree.js';

const LOCAL_KEY = 'simple-outliner:local:v1';
const BASE_KEY = 'simple-outliner:base:v1';
const TOKEN_KEY = 'simple-outliner:token';
const outline = document.querySelector('#outline');
const searchInput = document.querySelector('#search');
const tokenInput = document.querySelector('#sync-token');
const statusElement = document.querySelector('#sync-status');

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readStorage(key) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function seedNodes() {
  let nodes = [];
  nodes = addNode(nodes, { text: 'Welcome to Simple Outliner', id: 'welcome' });
  nodes = addNode(nodes, { parentId: 'welcome', text: 'Press Enter to add a bullet', id: 'welcome-enter' });
  nodes = addNode(nodes, { parentId: 'welcome', text: 'Press Tab to indent and Shift+Tab to outdent', id: 'welcome-indent' });
  nodes = addNode(nodes, { parentId: 'welcome', text: 'Use Sync now to back up and sync', id: 'welcome-sync' });
  return nodes;
}

const storedLocal = readStorage(LOCAL_KEY);
const storedBase = readStorage(BASE_KEY);
let localNodes = Array.isArray(storedLocal?.nodes) ? storedLocal.nodes : seedNodes();
let baseState = storedBase && Number.isInteger(storedBase.revision) && Array.isArray(storedBase.nodes)
  ? storedBase
  : { revision: 0, nodes: [] };
let undoStack = [];
let redoStack = [];
let editVersion = 0;
let focusId = null;
let dragId = null;
let syncInFlight = false;
let textEditOriginal = null;
let textEditId = null;

try {
  tokenInput.value = sessionStorage.getItem(TOKEN_KEY) ?? '';
} catch {
  tokenInput.value = '';
}

function saveLocal() {
  writeStorage(LOCAL_KEY, { nodes: localNodes });
}

function saveBase() {
  writeStorage(BASE_KEY, baseState);
}

function setStatus(message, state = '') {
  statusElement.textContent = message;
  statusElement.dataset.state = state;
}

function finishTextEdit() {
  if (!textEditOriginal || !textEditId) return;
  if (localNodes !== textEditOriginal) {
    undoStack.push(textEditOriginal);
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
  }
  textEditOriginal = null;
  textEditId = null;
}

function commit(nextNodes) {
  if (nextNodes === localNodes) return;
  finishTextEdit();
  undoStack.push(localNodes);
  if (undoStack.length > 50) undoStack.shift();
  redoStack = [];
  localNodes = nextNodes;
  editVersion += 1;
  saveLocal();
  render();
  setStatus('Unsaved changes', 'dirty');
}

function undo() {
  finishTextEdit();
  if (!undoStack.length) return;
  redoStack.push(localNodes);
  localNodes = undoStack.pop();
  editVersion += 1;
  saveLocal();
  render();
  setStatus('Unsaved changes', 'dirty');
}

function redo() {
  finishTextEdit();
  if (!redoStack.length) return;
  undoStack.push(localNodes);
  localNodes = redoStack.pop();
  editVersion += 1;
  saveLocal();
  render();
  setStatus('Unsaved changes', 'dirty');
}

function makeMatcher(term) {
  const cache = new Map();
  const matches = (id, seen = new Set()) => {
    if (cache.has(id)) return cache.get(id);
    if (seen.has(id)) return false;
    const node = findNode(localNodes, id);
    if (!node || node.deleted) return false;
    const nextSeen = new Set(seen);
    nextSeen.add(id);
    const result = node.text.toLowerCase().includes(term)
      || childrenOf(localNodes, id).some(child => matches(child.id, nextSeen));
    cache.set(id, result);
    return result;
  };
  return matches;
}

function actionButton(action, id, label, text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.action = action;
  button.dataset.id = id;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = text;
  return button;
}

function clearDropStyles(row) {
  row.classList.remove('drop-before', 'drop-after', 'drop-inside');
  delete row.dataset.drop;
}

function renderNode(node, depth, matches, container, ancestors) {
  if (node.deleted || ancestors.has(node.id) || (matches && !matches(node.id))) return;
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(node.id);
  const children = childrenOf(localNodes, node.id);
  const item = document.createElement('div');
  item.className = 'node-item';
  const row = document.createElement('div');
  row.className = 'node-row';
  row.style.setProperty('--depth', depth);
  row.dataset.id = node.id;

  const handle = document.createElement('span');
  handle.className = 'drag-handle';
  handle.textContent = '⋮⋮';
  handle.title = 'Drag to reorder or nest';
  handle.draggable = true;
  handle.addEventListener('dragstart', event => {
    dragId = node.id;
    row.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', node.id);
  });
  handle.addEventListener('dragend', () => {
    dragId = null;
    row.classList.remove('dragging');
    clearDropStyles(row);
  });
  row.append(handle);

  if (children.length) {
    const toggle = actionButton('toggle-collapse', node.id, node.collapsed ? 'Expand item' : 'Collapse item', node.collapsed ? '▶' : '▼');
    toggle.className = 'toggle';
    row.append(toggle);
  } else {
    const spacer = document.createElement('span');
    spacer.className = 'toggle-spacer';
    row.append(spacer);
  }

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'node-check';
  checkbox.checked = node.done;
  checkbox.dataset.action = 'toggle-done';
  checkbox.dataset.id = node.id;
  checkbox.setAttribute('aria-label', `Mark ${node.text || 'item'} complete`);
  row.append(checkbox);

  const input = document.createElement('input');
  input.type = 'text';
  input.className = `node-text${node.done ? ' done' : ''}`;
  input.value = node.text;
  input.dataset.nodeInput = node.id;
  input.setAttribute('aria-label', 'Item text');
  row.append(input);

  const actions = document.createElement('div');
  actions.className = 'node-actions';
  actions.append(
    actionButton('add-child', node.id, 'Add child', '+'),
    actionButton('indent', node.id, 'Indent', '→'),
    actionButton('outdent', node.id, 'Outdent', '←'),
    actionButton('move-up', node.id, 'Move up', '↑'),
    actionButton('move-down', node.id, 'Move down', '↓'),
    actionButton('delete', node.id, 'Delete item', '×')
  );
  row.append(actions);

  row.addEventListener('dragover', event => {
    if (!dragId || dragId === node.id) return;
    event.preventDefault();
    const rect = row.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    const placement = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
    row.classList.remove('drop-before', 'drop-after', 'drop-inside');
    row.classList.add(`drop-${placement}`);
    row.dataset.drop = placement;
    event.dataTransfer.dropEffect = 'move';
  });
  row.addEventListener('dragleave', () => clearDropStyles(row));
  row.addEventListener('drop', event => {
    event.preventDefault();
    if (!dragId) return;
    const placement = row.dataset.drop ?? 'inside';
    const id = dragId;
    dragId = null;
    row.classList.remove('dragging');
    clearDropStyles(row);
    const next = moveNodeRelative(localNodes, id, node.id, placement);
    if (next !== localNodes) {
      focusId = id;
      commit(next);
    }
  });

  item.append(row);
  container.append(item);
  if (children.length && (!node.collapsed || matches)) {
    const childContainer = document.createElement('div');
    childContainer.className = 'node-children';
    item.append(childContainer);
    for (const child of children) renderNode(child, depth + 1, matches, childContainer, nextAncestors);
  }
}

function render() {
  const term = searchInput.value.trim().toLowerCase();
  const matches = term ? makeMatcher(term) : null;
  const roots = childrenOf(localNodes, null).filter(node => !matches || matches(node.id));
  outline.replaceChildren();
  if (!roots.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = term ? 'No matching items' : 'No items yet. Add one to get started.';
    outline.append(empty);
  } else {
    for (const node of roots) renderNode(node, 0, matches, outline, new Set());
  }
  if (focusId) {
    const input = [...outline.querySelectorAll('[data-node-input]')].find(element => element.dataset.nodeInput === focusId);
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
    focusId = null;
  }
}

function addRoot() {
  const id = makeId();
  focusId = id;
  commit(addNode(localNodes, { text: '', id }));
}

function addSibling(id) {
  const newId = makeId();
  finishTextEdit();
  focusId = newId;
  commit(addNode(localNodes, { afterId: id, text: '', id: newId }));
}

function addChild(id) {
  const newId = makeId();
  finishTextEdit();
  focusId = newId;
  commit(addNode(localNodes, { parentId: id, text: '', id: newId }));
}

async function syncNow() {
  const token = tokenInput.value.trim();
  if (!token) {
    setStatus('Enter a sync token', 'error');
    tokenInput.focus();
    return;
  }
  if (syncInFlight) return;
  syncInFlight = true;
  const version = editVersion;
  setStatus('Syncing…');
  try {
    const response = await fetch('/api/sync', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        baseRevision: baseState.revision,
        baseNodes: baseState.nodes,
        localNodes
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? `Sync failed (${response.status})`);
    if (!Number.isInteger(result.revision) || !Array.isArray(result.nodes)) throw new Error('Invalid sync response');
    baseState = { revision: result.revision, nodes: result.nodes };
    saveBase();
    if (editVersion === version) {
      localNodes = result.nodes;
      saveLocal();
      render();
      setStatus(`Synced · revision ${result.revision}`, 'synced');
    } else {
      setStatus('Synced; newer local edits pending', 'dirty');
    }
  } catch (error) {
    const message = error instanceof TypeError ? 'Offline · saved locally' : error.message;
    setStatus(message, 'error');
  } finally {
    syncInFlight = false;
  }
}

outline.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = button.dataset.id;
  switch (button.dataset.action) {
    case 'toggle-collapse': {
      const node = findNode(localNodes, id);
      if (node) commit(updateNode(localNodes, id, { collapsed: !node.collapsed }));
      break;
    }
    case 'add-child':
      addChild(id);
      break;
    case 'indent':
      focusId = id;
      commit(indentNode(localNodes, id));
      break;
    case 'outdent':
      focusId = id;
      commit(outdentNode(localNodes, id));
      break;
    case 'move-up':
      focusId = id;
      commit(moveNode(localNodes, id, -1));
      break;
    case 'move-down':
      focusId = id;
      commit(moveNode(localNodes, id, 1));
      break;
    case 'delete':
      commit(deleteSubtree(localNodes, id));
      break;
  }
});

outline.addEventListener('focusin', event => {
  if (!(event.target instanceof Element)) return;
  const input = event.target.closest('input.node-text');
  if (!input) return;
  if (textEditId !== input.dataset.nodeInput) {
    finishTextEdit();
    textEditOriginal = localNodes;
    textEditId = input.dataset.nodeInput;
  }
});

outline.addEventListener('focusout', event => {
  if (event.target instanceof Element && event.target.closest('input.node-text')) finishTextEdit();
});

outline.addEventListener('input', event => {
  if (!(event.target instanceof Element)) return;
  const input = event.target.closest('input.node-text');
  if (!input) return;
  const id = input.dataset.nodeInput;
  if (textEditId !== id) {
    finishTextEdit();
    textEditOriginal = localNodes;
    textEditId = id;
  }
  localNodes = updateNode(localNodes, id, { text: input.value });
  editVersion += 1;
  saveLocal();
  setStatus('Unsaved changes', 'dirty');
});

outline.addEventListener('change', event => {
  if (!(event.target instanceof Element)) return;
  const checkbox = event.target.closest('input[data-action="toggle-done"]');
  if (!checkbox) return;
  const id = checkbox.dataset.id;
  const node = findNode(localNodes, id);
  if (node) commit(updateNode(localNodes, id, { done: checkbox.checked }));
});

outline.addEventListener('keydown', event => {
  if (!(event.target instanceof Element)) return;
  const input = event.target.closest('input.node-text');
  if (!input) return;
  const id = input.dataset.nodeInput;
  if (event.key === 'Enter') {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) addChild(id);
    else addSibling(id);
  } else if (event.key === 'Tab') {
    event.preventDefault();
    finishTextEdit();
    focusId = id;
    commit(event.shiftKey ? outdentNode(localNodes, id) : indentNode(localNodes, id));
  } else if (event.altKey && event.key === 'ArrowUp') {
    event.preventDefault();
    finishTextEdit();
    focusId = id;
    commit(moveNode(localNodes, id, -1));
  } else if (event.altKey && event.key === 'ArrowDown') {
    event.preventDefault();
    finishTextEdit();
    focusId = id;
    commit(moveNode(localNodes, id, 1));
  } else if (event.key === 'Escape') {
    input.blur();
  }
});

searchInput.addEventListener('input', render);
document.querySelector('#add-root').addEventListener('click', addRoot);
document.querySelector('#sync-now').addEventListener('click', syncNow);
document.querySelector('#undo').addEventListener('click', undo);
document.querySelector('#redo').addEventListener('click', redo);

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  }
});

tokenInput.addEventListener('change', () => {
  try {
    if (tokenInput.value.trim()) sessionStorage.setItem(TOKEN_KEY, tokenInput.value.trim());
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    return;
  }
});

saveLocal();
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
if (tokenInput.value.trim()) syncNow();
window.addEventListener('online', () => {
  if (tokenInput.value.trim()) syncNow();
});
