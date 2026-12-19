// Helper dựng link/dữ liệu correlation giữa UI ↔ Langfuse ↔ Kibana.
import type { LangfuseStatus } from '../types/observability';

export function langfuseTraceUrl(
  langfuse: Pick<LangfuseStatus, 'url' | 'projectId'> | null | undefined,
  traceId?: string | null
): string | null {
  if (!langfuse?.url || !langfuse.projectId || !traceId) return null;
  return `${langfuse.url.replace(/\/+$/, '')}/project/${encodeURIComponent(langfuse.projectId)}/traces/${encodeURIComponent(traceId)}`;
}

export const shortTrace = (traceId?: string | null) => (traceId ? traceId.slice(0, 8) : '');
