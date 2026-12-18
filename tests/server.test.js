import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server/index.js';

test('serves the PWA and syncs authenticated state', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'simple-outliner-'));
  const server = await createAppServer({
    authToken: 'test-token',
    dataFile: path.join(directory, 'state.json')
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const authorization = { Authorization: 'Bearer test-token' };

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const unauthorized = await fetch(`${base}/api/state`);
  assert.equal(unauthorized.status, 401);

  const node = {
    id: 'root',
    parentId: null,
    position: 0,
    text: 'Root',
    done: false,
    collapsed: false,
    deleted: false,
    updatedAt: new Date().toISOString()
  };
  const sync = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseRevision: 0, baseNodes: [], localNodes: [node] })
  });
  assert.equal(sync.status, 200);
  const state = await sync.json();
  assert.equal(state.revision, 1);
  assert.equal(state.nodes[0].text, 'Root');

  const stored = await fetch(`${base}/api/state`, { headers: authorization });
  assert.equal(stored.status, 200);
  assert.equal((await stored.json()).nodes[0].id, 'root');

  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Simple Outliner<\/title>/);

  const assets = [
    '/app.js',
    '/tree.js',
    '/styles.css',
    '/manifest.webmanifest',
    '/sw.js',
    '/icons/icon.svg',
    '/icons/icon-192.png',
    '/icons/icon-512.png'
  ];
  for (const asset of assets) {
    const response = await fetch(`${base}${asset}`);
    assert.equal(response.status, 200, asset);
  }
});
