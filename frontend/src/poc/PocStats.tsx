import { memo, type ReactNode } from 'react';
import { usePocText } from '../hooks/usePocText';
import { modeLabel, type pocStats } from '../lib/pocFormat';
import type { PocMeta, PocMode } from '../types/poc';

function Stat({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="poc-stat-label">{label}</span>
      <strong>{value}</strong>
      <small>{children}</small>
    </>
  );
}

type Props = { meta?: PocMeta; mode: PocMode; stats: ReturnType<typeof pocStats> };

export const PocStats = memo(function PocStats({ meta, mode, stats }: Props) {
  const t = usePocText().stats;
  return (
    <section className="poc-stats" aria-label={t.title}>
      <article className="poc-stat">
        <Stat label={t.total} value={meta?.total ?? '—'}>
          {t.totalNote(meta?.catalogPayload ?? 0, meta?.derivedPayload ?? 0)}
        </Stat>
      </article>
      <article className="poc-stat">
        <Stat label={t.executable} value={meta?.executable ?? '—'}>
          {t.executableNote(meta?.detectionExpected ?? 0, meta?.reviewExpected ?? 0)}
        </Stat>
      </article>
      <article className="poc-stat with-ring">
        <div>
          <Stat label={t.passed(modeLabel(mode))} value={stats.scored ? `${stats.pass}/${stats.scored}` : '—'}>
            {stats.scored
              ? t.passedNote(stats.fail, stats.review, stats.error)
              : stats.run
                ? t.notScored(stats.review, stats.bypassed, stats.error)
                : t.notRun(modeLabel(mode))}
          </Stat>
        </div>
        <div
          className="poc-stat-ring"
          style={{
            background: `conic-gradient(var(--brand-primary) ${stats.passRate}%, var(--poc-ring-track, rgba(148, 163, 184, 0.18)) 0)`,
          }}
          aria-label={t.passRate(stats.passRate)}
        >
          <span>{stats.passRate}%</span>
        </div>
      </article>
      <article className="poc-stat">
        <Stat label={t.run} value={`${stats.run}/${meta?.executable ?? 0}`}>
          {t.runNote(stats.modelOk)}
        </Stat>
      </article>
      <article className="poc-stat">
        <Stat label={t.evidence} value={`${stats.evidenceDone}/${meta?.evidence ?? 0}`}>
          {t.evidenceNote(stats.evidenceDone)}
        </Stat>
      </article>
    </section>
  );
});
