import { memo, type ReactNode } from 'react';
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
        />
        <section className="poc-info-card poc-expected-card">
          <span className="poc-label">{t.detail.expected}</span>
          <p className="poc-expected">{testCase.expected}</p>
          <div className="poc-doc-links">
            <a className="poc-doc-link" href={testCase.docsUrl} target="_blank" rel="noopener noreferrer">
              {t.detail.docs} <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>
      </div>
      <section className="poc-info-card poc-runtime-card">
        {props.runtimeControls}
        {testCase.runnable && props.showGuardMode ? (
          <div className="poc-guard-mode">
            <span className="poc-label">{t.guardMode.label}</span>
            <PocSegmented label={t.guardMode.group} activeKey={props.guardMode}>
              {(['enforce', 'monitor'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`is-${option} ${props.guardMode === option ? 'is-active' : ''}`}
                  aria-pressed={props.guardMode === option}
                  disabled={props.busy || props.runDisabled}
                  onClick={() => props.onGuardModeChange(option)}
                >
                  {t.guardMode[option]}
                </button>
              ))}
            </PocSegmented>
          </div>
        ) : null}
      </section>
    </div>
  );
});
