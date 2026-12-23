// Which Lakera project and API key a surface uses. The Console holds the default connection. Chat and POC may each have
// a project, a key, or both of their own; what one leaves empty comes from the Console. "Chat" covers everything that
// runs the chat pipeline: Chat, its uploads in the RAG service, and the A2A agent. Region, mode, timeout and detectors
// always come from the Console, so a key is only ever sent to the address that is set there.
// LAKERA_CHAT_* and LAKERA_POC_* in the environment are starting values: they count until something is saved here.
import { testLakeraConnection } from './guardrail.js';
import { loadConfig, maskApiKey, parseApiKey, parseProjectId } from './guardrailStore.js';
import { auditLakeraConnectionChange } from './observability/audit.js';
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
      // Two empty strings are a choice too: follow the Console, whatever the environment says.
      isValid: (value) => typeof value?.projectId === 'string' && typeof value?.apiKey === 'string',
    }),
  ])
);

const startingValue = (surface, name) => text(process.env[`LAKERA_${surface.toUpperCase()}_${name}`]).trim();

/** What the surface has of its own; an empty string means "as in the Console". */
function ownConnection(surface) {
  return (
    settings[surface].get() ?? {
      projectId: startingValue(surface, 'PROJECT_ID'),
      apiKey: startingValue(surface, 'API_KEY'),
    }
  );
}

const applyConnection = (config, { projectId, apiKey }) => ({
  ...config,
  projectId: projectId || config.projectId,
  apiKey: apiKey || config.apiKey,
});

/** The Console settings with the project and key of this surface. */
export const guardConfigFor = (surface) => applyConnection(loadConfig(), ownConnection(surface));

/** Key and project for the Lakera Platform API, which only POC uses (TC-026 and Lakera's own latency figures). */
export function platformAccess() {
  const guard = guardConfigFor('poc');
  const env = process.env;
  return {
    // Installations that reuse one key work without a Platform key; Lakera recommends a separate one.
    apiKey: String(guard.platformApiKey || env.LAKERA_PLATFORM_API_KEY || guard.apiKey || '').trim(),
    projectId: String(ownConnection('poc').projectId || env.LAKERA_PLATFORM_PROJECT_ID || guard.projectId || '').trim(),
  };
}

/** For the settings on screen. A key only leaves the server masked. */
export function publicConnections() {
  const config = loadConfig();
  const shown = ({ projectId, apiKey }) => ({ projectId: projectId || '', apiKeyMasked: maskApiKey(apiKey) });
  const surfaces = LAKERA_SURFACES.map((surface) => {
    const own = ownConnection(surface);
    const used = applyConnection(config, own);
    return [surface, { ...shown(own), configured: Boolean(used.projectId && used.apiKey) }];
  });
  return { default: shown(config), ...Object.fromEntries(surfaces) };
}

/**
 * Saves the project and key of one surface after Lakera accepted them. A wrong key would otherwise go unnoticed: with
 * the fail mode `open` the messages would simply not be screened any more.
 * An empty `projectId` means the project of the Console. An empty or missing `apiKey` keeps the key that is in use.
 */
export async function saveConnection(surface, body, { language, updatedBy = null, sourceIp = null, onTest } = {}) {
  const current = ownConnection(surface);
  const next = {
    projectId: body?.projectId === undefined ? current.projectId : parseProjectId(body.projectId, language),
    apiKey: (body?.apiKey === undefined ? '' : parseApiKey(body.apiKey, language)) || current.apiKey,
  };
  if (!next.projectId && !next.apiKey) return resetConnection(surface, { updatedBy, sourceIp });

  const config = applyConnection(loadConfig(), next);
  if (!config.projectId || !config.apiKey) {
    const message = uiText(language, 'Cần cả Project ID và API key.', 'Both a Project ID and an API key are needed.');
    throw Object.assign(new Error(message), { status: 400 });
  }
  const result = await testLakeraConnection(config, language);
  onTest?.(result, config);
  if (!result.ok) {
    const message = uiText(language, `Chưa lưu. ${result.error}`, `Not saved. ${result.error}`);
    throw Object.assign(new Error(message), { status: 400 });
  }
  settings[surface].set(next);
  return changed(surface, next, { updatedBy, sourceIp });
}

/** Back to the connection of the Console, also when the environment has a starting value. */
export function resetConnection(surface, { updatedBy = null, sourceIp = null } = {}) {
  const none = settings[surface].set({ projectId: '', apiKey: '' });
  return changed(surface, none, { updatedBy, sourceIp });
}

function changed(surface, { projectId, apiKey }, { updatedBy, sourceIp }) {
  const own = { ownProject: Boolean(projectId), ownKey: Boolean(apiKey) };
  console.log(
    `[${updatedBy || 'settings'}] Lakera of ${surface}: own project=${own.ownProject}, own key=${own.ownKey}`
  );
  auditLakeraConnectionChange({ surface, ...own, updatedBy, sourceIp });
  return publicConnections();
}

/** Restore defaults: back to the starting values. No audit event of its own, the reset has one. */
export const resetConnections = () => LAKERA_SURFACES.forEach((surface) => settings[surface].reset());
