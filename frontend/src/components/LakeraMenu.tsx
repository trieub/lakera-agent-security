import { Fragment, useState, type FormEvent } from 'react';
import { useDetailsMenu } from '../hooks/useDetailsMenu';
import type { UiLanguage } from '../lib/language';
import {
  LAKERA_TEXT,
  fetchLakera,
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

/** Lakera project and API key of Chat or POC, behind one icon. The Console has a connection of its own. */
export function LakeraMenu({ surface, language, disabled = false, notify, onChange, ...classes }: Props) {
  const tx = LAKERA_TEXT[language];
  const { open, closeMenu, menuProps } = useDetailsMenu();
  const [data, setData] = useState<LakeraConnections | null>(null);
  const [projectId, setProjectId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const own = data?.[surface];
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

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!changed || locked) return;
    void run(
      () => saveLakera(surface, { projectId, apiKey }, language),
      (next) => {
        notify(tx.saved[surface]);
        onChange(next);
        closeMenu(true);
      }
    );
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
          {own && !own.configured && <span>{tx.missing}</span>}
        </div>
        <label>
          {tx.projectId}
          <input
            {...NO_AUTOFILL}
            type="text"
            value={projectId}
            placeholder="project-…"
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
            placeholder={own?.apiKeyMasked || ''}
            maxLength={500}
            disabled={locked}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </label>
        {surface === 'poc' && data && data.consoleCases.length > 0 && (
          <p className="lakera-cases">
            {tx.consoleCases}{' '}
            {data.consoleCases.map((id, index) => (
              <Fragment key={id}>
                {index > 0 && ', '}
                <span>{id}</span>
              </Fragment>
            ))}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="lakera-actions">
          <button type="submit" className="is-primary" disabled={locked || !changed}>
            {busy && data ? tx.saving : tx.save}
          </button>
        </div>
      </form>
    </details>
  );
}
