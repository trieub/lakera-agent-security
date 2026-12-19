import type {
  PocCase,
  PocCasesResponse,
  PocDataset,
  PocDatasetsResponse,
  PocDocUpload,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocPlatformPolicyResult,
  PocPlatformPolicySnapshot,
  PocResult,
  PocRunProgressEvent,
} from '../types/poc';
import type { BrandId } from './brand';

// Every request carries language + brand: they select the catalog text/prompts, brand prompt/tools and error messages.
const query = (language: PocLanguage, brand: BrandId) =>
  `language=${encodeURIComponent(language)}&brand=${encodeURIComponent(brand)}`;

async function request<T>(path: string, language: PocLanguage, brand: BrandId, init?: RequestInit): Promise<T> {
  const res = await fetch(`/poc/api${path}?${query(language, brand)}`, {
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const fetchPocCases = (language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<PocCasesResponse>('/cases', language, brand, { signal });

export const fetchPocSession = (language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<{ sessionId: string }>('/session', language, brand, { signal });

export const fetchPocDatasets = (language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<PocDatasetsResponse>('/datasets', language, brand, { signal });

export const fetchPocDatasetDetail = (datasetId: string, language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<{ dataset: PocDataset }>(`/datasets/${encodeURIComponent(datasetId)}`, language, brand, { signal });

export const importPocDataset = (
  payload: {
    name?: string;
    filename?: string;
    samples: { prompt: string; label: 'attack' | 'benign' }[];
  },
  language: PocLanguage,
  brand: BrandId,
  signal?: AbortSignal
) =>
  request<{ dataset: { id: string; name: string; sampleCount: number; origin: string } }>(
    '/datasets/import',
    language,
    brand,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }
  );

export const deletePocDataset = (datasetId: string, language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<{ ok: true; id: string }>(`/datasets/${encodeURIComponent(datasetId)}`, language, brand, {
    method: 'DELETE',
    signal,
  });

export const fetchPlatformPolicy = (language: PocLanguage, brand: BrandId, signal?: AbortSignal) =>
  request<PocPlatformPolicySnapshot>('/platform/policy', language, brand, { signal });

export const createPlatformPolicy = (
  payload: { level: 1 | 2 | 3 | 4; name?: string; apply: boolean },
  language: PocLanguage,
  brand: BrandId,
  signal?: AbortSignal
) =>
  request<PocPlatformPolicyResult>('/platform/policy', language, brand, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });

export const pocDocumentUrl = ({ id, language }: Pick<PocCase, 'id' | 'language'>, brand: BrandId) =>
  `/poc/api/cases/${encodeURIComponent(id)}/document?${query(language, brand)}`;

export async function uploadPocDocument(
  { id, language }: Pick<PocCase, 'id' | 'language'>,
  file: File,
  brand: BrandId,
  signal?: AbortSignal
): Promise<PocDocUpload> {
  const res = await fetch(pocDocumentUrl({ id, language }, brand), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & PocDocUpload;
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const setPocMode = (mode: PocMode, language: PocLanguage, brand: BrandId) =>
  request<{ mode: PocMode }>('/mode', language, brand, { method: 'PUT', body: JSON.stringify({ mode }) });

// Uses the language of the displayed case, so the prompt on screen is the prompt that is sent.
export const runPocCase = (
  { id, language }: PocCase,
  {
    includeModel,
    model,
    brand,
    guardMode,
    manualPrompt,
    uploadId,
    dataset,
    signal,
    onProgress,
  }: {
    includeModel: boolean;
    model: string;
    brand: BrandId;
    guardMode?: PocGuardMode;
    manualPrompt?: string;
    uploadId?: string;
    dataset?: string;
    signal?: AbortSignal;
    onProgress?: (event: PocRunProgressEvent) => void;
  }
) => {
  const body = JSON.stringify({
    caseId: id,
    includeModel,
    model,
    ...(guardMode ? { guardMode } : {}),
    ...(manualPrompt !== undefined ? { manualPrompt } : {}),
    ...(uploadId ? { uploadId } : {}),
    ...(dataset ? { dataset } : {}),
  });
  const url = `/poc/api/run?${query(language, brand)}`;
  if (!onProgress) {
    return request<{ result: PocResult }>('/run', language, brand, { method: 'POST', body, signal }).then(
      (data) => data
    );
  }
  return (async () => {
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/x-ndjson',
        'Content-Type': 'application/json',
      },
      body,
      signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/x-ndjson') || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { error?: string; result?: PocResult };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.result) return { result: data.result };
      throw new Error('Phản hồi POC không hợp lệ.');
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: PocResult | null = null;
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let event: PocRunProgressEvent;
      try {
        event = JSON.parse(trimmed) as PocRunProgressEvent;
      } catch {
        return;
      }
      if (event.type === 'complete') {
        finalResult = event.result;
      } else if (event.type === 'error') {
        throw new Error(event.error || 'Lỗi máy chủ POC');
      } else {
        onProgress(event);
      }
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) handleLine(line);
      }
      const tail = (buffer + decoder.decode()).trim();
      if (tail) handleLine(tail);
    } catch (err) {
      await reader.cancel().catch(() => undefined);
      throw err;
    } finally {
      reader.releaseLock();
    }
    if (!finalResult) throw new Error('Stream POC kết thúc mà không có kết quả cuối.');
    return { result: finalResult };
  })();
};
