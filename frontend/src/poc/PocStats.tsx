import { memo, type ReactNode } from 'react';
import { useCountUp } from '../hooks/useCountUp';
import { usePocText } from '../hooks/usePocText';
import type { pocInsights, pocStats } from '../lib/pocFormat';
import type { PocMeta } from '../types/poc';

function Count({ value }: { value: number }) {
  return <>{Math.round(useCountUp(value))}</>;
}

function Stat({ label, note, ratio, children }: { label: string; note?: string; ratio?: number; children: ReactNode }) {
  return (
    <div className="poc-stat">
      <dt>{label}</dt>
      <dd>
        <strong>{children}</strong>
        {ratio != null ? (
          <span className="poc-stat-meter" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, ratio))})` }} />
          </span>
        ) : null}
        {note ? <small>{note}</small> : null}
      </dd>
    </div>
  );
}

type Props = {
  meta?: PocMeta;
  runnable: number;
  stats: ReturnType<typeof pocStats>;
  insights: ReturnType<typeof pocInsights>;
};

export const PocStats = memo(function PocStats({ meta, runnable, stats, insights }: Props) {
  const t = usePocText().stats;
  const evidence = meta?.evidence ?? 0;
  const hasLakera = insights.lakeraCalls > 0;
  const latencyCalls = hasLakera ? insights.lakeraCalls : insights.measuredCalls;
  const latencyP50 = hasLakera ? insights.lakeraP50 : insights.measuredP50;
  const latencyP95 = hasLakera ? insights.lakeraP95 : insights.measuredP95;
  return (
    <section aria-label={t.title}>
      <dl className="poc-stats">
        <Stat label={t.run} ratio={stats.run / (runnable || 1)}>
          <Count value={stats.run} />
          <em>/{runnable}</em>
        </Stat>
        <Stat label={t.detected} note={t.detectedNote(insights.blocked, insights.flagged)}>
          <Count value={insights.blocked + insights.flagged} />
        </Stat>
        <Stat
          label={latencyCalls === 0 ? t.latency : hasLakera ? t.latency : t.latencyRoundTrip}
          note={
            latencyCalls === 0
              ? t.latencyEmpty
              : hasLakera
                ? t.latencyNote(latencyP95 ?? 0, latencyCalls)
                : t.latencyRoundTripNote(latencyP95 ?? 0, latencyCalls)
          }
        >
          {latencyP50 == null ? (
            '—'
          ) : (
            <>
              <Count value={latencyP50} />
              <em> ms</em>
            </>
          )}
        </Stat>
        <Stat label={t.evidence} ratio={stats.evidenceDone / (evidence || 1)}>
          <Count value={stats.evidenceDone} />
          <em>/{evidence}</em>
        </Stat>
      </dl>
    </section>
  );
});
