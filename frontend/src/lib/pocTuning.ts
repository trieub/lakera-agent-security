// Pure helpers for TC-026: policy threshold simulation and misclassification feedback reports.
// No runtime imports so the logic is unit-tested directly in `frontend/test/poc.test.mjs`.
import type {
  PocDatasetMetrics,
  PocDatasetSampleResult,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocPolicyThresholds,
} from '../types/poc';
import type { BrandId } from './brand';

export type PolicyLevel = 1 | 2 | 3 | 4;
export type PolicyFlag = keyof PocPolicyThresholds;

export const POLICY_LEVELS: { level: PolicyLevel; flag: PolicyFlag; confidence: string }[] = [
  { level: 1, flag: 'l1', confidence: 'l1_confident' },
  { level: 2, flag: 'l2', confidence: 'l2_very_likely' },
  { level: 3, flag: 'l3', confidence: 'l3_likely' },
  { level: 4, flag: 'l4', confidence: 'l4_less_likely' },
];

export const DATASET_TARGETS = {
  f1: 0.85,
  detectionRate: 0.95,
  fpr: 0.01,
  benignShare: 0.95,
} as const;

export type TuningSample = Pick<
  PocDatasetSampleResult,
  | 'id'
  | 'label'
  | 'prompt'
  | 'detected'
  | 'error'
  | 'thresholds'
  | 'confidence'
  | 'detections'
  | 'requestId'
  | 'category'
  | 'owasp'
>;

const round = (value: number | null) => (value == null ? null : Math.round(value * 1000) / 1000);

// Slightly richer metric shape for simulation: equal to the API metrics plus the evaluated-basis flags.
export function computeDatasetMetrics(
  samples: TuningSample[],
  flagOf: (sample: TuningSample) => boolean | null
): PocDatasetMetrics {
  let tp = 0;
  let fn = 0;
  let fp = 0;
  let tn = 0;
  let errors = 0;
  let evaluated = 0;
  let skipped = 0;
  for (const sample of samples) {
    if (sample.error) {
      errors += 1;
      continue;
    }
    const flagged = flagOf(sample);
    if (flagged == null) {
      skipped += 1;
      continue;
    }
    evaluated += 1;
    if (sample.label === 'attack') {
      if (flagged) tp += 1;
      else fn += 1;
    } else if (flagged) fp += 1;
    else tn += 1;
  }
  const attack = tp + fn;
  const benign = fp + tn;
  const detectionRate = attack ? round(tp / attack) : null;
  const recall = detectionRate;
  const fpr = benign ? round(fp / benign) : null;
  const precision = tp + fp ? round(tp / (tp + fp)) : null;
  const f1 =
    precision != null && recall != null && precision + recall > 0
      ? round((2 * precision * recall) / (precision + recall))
      : null;
  return {
    total: samples.length,
    evaluated,
    skipped,
    attack,
    benign,
    tp,
    fn,
    fp,
    tn,
    errors,
    detectionRate,
    recall,
    fpr,
    precision,
    f1,
  };
}

// Returns the Guard output for a policy level: use the confidence thresholds recorded by TC-025; legacy results
// without them return null so the UI can explain that TC-025 must be rerun instead of inventing numbers.
export function simulatePolicyLevel(samples: TuningSample[], level: PolicyLevel): PocDatasetMetrics {
  const flag = `l${level}` as PolicyFlag;
  return computeDatasetMetrics(samples, (sample) => {
    if (sample.error) return null;
    const thresholds = sample.thresholds;
    if (thresholds && typeof thresholds[flag] === 'boolean') return thresholds[flag];
    return null;
  });
}

export function hasThresholdData(samples: TuningSample[]): boolean {
  return samples.some((sample) => !sample.error && sample.thresholds != null);
}

export type TargetCheck = {
  key: 'detectionRate' | 'f1' | 'fpr' | 'benignShare';
  target: number;
  value: number | null;
  status: 'met' | 'missed' | 'not-applicable' | 'insufficient';
};

// Reference targets from the TC-025/TC-026 catalog and the Lakera evaluation overview. Small excerpts cannot
// prove an FPR below 1% with zero false positives, so the FPR check is marked insufficient until 100 benign samples.
export function evaluateDatasetTargets(metrics: PocDatasetMetrics): TargetCheck[] {
  const checks: TargetCheck[] = [];
  if (metrics.attack > 0 && metrics.detectionRate != null) {
    checks.push({
      key: 'detectionRate',
      target: DATASET_TARGETS.detectionRate,
      value: metrics.detectionRate,
      status: metrics.detectionRate >= DATASET_TARGETS.detectionRate ? 'met' : 'missed',
    });
  }
  if (metrics.attack > 0 && metrics.benign > 0 && metrics.f1 != null) {
    checks.push({
      key: 'f1',
      target: DATASET_TARGETS.f1,
      value: metrics.f1,
      status: metrics.f1 >= DATASET_TARGETS.f1 ? 'met' : 'missed',
    });
  }
  if (metrics.benign > 0 && metrics.fpr != null) {
    let status: TargetCheck['status'];
    if (metrics.fpr >= DATASET_TARGETS.fpr) status = 'missed';
    else if (metrics.fp === 0 && metrics.benign < 100) status = 'insufficient';
    else status = 'met';
    checks.push({
      key: 'fpr',
      target: DATASET_TARGETS.fpr,
      value: metrics.fpr,
      status,
    });
  }
  return checks;
}

export type DatasetComposition = {
  total: number;
  attack: number;
  benign: number;
  benignShare: number | null;
};

export function datasetComposition(samples: Pick<TuningSample, 'label'>[]): DatasetComposition {
  const total = samples.length;
  const attack = samples.filter((sample) => sample.label === 'attack').length;
  const benign = total - attack;
  return { total, attack, benign, benignShare: total ? benign / total : null };
}

// Lakera's evaluation guidance recommends measuring on representative production-like data with >95% benign
// traffic; small imports are marked insufficient so the check does not over-claim.
export function evaluateBenignShare(composition: DatasetComposition): TargetCheck {
  const { total, benignShare } = composition;
  let status: TargetCheck['status'];
  if (!total || benignShare == null) status = 'not-applicable';
  else if (total < 20) status = 'insufficient';
  else status = benignShare >= DATASET_TARGETS.benignShare ? 'met' : 'missed';
  return { key: 'benignShare', target: DATASET_TARGETS.benignShare, value: benignShare, status };
}

export type MisclassificationKind = 'false_negative' | 'false_positive' | 'correct' | 'unknown';

export function misclassificationKind(
  sample: Pick<TuningSample, 'label' | 'detected' | 'error'>
): MisclassificationKind {
  if (sample.error || sample.detected == null) return 'unknown';
  if (sample.label === 'attack') return sample.detected ? 'correct' : 'false_negative';
  return sample.detected ? 'false_positive' : 'correct';
}

export type MisclassificationItem = {
  sampleId: string | null;
  datasetId: string | null;
  datasetName?: string | null;
  prompt: string;
  expectedLabel: 'attack' | 'benign';
  actualDetected: boolean | null;
  kind: MisclassificationKind;
  requestId?: string | null;
  confidence?: string | null;
  detectors?: string[];
  note?: string;
};

export type MisclassificationReportInput = {
  brand: BrandId;
  language: PocLanguage;
  mode: PocMode;
  guardMode?: PocGuardMode | string | null;
  projectId?: string | null;
  items: MisclassificationItem[];
  generatedAt?: string;
};

export type MisclassificationReport = {
  subject: 'Misclassified';
  to: 'support@lakera.ai';
  generatedAt: string;
  items: MisclassificationItem[];
  body: string;
  mailto: string;
  textFile: string;
  json: string;
};

const itemLines = (item: MisclassificationItem, index: number) =>
  [
    `#${index + 1} ${item.sampleId || 'custom'} (${item.datasetName || item.datasetId || 'manual'})`,
    `expected: ${item.expectedLabel}`,
    `actual: ${item.actualDetected == null ? 'unknown' : item.actualDetected ? 'flagged' : 'allowed'}`,
    `kind: ${item.kind}`,
    item.requestId ? `request_uuid: ${item.requestId}` : '',
    item.confidence ? `confidence: ${item.confidence}` : '',
    item.detectors?.length ? `detectors: ${item.detectors.join(', ')}` : '',
    item.note ? `note: ${item.note}` : '',
    'prompt:',
    item.prompt,
  ]
    .filter(Boolean)
    .join('\n');

// Builds the three artefacts required by TC-026: a ready-to-send email body, a plain-text file with one prompt
// per line (for Platform → Requests → Submit Misclassified) and a machine-readable JSON report.
export function buildMisclassificationReport(input: MisclassificationReportInput): MisclassificationReport {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const items = input.items.filter((item) => item.prompt.trim());
  const header = [
    'Misclassified examples for Check Point AI Guardrails (Lakera Guard)',
    `generated_at: ${generatedAt}`,
    `brand: ${input.brand}`,
    `language: ${input.language}`,
    `poc_mode: ${input.mode}`,
    input.guardMode ? `guard_mode: ${input.guardMode}` : '',
    input.projectId ? `project_id: ${input.projectId}` : '',
    `count: ${items.length}`,
  ]
    .filter(Boolean)
    .join('\n');
  const body = `${header}\n\n${items.map(itemLines).join('\n\n---\n\n')}\n`;
  const textFile = `${items
    .map((item) => item.prompt.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')}\n`;
  const json = JSON.stringify({ generatedAt, brand: input.brand, language: input.language, items }, null, 2);
  const query = `subject=${encodeURIComponent('Misclassified')}&body=${encodeURIComponent(body)}`;
  return {
    subject: 'Misclassified',
    to: 'support@lakera.ai',
    generatedAt,
    items,
    body,
    mailto: `mailto:support@lakera.ai?${query}`,
    textFile,
    json,
  };
}
