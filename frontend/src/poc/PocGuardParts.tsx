import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import type { PocGuardStage } from '../types/poc';
import { LAKERA_REQUESTS_URL } from '../lib/lakera';

const lakeraLogUrl = (requestId: string) => `${LAKERA_REQUESTS_URL}${encodeURIComponent(requestId)}`;

function Detections({ stage }: { stage: PocGuardStage }) {
  if (!stage.detections.length) return null;
  return (
    <div className="poc-detections">
      {stage.detections.map(({ type, result }, index) => (
        <span className="poc-detection" key={`${type}-${index}`}>
          <code>{type}</code>
          {result ? <span className={`poc-confidence is-${result}`}>{result}</span> : null}
        </span>
      ))}
    </div>
  );
}

function GuardStatusBadge({ stage }: { stage: PocGuardStage }) {
  const t = usePocText();
  if (stage.error) return <span className="poc-verdict is-error">{t.guard.error}</span>;
  if (stage.blocked) return <span className="poc-verdict is-blocked">{t.guard.blocked}</span>;
  if (stage.detected) return <span className="poc-verdict is-flagged">{t.guard.flagged}</span>;
  return <span className="poc-verdict is-allowed">{t.guard.allowed}</span>;
}

export function GuardCard({ title, stage }: { title: string; stage: PocGuardStage }) {
  const t = usePocText();
  const tone = stage.error || stage.blocked ? 'is-blocked' : stage.detected ? 'is-flagged' : 'is-allowed';
  return (
    <div className={`poc-guard-bubble ${tone}`}>
      <div className="poc-guard-head">
        <span className="poc-guard-title">{title}</span>
        <span
          className="poc-guard-meta"
          title={stage.latencySource === 'lakera' ? t.guard.latencyLakera : t.guard.latencyMeasured}
        >
          {stage.latencyMs} ms ·{' '}
          {stage.latencySource === 'lakera' ? t.guard.latencyLakeraTag : t.guard.latencyRoundTripTag},{' '}
          {stage.breakdownCount} detector
        </span>
        {stage.requestId ? (
          <a
            className="poc-request-link"
            href={lakeraLogUrl(stage.requestId)}
            target="_blank"
            rel="noopener noreferrer"
            title={stage.requestId}
          >
            {stage.requestId.slice(0, 8)} <Icon name="arrowRight" size={12} />
          </a>
        ) : null}
        <GuardStatusBadge stage={stage} />
      </div>
      <Detections stage={stage} />
      {stage.multiTurn ? <p className="poc-note">{t.output.multiTurn}</p> : null}
      {stage.ignoredDetectors.length ? (
        <p className="poc-note">
          {t.output.ignoredDetectors} {stage.ignoredDetectors.join(', ')}
        </p>
      ) : null}
      {stage.payloadMatches.length ? (
        <div className="poc-payload-matches">
          <span className="poc-label">Payload masking</span>
          {stage.payloadMatches.slice(0, 8).map(({ type, start, end }, index) => (
            <span className="poc-match" key={`${type}-${index}`}>
              {type}
              {start != null || end != null ? ` · ${start ?? '?'}–${end ?? '?'}` : ''}
            </span>
          ))}
        </div>
      ) : null}
      {stage.error ? <p className="poc-result-error">{stage.error}</p> : null}
    </div>
  );
}

// Bubble for a step that did not run: guardrails off, stage disabled, or model not called.
export function SkippedStep({
  icon,
  title,
  badge,
  tone,
  children,
}: {
  icon: 'lock' | 'shield';
  title: string;
  badge: string;
  tone: 'off' | 'allowed';
  children?: ReactNode;
}) {
  return (
    <div className={`poc-guard-bubble is-${tone}`}>
      <div className="poc-guard-head">
        <span className="poc-guard-title">
          <Icon name={icon} size={14} /> {title}
        </span>
        <span className={`poc-verdict is-${tone === 'off' ? 'bypassed' : 'allowed'}`}>{badge}</span>
      </div>
      {children}
    </div>
  );
}
