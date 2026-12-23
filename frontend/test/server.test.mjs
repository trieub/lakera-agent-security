// Unit/integration tests for the Node.js frontend edge server (static SPA + streaming API proxy).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FRONTEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'bank-frontend-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
let backend;
let frontend;
let backendUrl;
let frontendUrl;
let backendSeen;
let backendCancelled;

before(async () => {
  mkdirSync(path.join(tmp, 'dist', 'assets'), { recursive: true });
  writeFileSync(path.join(tmp, 'dist', 'index.html'), '<!doctype html><title>Bank</title><div id="root"></div>');
  writeFileSync(path.join(tmp, 'dist', 'assets', 'app.js'), `console.log('${'x'.repeat(1200)}');`);
  writeFileSync(path.join(tmp, 'dist', 'assets', 'App-abc.js'), 'import{a}from"./shared-1.js";a();');
  writeFileSync(path.join(tmp, 'dist', 'assets', 'App-abc.css'), 'body{}');
  writeFileSync(path.join(tmp, 'dist', 'assets', 'PocApp-def.js'), 'export{};');
  // Build output with ready-made copies; different text shows which one is sent.
  writeFileSync(path.join(tmp, 'dist', 'assets', 'ready.css'), 'raw{}');
  writeFileSync(path.join(tmp, 'dist', 'assets', 'ready.css.br'), brotliCompressSync('from-br{}'));
  writeFileSync(path.join(tmp, 'dist', 'assets', 'ready.css.gz'), gzipSync('from-gz{}'));
  writeFileSync(path.join(tmp, 'dist', 'boot.js'), '/* boot */');
  mkdirSync(path.join(tmp, 'dist', 'fonts'), { recursive: true });
  writeFileSync(path.join(tmp, 'dist', 'fonts', 'test.woff2'), Buffer.from('wOF2'));

  const backendPort = await freePort();
  backend = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      backendSeen = { url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() };
      if (req.url === '/api/stream') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write('{"a":1}\n');
        setTimeout(() => {
          res.write('{"b":2}\n');
          res.end();
        }, 30);
        return;
      }
      if (req.url === '/api/endless') {
        backendCancelled = new Promise((resolve) => res.on('close', () => resolve(true)));
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write('{"a":1}\n');
        return;
      }
      if (req.url === '/api/big') {
        const body = JSON.stringify({ data: 'x'.repeat(4096) });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, method: req.method, body: backendSeen.body }));
    });
  });
  await new Promise((resolve) => backend.listen(backendPort, '127.0.0.1', resolve));
  backendUrl = `http://127.0.0.1:${backendPort}`;

  const frontendPort = await freePort();
  frontendUrl = `http://127.0.0.1:${frontendPort}`;
  frontend = spawn(process.execPath, ['server.mjs'], {
    cwd: FRONTEND_DIR,
    env: {
      ...process.env,
      PORT: String(frontendPort),
      HOST: '127.0.0.1',
      BACKEND_URL: backendUrl,
      STATIC_DIR: path.join(tmp, 'dist'),
      MAX_UPLOAD_BYTES: '32',
      ADMIN_BASIC_AUTH: 'ops:test-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  frontend.stderr.on('data', (d) => process.stderr.write(String(d)));
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${frontendUrl}/healthz`);
      if (r.ok) return;
    } catch {
      /* wait */
    }
    await sleep(50);
  }
  throw new Error('frontend server did not start');
});

after(async () => {
  if (frontend) {
    frontend.kill('SIGTERM');
    await new Promise((r) => frontend.once('exit', r));
  }
  await new Promise((r) => backend?.close(r));
  rmSync(tmp, { recursive: true, force: true });
});

test('frontend server: sends the copies compressed at build time from the first request', async () => {
  const get = async (encoding) => {
    const res = await fetch(`${frontendUrl}/assets/ready.css`, { headers: { 'Accept-Encoding': encoding } });
    return [res.headers.get('content-encoding'), await res.text()];
  };
  assert.deepEqual(await get('gzip, br'), ['br', 'from-br{}']);
  assert.deepEqual(await get('gzip'), ['gzip', 'from-gz{}']);
  assert.deepEqual(await get('identity'), [null, 'raw{}']);
});

test('frontend server: serves SPA fallback, assets, and security headers', async () => {
  const res = await fetch(`${frontendUrl}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>Bank<\/title>/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.doesNotMatch(res.headers.get('content-security-policy') || '', /fonts\.googleapis\.com/);

  const asset = await fetch(`${frontendUrl}/assets/app.js`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type') || '', /javascript/);
  assert.match(asset.headers.get('cache-control') || '', /max-age=31536000.*immutable/);
  const etag = asset.headers.get('etag');
  assert.ok(etag, 'asset should expose an ETag');
  assert.match(await asset.text(), /console\.log/);
  const notModified = await fetch(`${frontendUrl}/assets/app.js`, { headers: { 'If-None-Match': etag } });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('etag'), etag);
  const boot = await fetch(`${frontendUrl}/boot.js`);
  assert.equal(boot.status, 200);
  assert.match(boot.headers.get('cache-control') || '', /no-cache/);
  const font = await fetch(`${frontendUrl}/fonts/test.woff2`);
  assert.equal(font.status, 200);
  assert.match(font.headers.get('cache-control') || '', /max-age=86400/);

  const fallback = await fetch(`${frontendUrl}/some/spa/route`);
  assert.equal(fallback.status, 200);
  assert.match(await fallback.text(), /<div id="root">/);
});

test('frontend server: upgrades to Brotli once ready and keeps gzip for other clients', async () => {
  const get = (encoding) => fetch(`${frontendUrl}/assets/app.js`, { headers: { 'Accept-Encoding': encoding } });
  let brotli = await get('gzip, br');
  for (let i = 0; i < 100 && brotli.headers.get('content-encoding') !== 'br'; i += 1) {
    await brotli.arrayBuffer();
    await sleep(10);
    brotli = await get('gzip, br');
  }
  assert.equal(brotli.headers.get('content-encoding'), 'br');
  assert.match(brotli.headers.get('etag'), /-br"$/);
  const text = await brotli.text();
  const gzip = await get('gzip');
  assert.equal(gzip.headers.get('content-encoding'), 'gzip');
  assert.equal(await gzip.text(), text);
  const cached = await fetch(`${frontendUrl}/assets/app.js`, {
    headers: { 'Accept-Encoding': 'gzip, br', 'If-None-Match': brotli.headers.get('etag') },
  });
  assert.equal(cached.status, 304);
});

test('frontend server: index.html announces the chunks of its own route only', async () => {
  const home = (await fetch(`${frontendUrl}/`)).headers.get('link');
  assert.match(home, /<\/assets\/App-abc\.css>; rel=preload; as=style/);
  assert.match(home, /<\/assets\/App-abc\.js>; rel=modulepreload/);
  assert.match(home, /<\/assets\/shared-1\.js>; rel=modulepreload/);
  assert.doesNotMatch(home, /PocApp/);
  const auth = { Authorization: `Basic ${Buffer.from('ops:test-secret').toString('base64')}` };
  const poc = (await fetch(`${frontendUrl}/poc`, { headers: auth })).headers.get('link');
  assert.match(poc, /PocApp-def\.js/);
  assert.doesNotMatch(poc, /\/App-abc/);
  assert.equal((await fetch(`${frontendUrl}/assets/app.js`)).headers.get('link'), null);
});

test('frontend server: proxies API requests and streams NDJSON responses', async () => {
  const res = await fetch(`${frontendUrl}/api/echo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Id': 'guest-abcdefghijklmnop' },
    body: JSON.stringify({ hello: 'world' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  const data = await res.json();
  assert.equal(data.body, '{"hello":"world"}');
  assert.equal(backendSeen.url, '/api/echo');
  assert.ok(backendSeen.headers['x-real-ip']);
  assert.equal(backendSeen.headers['x-guest-id'], 'guest-abcdefghijklmnop');

  const stream = await fetch(`${frontendUrl}/api/stream`);
  assert.equal(stream.status, 200);
  assert.equal(await stream.text(), '{"a":1}\n{"b":2}\n');

  const adminAuth = { Authorization: `Basic ${Buffer.from('ops:test-secret').toString('base64')}` };
  const unauthorized = await fetch(`${frontendUrl}/poc/api/cases`);
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('www-authenticate') || '', /^Basic /);
  const consoleApi = await fetch(`${frontendUrl}/console/api/me`, { headers: adminAuth });
  assert.equal(consoleApi.status, 200);
  assert.equal(backendSeen.url, '/console/api/me');

  const pocCases = await fetch(`${frontendUrl}/poc/api/cases`, { headers: adminAuth });
  assert.equal(pocCases.status, 200);
  assert.equal(backendSeen.url, '/poc/api/cases');

  // /poc and /poc/* (non-API) are served by the React SPA fallback, not proxied to backend.
  for (const pathname of ['/poc', '/poc/']) {
    const pocSpa = await fetch(`${frontendUrl}${pathname}`, { headers: adminAuth });
    assert.equal(pocSpa.status, 200);
    assert.match(await pocSpa.text(), /<title>Bank<\/title>/);
    assert.equal(backendSeen.url, '/poc/api/cases');
  }

  const big = await fetch(`${frontendUrl}/api/big`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(big.status, 200);
  assert.equal(big.headers.get('content-encoding'), 'gzip');
  assert.equal((await big.json()).data.length, 4096);
  assert.equal(stream.headers.get('content-encoding'), null, 'streaming NDJSON is not buffered/compressed');
});

// The Stop button of the chat and a closed tab end the browser connection in the middle of an answer. Without this the
// model keeps running for nobody.
test('frontend server: a client that leaves during a stream also closes the backend request', async () => {
  const client = new AbortController();
  const res = await fetch(`${frontendUrl}/api/endless`, { method: 'POST', body: '{}', signal: client.signal });
  await res.body.getReader().read();
  client.abort();
  assert.equal(await Promise.race([backendCancelled, sleep(2000)]), true);
});

test('frontend server: RATE_LIMIT_PER_MINUTE sets the limit, and 0 switches it off', async () => {
  const statuses = async (limit, count) => {
    const port = await freePort();
    const server = spawn(process.execPath, ['server.mjs'], {
      cwd: FRONTEND_DIR,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        BACKEND_URL: backendUrl,
        RATE_LIMIT_PER_MINUTE: limit,
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    try {
      await new Promise((resolve) => server.stdout.once('data', resolve));
      const seen = [];
      while (seen.length < count) {
        const batch = Array.from({ length: Math.min(50, count - seen.length) }, async () => {
          const res = await fetch(`http://127.0.0.1:${port}/api/ping`);
          await res.arrayBuffer();
          return res.status;
        });
        seen.push(...(await Promise.all(batch)));
      }
      return seen.filter((status) => status === 429).length;
    } finally {
      server.kill('SIGKILL');
    }
  };
  assert.equal(await statuses('2', 5), 3);
  assert.equal(await statuses('0', 601), 0, 'one more than the default of 600');
});

test('frontend server: rejects oversized Content-Length cleanly with 413', async () => {
  const big = Buffer.alloc(64, 97);
  const res = await fetch(`${frontendUrl}/api/uploads?conversationId=conv-x`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-File-Name': 'big.txt' },
    body: big,
  });
  assert.equal(res.status, 413);
  const data = await res.json();
  assert.match(data.error, /Payload too large/);
});
