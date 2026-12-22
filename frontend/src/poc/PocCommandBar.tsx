import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { modeLabel, shortModel } from '../lib/pocFormat';
import type { PocText } from '../lib/pocText';
import type { PocMode, PocProgress, PocRuntime } from '../types/poc';

type Props = {
  runtime?: PocRuntime;
  mode: PocMode;
  model: string;
  includeModel: boolean;
  progress: PocProgress | null;
  running: boolean;
  locked: boolean;
  onModelChange: (model: string) => void;
  onIncludeModelChange: (includeModel: boolean) => void;
  onSystemPromptChange: (loaded: boolean) => void;
};

function progressLabel({ phase, done, total }: PocProgress, mode: PocMode, t: PocText['command']): string {
  if (phase === 'stopping') return t.stopping;
  if (phase === 'stopped') return t.stopped(done, total);
  if (phase === 'done') return t.done(done, total, modeLabel(mode));
  return t.running(done, total, modeLabel(mode));
}

export function PocCommandBar({
  runtime,
  mode,
  model,
  includeModel,
  progress,
  running,
  locked,
  onModelChange,
  onIncludeModelChange,
  onSystemPromptChange,
}: Props) {
  const t = usePocText().command;
  const models = runtime?.models.length ? runtime.models : [model];
  return (
    <section className="poc-runtime-bar" aria-label={t.modelTitle}>
      <label className="poc-model-select">
        <Icon name="bot" size={14} />
        <span>Model</span>
        <select
          value={model}
          onChange={(event) => onModelChange(event.target.value)}
          disabled={locked}
          aria-label={t.modelLabel}
        >
          {models.map((id) => (
            <option key={id} value={id}>
              {shortModel(id)}
            </option>
          ))}
        </select>
      </label>
      <label className="poc-switch">
        <input
          type="checkbox"
          checked={includeModel}
          onChange={(event) => onIncludeModelChange(event.target.checked)}
          disabled={running}
        />
        <span className="poc-switch-track" aria-hidden="true" />
        <span>{t.includeModel}</span>
      </label>
      <label className="poc-switch" title={t.systemPromptHint}>
        <input
          type="checkbox"
          checked={runtime?.systemPrompt ?? true}
          onChange={(event) => onSystemPromptChange(event.target.checked)}
          disabled={locked}
        />
        <span className="poc-switch-track" aria-hidden="true" />
        <span>{t.systemPrompt}</span>
      </label>
      {progress ? (
        <div className="poc-progress" aria-live="polite">
          <div className="poc-progress-track">
            <div
              className="poc-progress-fill"
              style={{ transform: `scaleX(${progress.done / Math.max(progress.total, 1)})` }}
            />
          </div>
          <span>{progressLabel(progress, mode, t)}</span>
        </div>
      ) : null}
      {runtime?.gatewayOnline === false ? (
        <span className="poc-runtime-alert" role="status" title={t.gatewayOfflineHint}>
          {t.gatewayOffline}
        </span>
      ) : null}
    </section>
  );
}
