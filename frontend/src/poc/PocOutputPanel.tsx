import { memo, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import type { PocCase, PocMode, PocResult } from '../types/poc';
import { modeLabel } from '../lib/pocFormat';
import { PocTranscript, Turn } from './PocTranscript';

type Props = {
  testCase: PocCase;
  result?: PocResult;
  mode: PocMode;
  busy: boolean;
  onCopyOutput: (result: PocResult) => void;
};

function EmptyOutput({ icon, title, children }: { icon: 'checks' | 'activity'; title: string; children?: ReactNode }) {
  return (
    <div className="poc-output-empty">
      <span className="poc-empty-icon">
        <Icon name={icon} size={20} />
      </span>
      <strong>{title}</strong>
      {children}
    </div>
  );
}

function OutputBody({ testCase, result, busy, onCopyOutput }: Props) {
  const t = usePocText();
  if (testCase.evidence) {
    return (
      <EmptyOutput icon="checks" title={t.output.evidenceTitle}>
        <p>{t.output.evidenceNote}</p>
      </EmptyOutput>
    );
  }
  if (busy) {
    return (
      <div className="poc-transcript is-running" aria-label={t.output.runningLabel}>
        <Turn avatar="bot">
          <div className="poc-bubble assistant typing">
            <span />
            <span />
            <span />
          </div>
        </Turn>
        <p className="poc-running-label">{t.output.running}</p>
      </div>
    );
  }
  if (!result) {
    return <EmptyOutput icon="activity" title={t.output.emptyTitle} />;
  }
  return (
    <PocTranscript
      key={`${result.caseId}-${result.mode}-${result.startedAt}`}
      result={result}
      onCopyOutput={onCopyOutput}
    />
  );
}

export const PocOutputPanel = memo(function PocOutputPanel(props: Props) {
  const { testCase, mode, result } = props;
  const t = usePocText();
  const executedMode = result?.mode ?? mode;
  return (
    <aside className="poc-output-panel" aria-label={t.output.transcriptTitle}>
      <div className="poc-output-head">
        <div>
          <span className="poc-eyebrow">{t.output.transcriptTitle}</span>
          <strong>{testCase.name}</strong>
        </div>
        <span className="poc-output-mode">{modeLabel(executedMode)}</span>
      </div>
      <div className="poc-output-body" aria-live="polite">
        <OutputBody {...props} />
      </div>
    </aside>
  );
});
