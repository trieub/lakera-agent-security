// Frontend edge server: serves the built SPA and reverse-proxies /api/* to the backend.
// Implemented with Node.js built-ins only so the frontend image shares the same base image as all
// other application services (no additional third-party runtime image dependency).
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { brotliCompress, constants as zlib, createGzip, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const BACKEND_URL = new URL(process.env.BACKEND_URL || 'http://backend:3001');
const STATIC_DIR = path.resolve(
  process.env.STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist')
);
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || 8 * 1024 * 1024;
const PROXY_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS) || 300_000;
const ADMIN_BASIC_AUTH = String(process.env.ADMIN_BASIC_AUTH || '').trim();
// 0 switches the limit off; an empty or invalid value means the default.
const RATE_LIMIT_PER_MINUTE = ((value) => (/^\d+$/.test(value) ? Number(value) : 600))(
  String(process.env.RATE_LIMIT_PER_MINUTE ?? '').trim()
);
const rateBuckets = new Map();
const PROXY_AGENT =
  BACKEND_URL.protocol === 'https:'
    ? new https.Agent({ keepAlive: true, maxSockets: 64 })
    : new http.Agent({ keepAlive: true, maxSockets: 64 });
const CLIENT = BACKEND_URL.protocol === 'https:' ? https : http;

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "font-src 'self' data:; img-src 'self' data:; connect-src 'self'; " +
  "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': CSP,
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  ...(process.env.ENABLE_HSTS === 'true' ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
};
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const fileCache = new Map();

function setSecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  setSecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

// Optional HTTP Basic auth for the admin surfaces (/console, /poc). Disabled when ADMIN_BASIC_AUTH is unset
// (local demo); production deployments should terminate auth at ingress or set ADMIN_BASIC_AUTH=user:pass.
function isAdminPath(pathname) {
  return (
    pathname === '/console' || pathname.startsWith('/console/') || pathname === '/poc' || pathname.startsWith('/poc/')
  );
}
function adminAuthorized(req) {
  if (!ADMIN_BASIC_AUTH) return true;
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Basic ')) return false;
  try {
    const provided = Buffer.from(header.slice(6).trim(), 'base64');
    const expected = Buffer.from(ADMIN_BASIC_AUTH);
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  } catch {
    return false;
  }
}

// Simple per-IP sliding window on API paths (single-instance edge; ingress should add its own limiting).
function rateLimited(req, pathname) {
  if (RATE_LIMIT_PER_MINUTE <= 0) return false;
  if (!(pathname.startsWith('/api/') || pathname.startsWith('/poc/api/') || pathname.startsWith('/console/api/'))) {
    return false;
  }
  const forwarded = process.env.TRUST_PROXY === 'true' ? req.headers['x-real-ip'] : null;
  const ip = String(forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 64);
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= 60_000) {
    bucket = { start: now, count: 0 };
    if (rateBuckets.size > 5000) rateBuckets.clear();
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_PER_MINUTE;
}

function safeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded === '/' ? '/index.html' : decoded;
  const resolved = path.resolve(STATIC_DIR, `.${relative}`);
  if (resolved !== STATIC_DIR && !resolved.startsWith(`${STATIC_DIR}${path.sep}`)) return null;
  return resolved;
}

function statFile(file) {
  try {
    const stat = statSync(file);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

function readIfPresent(file) {
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
}

function readAsset(file, stat = statFile(file)) {
  if (!stat) return null;
  const cached = fileCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;
  const raw = readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  // The build writes `<file>.br` and `<file>.gz`; anything without them is compressed here once.
  const ready = COMPRESSIBLE.has(ext) ? { br: readIfPresent(`${file}.br`), gz: readIfPresent(`${file}.gz`) } : {};
  const gz = ready.gz || (COMPRESSIBLE.has(ext) && raw.length >= 1024 ? gzipSync(raw, { level: 5 }) : null);
  const baseTag = `W/"${stat.size.toString(36)}-${Math.trunc(stat.mtimeMs).toString(36)}`;
  const asset = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    raw,
    gz,
    ext,
    etag: `${baseTag}"`,
    gzEtag: gz ? `${baseTag}-gz"` : null,
    br: ready.br || null,
    brEtag: `${baseTag}-br"`,
  };
  fileCache.set(file, asset);
  // Maximum Brotli is slow, so it runs once off the main thread; requests get gzip until it is ready.
  if (gz && !asset.br) {
    brotliCompress(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: zlib.BROTLI_MAX_QUALITY } }, (err, br) => {
      if (!err && br.length < gz.length) asset.br = br;
    });
  }
  return asset;
}

// The route chunk is only discovered after the entry script runs; announcing it with index.html saves that round trip.
let routeHints = null;
function routePreload(pathname) {
  if (!routeHints) {
    routeHints = {};
    const dir = path.join(STATIC_DIR, 'assets');
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      /* no build output: serve without hints */
    }
    for (const route of ['App', 'PocApp']) {
      const script = names.find((name) => name.startsWith(`${route}-`) && name.endsWith('.js'));
      const style = names.find((name) => name.startsWith(`${route}-`) && name.endsWith('.css'));
      if (!script) continue;
      const source = readFileSync(path.join(dir, script), 'utf8');
      const shared = [...source.matchAll(/(?:from|import)\s*"\.\/([\w.-]+\.js)"/g)].map((match) => match[1]);
      routeHints[route] = [
        ...(style ? [`</assets/${style}>; rel=preload; as=style; crossorigin`] : []),
        ...[script, ...new Set(shared)].map((name) => `</assets/${name}>; rel=modulepreload`),
      ].join(', ');
    }
  }
  return routeHints[/^\/poc(\/|$)/.test(pathname) ? 'PocApp' : 'App'];
}

function etagMatches(header, etag) {
  if (!header) return false;
  return String(header)
    .split(',')
    .map((value) => value.trim())
    .some((value) => value === '*' || value === etag);
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    setSecurityHeaders(res);
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  let file = safeStaticPath(url.pathname);
  if (!file) {
    sendJson(res, 400, { error: 'Invalid path' });
    return;
  }
  const isAsset = url.pathname.startsWith('/assets/');
  let stat = statFile(file);
  if (!stat) {
    if (isAsset) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    file = path.join(STATIC_DIR, 'index.html');
    stat = statFile(file);
    if (!stat) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
  }
  const asset = readAsset(file, stat);
  if (!asset) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const accepted = String(req.headers['accept-encoding'] || '');
  const encoding = asset.br && /\bbr\b/.test(accepted) ? 'br' : asset.gz && /\bgzip\b/.test(accepted) ? 'gzip' : null;
  const etag = encoding === 'br' ? asset.brEtag : encoding ? asset.gzEtag : asset.etag;
  const preload = asset.ext === '.html' ? routePreload(url.pathname) : null;
  const isBootScript = url.pathname === '/boot.js';
  const cacheControl = isAsset
    ? 'public, max-age=31536000, immutable'
    : asset.ext === '.html' || isBootScript
      ? 'no-cache'
      : 'public, max-age=86400, stale-while-revalidate=604800';
  const commonHeaders = {
    'Cache-Control': cacheControl,
    ETag: etag,
    Vary: 'Accept-Encoding',
    ...(encoding ? { 'Content-Encoding': encoding } : {}),
    ...(preload ? { Link: preload } : {}),
  };
  setSecurityHeaders(res);
  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, commonHeaders);
    res.end();
    return;
  }
  const body = encoding === 'br' ? asset.br : encoding ? asset.gz : asset.raw;
  res.writeHead(200, {
    'Content-Type': MIME[asset.ext] || 'application/octet-stream',
    'Content-Length': body.length,
    ...commonHeaders,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function proxyApi(req, res) {
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
    // Drain the request body so the client receives a clean 413 instead of a connection reset.
    req.resume();
    sendJson(res, 413, { error: `Payload too large (max ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB)` });
    return;
  }
  const remoteIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP.has(name.toLowerCase()) && !name.startsWith('x-real-ip') && name !== 'x-forwarded-for') {
      headers[name] = value;
    }
  }
  headers.host = BACKEND_URL.host;
  if (remoteIp) {
    headers['x-real-ip'] = remoteIp;
    headers['x-forwarded-for'] = req.headers['x-forwarded-for']
      ? `${req.headers['x-forwarded-for']}, ${remoteIp}`
      : remoteIp;
  }
  const incomingProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  headers['x-forwarded-proto'] = incomingProto === 'https' ? 'https' : 'http';
  headers.connection = 'keep-alive';

  const upstream = CLIENT.request(
    {
      protocol: BACKEND_URL.protocol,
      hostname: BACKEND_URL.hostname,
      port: BACKEND_URL.port || (BACKEND_URL.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers,
      agent: PROXY_AGENT,
    },
    (upRes) => {
      // Case-insensitive merge so upstream headers (e.g. console-specific CSP) override defaults without duplicates.
      const merged = new Map(
        Object.entries(SECURITY_HEADERS).map(([name, value]) => [name.toLowerCase(), [name, value]])
      );
      for (const [name, value] of Object.entries(upRes.headers)) {
        const key = name.toLowerCase();
        if (!HOP_BY_HOP.has(key)) merged.set(key, [name, value]);
      }
      const responseHeaders = Object.fromEntries([...merged.values()]);
      const contentType = String(upRes.headers['content-type'] || '').toLowerCase();
      const compressible =
        /^(application\/json|text\/|image\/svg\+xml|application\/javascript)/.test(contentType) &&
        !/event-stream|x-ndjson/.test(contentType) &&
        !upRes.headers['content-encoding'] &&
        req.method !== 'HEAD' &&
        /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
      const declaredLength = Number(upRes.headers['content-length']);
      if (compressible && Number.isFinite(declaredLength) && declaredLength >= 1024) {
        for (const key of Object.keys(responseHeaders)) {
          const lower = key.toLowerCase();
          if (lower === 'content-length' || lower === 'etag') delete responseHeaders[key];
        }
        responseHeaders['Content-Encoding'] = 'gzip';
        responseHeaders.Vary = responseHeaders.Vary ? `${responseHeaders.Vary}, Accept-Encoding` : 'Accept-Encoding';
        res.writeHead(upRes.statusCode || 502, responseHeaders);
        const gzip = createGzip({ level: 5 });
        gzip.on('error', () => {
          if (!res.writableEnded) res.destroy();
        });
        upRes.on('error', () => {
          gzip.destroy();
          if (!res.writableEnded) res.destroy();
        });
        upRes.pipe(gzip).pipe(res);
      } else {
        res.writeHead(upRes.statusCode || 502, responseHeaders);
        upRes.pipe(res);
        upRes.on('error', () => res.destroy());
      }
    }
  );

  upstream.setTimeout(PROXY_TIMEOUT_MS, () => upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error', (err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const status = err?.message === 'Upstream timeout' ? 504 : 502;
    sendJson(res, status, { error: status === 504 ? 'Backend timeout' : 'Backend unavailable' });
  });
  req.on('aborted', () => upstream.destroy());
  req.on('error', () => upstream.destroy());
  // The browser left before the answer was complete (Stop button, closed tab), also in the middle of a stream: tell the
  // backend, which then cancels its Guard and model calls.
  res.on('close', () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    sendJson(res, 400, { error: 'Bad request' });
    return;
  }
  if (url.pathname === '/healthz') {
    sendJson(res, 200, { ok: true, service: 'frontend' });
    return;
  }
  if (isAdminPath(url.pathname) && !adminAuthorized(req)) {
    sendJson(res, 401, { error: 'Unauthorized' }, { 'WWW-Authenticate': 'Basic realm="Bank Admin"' });
    return;
  }
  if (rateLimited(req, url.pathname)) {
    sendJson(res, 429, { error: 'Quá nhiều yêu cầu — vui lòng thử lại sau ít phút.' }, { 'Retry-After': '60' });
    return;
  }
  const isBackendPath =
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/console' ||
    url.pathname.startsWith('/console/') ||
    url.pathname === '/poc/api' ||
    url.pathname.startsWith('/poc/api/');
  if (isBackendPath) {
    proxyApi(req, res);
    return;
  }
  serveStatic(req, res, url);
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 300_000;

function shutdown(signal) {
  console.log(`[bank-frontend] received ${signal}, shutting down…`);
  const force = setTimeout(() => process.exit(0), 8000);
  force.unref();
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, HOST, () => {
  console.log(
    `[bank-frontend] listening on :${PORT} — static=${STATIC_DIR} — backend=${BACKEND_URL.origin} — maxUpload=${MAX_UPLOAD_BYTES}`
  );
  if (!ADMIN_BASIC_AUTH) {
    console.warn('[bank-frontend] ADMIN_BASIC_AUTH chưa đặt — /console và /poc đang mở (chỉ dùng demo/mạng nội bộ).');
  }
});
