import { useState, type FormEvent } from 'react';
import { useDetailsMenu } from '../hooks/useDetailsMenu';
import type { UiLanguage } from '../lib/language';
import {
  LAKERA_TEXT,
  fetchLakera,
  resetLakera,
  saveLakera,
  type LakeraConnections,
  type LakeraSurface,
} from '../lib/lakeraConnection';
import { Icon } from './Icon';
import { NO_AUTOFILL } from '../lib/noAutofill';

type Props = {
  surface: LakeraSurface;
  language: UiLanguage;
  disabled?: boolean;
  buttonClass: string;
  menuClass: string;
  panelClass: string;
  notify: (message: string) => void;
  onChange: (connections: LakeraConnections) => void;
};

/** Lakera project and API key of Chat or POC, behind one icon. What stays empty comes from the Console. */
export function LakeraMenu({ surface, language, disabled = false, notify, onChange, ...classes }: Props) {
  const tx = LAKERA_TEXT[language];
  const { open, closeMenu, menuProps } = useDetailsMenu();
  const [data, setData] = useState<LakeraConnections | null>(null);
  const [projectId, setProjectId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const own = data?.[surface];
  const isOwn = Boolean(own && (own.projectId || own.apiKeyMasked));
  const changed = Boolean(own) && (projectId.trim() !== own?.projectId || Boolean(apiKey.trim()));
  const locked = disabled || busy || !data;

  const run = async (work: () => Promise<LakeraConnections>, done?: (next: LakeraConnections) => void) => {
    setBusy(true);
    setError('');
    try {
      const next = await work();
      setData(next);
      setProjectId(next[surface].projectId);
      setApiKey('');
      done?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const apply = (work: () => Promise<LakeraConnections>) =>
    run(work, (next) => {
      const now = next[surface];
      notify(now.projectId || now.apiKeyMasked ? tx.saved[surface] : tx.followed[surface]);
      onChange(next);
      closeMenu(true);
    });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (changed && !locked) void apply(() => saveLakera(surface, { projectId, apiKey }, language));
  };

  return (
    <details
      className={`${classes.menuClass} lakera-menu`}
      {...menuProps}
      onToggle={(event) => {
        menuProps.onToggle(event);
        if (event.currentTarget.open) void run(() => fetchLakera(language));
      }}
    >
      <summary
        className={classes.buttonClass}
        aria-label={tx.title[surface]}
        title={open ? undefined : tx.title[surface]}
      >
        <Icon name="key" size={16} />
      </summary>
      <form className={classes.panelClass} aria-label={tx.title[surface]} aria-busy={busy} onSubmit={onSubmit}>
        <div className="lakera-head">
          <strong>{tx.title[surface]}</strong>
          {data && <span className={isOwn ? 'is-own' : ''}>{isOwn ? tx.own : tx.shared}</span>}
        </div>
        <label>
          {tx.projectId}
          <input
            {...NO_AUTOFILL}
            type="text"
            value={projectId}
            placeholder={data?.default.projectId || 'project-…'}
            spellCheck={false}
            maxLength={200}
            disabled={locked}
            onChange={(event) => setProjectId(event.target.value)}
          />
        </label>
        <label>
          {tx.apiKey}
          <input
            {...NO_AUTOFILL}
            type="text"
            className="secret-input"
            spellCheck={false}
            value={apiKey}
            placeholder={own?.apiKeyMasked || data?.default.apiKeyMasked || ''}
            maxLength={500}
            disabled={locked}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="lakera-actions">
          {isOwn && (
            <button type="button" disabled={locked} onClick={() => void apply(() => resetLakera(surface, language))}>
              {tx.reset}
            </button>
          )}
          <button type="submit" className="is-primary" disabled={locked || !changed}>
            {busy && data ? tx.saving : tx.save}
          </button>
        </div>
      </form>
    </details>
  );
}
