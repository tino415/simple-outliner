import http from 'node:http';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import { mergeNodes, normalizeNodes } from './state.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultPublicDir = path.join(rootDir, 'public');
const defaultDataFile = path.join(rootDir, 'data', 'state.json');
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon']
]);

function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function authorized(req, authToken) {
  if (!authToken) return false;
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const actual = Buffer.from(token);
  const expected = Buffer.from(authToken);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('request body is too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function loadState(dataFile) {
  try {
    const parsed = JSON.parse(await readFile(dataFile, 'utf8'));
    if (!Number.isInteger(parsed.revision) || parsed.revision < 0) throw new Error('invalid revision');
    return { revision: parsed.revision, nodes: normalizeNodes(parsed.nodes) };
  } catch (error) {
    if (error.code === 'ENOENT') return { revision: 0, nodes: [] };
    throw error;
  }
}

async function persistState(dataFile, state) {
  await mkdir(path.dirname(dataFile), { recursive: true });
  const temporary = `${dataFile}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(state, null, 2));
  await rename(temporary, dataFile);
}

async function serveStatic(req, res, pathname, publicDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(publicDir, relative);
  if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${path.sep}`)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': contentTypes.get(path.extname(filePath)) ?? 'application/octet-stream',
      'Content-Length': body.length
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error.code !== 'ENOENT' || path.extname(relative)) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    const body = await readFile(path.join(publicDir, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  }
}

export async function createAppServer(options = {}) {
  const authToken = options.authToken ?? process.env.AUTH_TOKEN ?? '';
  const dataFile = options.dataFile ?? process.env.DATA_FILE ?? defaultDataFile;
  const publicDir = options.publicDir ?? defaultPublicDir;
  let state = await loadState(dataFile);
  let queue = Promise.resolve();

  const enqueue = task => {
    const result = queue.then(task, task);
    queue = result.catch(() => {});
    return result;
  };

  const server = http.createServer(async (req, res) => {
    setSecurityHeaders(res);
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);
      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (pathname.startsWith('/api/')) {
        if (!authToken) {
          sendJson(res, 503, { error: 'sync is not configured' });
          return;
        }
        if (!authorized(req, authToken)) {
          sendJson(res, 401, { error: 'unauthorized' });
          return;
        }
        if (pathname === '/api/state' && req.method === 'GET') {
          sendJson(res, 200, state);
          return;
        }
        if (pathname === '/api/sync' && req.method === 'POST') {
          const body = await readJson(req);
          if (!Number.isInteger(body.baseRevision) || body.baseRevision < 0) throw new Error('baseRevision must be a non-negative integer');
          const result = await enqueue(async () => {
            const baseNodes = normalizeNodes(body.baseNodes);
            const localNodes = normalizeNodes(body.localNodes);
            const merged = mergeNodes(baseNodes, localNodes, state.nodes);
            const changed = JSON.stringify(merged) !== JSON.stringify([...state.nodes].sort((a, b) => a.id.localeCompare(b.id)));
            if (changed) {
              state = { revision: state.revision + 1, nodes: merged };
              await persistState(dataFile, state);
            }
            return state;
          });
          sendJson(res, 200, result);
          return;
        }
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      await serveStatic(req, res, pathname, publicDir);
    } catch (error) {
      const message = error instanceof SyntaxError ? 'invalid JSON' : error.message;
      sendJson(res, 400, { error: message || 'bad request' });
    }
  });

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '127.0.0.1';
  const server = await createAppServer();
  server.listen(port, host, () => {
    console.log(`Simple Outliner listening on http://${host}:${port}`);
  });
}
