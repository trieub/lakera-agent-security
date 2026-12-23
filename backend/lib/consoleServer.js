// Guardrail Console router — mounted inside the backend process at `/console` (UI) and `/console/api/*` (API).
// No standalone server/port: shares the backend HTTP server, authentication boundary (demo no-auth), and
// guardrail-config volume. Demo only; add authentication before exposing the console outside localhost.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GuardrailConfigError,
  appendEvent,
  clearEvents,
  loadConfig,
  publicConfig,
  recentEvents,
  saveConfig,
  statusOf,
} from './guardrailStore.js';
import {
  CONSOLE_TEST_MESSAGE,
  CONSOLE_TEST_MESSAGE_EN,
  detectorNames,
  evaluateDetection,
  screenWithLakera,
  testLakeraConnection,
  withOverrides,
} from './guardrail.js';
import { readModelSettings, saveOllama, setDefaultModel, testOllama } from './ai/modelSettings.js';
import { setSystemPromptLoaded, systemPromptLoaded } from './chat/systemPromptSetting.js';
import { setThinkLevel, thinkLevel } from './chat/thinkLevelSetting.js';
import { restoreDefaults } from './factoryReset.js';
import {
  LAKERA_SURFACES,
  guardConfigFor,
  publicConnections,
  saveConnection,
  saveConsoleCases,
  selectableCases,
} from './lakeraConnection.js';
import { auditConfigChange } from './observability/audit.js';
import { clientIp, readJson as readJsonBody, sendJson as sendJsonBase } from './http.js';
import { normalizeLanguage, uiText } from './uiText.js';

const CONSOLE_UI_BASE = '/console';
const CONSOLE_API_BASE = '/console/api';

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'console-ui');
const MAX_BODY_BYTES = 32 * 1024;
const STATIC_FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/styles.css': { file: 'styles.css', type: 'text/css; charset=utf-8' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const CONSOLE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const policySummary = (decision) => ({
  detected: decision.detected,
  activeDetectors: decision.activeNames,
  ignoredDetectors: decision.ignoredNames,
});

const screeningFields = (result, decision) => ({
  ok: result.ok,
  detected: result.ok ? result.detected === true : false,
  flagged: result.ok ? result.flagged === true : false,
  action: result.action || null,
  detectors: result.detectors || [],
  breakdown: result.breakdown || [],
  latencyMs: result.latencyMs,
  requestId: result.requestId || null,
  error: result.error || null,
  policy: policySummary(decision),
});

function recordConsoleEvent({ source, stage, result, decision, cfg }) {
  appendEvent({
    source,
    stage,
    action: result.ok ? (result.detected ? 'reported' : 'allowed') : 'error',
    flagged: result.detected === true,
    blocked: false,
    degraded: !result.ok,
    detectors: detectorNames(result),
    ignoredDetectors: decision.ignoredNames,
    latencyMs: result.latencyMs,
    requestId: result.requestId || null,
    error: result.error || null,
    mode: cfg.mode,
  });
}

/** What the system does: the Guard settings of the Console with the connection that Chat uses. */
const chatStatus = () => statusOf(guardConfigFor('chat'));

export function createConsoleHandler() {
  const sendJson = (res, status, obj) => sendJsonBase(res, status, obj, SECURITY_HEADERS);
  const readJson = (req) => readJsonBody(req, { maxBytes: MAX_BODY_BYTES });
  // UI assets are small (tens of KB): read once and serve from memory.
  const staticCache = new Map();

  async function handleApi(req, res, url, apiPath) {
    const language = normalizeLanguage(url.searchParams.get('lang'));
    if (req.method === 'POST' && (apiPath === '/login' || apiPath === '/logout')) {
      return sendJson(res, 200, { ok: true, authBypass: true });
    }
    if (req.method === 'GET' && apiPath === '/me') {
      return sendJson(res, 200, { authenticated: true, authBypass: true });
    }
    if (req.method === 'GET' && apiPath === '/config') {
      return sendJson(res, 200, {
        config: publicConfig(),
        status: chatStatus(),
        systemPrompt: systemPromptLoaded(),
        thinkLevel: thinkLevel(),
        connections: publicConnections(),
      });
    }
    if (req.method === 'PUT' && apiPath === '/config') {
      const body = await readJson(req);
      const saved = saveConfig(body, { updatedBy: 'console', language });
      const status = chatStatus();
      const { active } = status;
      console.log(
        `[console] saved guardrail config (enabled=${saved.enabled}, active=${active}, projectId=${saved.projectId || '—'}, mode=${saved.mode}, failMode=${saved.failMode})`
      );
      auditConfigChange({ saved, active, sourceIp: clientIp(req) || null });
      return sendJson(res, 200, { ok: true, config: publicConfig(saved), status });
    }
    // The Lakera project and key of Chat and POC. Their pages write them; the settings above hold the Console's.
    if (apiPath === '/lakera' && req.method === 'GET') return sendJson(res, 200, publicConnections());
    // Which POC cases use the connection of the Console instead of POC's.
    if (apiPath === '/lakera/cases') {
      if (req.method === 'GET') return sendJson(res, 200, { cases: selectableCases(language) });
      if (req.method === 'PUT') {
        const options = { language, updatedBy: 'console', sourceIp: clientIp(req) || null };
        return sendJson(res, 200, saveConsoleCases((await readJson(req))?.cases, options));
      }
    }
    const surface = LAKERA_SURFACES.find((name) => apiPath === `/lakera/${name}`);
    if (surface && req.method === 'PUT') {
      const options = { language, updatedBy: surface, sourceIp: clientIp(req) || null };
      const onTest = (result, cfg) => {
        const decision = evaluateDetection(result, cfg);
        recordConsoleEvent({ source: 'console-test', stage: 'connection', result, decision, cfg });
      };
      return sendJson(res, 200, await saveConnection(surface, await readJson(req), { ...options, onTest }));
    }
    // These two apply to the whole system and work without a Lakera key, so they are not part of the form above.
    if (req.method === 'PUT' && apiPath === '/system-prompt') {
      const body = await readJson(req);
      const options = { language, updatedBy: 'console', sourceIp: clientIp(req) || null };
      return sendJson(res, 200, { ok: true, systemPrompt: setSystemPromptLoaded(body?.systemPrompt, options) });
    }
    if (req.method === 'PUT' && apiPath === '/think-level') {
      const body = await readJson(req);
      const options = { language, updatedBy: 'console', sourceIp: clientIp(req) || null };
      return sendJson(res, 200, { ok: true, thinkLevel: setThinkLevel(body?.thinkLevel, options) });
    }
    if (apiPath === '/model') {
      if (req.method === 'GET') return sendJson(res, 200, await readModelSettings(language));
      if (req.method === 'PUT') {
        const body = await readJson(req);
        const options = { language, updatedBy: 'console', sourceIp: clientIp(req) || null };
        return sendJson(res, 200, { ok: true, ollama: await saveOllama(body?.url, options) });
      }
    }
    if (req.method === 'POST' && apiPath === '/model/test') {
      return sendJson(res, 200, { ollama: await testOllama((await readJson(req))?.url, language) });
    }
    if (req.method === 'PUT' && apiPath === '/default-model') {
      const body = await readJson(req);
      const options = { language, updatedBy: 'console', sourceIp: clientIp(req) || null };
      return sendJson(res, 200, { ok: true, defaultModel: await setDefaultModel(body?.defaultModel, options) });
    }
    if (req.method === 'POST' && apiPath === '/test') {
      const body = await readJson(req);
      let cfg;
      try {
        cfg = withOverrides(loadConfig(), body || {}, language);
      } catch (err) {
        if (err instanceof GuardrailConfigError) return sendJson(res, 400, { error: err.message });
        throw err;
      }
      if (!cfg.apiKey || !cfg.projectId) {
        return sendJson(res, 400, {
          error: uiText(
            language,
            'Cần nhập API key và Project ID của Lakera SaaS để kiểm tra kết nối.',
            'Enter the Lakera SaaS API key and Project ID to test the connection.'
          ),
        });
      }
      const r = await testLakeraConnection(cfg, language);
      const decision = evaluateDetection(r, cfg);
      recordConsoleEvent({
        source: 'console-test',
        stage: 'connection',
        result: r,
        decision,
        cfg,
      });
      console.log(
        `[console] connection test: ${r.ok ? 'OK' : 'ERROR'} (${r.latencyMs}ms)${r.error ? ` — ${r.error}` : ''}`
      );
      return sendJson(res, 200, {
        ...screeningFields(r, decision),
        reachable: r.ok,
        endpoint: r.endpoint || null,
        sampleMessage: language === 'en' ? CONSOLE_TEST_MESSAGE_EN : CONSOLE_TEST_MESSAGE,
      });
    }
    if (req.method === 'POST' && apiPath === '/screen') {
      const body = await readJson(req);
      const content = typeof body.content === 'string' ? body.content.trim() : '';
      if (!content) {
        return sendJson(res, 400, {
          error: uiText(language, 'Nhập nội dung cần kiểm tra.', 'Enter content to screen.'),
        });
      }
      if (content.length > 4000) {
        return sendJson(res, 400, {
          error: uiText(language, 'Nội dung tối đa 4000 ký tự.', 'Content must be at most 4,000 characters.'),
        });
      }
      const cfg = loadConfig();
      if (!cfg.apiKey || !cfg.projectId) {
        return sendJson(res, 400, {
          error: uiText(
            language,
            'Chưa cấu hình API key và Project ID của Lakera SaaS.',
            'Lakera SaaS API key and Project ID are not configured.'
          ),
        });
      }
      const r = await screenWithLakera(cfg, {
        messages: [{ role: 'user', content }],
        payload: true,
        metadata: { user_id: 'guardrail-console-screen' },
        language,
      });
      const decision = evaluateDetection(r, cfg);
      recordConsoleEvent({
        source: 'console-screen',
        stage: 'input',
        result: r,
        decision,
        cfg,
      });
      return sendJson(res, 200, {
        ...screeningFields(r, decision),
        payload: r.payload || [],
      });
    }
    if (req.method === 'POST' && apiPath === '/reset') {
      // A JSON content type forces a CORS preflight, so another site cannot trigger this from a visitor's browser.
      const isJson = /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
      const body = isJson ? await readJson(req) : null;
      if (body?.confirm !== 'RESET') {
        return sendJson(res, 400, {
          error: uiText(language, 'Thiếu xác nhận khôi phục mặc định.', 'Missing confirmation to restore defaults.'),
        });
      }
      const result = await restoreDefaults({ sourceIp: clientIp(req) || null });
      console.log(
        `[console] restore defaults: cleared=${result.cleared.join(',')} failed=${result.failed.join(',') || '-'}`
      );
      return sendJson(res, 200, result);
    }
    if (req.method === 'GET' && apiPath === '/events') {
      const limit = Number(url.searchParams.get('limit') || 50);
      return sendJson(res, 200, { events: recentEvents(limit) });
    }
    if (req.method === 'DELETE' && apiPath === '/events') {
      clearEvents();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Not found' });
  }

  function loadAsset(entry) {
    const cached = staticCache.get(entry.file);
    if (cached) return cached;
    const raw = readFileSync(path.join(UI_DIR, entry.file));
    const compressible =
      entry.type.startsWith('text/') || entry.type.includes('javascript') || entry.type.includes('svg');
    const hash = createHash('sha1').update(raw).digest('hex').slice(0, 12);
    const gz = compressible && raw.length >= 1024 ? gzipSync(raw, { level: 5 }) : null;
    const asset = {
      raw,
      gz,
      etag: `W/"${raw.length.toString(36)}-${hash}"`,
      gzEtag: gz ? `W/"${raw.length.toString(36)}-${hash}-gz"` : null,
    };
    staticCache.set(entry.file, asset);
    return asset;
  }

  function serveStatic(req, res, relativePath) {
    const entry = STATIC_FILES[relativePath];
    if (!entry || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
    try {
      const asset = loadAsset(entry);
      const useGzip = Boolean(String(req.headers['accept-encoding'] || '').includes('gzip') && asset.gz);
      const etag = useGzip ? asset.gzEtag : asset.etag;
      const baseHeaders = {
        'Content-Type': entry.type,
        ETag: etag,
        Vary: 'Accept-Encoding',
        ...SECURITY_HEADERS,
        'Cache-Control': 'no-cache',
      };
      if (entry.type.startsWith('text/html')) baseHeaders['Content-Security-Policy'] = CONSOLE_CSP;
      if (useGzip) baseHeaders['Content-Encoding'] = 'gzip';
      const header = String(req.headers['if-none-match'] || '');
      if (header.split(',').some((value) => value.trim() === etag || value.trim() === '*')) {
        res.writeHead(304, baseHeaders);
        res.end();
        return true;
      }
      const body = useGzip ? asset.gz : asset.raw;
      res.writeHead(200, { ...baseHeaders, 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    } catch (err) {
      console.error(`[console] cannot read UI asset ${entry.file}: ${err.message}`);
      const language = normalizeLanguage(new URL(req.url || '/', 'http://localhost').searchParams.get('lang'));
      sendJson(res, 500, {
        error: uiText(language, 'Không tải được giao diện console', 'Could not load the console UI'),
      });
      return true;
    }
  }

  return async function handleConsoleRequest(req, res, url) {
    try {
      const pathname = url.pathname;
      if (pathname === CONSOLE_UI_BASE) {
        res.writeHead(302, { Location: `${CONSOLE_UI_BASE}/`, ...SECURITY_HEADERS });
        res.end();
        return;
      }
      if (pathname === CONSOLE_API_BASE || pathname.startsWith(`${CONSOLE_API_BASE}/`)) {
        const apiPath = pathname.slice(CONSOLE_API_BASE.length) || '/';
        return await handleApi(req, res, url, apiPath);
      }
      if (pathname.startsWith(`${CONSOLE_UI_BASE}/`)) {
        const relativePath = pathname.slice(CONSOLE_UI_BASE.length) || '/';
        if (serveStatic(req, res, relativePath)) return;
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      if (!err.status || err.status >= 500) console.error('[console]', err);
      const language = normalizeLanguage(new URL(req.url || '/', 'http://localhost').searchParams.get('lang'));
      if (!res.headersSent)
        sendJson(res, err.status || 500, {
          error: err.status ? err.message : uiText(language, 'Lỗi máy chủ console', 'Console server error'),
        });
      else res.end();
    }
  };
}
