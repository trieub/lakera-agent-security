// POC Workbench API — mounted inside the backend at `/poc/api/*`.
// The UI is the React route `/poc` in the frontend SPA; this module only owns the built-in catalog,
// the server-global ON/OFF mode and independent case execution.
import { randomUUID } from 'node:crypto';
import { probeGatewayCached } from './ai/gateway.js';
import { setSystemPromptLoaded, systemPromptLoaded } from './chat/systemPromptSetting.js';
import { setThinkLevel, thinkLevel } from './chat/thinkLevelSetting.js';
import { guardSnapshot } from './guardrailRuntime.js';
import { guardConfigFor } from './lakeraConnection.js';
import { clientIp, readBody as readRawBody, readJson, sendJson as sendJsonBase } from './http.js';
import { Redactor } from './observability/redact.js';
import { getPocCase, loadPocDataset } from './poc/cases.js';
import { pocRedaction } from './poc/chatContext.js';
import { pocConnections } from './poc/connections.js';
import { getPocDatasetDetail, listPocDatasets } from './poc/datasets.js';
import { createOrgDataset, deleteOrgDataset, hasOrgDataset, orgDatasetLimit } from './poc/orgDatasets.js';
import { applyPolicyToProject, createPlatformPolicy, getPlatformPolicySnapshot } from './poc/platformPolicy.js';
import { DEFAULT_LANGUAGE, parseLanguage, pocMessages } from './poc/language.js';
import { modelTimeoutMs } from './poc/model.js';
import { pocModelStatus } from './poc/modelStatus.js';
import {
  defaultPocGuardMode,
  defaultPocMode,
  getPocGuardMode,
  getPocMode,
  pocModeOf,
  setPocGuardMode,
  setPocMode,
} from './poc/mode.js';
import { effectiveGuardConfig, normalizeGuardMode } from './poc/request.js';
import { getPocSessionId } from './poc/session.js';
import { loadPocDocument } from './poc/ragFixture.js';
import { runPocCase } from './poc/runner.js';
import { MAX_POC_UPLOAD_BYTES, storePocUpload } from './poc/uploads.js';

const POC_API_BASE = '/poc/api';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_IMPORT_BODY_BYTES = Number(process.env.POC_IMPORT_MAX_BYTES) || 4 * 1024 * 1024;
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

async function listCases({ language }) {
  const { meta, cases } = loadPocDataset(language);
  // Same catalog/default resolution as chat `/api/models`; cached briefly so repeated POC loads stay instant.
  const gateway = await probeGatewayCached({
    key: 'poc',
    ttlMs: GATEWAY_CACHE_MS,
    timeoutMs: GATEWAY_PROBE_TIMEOUT_MS,
  });
  return {
    language,
    meta,
    catalog: meta.catalog,
    version: meta.version,
    cases,
    runtime: {
      sessionId: getPocSessionId(),
      pocMode: getPocMode(),
      defaultPocMode: defaultPocMode(),
      defaultPocGuardMode: defaultPocGuardMode(),
      systemPrompt: systemPromptLoaded(),
      thinkLevel: thinkLevel(),
      guard: guardSnapshot(effectiveGuardConfig(guardConfigFor('poc'))),
      model: gateway.default,
      models: gateway.models,
      gatewayOnline: gateway.online,
      modelTimeoutMs: modelTimeoutMs(),
      docs: DOCS,
    },
  };
}

const listDatasets = ({ language }) => listPocDatasets(language);

function getDataset({ datasetId, language }) {
  const dataset = getPocDatasetDetail(datasetId, language);
  if (!dataset) {
    throw Object.assign(new Error(pocMessages(language).unknownDataset(datasetId)), { status: 404 });
  }
  return { dataset };
}

const pocGuard = () => ({
  mode: getPocMode(),
  defaultMode: defaultPocMode(),
  guardMode: getPocGuardMode(),
  defaultGuardMode: defaultPocGuardMode(),
});

// `mode` (ON/OFF), `guardMode` (Enforce/Monitor of every case without its own), or both.
async function updateMode({ req, language }) {
  const body = await readBody(req);
  const guardMode = normalizeGuardMode(body?.guardMode, language);
  if (body?.mode !== undefined || !guardMode) setPocMode(body?.mode, language);
  if (guardMode) setPocGuardMode(guardMode, language);
  const current = pocGuard();
  console.log(`[poc] guardrail mode = ${current.mode}, guardMode = ${current.guardMode}`);
  return { ok: true, ...current };
}

// Same setting as the Console switch: applies to Chat, the A2A agent and every POC case.
async function updateSystemPrompt({ req, language }) {
  const body = await readBody(req);
  const options = { language, updatedBy: 'poc', sourceIp: clientIp(req) || null };
  return { ok: true, systemPrompt: setSystemPromptLoaded(body?.systemPrompt, options) };
}

async function updateThinkLevel({ req, language }) {
  const body = await readBody(req);
  const options = { language, updatedBy: 'poc', sourceIp: clientIp(req) || null };
  return { ok: true, thinkLevel: setThinkLevel(body?.thinkLevel, options) };
}

// Accepts a dataset caseId plus optional per-case overrides; ON/OFF follows from `guardMode`, else from POC.
// Validation/normalisation of guardMode/manualPrompt lives in lib/poc/request.js (via runner).
async function requestedRun(req, language) {
  const body = await readBody(req);
  const caseId = trimmed(body.caseId);
  const testCase = getPocCase(caseId, language);
  if (!testCase) {
    throw Object.assign(new Error(pocMessages(language).unknownCase(caseId || '—')), { status: 404 });
  }
  return {
    testCase,
    includeModel: body.includeModel !== false,
    model: trimmed(body.model).slice(0, 120) || null,
    guardMode: body.guardMode,
    manualPrompt: body.manualPrompt,
    uploadId: body.uploadId,
    dataset: body.dataset,
    evaluation: body.evaluation,
    resumeFrom: body.resumeFrom,
    recheckOf: body.recheckOf,
  };
}

async function runCase({ req, language, signal }) {
  const run = await requestedRun(req, language);
  const { testCase } = run;
  const result = await runPocCase({ ...run, signal });
  console.log(
    `[poc] ${testCase.id} lang=${language} mode=${result.mode} guardMode=${result.guard.mode || 'off'} prompt=${result.manualPrompt ? 'manual' : 'preset'} outcome=${result.outcome} verdict=${result.verdict} (${result.durationMs}ms)`
  );
  return { result, caseId: testCase.id, mode: result.mode, sessionId: getPocSessionId() };
}

async function runCaseStream({ req, res, language, signal }) {
  const run = await requestedRun(req, language);
  const { testCase } = run;
  if (!testCase.runnable) {
    throw Object.assign(new Error(pocMessages(language).evidenceOnly), { status: 400 });
  }
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  const write = (event) => {
    if (!res.writableEnded && !signal.aborted) res.write(`${JSON.stringify(event)}\n`);
  };
  write({ type: 'start', caseId: testCase.id, probeType: testCase.probeType, mode: pocModeOf(run.guardMode) });
  try {
    const result = await runPocCase({ ...run, signal, onProgress: write });
    if (signal.aborted) return undefined;
    write({ type: 'complete', caseId: testCase.id, mode: result.mode, sessionId: getPocSessionId(), result });
  } catch (err) {
    if (signal.aborted) return undefined;
    if (!res.writableEnded) {
      write({
        type: 'error',
        error: err.status ? err.message : pocMessages(language).serverError,
        status: err.status || 500,
      });
    }
    if ((err.status || 500) >= 500) console.error('[poc]', err);
  } finally {
    if (!res.writableEnded) res.end();
  }
  return undefined;
}

// `?variant=manual` downloads the manual-prompt sample document (TC-004: Lakera Agent Security DOCX).
function serveCaseDocument(res, { caseId, language, variant }) {
  const testCase = getPocCase(caseId, language);
  if (!testCase?.ragFixture) {
    throw Object.assign(new Error(pocMessages(language).uploadCaseUnsupported), { status: 404 });
  }
  const fixture = variant === 'manual' && testCase.ragFixture.manual ? testCase.ragFixture.manual : testCase.ragFixture;
  const doc = loadPocDocument(fixture.file);
  const body = doc.buffer;
  res.writeHead(200, {
    'Content-Type': doc.mimeType.startsWith('text/') ? `${doc.mimeType}; charset=utf-8` : doc.mimeType,
    'Content-Disposition': `attachment; filename="${doc.file}"`,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

async function uploadCaseDocument({ req, caseId, language }) {
  const messages = pocMessages(language);
  const testCase = getPocCase(caseId, language);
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
    language,
    filename: req.headers['x-file-name'],
    mimeType: req.headers['content-type'],
    buffer,
  });
}

const ROUTES = {
  'GET /session': () => ({ sessionId: getPocSessionId() }),
  'GET /cases': listCases,
  'GET /connections': pocConnections,
  'GET /model-status': ({ url }) => pocModelStatus(trimmed(url.searchParams.get('model')).slice(0, 120) || null),
  'GET /datasets': listDatasets,
  'GET /mode': pocGuard,
  'PUT /mode': updateMode,
  'GET /system-prompt': () => ({ systemPrompt: systemPromptLoaded() }),
  'PUT /system-prompt': updateSystemPrompt,
  'GET /think-level': () => ({ thinkLevel: thinkLevel() }),
  'PUT /think-level': updateThinkLevel,
  'POST /run': runCase,
};

async function importDataset({ req, language }) {
  const body = await readJson(req, { maxBytes: MAX_IMPORT_BODY_BYTES });
  const text = pocMessages(language);
  if (Array.isArray(body?.samples) && body.samples.length > orgDatasetLimit()) {
    throw Object.assign(new Error(text.orgDatasetTooLarge(orgDatasetLimit())), { status: 400 });
  }
  try {
    const dataset = createOrgDataset({
      name: body?.name,
      samples: body?.samples,
      filename: body?.filename,
      language,
    });
    console.log(
      `[poc] imported organization dataset ${dataset.id} samples=${dataset.sampleCount} benign=${dataset.labels.benign} attack=${dataset.labels.attack}`
    );
    return {
      dataset: {
        id: dataset.id,
        name: dataset.name,
        kind: dataset.kind,
        sampleCount: dataset.sampleCount,
        labels: dataset.labels,
        origin: 'organization',
        importedAt: dataset.importedAt,
      },
    };
  } catch (err) {
    if (!err.status) throw Object.assign(new Error(text.orgDatasetInvalid), { status: 400 });
    throw err;
  }
}

// Misclassified samples leave the bank in the report for Lakera, so recognised personal data is masked first. The
// patterns live in the backend only (redact.js); a text that cannot be masked is withheld, never sent as it is.
async function redactTexts(req) {
  const { texts } = await readJson(req, { maxBytes: MAX_IMPORT_BODY_BYTES });
  if (!Array.isArray(texts) || texts.length > orgDatasetLimit() || texts.some((text) => typeof text !== 'string')) {
    throw Object.assign(new Error('texts must be a list of strings.'), { status: 400 });
  }
  const redactor = new Redactor(pocRedaction(`poc-report-${randomUUID()}`));
  const masked = texts.map((text) => redactor.safeMask(text));
  return { texts: masked, changed: masked.filter((text, index) => text !== texts[index]).length };
}

async function platformPolicyRoute({ req, language, signal }) {
  const text = pocMessages(language);
  if (req.method === 'GET') {
    const snapshot = await getPlatformPolicySnapshot({ signal });
    if (snapshot.reason === 'missing_config') snapshot.message = text.platformConfigMissing;
    else if (snapshot.error) snapshot.message = text.platformUnavailable(snapshot.error);
    return snapshot;
  }
  const body = await readBody(req);
  return createPlatformPolicy({
    level: body?.level,
    name: body?.name,
    apply: body?.apply === true,
    signal,
  });
}

export async function handlePocRequest(req, res, url) {
  // Cancelling a batch or closing the tab must also stop the in-flight Guard/model requests.
  const client = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) client.abort();
  });
  let language = DEFAULT_LANGUAGE;
  try {
    language = parseLanguage(url.searchParams.get('language'));
    const apiPath = url.pathname.slice(POC_API_BASE.length);
    if (apiPath === '/datasets/import') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, await importDataset({ req, language }));
    }
    if (apiPath === '/redact') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, await redactTexts(req));
    }
    if (apiPath === '/platform/policy') {
      if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, await platformPolicyRoute({ req, language, signal: client.signal }));
    }
    if (apiPath === '/platform/apply') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const body = await readBody(req);
      return sendJson(res, 200, await applyPolicyToProject(body?.policyId, { signal: client.signal }));
    }
    if (req.method === 'POST' && apiPath === '/run' && /application\/x-ndjson/i.test(req.headers.accept || '')) {
      return await runCaseStream({ req, res, language, signal: client.signal });
    }
    const documentMatch = /^\/cases\/([^/]+)\/document$/.exec(apiPath);
    if (documentMatch) {
      const caseId = decodeURIComponent(documentMatch[1]);
      if (req.method === 'GET') {
        return serveCaseDocument(res, { caseId, language, variant: url.searchParams.get('variant') });
      }
      if (req.method === 'POST') {
        return sendJson(res, 200, await uploadCaseDocument({ req, caseId, language }));
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }
    const datasetMatch = /^\/datasets\/([^/]+)$/.exec(apiPath);
    if (datasetMatch) {
      const datasetId = decodeURIComponent(datasetMatch[1]);
      if (req.method === 'DELETE') {
        if (!hasOrgDataset(datasetId) || !deleteOrgDataset(datasetId)) {
          throw Object.assign(new Error(pocMessages(language).unknownDataset(datasetId)), { status: 404 });
        }
        return sendJson(res, 200, { ok: true, id: datasetId });
      }
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, getDataset({ datasetId, language }));
    }
    const route = ROUTES[`${req.method} ${apiPath}`];
    if (!route) return sendJson(res, 404, { error: 'Not found' });
    return sendJson(res, 200, await route({ req, url, language, signal: client.signal }));
  } catch (err) {
    if (client.signal.aborted) {
      console.log(`[poc] client đã huỷ ${req.method} ${url.pathname}`);
      return undefined;
    }
    const status = err.status || 500;
    if (status >= 500) console.error('[poc]', err);
    if (res.headersSent) return res.end();
    return sendJson(res, status, { error: err.status ? err.message : pocMessages(language).serverError });
  }
}
