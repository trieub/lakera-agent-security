import { useState } from 'react';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { RESET_TEXT, restoreDefaults } from '../lib/restoreDefaults';
import { Icon } from './Icon';

/** Deletes all demo data and restores the default settings, after a confirmation. The Console has the same button. */
export function RestoreDefaultsButton() {
  const { language } = useUiLanguage();
  const tx = RESET_TEXT[language];
  const [busy, setBusy] = useState(false);

  const restore = async () => {
    if (!window.confirm(tx.confirm)) return;
    setBusy(true);
    try {
      await restoreDefaults(language);
    } catch (err) {
      setBusy(false);
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <button
      type="button"
      className="icon-btn tool-link is-danger"
      aria-label={tx.action}
      title={tx.action}
      aria-busy={busy}
      disabled={busy}
      onClick={() => void restore()}
    >
      <Icon name="trash" size={18} />
    </button>
  );
}
