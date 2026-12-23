import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { errorMessage } from '../lib/pocFormat';
import { applyPlatformPolicy, createPlatformPolicy, fetchPlatformPolicy } from '../lib/pocApi';
import { POLICY_LEVELS, type PolicyLevel } from '../lib/pocTuning';
import type { PocLanguage, PocPlatformPolicySnapshot } from '../types/poc';
import { NO_AUTOFILL } from '../lib/noAutofill';
import { LAKERA_POLICIES_URL, LAKERA_PROJECTS_URL } from '../lib/lakera';

type Props = {
  language: PocLanguage;
  /** Level chosen in the simulation; a new policy gets this one. */
  level: PolicyLevel;
  /** This is the next step: the chosen level is not in use yet. */
  next?: boolean;
  onPolicy?: (policy: PocPlatformPolicySnapshot['policy']) => void;
  /** Without the Platform API the reader changes the policy in the dashboard and says so here. */
  changedByHand: boolean;
  onChangedByHand: (changed: boolean) => void;
};

/** Lakera refuses the key itself, so asking again cannot help. */
const NO_ACCESS = ['unauthorized', 'forbidden'];

/** TC-026: the policy that the project uses now, a new one with the chosen level, and the way back. */
export function PocPlatformCard({ language, level, next = false, onPolicy, changedByHand, onChangedByHand }: Props) {
  const t = usePocText().tuning.platform;
  const [snapshot, setSnapshot] = useState<PocPlatformPolicySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [name, setName] = useState('');
  const [apply, setApply] = useState(true);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState('');
  const [result, setResult] = useState<{ policyId: string; applied: boolean; level: number } | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError('');
      try {
        const next = await fetchPlatformPolicy(language, signal);
        if (signal?.aborted) return;
        setSnapshot(next);
        onPolicy?.(next.policy);
      } catch (err) {
        if (!signal?.aborted) setLoadError(errorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [language, onPolicy]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  const threshold = POLICY_LEVELS[level - 1].confidence;
  const submit = async () => {
    if (creating) return;
    if (apply) {
      const projectName = snapshot?.project?.name || snapshot?.project?.id || 'project';
      if (!window.confirm(t.confirmApply(level, threshold, projectName))) {
        return;
      }
    }
    setCreating(true);
    setActionError('');
    setRestored('');
    setResult(null);
    try {
      const created = await createPlatformPolicy({ level, name: name.trim() || undefined, apply }, language);
      setResult({ policyId: created.policyId, applied: created.applied, level: created.policy?.level ?? level });
      setName('');
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const restore = async (policyId: string) => {
    const projectName = snapshot?.project?.name || snapshot?.project?.id || 'project';
    if (!window.confirm(t.restoreConfirm(policyId, projectName))) return;
    setRestoring(true);
    setActionError('');
    setResult(null);
    try {
      await applyPlatformPolicy(policyId, language);
      setRestored(policyId);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  const previous = snapshot?.previous;
  const policy = snapshot?.policy;
  const project = snapshot?.project;
  const busy = creating || restoring || loading;
  const noAccess = NO_ACCESS.includes(snapshot?.reason ?? '');
  const problem = loadError ? `${t.loadFailed} ${loadError}` : noAccess ? '' : (snapshot?.message ?? '');

  return (
    <>
      {loading && !snapshot ? (
        <p className="poc-note" role="status">
          {t.loading}
        </p>
      ) : null}
      {problem ? (
        <div className="pm-actions">
          <p className="poc-result-error" role="alert">
            {problem}
          </p>
          <button type="button" className="poc-btn sm" onClick={() => void load()} disabled={busy}>
            {t.refresh}
          </button>
        </div>
      ) : null}
      {snapshot && !snapshot.available ? (
        <>
          {noAccess ? <p className="poc-note">{t.noAccess}</p> : null}
          <ol className="pm-checklist">
            <li>{t.setByHand(level)}</li>
            <li>{t.assignByHand}</li>
          </ol>
          <div className="pm-actions">
            <a
              className={`poc-btn sm ${next ? 'primary' : ''}`}
              href={LAKERA_POLICIES_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.openPolicies}
            </a>
            <a className="poc-btn sm" href={LAKERA_PROJECTS_URL} target="_blank" rel="noopener noreferrer">
              {t.openProjects}
            </a>
          </div>
          <label className="pm-check">
            <input
              type="checkbox"
              checked={changedByHand}
              onChange={(event) => onChangedByHand(event.target.checked)}
            />
            {t.changedByHand}
          </label>
        </>
      ) : null}

      {snapshot?.available ? (
        <>
          <div className="pm-current">
            <dl className="pm-facts">
              <div>
                <dt>{t.policyLabel}</dt>
                <dd title={policy?.id ?? undefined}>
                  {policy?.isDefault ? t.defaultPolicy : policy?.name || policy?.id || '—'}
                  {policy?.versionId != null ? ` v${policy.versionId}` : ''}
                </dd>
              </div>
              <div>
                <dt>{t.liveLevelLabel}</dt>
                <dd title={policy?.defaultThreshold ?? undefined}>
                  {policy?.level ? `L${policy.level}` : policy?.defaultThreshold || t.unknownLevel}
                </dd>
              </div>
              <div>
                <dt>{t.projectLabel}</dt>
                <dd title={project?.id ?? undefined}>{project?.name || project?.id || '—'}</dd>
              </div>
            </dl>
            <button
              type="button"
              className="pm-icon-btn"
              onClick={() => void load()}
              disabled={busy}
              title={t.refresh}
              aria-label={t.refresh}
            >
              <Icon name="refresh" size={14} />
            </button>
          </div>

          <div className="pm-actions">
            <button
              type="button"
              className={`poc-btn sm ${next ? 'primary' : ''}`}
              onClick={() => void submit()}
              disabled={busy}
            >
              {creating ? <span className="poc-mini-spinner light" /> : null}
              {creating ? t.creating : apply ? t.createApply(level) : t.createOnly(level)}
            </button>
            {previous?.policyId ? (
              <button
                type="button"
                className="poc-btn sm"
                title={previous.policyId}
                disabled={busy}
                onClick={() => previous.policyId && void restore(previous.policyId)}
              >
                {restoring ? t.restoring : t.restore}
              </button>
            ) : null}
            <button
              type="button"
              className="pm-text-btn"
              aria-expanded={optionsOpen}
              aria-controls="pm-policy-options"
              onClick={() => setOptionsOpen((open) => !open)}
            >
              {t.options}
            </button>
          </div>
          <div className="pm-reveal" id="pm-policy-options" hidden={!optionsOpen}>
            <div className="pm-fields">
              <label>
                {t.nameLabel}
                <input
                  {...NO_AUTOFILL}
                  type="text"
                  value={name}
                  maxLength={120}
                  placeholder={t.namePlaceholder}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="pm-check">
                <input type="checkbox" checked={apply} onChange={(event) => setApply(event.target.checked)} />
                {t.applyLabel}
              </label>
            </div>
          </div>
          {previous && !previous.policyId ? <p className="poc-note">{t.restoreDefault}</p> : null}
        </>
      ) : null}
      {actionError ? (
        <p className="poc-result-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {restored || result ? (
        <p className="pm-success" role="status">
          <Icon name="check" size={13} />{' '}
          {result
            ? result.applied
              ? t.successApplied(result.policyId, result.level)
              : t.successCreated(result.policyId, result.level)
            : t.restored(restored)}
        </p>
      ) : null}
    </>
  );
}
