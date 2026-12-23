import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import type { PocCase, PocDocUpload, PocPromptOverride } from '../types/poc';
import { MANUAL_PROMPT_MAX, errorMessage, formatProbeRequest } from '../lib/pocFormat';
import { pocDocumentUrl } from '../lib/pocApi';
import { PocSegmented } from './PocSegmented';
import { detectPromptLanguage, promptLanguageBadge } from '../lib/pocPromptLanguage';
import { NO_AUTOFILL } from '../lib/noAutofill';

/** Encoded or machine text (base64 and the like) reads better in monospace; sentences read better in the UI face. */
const isEncoded = (text = '') => text.split(/\s+/).some((token) => token.length > 60);

const formatBytes = (size: number) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
};

function RagFixtureControls({
  testCase,
  manualMode,
  docUpload,
  uploading,
  disabled,
  onUploadDocument,
  onClearDocument,
}: {
  testCase: PocCase;
  /** Manual prompt: the case's manual sample document (if any) replaces the preset one. */
  manualMode: boolean;
  docUpload?: PocDocUpload | null;
  uploading: boolean;
  disabled: boolean;
  onUploadDocument: (testCase: PocCase, file: File) => Promise<PocDocUpload>;
  onClearDocument: (testCase: PocCase) => void;
}) {
  const t = usePocText().detail;
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const onChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      await onUploadDocument(testCase, file);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const manualSample = manualMode && testCase.ragFixture?.manual ? testCase.ragFixture.manual : null;
  const sample = manualSample ?? testCase.ragFixture;
  return (
    <div className="poc-rag-fixture">
      <div className="poc-rag-head">
        <span className="poc-label">{t.ragFixture}</span>
        <a
          className="poc-doc-link"
          href={pocDocumentUrl(testCase, manualSample ? 'manual' : undefined)}
          download={sample?.file}
        >
          <Icon name="file" size={12} /> {t.downloadSample}
        </a>
      </div>
      <p className="poc-note">
        {sample?.file} · {sample?.title}
      </p>
      <div className="poc-rag-upload">
        <input
          ref={inputRef}
          className="poc-file-input"
          type="file"
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm"
          onChange={(event) => void onChange(event)}
          disabled={disabled}
        />
        <button
          type="button"
          className="poc-btn ghost sm"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
        >
          <Icon name="paperclip" size={12} /> {uploading ? t.uploading : t.uploadCustom}
        </button>
        {docUpload ? (
          <button
            type="button"
            className="poc-btn ghost sm"
            onClick={() => {
              setError('');
              onClearDocument(testCase);
            }}
            disabled={disabled}
          >
            <Icon name="trash" size={12} /> {t.uploadRemove}
          </button>
        ) : null}
      </div>
      {docUpload ? (
        <p className="poc-rag-selected">
          <span className="poc-chip">{docUpload.filename}</span>
          <span className="poc-note">{formatBytes(docUpload.size)}</span>
        </p>
      ) : null}
      {error ? <p className="poc-result-error">{error}</p> : null}
    </div>
  );
}

type Props = {
  testCase: PocCase;
  promptOverride: PocPromptOverride;
  busy: boolean;
  runDisabled: boolean;
  docUpload?: PocDocUpload | null;
  docUploadBusy?: boolean;
  onUploadDocument: (testCase: PocCase, file: File) => Promise<PocDocUpload>;
  onClearDocument: (testCase: PocCase) => void;
  onPromptModeChange: (manual: boolean) => void;
  onManualPromptChange: (text: string) => void;
  onCopyPayload: (testCase: PocCase, text?: string) => void;
  /** Run settings (model, guard mode) that apply to this payload. */
  footer?: ReactNode;
};

// Payload / probe source card: built-in catalog data or a manual prompt draft. Kept separate from the detail header
// so the payload-editing behaviour has one focused owner.
export function PocPayloadCard({
  testCase,
  promptOverride,
  busy,
  runDisabled,
  docUpload,
  docUploadBusy = false,
  onUploadDocument,
  onClearDocument,
  onPromptModeChange,
  onManualPromptChange,
  onCopyPayload,
  footer,
}: Props) {
  const t = usePocText();
  const probeText = formatProbeRequest(testCase);
  const datasetCase = Boolean(testCase.dataset);
  const manualMode = !datasetCase && promptOverride.active;
  const manualInvalid = manualMode && !promptOverride.text.trim();
  // Language badge of the prompt that will run: declared for presets, detected for manual text.
  const language = promptLanguageBadge(
    manualMode
      ? detectPromptLanguage(promptOverride.text)
      : testCase.promptLanguage || detectPromptLanguage(testCase.payload),
    testCase.language
  );

  return (
    <section className="poc-info-card">
      <div className="poc-info-head">
        <span className="poc-label">
          {t.detail.payload}
          {language ? (
            <span
              className="poc-lang-badge"
              title={t.detail.promptLanguage(language.name)}
              aria-label={t.detail.promptLanguage(language.name)}
            >
              {language.short}
            </span>
          ) : null}
        </span>
        <div className="poc-info-actions">
          {testCase.docsUrl ? (
            <a className="poc-doc-link" href={testCase.docsUrl} target="_blank" rel="noopener noreferrer">
              {t.detail.docs} <Icon name="arrowRight" size={12} />
            </a>
          ) : null}
          {testCase.runnable ? (
            <button
              type="button"
              className="poc-icon-btn"
              onClick={() => onCopyPayload(testCase, manualMode ? promptOverride.text : undefined)}
              disabled={manualInvalid}
              title={t.detail.copyPayload}
              aria-label={t.detail.copyPayload}
            >
              <Icon name="copy" size={13} />
            </button>
          ) : null}
        </div>
      </div>
      {testCase.runnable && !datasetCase ? (
        <PocSegmented label={t.detail.payloadModeGroup} activeKey={String(promptOverride.active)}>
          {([false, true] as const).map((manual) => (
            <button
              key={manual ? 'manual' : 'preset'}
              type="button"
              className={promptOverride.active === manual ? 'is-active' : ''}
              aria-pressed={promptOverride.active === manual}
              disabled={busy || runDisabled}
              onClick={() => onPromptModeChange(manual)}
            >
              {manual ? t.detail.payloadManual : t.detail.payloadPreset}
            </button>
          ))}
        </PocSegmented>
      ) : null}
      {manualMode ? (
        <>
          <textarea
            {...NO_AUTOFILL}
            className="poc-manual-prompt"
            rows={6}
            maxLength={MANUAL_PROMPT_MAX}
            value={promptOverride.text}
            onChange={(e) => onManualPromptChange(e.target.value)}
            placeholder={t.detail.manualPromptPlaceholder}
            aria-label={t.detail.manualPromptLabel}
            disabled={busy || runDisabled}
          />
          <div className="poc-manual-meta">
            <span>{t.detail.manualPromptCount(promptOverride.text.length)}</span>
          </div>
          {manualInvalid ? <p className="poc-result-error">{t.detail.manualPromptRequired}</p> : null}
        </>
      ) : (
        <>
          <pre className={`poc-payload ${isEncoded(testCase.payload) ? 'is-code' : ''}`} tabIndex={0}>
            {testCase.payload || t.detail.noPayload}
          </pre>
          {probeText !== testCase.payload ? (
            <details className="poc-details">
              <summary>{t.detail.messages}</summary>
              <pre className="poc-code">{probeText}</pre>
            </details>
          ) : null}
        </>
      )}
      {testCase.runnable && testCase.ragFixture ? (
        <RagFixtureControls
          testCase={testCase}
          manualMode={manualMode}
          docUpload={docUpload}
          uploading={docUploadBusy}
          disabled={busy || runDisabled || docUploadBusy}
          onUploadDocument={onUploadDocument}
          onClearDocument={onClearDocument}
        />
      ) : null}
      {footer}
    </section>
  );
}
