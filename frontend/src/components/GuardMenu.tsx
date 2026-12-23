import { useCallback } from 'react';
import { useGuard } from '../hooks/useGuard';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { GUARD_TEXT } from '../lib/chatText';
import { guardModeLabel } from '../lib/chatContent';
import type { AppliedGuardMode } from '../types/chat';
import { GuardSwitch } from './GuardSwitch';
import { Segmented } from './Segmented';
import { useNotify } from './Toast';

const guardLabel = (choice: AppliedGuardMode) =>
  choice === 'off' ? 'Guard OFF' : `Guard ON · ${guardModeLabel(choice)}`;

/** Guard ON/OFF and Enforce/Monitor of the chat in this tab. The Console holds the default. */
export function GuardMenu() {
  const { language } = useUiLanguage();
  const tx = GUARD_TEXT[language];
  const { status, choice, missing, choose, toggle, reload } = useGuard();
  const notify = useNotify();
  const onOpen = useCallback(() => void reload(), [reload]);

  const onToggle = () => {
    if (choice !== 'off' && status?.required) {
      notify(tx.required);
      return true;
    }
    const next = toggle();
    notify(tx.changed(guardLabel(next.choice), next.follows));
    return next.choice !== 'off';
  };

  return (
    <GuardSwitch
      on={choice !== 'off'}
      mode={choice === 'off' ? 'monitor' : choice}
      warn={missing}
      known={Boolean(status)}
      title={tx.title}
      label={missing ? tx.missingFoot : guardLabel(choice)}
      warning={tx.missingHint}
      buttonClass="icon-btn"
      panelClass="site-settings-panel"
      iconSize={20}
      onToggle={onToggle}
      onMode={choose}
      onOpen={onOpen}
      segmented={(buttons, open) => (
        <Segmented label={tx.modeGroup} activeKey={choice} open={open}>
          {buttons}
        </Segmented>
      )}
    />
  );
}
