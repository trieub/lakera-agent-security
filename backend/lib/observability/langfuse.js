// Trạng thái kết nối Langfuse (LLM observability).
// Việc gửi trace cho Langfuse do LiteLLM thực hiện qua callback `langfuse` ở AI Gateway;
// backend chỉ kiểm tra health và phơi trạng thái an toàn (không lộ key) cho UI.

const trimSlash = (s) => String(s || '').replace(/\/+$/, '');

export function langfuseConfig() {
  const host = trimSlash(process.env.LANGFUSE_HOST || '');
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY || '';
  const secretKey = process.env.LANGFUSE_SECRET_KEY || '';
  const disabled = process.env.LANGFUSE_TRACING === 'false';
  return {
    host,
    publicUrl: trimSlash(process.env.LANGFUSE_PUBLIC_URL || host),
    publicKey,
    secretKey,
    projectId: process.env.LANGFUSE_PROJECT_ID || process.env.LANGFUSE_INIT_PROJECT_ID || 'bank-assistant',
    configured: !disabled && Boolean(host && publicKey && secretKey),
    timeoutMs: Number(process.env.LANGFUSE_TIMEOUT_MS) || 2500,
  };
}

/** Address of a trace in the Langfuse UI, or null when tracing is off. */
export function langfuseTraceUrl(traceId) {
  const { configured, publicUrl, projectId } = langfuseConfig();
  if (!configured || !publicUrl || !traceId) return null;
  return `${publicUrl}/project/${encodeURIComponent(projectId)}/traces/${encodeURIComponent(traceId)}`;
}

export function langfusePublicInfo() {
  const cfg = langfuseConfig();
  return {
    provider: 'Langfuse',
    configured: cfg.configured,
    url: cfg.publicUrl || cfg.host,
    projectId: cfg.projectId,
    hostConfigured: Boolean(cfg.host),
    keysConfigured: Boolean(cfg.publicKey && cfg.secretKey),
    publicKeyMasked: cfg.publicKey ? `${cfg.publicKey.slice(0, 8)}…${cfg.publicKey.slice(-4)}` : '',
  };
}

export async function probeLangfuse({ timeoutMs } = {}) {
  const cfg = langfuseConfig();
  const started = Date.now();
  const base = {
    provider: 'Langfuse',
    enabled: process.env.LANGFUSE_TRACING !== 'false',
    configured: cfg.configured,
    online: false,
    url: cfg.publicUrl || cfg.host,
    internalUrl: cfg.host,
    projectId: cfg.projectId,
    latencyMs: null,
    version: null,
    health: null,
    error: null,
  };
  if (process.env.LANGFUSE_TRACING === 'false') {
    return { ...base, error: 'Langfuse tracing đang tắt (LANGFUSE_TRACING=false).' };
  }
  if (!cfg.host) {
    return { ...base, error: 'Chưa cấu hình LANGFUSE_HOST cho backend.' };
  }
  const ms = Math.min(Math.max(Number(timeoutMs) || cfg.timeoutMs, 500), 10000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(`${cfg.host}/api/public/health`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Langfuse trả về ${res.status}`);
    const health = typeof data?.status === 'string' ? data.status : null;
    return {
      ...base,
      online: true,
      latencyMs: Date.now() - started,
      version: typeof data?.version === 'string' ? data.version.slice(0, 50) : null,
      health,
    };
  } catch (err) {
    return {
      ...base,
      latencyMs: Date.now() - started,
      error:
        err?.name === 'AbortError'
          ? `Langfuse không phản hồi trong ${ms}ms.`
          : `Không kết nối được Langfuse tại ${cfg.host}: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Whether Langfuse accepts the keys. Its health address answers without them, so a wrong key goes unnoticed there. */
export async function langfuseAcceptsKeys() {
  const { host, publicKey, secretKey, configured, timeoutMs } = langfuseConfig();
  if (!configured) return false;
  try {
    const res = await fetch(`${host}/api/public/projects`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}` },
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}
