import { memo, type ReactNode } from 'react';
import { useCountUp } from '../hooks/useCountUp';
import { usePocText } from '../hooks/usePocText';
import type { pocInsights, pocStats } from '../lib/pocFormat';
import type { PocMeta } from '../types/poc';

function Count({ value }: { value: number }) {
  return <>{Math.round(useCountUp(value))}</>;
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="poc-stat">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

type Props = {
  meta?: PocMeta;
  stats: ReturnType<typeof pocStats>;
  insights: ReturnType<typeof pocInsights>;
};

/** One figure under each column of the stage. */
export const PocStats = memo(function PocStats({ meta, stats, insights }: Props) {
  const t = usePocText().stats;
  const hasLakera = insights.lakeraCalls > 0;
  const latencyCalls = hasLakera ? insights.lakeraCalls : insights.measuredCalls;
  const latencyP50 = hasLakera ? insights.lakeraP50 : insights.measuredP50;
  return (
    <dl className="poc-stats" aria-label={t.title}>
      <Stat label={t.detected}>
        <Count value={insights.blocked + insights.flagged} />
      </Stat>
      <Stat label={hasLakera || latencyCalls === 0 ? t.latency : t.latencyRoundTrip}>
        {latencyP50 == null ? (
          '—'
        ) : (
          <>
            <Count value={latencyP50} />
            <em> ms</em>
          </>
        )}
      </Stat>
      <Stat label={t.evidence}>
        <Count value={stats.evidenceDone} />
        <em>/{meta?.evidence ?? 0}</em>
      </Stat>
    </dl>
  );
});
