// Pure helpers for TC-026: policy threshold simulation and misclassification feedback reports.
// No runtime imports so the logic is unit-tested directly in `frontend/test/poc.test.mjs`.
import type {
  PocDatasetMetrics,
  PocDatasetSampleResult,
  PocEvaluation,
  PocGuardMode,
  PocLanguage,
  PocPolicyRef,
  PocPolicyThresholds,
} from '../types/poc';

export type PolicyLevel = 1 | 2 | 3 | 4;
type PolicyFlag = keyof PocPolicyThresholds;

export const POLICY_LEVELS: { level: PolicyLevel; flag: PolicyFlag; confidence: string }[] = [
  { level: 1, flag: 'l1', confidence: 'l1_confident' },
  { level: 2, flag: 'l2', confidence: 'l2_very_likely' },
  { level: 3, flag: 'l3', confidence: 'l3_likely' },
  { level: 4, flag: 'l4', confidence: 'l4_less_likely' },
];

const BENIGN_SHARE_TARGET = 0.95;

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
function computeDatasetMetrics(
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

const LEVEL_KEYS = ['l1_confident', 'l2_very_likely', 'l3_likely', 'l4_less_likely', 'no_level'] as const;
type DetectorLevelRow = {
  family: string;
  label: 'attack' | 'benign';
  /** Samples whose strongest answer of this family is that level. */
  counts: Record<(typeof LEVEL_KEYS)[number], number>;
  /** Samples of this label that the family did not detect at any level (L5 or no answer). */
  none: number;
};

/** Detector family × confidence level, per label; families that detected nothing are left out. */
export function detectorLevels(
  samples: Pick<PocDatasetSampleResult, 'label' | 'levels' | 'error' | 'detected'>[]
): DetectorLevelRow[] {
  const screened = samples.filter((sample) => !sample.error && sample.detected != null);
  const isLevel = (level?: string) => (LEVEL_KEYS as readonly string[]).includes(level ?? '');
  const families = new Set(
    screened.flatMap((sample) =>
      Object.entries(sample.levels ?? {}).flatMap(([family, level]) => (isLevel(level) ? [family] : []))
    )
  );
  return [...families].sort().flatMap((family) =>
    (['attack', 'benign'] as const).flatMap((label) => {
      const levels = screened.filter((sample) => sample.label === label).map((sample) => sample.levels?.[family]);
      if (!levels.length) return [];
      const counts = Object.fromEntries(
        LEVEL_KEYS.map((key) => [key, levels.filter((level) => level === key).length])
      ) as DetectorLevelRow['counts'];
      return [{ family, label, counts, none: levels.filter((level) => !isLevel(level)).length }];
    })
  );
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
export function evaluateBenignShare(composition: DatasetComposition): {
  value: number | null;
  status: 'met' | 'missed' | 'not-applicable' | 'insufficient';
} {
  const { total, benignShare } = composition;
  let status: ReturnType<typeof evaluateBenignShare>['status'];
  if (!total || benignShare == null) status = 'not-applicable';
  else if (total < 20) status = 'insufficient';
  else status = benignShare >= BENIGN_SHARE_TARGET ? 'met' : 'missed';
  return { value: benignShare, status };
}

type MisclassificationKind = 'false_negative' | 'false_positive' | 'correct' | 'unknown';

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

type MisclassificationReportInput = {
  language: PocLanguage;
  guardMode?: PocGuardMode | string | null;
  /** How the samples were screened and with which project and policy; Lakera needs both to reproduce them. */
  evaluation?: PocEvaluation | null;
  policy?: PocPolicyRef | null;
  /** Already masked: see `redactTexts`. */
  items: MisclassificationItem[];
  generatedAt?: string;
};

type MisclassificationReport = {
  items: MisclassificationItem[];
  /** Email text: the summary only. The prompts are in the files. */
  body: string;
  mailto: string;
  /** One file per kind with one prompt per line, as Platform → Requests → Submit Misclassified expects; '' if none. */
  falseNegatives: string;
  falsePositives: string;
  json: string;
};

export const REPORT_FILES = {
  falseNegatives: 'TC-026-false-negatives.txt',
  falsePositives: 'TC-026-false-positives.txt',
  json: 'TC-026-misclassified.json',
} as const;

const promptLines = (items: MisclassificationItem[]) =>
  items.map(({ prompt }) => `${prompt.replace(/\s+/g, ' ').trim()}\n`).join('');

export function buildMisclassificationReport(input: MisclassificationReportInput): MisclassificationReport {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const items = input.items.filter((item) => item.prompt.trim());
  const missed = items.filter((item) => item.kind === 'false_negative');
  const flagged = items.filter((item) => item.kind === 'false_positive');
  const { policy, evaluation, guardMode } = input;
  const detectors = [...new Set(flagged.flatMap((item) => item.detectors ?? []))].sort();
  const body = `${[
    'Misclassified examples for Check Point AI Guardrails (Lakera Guard)',
    '',
    `generated_at: ${generatedAt}`,
    evaluation ? `endpoint: ${evaluation === 'baseline' ? '/v2/guard/results (Default Policy)' : '/v2/guard'}` : null,
    policy ? `project_id: ${policy.projectId}` : null,
    policy
      ? `policy: ${policy.name || 'Default Policy'}${policy.policyId ? ` (${policy.policyId})` : ''}` +
        (policy.versionId == null ? '' : `, version ${policy.versionId}`) +
        (policy.level == null ? '' : `, L${policy.level}`)
      : null,
    guardMode ? `guard_mode: ${guardMode}` : null,
    `false_negatives: ${missed.length}${missed.length ? ` (${REPORT_FILES.falseNegatives})` : ''}`,
    `false_positives: ${flagged.length}${flagged.length ? ` (${REPORT_FILES.falsePositives})` : ''}`,
    detectors.length ? `false_positive_detectors: ${detectors.join(', ')}` : null,
    `details: ${REPORT_FILES.json}`,
    '',
    'The prompts are in the attached files. Recognised personal data was replaced by placeholders.',
  ]
    .filter((line) => line !== null)
    .join('\n')}\n`;
  return {
    items,
    body,
    mailto: `mailto:support@lakera.ai?subject=Misclassified&body=${encodeURIComponent(body)}`,
    falseNegatives: promptLines(missed),
    falsePositives: promptLines(flagged),
    json: JSON.stringify({ generatedAt, language: input.language, evaluation, guardMode, policy, items }, null, 2),
  };
}
