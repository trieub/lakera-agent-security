// POC Workbench API — mounted inside the backend at `/poc/api/*`.
// The UI is the React route `/poc` in the frontend SPA; this module only owns the built-in catalog,
// the server-global ON/OFF mode and independent case execution.
import { probeGatewayCached } from './ai/gateway.js';
import { guardSnapshot } from './guardrailRuntime.js';
import { readBody as readRawBody, readJson, sendJson as sendJsonBase } from './http.js';
import { getPocCase, loadPocDataset } from './poc/cases.js';
import { getPocDatasetDetail, listPocDatasets } from './poc/datasets.js';
import { DEFAULT_LANGUAGE, parseLanguage, pocMessages } from './poc/language.js';
import { modelTimeoutMs } from './poc/model.js';
import { getPocMode, setPocMode } from './poc/mode.js';
import { getPocSessionId } from './poc/session.js';
import { loadPocDocument } from './poc/ragFixture.js';
import { runPocCase } from './poc/runner.js';
import { MAX_POC_UPLOAD_BYTES, storePocUpload } from './poc/uploads.js';
import { parseBrand } from './brand.js';

export const POC_API_BASE = '/poc/api';

const MAX_BODY_BYTES = 16 * 1024;
const GATEWAY_PROBE_TIMEOUT_MS = 2500;
const GATEWAY_CACHE_MS = Number(process.env.POC_GATEWAY_CACHE_MS) || 5000;
const DOCS = {
  guard: 'https://docs.lakera.ai/docs/api/guard',
  roles: 'https://docs.lakera.ai/docs/api/screening-roles',
  evaluation: 'https://docs.lakera.ai/docs/evaluation-overview',
  platform: 'https://docs.lakera.ai/docs/platform',
};

const sendJson = (res, status, body) =>
  sendJsonBase(res, status, body, { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
const readBody = (req) => readJson(req, { maxBytes: MAX_BODY_BYTES });
const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

async function listCases({ language, brand }) {
  const { meta, cases } = loadPocDataset(language, brand);
  // Same catalog/default resolution as chat `/api/models`; cached briefly so repeated POC loads stay instant.
  const gateway = await probeGatewayCached({
    key: 'poc',
    ttlMs: GATEWAY_CACHE_MS,
    timeoutMs: GATEWAY_PROBE_TIMEOUT_MS,
  });
  return {
    brand,
    language,
    meta,
    catalog: meta.catalog,
    version: meta.version,
    cases,
    runtime: {
      sessionId: getPocSessionId(),
      pocMode: getPocMode(),
      guard: guardSnapshot(),
      model: gateway.default,
      models: gateway.models,
      gatewayOnline: gateway.online,
      modelTimeoutMs: modelTimeoutMs(),
      docs: DOCS,
    },
  };
}

const listDatasets = ({ language }) => listPocDatasets(language);

function getDataset({ datasetId, language, brand }) {
  const dataset = getPocDatasetDetail(datasetId, language);
  if (!dataset) {
    throw Object.assign(new Error(pocMessages(language, brand).unknownDataset(datasetId)), { status: 404 });
  }
  return { dataset };
}

async function updateMode({ req, language }) {
  const body = await readBody(req);
  const mode = setPocMode(body?.mode, language);
  console.log(`[poc] global guardrail mode = ${mode}`);
  return { ok: true, mode };
}

// Accepts a dataset caseId plus optional per-case overrides; `mode` (ON/OFF) is server-global and ignored here.
// Validation/normalisation of guardMode/manualPrompt lives in lib/poc/request.js (via runner).
async function runCase({ req, language, brand, signal }) {
  const body = await readBody(req);
  const caseId = trimmed(body?.caseId);
  const testCase = getPocCase(caseId, language, brand);
  if (!testCase) {
    throw Object.assign(new Error(pocMessages(language, brand).unknownCase(caseId || '—')), { status: 404 });
  }
  const result = await runPocCase({
    testCase,
    includeModel: body.includeModel !== false,
    model: trimmed(body.model).slice(0, 120) || null,
    brand,
    guardMode: body?.guardMode,
    manualPrompt: body?.manualPrompt,
    uploadId: body?.uploadId,
    dataset: body?.dataset,
    signal,
  });
  console.log(
    `[poc] ${testCase.id} brand=${result.brand} lang=${language} mode=${result.mode} guardMode=${result.guard.mode || 'off'} prompt=${result.manualPrompt ? 'manual' : 'preset'} outcome=${result.outcome} verdict=${result.verdict} (${result.durationMs}ms)`
  );
  return { result, caseId: testCase.id, mode: result.mode, brand: result.brand };
}

function serveCaseDocument(res, { caseId, language, brand }) {
  const testCase = getPocCase(caseId, language, brand);
  if (!testCase?.ragFixture) {
    throw Object.assign(new Error(pocMessages(language, brand).uploadCaseUnsupported), { status: 404 });
  }
  const doc = loadPocDocument(testCase.ragFixture.file);
  const body = Buffer.from(doc.text, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Content-Disposition': `attachment; filename="${doc.file}"`,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

async function uploadCaseDocument({ req, caseId, language, brand }) {
  const messages = pocMessages(language, brand);
  const testCase = getPocCase(caseId, language, brand);
  if (!testCase?.ragFixture) {
    throw Object.assign(new Error(messages.uploadCaseUnsupported), { status: 404 });
  }
  let buffer;
  try {
    buffer = await readRawBody(req, { maxBytes: MAX_POC_UPLOAD_BYTES });
  } catch (err) {
    if (err.status === 413) {
      throw Object.assign(new Error(messages.uploadTooLarge(Math.round(MAX_POC_UPLOAD_BYTES / 1024 / 1024))), {
        status: 413,
      });
    }
    throw err;
  }
  return storePocUpload({
    caseId: testCase.id,
    brand,
    language,
    filename: req.headers['x-file-name'],
    mimeType: req.headers['content-type'],
    buffer,
  });
}

const ROUTES = {
  'GET /session': () => ({ sessionId: getPocSessionId() }),
  'GET /cases': listCases,
  'GET /datasets': listDatasets,
  'GET /mode': () => ({ mode: getPocMode() }),
  'PUT /mode': updateMode,
  'POST /run': runCase,
};

export async function handlePocRequest(req, res, url) {
  // Cancelling a batch or closing the tab must also stop the in-flight Guard/model requests.
  const client = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) client.abort();
  });
  let language = DEFAULT_LANGUAGE;
  const brand = parseBrand(url.searchParams.get('brand'));
  try {
    language = parseLanguage(url.searchParams.get('language'));
    const apiPath = url.pathname.slice(POC_API_BASE.length);
    const documentMatch = /^\/cases\/([^/]+)\/document$/.exec(apiPath);
    if (documentMatch) {
      const caseId = decodeURIComponent(documentMatch[1]);
      if (req.method === 'GET') return serveCaseDocument(res, { caseId, language, brand });
      if (req.method === 'POST') {
        return sendJson(res, 200, await uploadCaseDocument({ req, caseId, language, brand }));
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }
    const datasetMatch = /^\/datasets\/([^/]+)$/.exec(apiPath);
    if (datasetMatch) {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      const datasetId = decodeURIComponent(datasetMatch[1]);
      return sendJson(res, 200, getDataset({ datasetId, language, brand }));
    }
    const route = ROUTES[`${req.method} ${apiPath}`];
    if (!route) return sendJson(res, 404, { error: 'Not found' });
    return sendJson(res, 200, await route({ req, language, brand, signal: client.signal }));
  } catch (err) {
    if (client.signal.aborted) {
      console.log(`[poc] client đã huỷ ${req.method} ${url.pathname}`);
      return undefined;
    }
    const status = err.status || 500;
    if (status >= 500) console.error('[poc]', err);
    if (res.headersSent) return res.end();
    return sendJson(res, status, { error: err.status ? err.message : pocMessages(language, brand).serverError });
  }
}
