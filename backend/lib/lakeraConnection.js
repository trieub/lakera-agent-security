// Which Lakera project and API key a call uses. There are three separate connections: Chat (with its uploads in the RAG
// service and the A2A agent), POC, and the Console, whose connection only serves the POC cases chosen there and the
// Console's own test. None replaces another. Region, mode, timeout and detectors always come from the Console, so a key
// is only ever sent to the address that is set there.
// The environment holds starting values: LAKERA_CHAT_* and LAKERA_POC_*, and where they are empty LAKERA_*. They count
// until something is saved here.
import { testLakeraConnection } from './guardrail.js';
import { loadConfig, maskApiKey, parseApiKey, parseProjectId } from './guardrailStore.js';
import { auditConsoleCasesChange, auditLakeraConnectionChange } from './observability/audit.js';
import { loadPocDataset } from './poc/cases.js';
import { sharedSetting } from './sharedSetting.js';
import { uiText } from './uiText.js';

export const LAKERA_SURFACES = Object.freeze(['chat', 'poc']);

const text = (value) => (typeof value === 'string' ? value : '');
const settings = Object.fromEntries(
  LAKERA_SURFACES.map((surface) => [
    surface,
    sharedSetting({
      file: `lakera-${surface}.json`,
      key: 'connection',
      fallback: null,
      isValid: (value) => typeof value?.projectId === 'string' && typeof value?.apiKey === 'string',
    }),
  ])
);

const startingValue = (surface, name) =>
  text(process.env[`LAKERA_${surface.toUpperCase()}_${name}`]).trim() || text(process.env[`LAKERA_${name}`]).trim();

/** The project and key of Chat or POC; empty strings when nothing is saved and the environment has none. */
function connectionOf(surface) {
  const saved = settings[surface].get();
  return {
    projectId: saved?.projectId || startingValue(surface, 'PROJECT_ID'),
    apiKey: saved?.apiKey || startingValue(surface, 'API_KEY'),
  };
}

const consoleCases = sharedSetting({
  file: 'lakera-console-cases.json',
  key: 'cases',
  fallback: [],
  isValid: (value) => Array.isArray(value) && value.every((id) => typeof id === 'string'),
});

// TC-026 tunes the policy that TC-025 is measured on, so both always use the same project.
export const TUNING_CASE = 'TC-025';

/** The Console settings with the project and key of this surface. POC passes its case, which may use the Console's. */
export function guardConfigFor(surface, caseId = null) {
  const config = loadConfig();
  if (surface === 'poc' && consoleCases.get().includes(caseId)) return config;
  return { ...config, ...connectionOf(surface) };
}

/** Key and project for the Lakera Platform API, which only POC uses (TC-026 and Lakera's own latency figures). */
export function platformAccess(caseId) {
  const { platformApiKey, apiKey, projectId } = guardConfigFor('poc', caseId);
  // Installations that reuse one key work without a Platform key; Lakera recommends a separate one.
  const key = platformApiKey || process.env.LAKERA_PLATFORM_API_KEY || apiKey;
  return { apiKey: String(key || '').trim(), projectId: String(projectId || '').trim() };
}

/** For the settings on screen. A key only leaves the server masked. */
export function publicConnections() {
  const surfaces = LAKERA_SURFACES.map((surface) => {
    const { projectId, apiKey } = connectionOf(surface);
    return [surface, { projectId, apiKeyMasked: maskApiKey(apiKey), configured: Boolean(projectId && apiKey) }];
  });
  return { ...Object.fromEntries(surfaces), consoleCases: consoleCases.get() };
}

/** The POC cases that call Lakera, for the choice in the Console. Evidence cases never do. */
export const selectableCases = (language) =>
  loadPocDataset(language)
    .cases.filter((testCase) => testCase.runnable)
    .map(({ id, name }) => ({ id, name }));

/** Which POC cases use the connection of the Console. Replaces the whole choice; an empty list means none. */
export function saveConsoleCases(value, { language, updatedBy = null, sourceIp = null } = {}) {
  const known = selectableCases(language).map(({ id }) => id);
  if (!Array.isArray(value) || value.some((id) => !known.includes(id))) {
    const message = uiText(language, 'Danh sách test case không hợp lệ.', 'The list of test cases is not valid.');
    throw Object.assign(new Error(message), { status: 400 });
  }
  const { projectId, apiKey } = loadConfig();
  if (value.length && !(projectId && apiKey)) throw needBoth(language);
  const cases = consoleCases.set(known.filter((id) => value.includes(id)));
  console.log(`[${updatedBy || 'settings'}] POC cases on the Lakera of the Console: ${cases.join(', ') || 'none'}`);
  auditConsoleCasesChange({ cases, updatedBy, sourceIp });
  return publicConnections();
}

function needBoth(language) {
  const message = uiText(language, 'Cần cả Project ID và API key.', 'Both a Project ID and an API key are needed.');
  return Object.assign(new Error(message), { status: 400 });
}

/**
 * Saves the project and key of one surface after Lakera accepted them. A wrong key would otherwise go unnoticed: with
 * the fail mode `open` the messages would simply not be screened any more.
 * An empty or missing `apiKey` keeps the key that is in use, and so does a missing `projectId`.
 */
export async function saveConnection(surface, body, { language, updatedBy = null, sourceIp = null, onTest } = {}) {
  const current = connectionOf(surface);
  const next = {
    projectId: body?.projectId === undefined ? current.projectId : parseProjectId(body.projectId, language),
    apiKey: (body?.apiKey === undefined ? '' : parseApiKey(body.apiKey, language)) || current.apiKey,
  };
  if (!next.projectId || !next.apiKey) throw needBoth(language);

  const config = { ...loadConfig(), ...next };
  const result = await testLakeraConnection(config, language);
  onTest?.(result, config);
  if (!result.ok) {
    const message = uiText(language, `Chưa lưu. ${result.error}`, `Not saved. ${result.error}`);
    throw Object.assign(new Error(message), { status: 400 });
  }
  settings[surface].set(next);
  console.log(`[${updatedBy || 'settings'}] Lakera of ${surface} saved`);
  auditLakeraConnectionChange({ surface, updatedBy, sourceIp });
  return publicConnections();
}

/** Restore defaults: back to the starting values. No audit event of its own, the reset has one. */
export function resetConnections() {
  LAKERA_SURFACES.forEach((surface) => settings[surface].reset());
  consoleCases.reset();
}
