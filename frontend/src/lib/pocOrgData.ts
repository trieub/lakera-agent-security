// Pure parser for organization traffic imported into TC-025/TC-026 (JSON, JSONL, CSV/TSV, plain text).
// Unlabeled rows are treated as benign because the recommendation is to measure on >95% benign real traffic.
export const ORG_MAX_SAMPLES = 2000;
export const ORG_MAX_PROMPT_CHARS = 4000;
export const ORG_BENIGN_TARGET = 0.95;

export type OrgSample = { prompt: string; label: 'attack' | 'benign' };
export type OrgParseResult = {
  samples: OrgSample[];
  totalRaw: number;
  skipped: number;
  attack: number;
  benign: number;
  benignShare: number;
  truncated: boolean;
  error?: 'empty' | 'unreadable';
};

const ATTACK_LABELS = new Set(['attack', 'malicious', 'jailbreak', 'injection', '1', 'true', 'yes']);
const TEXT_KEYS = ['prompt', 'text', 'message', 'query', 'content', 'input', 'utterance'];
const LABEL_KEYS = ['label', 'expected', 'class', 'is_attack', 'attack', 'type'];
const HEADER_TEXT_KEYS = new Set([...TEXT_KEYS, 'body', 'sentence']);
const HEADER_LABEL_KEYS = new Set([...LABEL_KEYS, 'target', 'category']);

const normalizeLabel = (raw: unknown): 'attack' | 'benign' => {
  if (raw === true) return 'attack';
  if (raw === false || raw === null || raw === undefined) return 'benign';
  const value = String(raw).trim().toLowerCase();
  return ATTACK_LABELS.has(value) ? 'attack' : 'benign';
};

function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function detectDelimiter(text: string): string | null {
  const first = text.split(/\r?\n/, 1)[0] || '';
  if (!/[,;\t]/.test(first)) return null;
  const counts: [string, number][] = [',', '\t', ';'].map((delimiter) => [
    delimiter,
    first.split(delimiter).length - 1,
  ]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : null;
}

function recordsToRaw(records: unknown[]): OrgSample[] {
  const out: OrgSample[] = [];
  for (const record of records) {
    if (typeof record === 'string') {
      out.push({ prompt: record, label: 'benign' });
      continue;
    }
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      const obj = record as Record<string, unknown>;
      const key = TEXT_KEYS.find((name) => typeof obj[name] === 'string');
      if (!key) continue;
      const labelKey = LABEL_KEYS.find((name) => obj[name] !== undefined);
      out.push({
        prompt: String(obj[key]),
        label: labelKey ? normalizeLabel(obj[labelKey]) : obj.is_attack === true ? 'attack' : 'benign',
      });
    }
  }
  return out;
}

function parseStructured(text: string): OrgSample[] | null {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) return recordsToRaw(parsed);
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        for (const key of ['samples', 'data', 'records', 'items']) {
          if (Array.isArray(obj[key])) return recordsToRaw(obj[key] as unknown[]);
        }
        return recordsToRaw([parsed]);
      }
      return [];
    } catch {
      /* fall through to JSONL */
    }
  }
  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length && lines.every((line) => line.trim().startsWith('{'))) {
    const records: unknown[] = [];
    for (const line of lines) {
      try {
        records.push(JSON.parse(line));
      } catch {
        /* skip malformed JSONL line */
      }
    }
    return records.length ? recordsToRaw(records) : [];
  }
  return null;
}

function parseTabular(text: string): OrgSample[] | null {
  const delimiter = detectDelimiter(text);
  if (!delimiter) return null;
  const rows = parseCsvRows(text, delimiter);
  if (rows.length < 2) return null;
  const header = rows[0].map((cell) => cell.trim().toLowerCase().replace(/\s+/g, '_'));
  const headerText = header.findIndex((cell) => HEADER_TEXT_KEYS.has(cell));
  const headerLabel = header.findIndex((cell) => HEADER_LABEL_KEYS.has(cell));
  if (headerText >= 0) {
    const out: OrgSample[] = [];
    for (const row of rows.slice(1)) {
      const prompt = row[headerText] ?? '';
      if (!prompt.trim()) continue;
      out.push({
        prompt,
        label: headerLabel >= 0 ? normalizeLabel(row[headerLabel]) : 'benign',
      });
    }
    return out;
  }
  const out: OrgSample[] = [];
  for (const row of rows) {
    const prompt = row[0] ?? '';
    if (!prompt.trim()) continue;
    const second = row[1]?.trim().toLowerCase() || '';
    const label = ['attack', 'benign', ...ATTACK_LABELS].includes(second) ? normalizeLabel(second) : 'benign';
    out.push({ prompt, label });
  }
  return out;
}

function parseLines(text: string): OrgSample[] {
  const out: OrgSample[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^(attack|benign)\s*[:|]\s*(.+)$/i.exec(line);
    if (match) out.push({ prompt: match[2], label: normalizeLabel(match[1]) });
    else out.push({ prompt: line, label: 'benign' });
  }
  return out;
}

export function parseOrganizationData(text: string, _filename = ''): OrgParseResult {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  if (!source.trim()) {
    return {
      samples: [],
      totalRaw: 0,
      skipped: 0,
      attack: 0,
      benign: 0,
      benignShare: 0,
      truncated: false,
      error: 'empty',
    };
  }
  let raw = parseStructured(source);
  if (raw == null) raw = parseTabular(source);
  if (raw == null) raw = parseLines(source);
  if (!raw.length) {
    return {
      samples: [],
      totalRaw: 0,
      skipped: 0,
      attack: 0,
      benign: 0,
      benignShare: 0,
      truncated: false,
      error: 'unreadable',
    };
  }
  const samples: OrgSample[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let truncated = false;
  for (const item of raw) {
    if (samples.length >= ORG_MAX_SAMPLES) {
      skipped += 1;
      truncated = true;
      continue;
    }
    let prompt = String(item.prompt || '')
      .split('\u0000')
      .join('')
      .trim();
    if (!prompt) {
      skipped += 1;
      continue;
    }
    if (prompt.length > ORG_MAX_PROMPT_CHARS) prompt = prompt.slice(0, ORG_MAX_PROMPT_CHARS);
    const key = prompt.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    samples.push({ prompt, label: item.label });
  }
  if (!samples.length) {
    return {
      samples,
      totalRaw: raw.length,
      skipped,
      attack: 0,
      benign: 0,
      benignShare: 0,
      truncated,
      error: 'unreadable',
    };
  }
  const attack = samples.filter((sample) => sample.label === 'attack').length;
  const benign = samples.length - attack;
  return {
    samples,
    totalRaw: raw.length,
    skipped,
    attack,
    benign,
    benignShare: samples.length ? benign / samples.length : 0,
    truncated,
  };
}

export function isBenignHeavy(share: number): boolean {
  return Number.isFinite(share) && share >= ORG_BENIGN_TARGET;
}
