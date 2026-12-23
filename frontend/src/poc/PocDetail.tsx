import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import type { PocCase, PocDocUpload, PocGuardMode, PocManualEntry, PocPromptOverride } from '../types/poc';
import { EMPTY_MANUAL } from '../lib/pocFormat';
import { PocPayloadCard } from './PocPayloadCard';
import { PocSegmented } from './PocSegmented';

type Props = {
  testCase: PocCase;
  busy: boolean;
  runDisabled: boolean;
  guardMode: PocGuardMode;
  /** The case differs from the Console default. */
  ownGuardMode: boolean;
  showGuardMode: boolean;
  promptOverride: PocPromptOverride;
  docUpload?: PocDocUpload | null;
  docUploadBusy?: boolean;
  runtimeControls?: ReactNode;
  onUploadDocument: (testCase: PocCase, file: File) => Promise<PocDocUpload>;
  onClearDocument: (testCase: PocCase) => void;
  onGuardModeChange: (mode: PocGuardMode) => void;
  onPromptModeChange: (manual: boolean) => void;
  onManualPromptChange: (text: string) => void;
  onCopyPayload: (testCase: PocCase, text?: string) => void;
};

type VendorEvidenceProps = {
  testCase: PocCase;
  manual?: PocManualEntry;
  onManualChange: (caseId: string, patch: Partial<PocManualEntry>) => void;
};

export function VendorEvidence({ testCase, manual = EMPTY_MANUAL, onManualChange }: VendorEvidenceProps) {
  const t = usePocText();
  return (
    <div className="poc-evidence-panel">
      <div className="poc-evidence-box">
        <span className="poc-label">{t.detail.checklist}</span>
        <ol>
          {testCase.checklist.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <a className="poc-doc-link" href={testCase.docsUrl} target="_blank" rel="noopener noreferrer">
          {t.detail.docs} <Icon name="arrowRight" size={12} />
        </a>
      </div>
      <div className="poc-manual-controls">
        <label>
          {t.detail.manualStatus}
          <select
            value={manual.status}
            onChange={(event) =>
              onManualChange(testCase.id, { status: event.target.value as PocManualEntry['status'] })
            }
          >
            {Object.entries(t.manual).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.detail.manualNote}
          <input
            type="text"
            value={manual.note}
            onChange={(event) => onManualChange(testCase.id, { note: event.target.value })}
            placeholder={t.detail.manualPlaceholder}
          />
        </label>
      </div>
    </div>
  );
}

export const PocDetail = memo(function PocDetail(props: Props) {
  const t = usePocText();
  const { testCase, promptOverride, onPromptModeChange, onManualPromptChange } = props;
  const [enforceFlash, setEnforceFlash] = useState<string | null>(null);
  const flashTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    []
  );
  const switching = enforceFlash === testCase.id && props.guardMode === 'enforce';
  const changeGuardMode = (next: PocGuardMode) => {
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = null;
    if (next === 'enforce' && props.guardMode === 'monitor') {
      setEnforceFlash(testCase.id);
      flashTimer.current = window.setTimeout(() => {
        flashTimer.current = null;
        setEnforceFlash((current) => (current === testCase.id ? null : current));
      }, 2200);
    } else {
      setEnforceFlash(null);
    }
    props.onGuardModeChange(next);
  };
  return (
    <div className="poc-detail-content">
      <div className="poc-detail-grid-cards">
        <PocPayloadCard
          key={`${testCase.id}:${testCase.language}`}
          testCase={testCase}
          promptOverride={promptOverride}
          docUpload={props.docUpload}
          docUploadBusy={props.docUploadBusy}
          onUploadDocument={props.onUploadDocument}
          onClearDocument={props.onClearDocument}
          busy={props.busy}
          runDisabled={props.runDisabled}
          onPromptModeChange={onPromptModeChange}
          onManualPromptChange={onManualPromptChange}
          onCopyPayload={props.onCopyPayload}
          footer={
            <div className="poc-runtime-card">
              {props.runtimeControls}
              {testCase.runnable && props.showGuardMode ? (
                <div
                  className={`poc-guard-mode is-${props.guardMode}${switching ? ' is-switching' : ''}`}
                  data-mode={props.guardMode}
                >
                  <div className="poc-guard-copy">
                    <span className="poc-label">
                      <Icon name="shield" size={13} />
                      {t.guardMode.label}
                    </span>
                    <small>{props.ownGuardMode ? t.guardMode.own : t.guardMode.follows}</small>
                  </div>
                  {switching ? (
                    <span className="poc-mode-confirm" role="status">
                      <Icon name="shield" size={12} />
                      {t.guardMode.enforceSwitched}
                    </span>
                  ) : null}
                  <PocSegmented label={t.guardMode.group} activeKey={props.guardMode}>
                    {(['enforce', 'monitor'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`is-${option} ${props.guardMode === option ? 'is-active' : ''}`}
                        aria-pressed={props.guardMode === option}
                        disabled={props.busy || props.runDisabled}
                        onClick={() => changeGuardMode(option)}
                      >
                        {option === 'enforce' ? <Icon name="shield" size={12} /> : null}
                        {t.guardMode[option]}
                      </button>
                    ))}
                  </PocSegmented>
                </div>
              ) : null}
            </div>
          }
        />
      </div>
    </div>
  );
});
