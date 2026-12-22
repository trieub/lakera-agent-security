import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';
import { modeLabel, shortModel } from '../lib/pocFormat';
import type { PocText } from '../lib/pocText';
import type { PocMode, PocProgress, PocRuntime, PocThinkLevel } from '../types/poc';

const THINK_LEVELS: PocThinkLevel[] = ['low', 'medium', 'high'];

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
  onThinkLevelChange: (level: PocThinkLevel) => void;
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
  onThinkLevelChange,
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
      {/* Only gpt-oss has levels; the backend sends none to other models. */}
      {/gpt-oss/i.test(model) ? (
        <label className="poc-model-select" title={t.thinkHint}>
          <span>{t.think}</span>
          <select
            value={runtime?.thinkLevel ?? 'medium'}
            onChange={(event) => onThinkLevelChange(event.target.value as PocThinkLevel)}
            disabled={locked}
          >
            {THINK_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t.thinkLevels[level]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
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
