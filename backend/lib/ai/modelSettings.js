// Model settings of the Console: where Ollama runs, and the default model. LiteLLM owns the address, because only it
// calls Ollama (gateway/ollama_target.py, ADR 0020). This module asks it and turns its reasons into text.
import { defaultModel, resetDefaultModelSetting, saveDefaultModel } from '../chat/defaultModelSetting.js';
import { auditModelSettingsChange } from '../observability/audit.js';
import { ragEnabled } from '../rag/client.js';
import { uiText } from '../uiText.js';
import { baseModelName, clearGatewayCaches, gatewayFetchJson, listGatewayModels } from './gateway.js';

const TARGET_PATH = '/bank/ollama';
const TIMEOUT_MS = 8000; // LiteLLM waits up to 4 s for Ollama

function reasonText(reason, language, url) {
  const texts = {
    invalid: [
      'Địa chỉ không hợp lệ. Nhập IP và cổng, ví dụ 192.168.1.50:11434.',
      'The address is not valid. Enter an IP address and port, for example 192.168.1.50:11434.',
    ],
    loopback: [
      'Địa chỉ này trỏ vào chính LiteLLM, không phải máy của bạn. Chọn “Cùng máy với Docker” hoặc nhập IP của máy trong mạng.',
      'This address points to LiteLLM itself, not to your machine. Choose “Same machine as Docker” or enter the IP address of the machine in your network.',
    ],
    host_not_allowed: [
      'Chỉ nhận địa chỉ IP trong mạng nội bộ. Muốn dùng tên máy hoặc IP công khai, thêm vào OLLAMA_ALLOWED_HOSTS trong .env.',
      'Only IP addresses in a private network are accepted. To use a host name or a public IP address, add it to OLLAMA_ALLOWED_HOSTS in .env.',
    ],
    unreachable: [
      `Không kết nối được tới Ollama tại ${url}. Trên máy đó, chạy Ollama với OLLAMA_HOST=0.0.0.0 và mở cổng trong tường lửa.`,
      `Cannot reach Ollama at ${url}. On that machine, run Ollama with OLLAMA_HOST=0.0.0.0 and open the port in the firewall.`,
    ],
    not_ollama: [
      `Có máy chủ trả lời tại ${url} nhưng không phải Ollama. Kiểm tra lại cổng.`,
      `A server answers at ${url}, but it is not Ollama. Check the port.`,
    ],
    gateway: [
      'LiteLLM chưa trả lời, nên chưa kiểm tra được Ollama. Kiểm tra dịch vụ ai-gateway.',
      'LiteLLM does not answer, so Ollama could not be checked. Check the ai-gateway service.',
    ],
  };
  const [vi, en] = texts[reason === 'timeout' ? 'unreachable' : reason] || texts.gateway;
  return uiText(language, vi, en);
}

const failure = (status, reason, language, url) =>
  Object.assign(new Error(reasonText(reason, language, url)), { status });

/** The answer of LiteLLM; throws 502 when it cannot be asked and 400 when it refuses the address. */
async function askGateway(language, path = '', options = {}) {
  const url = options.body?.url;
  let answer;
  try {
    answer = await gatewayFetchJson(`${TARGET_PATH}${path}`, { timeoutMs: TIMEOUT_MS, ...options });
  } catch {
    throw failure(502, 'gateway', language);
  }
  const { res, data } = answer;
  if (res.status === 400 && typeof data?.detail === 'string') throw failure(400, data.detail, language, url);
  if (!res.ok || typeof data?.url !== 'string') throw failure(502, 'gateway', language);
  return data;
}

// Ollama lists `bge-m3` as `bge-m3:latest`.
const isInstalled = (installed, name) => installed.includes(name) || installed.includes(`${name}:latest`);

/** Which of the models LiteLLM offers exist on that Ollama. `installed: null` = unknown, it could not be asked. */
async function withModels({ url, check }, language) {
  const names = await listGatewayModels().then(
    ({ models, embeddings }) => [...models, ...(ragEnabled() ? embeddings : [])].map(baseModelName),
    () => []
  );
  const installed = check.ok ? check.installed || [] : null;
  return {
    url,
    ok: check.ok === true,
    error: check.ok ? null : reasonText(check.reason, language, url),
    models: [...new Set(names)].map((name) => ({ name, installed: installed && isInstalled(installed, name) })),
  };
}

const chatModels = () => listGatewayModels().then(({ models }) => [...new Set(models.map(baseModelName))]);

export async function readModelSettings(language) {
  const [choices, target] = await Promise.all([
    chatModels().catch(() => []),
    askGateway(language)
      .then(async (state) => ({ local: state.local, ...(await withModels(state, language)) }))
      .catch((err) => ({ local: null, url: null, ok: false, error: err.message, models: [] })),
  ]);
  return { ollama: target, defaultModel: defaultModel(), chatModels: choices };
}

export async function testOllama(url, language) {
  return withModels(await askGateway(language, '/check', { method: 'POST', body: { url } }), language);
}

/** Saved only when an Ollama answers there; otherwise the current one stays in use. */
export async function saveOllama(url, { language, updatedBy = null, sourceIp = null } = {}) {
  const state = await askGateway(language, '', { method: 'PUT', body: { url } });
  if (!state.saved) throw failure(400, state.check?.reason, language, url);
  console.log(`[${updatedBy || 'settings'}] ollama = ${state.url}`);
  auditModelSettingsChange({ ollamaUrl: state.url, updatedBy, sourceIp });
  return { local: state.local, ...(await withModels(state, language)) };
}

export async function setDefaultModel(model, { language, updatedBy = null, sourceIp = null } = {}) {
  let choices;
  try {
    choices = await chatModels();
  } catch {
    throw failure(502, 'gateway', language);
  }
  if (!choices.includes(model)) {
    const list = choices.join(', ');
    throw Object.assign(
      new Error(uiText(language, `Model phải là một trong: ${list}.`, `The model must be one of: ${list}.`)),
      { status: 400 }
    );
  }
  if (model === defaultModel()) return model;
  saveDefaultModel(model);
  clearGatewayCaches(); // the status answers carry the default model
  console.log(`[${updatedBy || 'settings'}] default model = ${model}`);
  auditModelSettingsChange({ defaultModel: model, updatedBy, sourceIp });
  return model;
}

/** "Restore defaults": back to `OLLAMA_BASE_URL` and `OLLAMA_MODEL`. */
export async function resetModelSettings() {
  resetDefaultModelSetting();
  await askGateway('en', '', { method: 'DELETE' });
}
