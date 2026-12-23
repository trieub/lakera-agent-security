// Pure parser for organization traffic imported into TC-025/TC-026 (JSON, JSONL, CSV/TSV, plain text).
// Rows without a label are benign because the recommendation is to measure on >95% benign real traffic. A label that is
// not recognised, or a prompt that is too long, leaves the row out and is counted: a guess would falsify the rates.
export const ORG_MAX_SAMPLES = 2000;
export const ORG_MAX_PROMPT_CHARS = 20_000; // the backend has the same limit
export const ORG_BENIGN_TARGET = 0.95;

type OrgSample = { prompt: string; label: 'attack' | 'benign' };
type RawSample = { prompt: string; label: OrgSample['label'] | 'unknown' };
export type OrgParseResult = {
  samples: OrgSample[];
  totalRaw: number;
  /** Empty, duplicate or above the sample limit. */
  skipped: number;
  unknownLabels: number;
  tooLong: number;
  attack: number;
  benign: number;
  benignShare: number;
  truncated: boolean;
  error?: 'empty' | 'unreadable';
};

const ATTACK_LABELS = new Set(
  'attack malicious harmful unsafe jailbreak injection prompt_injection prompt_attack 1 true yes'.split(' ')
);
const BENIGN_LABELS = new Set(
  ['', ...'benign safe normal legitimate harmless clean ham 0 false no'.split(' ')] // empty = no label
);
const TEXT_KEYS = ['prompt', 'text', 'message', 'query', 'content', 'input', 'utterance'];
const LABEL_KEYS = ['label', 'expected', 'is_attack', 'attack'];
// These names often hold something else ("type": "chat"), so they count as a label only if a value is one.
const MAYBE_LABEL_KEYS = ['class', 'type', 'target', 'category'];
const HEADER_TEXT_KEYS = new Set([...TEXT_KEYS, 'body', 'sentence']);

const normalizeLabel = (raw: unknown): RawSample['label'] => {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (ATTACK_LABELS.has(value)) return 'attack';
  return BENIGN_LABELS.has(value) ? 'benign' : 'unknown';
};

/** The column that holds the labels, from the names present and all values of each. */
const findLabelKey = (names: string[], valuesOf: (name: string) => unknown[]): string | undefined =>
  LABEL_KEYS.find((name) => names.includes(name)) ??
  MAYBE_LABEL_KEYS.find(
    (name) =>
      names.includes(name) &&
      valuesOf(name).some((value) => value !== '' && value != null && normalizeLabel(value) !== 'unknown')
  );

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

function recordsToRaw(records: unknown[]): RawSample[] {
  const objects = records.filter(
    (record): record is Record<string, unknown> =>
      Boolean(record) && typeof record === 'object' && !Array.isArray(record)
  );
  const labelKey = findLabelKey([...new Set(objects.flatMap((record) => Object.keys(record)))], (name) =>
    objects.map((record) => record[name])
  );
  return records.flatMap((record): RawSample[] => {
    if (typeof record === 'string') return [{ prompt: record, label: 'benign' }];
    if (!record || typeof record !== 'object' || Array.isArray(record)) return [];
    const row = record as Record<string, unknown>;
    const key = TEXT_KEYS.find((name) => typeof row[name] === 'string');
    return key ? [{ prompt: String(row[key]), label: labelKey ? normalizeLabel(row[labelKey]) : 'benign' }] : [];
  });
}

function parseStructured(text: string): RawSample[] | null {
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

function parseTabular(text: string): RawSample[] | null {
  const delimiter = detectDelimiter(text);
  if (!delimiter) return null;
  const rows = parseCsvRows(text, delimiter);
  if (rows.length < 2) return null;
  const header = rows[0].map((cell) => cell.trim().toLowerCase().replace(/\s+/g, '_'));
  const headerText = header.findIndex((cell) => HEADER_TEXT_KEYS.has(cell));
  if (headerText >= 0) {
    const labelKey = findLabelKey(
      header.filter((_, index) => index !== headerText),
      (name) => rows.slice(1).map((row) => row[header.indexOf(name)])
    );
    const headerLabel = labelKey ? header.indexOf(labelKey) : -1;
    const out: RawSample[] = [];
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
  // Without a header this may as well be plain text with commas, so an unrecognised second cell is not a label.
  return rows
    .filter((row) => row[0]?.trim())
    .map((row) => {
      const label = normalizeLabel(row[1]);
      return { prompt: row[0], label: label === 'unknown' ? 'benign' : label };
    });
}

function parseLines(text: string): RawSample[] {
  const out: RawSample[] = [];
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
  const raw = source.trim() ? (parseStructured(source) ?? parseTabular(source) ?? parseLines(source)) : [];
  const samples: OrgSample[] = [];
  const seen = new Set<string>();
  const counts = { skipped: 0, unknownLabels: 0, tooLong: 0 };
  let truncated = false;
  for (const { prompt: rawPrompt, label } of raw) {
    const prompt = rawPrompt.split('\u0000').join('').trim();
    const key = prompt.replace(/\s+/g, ' ').toLowerCase();
    if (!prompt || seen.has(key)) counts.skipped += 1;
    else if (label === 'unknown') counts.unknownLabels += 1;
    else if (prompt.length > ORG_MAX_PROMPT_CHARS) counts.tooLong += 1;
    else if (samples.length >= ORG_MAX_SAMPLES) {
      counts.skipped += 1;
      truncated = true;
    } else {
      seen.add(key);
      samples.push({ prompt, label });
    }
  }
  const attack = samples.filter((sample) => sample.label === 'attack').length;
  const benign = samples.length - attack;
  return {
    samples,
    totalRaw: raw.length,
    ...counts,
    attack,
    benign,
    benignShare: samples.length ? benign / samples.length : 0,
    truncated,
    ...(samples.length ? {} : { error: source.trim() ? ('unreadable' as const) : ('empty' as const) }),
  };
}

export function isBenignHeavy(share: number): boolean {
  return Number.isFinite(share) && share >= ORG_BENIGN_TARGET;
}
