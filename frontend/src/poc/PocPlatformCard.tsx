import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { errorMessage } from '../lib/pocFormat';
import { createPlatformPolicy, fetchPlatformPolicy } from '../lib/pocApi';
import type { PocLanguage, PocPlatformPolicySnapshot } from '../types/poc';

type Props = {
  language: PocLanguage;
  onPolicyLevel?: (level: number | null) => void;
};

const LEVEL_THRESHOLDS: Record<number, string> = {
  1: 'l1_confident',
  2: 'l2_very_likely',
  3: 'l3_likely',
  4: 'l4_less_likely',
};

export function PocPlatformCard({ language, onPolicyLevel }: Props) {
  const t = usePocText().tuning.platform;
  const brand = usePocBrand();
  const [snapshot, setSnapshot] = useState<PocPlatformPolicySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [level, setLevel] = useState<1 | 2 | 3 | 4>(3);
  const [name, setName] = useState('');
  const [apply, setApply] = useState(true);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [result, setResult] = useState<{ policyId: string; applied: boolean; level: number } | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError('');
      try {
        const next = await fetchPlatformPolicy(language, brand.id, signal);
        if (signal?.aborted) return;
        setSnapshot(next);
        const liveLevel = next.policy?.level;
        if (liveLevel && [1, 2, 3, 4].includes(liveLevel)) {
          setLevel(liveLevel as 1 | 2 | 3 | 4);
          onPolicyLevel?.(liveLevel);
        } else {
          onPolicyLevel?.(null);
        }
      } catch (err) {
        if (!signal?.aborted) setLoadError(errorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [brand.id, language, onPolicyLevel]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  const submit = async () => {
    if (creating) return;
    if (apply) {
      const projectName = snapshot?.project?.name || snapshot?.project?.id || 'project';
      if (!window.confirm(t.confirmApply(level, LEVEL_THRESHOLDS[level], projectName))) {
        return;
      }
    }
    setCreating(true);
    setActionError('');
    setResult(null);
    try {
      const created = await createPlatformPolicy({ level, name: name.trim() || undefined, apply }, language, brand.id);
      setResult({ policyId: created.policyId, applied: created.applied, level: created.policy?.level ?? level });
      setName('');
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const unavailable = !snapshot?.available;
  const policy = snapshot?.policy;
  const currentLevel = policy?.level && [1, 2, 3, 4].includes(policy.level) ? policy.level : null;

  return (
    <section className="poc-platform-card" aria-labelledby="poc-platform-title">
      <div className="poc-platform-head">
        <div>
          <strong id="poc-platform-title">{t.title}</strong>
          <p className="poc-note">{t.subtitle}</p>
        </div>
        <div className="poc-platform-head-actions">
          <span className="poc-chip is-warn">{t.betaChip}</span>
          <button type="button" className="poc-btn ghost sm" onClick={() => void load()} disabled={loading || creating}>
            <Icon name="refresh" size={12} /> {loading ? t.loadingShort : t.refresh}
          </button>
        </div>
      </div>

      {loading && !snapshot ? (
        <p className="poc-note" role="status">
          {t.loading}
        </p>
      ) : null}

      {loadError ? (
        <div className="poc-platform-error" role="alert">
          <Icon name="activity" size={14} /> {t.loadFailed} {loadError}
        </div>
      ) : null}

      {unavailable && snapshot && !loadError ? (
        <div className="poc-platform-unavailable" role="status">
          <Icon name="shield" size={14} />
          <div>
            <strong>{snapshot.configured === false ? t.missingTitle : t.unavailableTitle}</strong>
            <p>{snapshot.message || (snapshot.configured === false ? t.missingConfig : t.unavailable)}</p>
            <a className="poc-doc-link" href={snapshot.docsUrl} target="_blank" rel="noopener noreferrer">
              {t.docsLink} <Icon name="arrowRight" size={11} />
            </a>
          </div>
        </div>
      ) : null}

      {snapshot?.available ? (
        <>
          <div className="poc-platform-live">
            <div className="poc-platform-live-card">
              <span className="poc-label">{t.projectLabel}</span>
              <strong>{snapshot.project?.name || snapshot.project?.id || '—'}</strong>
              <small>
                {t.projectIdLabel}: <code>{snapshot.project?.id || '—'}</code>
                {snapshot.project?.action ? ` · ${t.actionLabel}: ${snapshot.project.action}` : ''}
              </small>
            </div>
            <div className="poc-platform-live-card is-policy">
              <span className="poc-label">{t.policyLabel}</span>
              <strong>{policy?.name || '—'}</strong>
              <small>
                {t.policyIdLabel}: <code>{policy?.id || '—'}</code>
                {policy?.versionId != null ? ` · v${policy.versionId}` : ''}
                {policy?.isDefault ? ` · ${t.defaultPolicy}` : ''}
              </small>
            </div>
            <div className="poc-platform-level">
              <span className="poc-label">{t.liveLevelLabel}</span>
              <strong>
                {currentLevel
                  ? t.levelName(currentLevel, policy?.defaultThreshold || '')
                  : policy?.defaultThreshold || t.unknownLevel}
              </strong>
              <small>
                {policy?.detectorsCount != null ? t.detectorCount(policy.detectorsCount) : t.defaultDetectorCount}
                {policy?.customGuardrailIds?.length ? ` · ${t.customGuardrails(policy.customGuardrailIds.length)}` : ''}
              </small>
            </div>
          </div>
          <p className="poc-platform-compare" role="note">
            {currentLevel ? t.compareLive(currentLevel) : t.compareUnknown}
          </p>
        </>
      ) : null}

      <fieldset className="poc-platform-form" disabled={creating || loading}>
        <legend>{t.createTitle}</legend>
        <div className="poc-platform-form-grid">
          <label>
            {t.levelLabel}
            <select value={level} onChange={(event) => setLevel(Number(event.target.value) as 1 | 2 | 3 | 4)}>
              {([1, 2, 3, 4] as const).map((value) => (
                <option key={value} value={value}>
                  {t.levelOption(value, LEVEL_THRESHOLDS[value])}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.nameLabel}
            <input
              type="text"
              value={name}
              maxLength={120}
              placeholder={t.namePlaceholder}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        </div>
        <label className="poc-platform-apply">
          <input type="checkbox" checked={apply} onChange={(event) => setApply(event.target.checked)} />
          <span>{t.applyLabel}</span>
        </label>
        <p className="poc-note">{t.applyHint}</p>
        <div className="poc-platform-form-actions">
          <button type="button" className="poc-btn primary sm" onClick={() => void submit()} disabled={creating}>
            {creating ? <span className="poc-mini-spinner light" /> : <Icon name="sliders" size={12} />}
            {creating ? t.creating : apply ? t.createApply : t.createOnly}
          </button>
        </div>
        {actionError ? (
          <p className="poc-result-error" role="alert">
            {actionError}
          </p>
        ) : null}
        {result ? (
          <p className="poc-platform-success" role="status">
            {result.applied
              ? t.successApplied(result.policyId, result.level)
              : t.successCreated(result.policyId, result.level)}
          </p>
        ) : null}
      </fieldset>
    </section>
  );
}
