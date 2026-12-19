import type {
  PocCase,
  PocCasesResponse,
  PocDataset,
  PocDatasetsResponse,
  PocDocUpload,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocResult,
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
  }: {
    includeModel: boolean;
    model: string;
    brand: BrandId;
    guardMode?: PocGuardMode;
    manualPrompt?: string;
    uploadId?: string;
    dataset?: string;
    signal?: AbortSignal;
  }
) =>
  request<{ result: PocResult }>('/run', language, brand, {
    method: 'POST',
    body: JSON.stringify({
      caseId: id,
      includeModel,
      model,
      ...(guardMode ? { guardMode } : {}),
      ...(manualPrompt !== undefined ? { manualPrompt } : {}),
      ...(uploadId ? { uploadId } : {}),
      ...(dataset ? { dataset } : {}),
    }),
    signal,
  });
