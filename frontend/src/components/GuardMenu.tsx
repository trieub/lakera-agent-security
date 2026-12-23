import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useGuard } from '../hooks/useGuard';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { GUARD_TEXT } from '../lib/chatText';
import { guardModeLabel } from '../lib/chatContent';
import type { AppliedGuardMode } from '../types/chat';
import { Icon } from './Icon';
import { Segmented } from './Segmented';
import { useNotify } from './Toast';

const HOVER_OPEN_MS = 180;
const HOVER_CLOSE_MS = 320;
const HOLD_MS = 450;

const guardLabel = (choice: AppliedGuardMode) =>
  choice === 'off' ? 'Guard OFF' : `Guard ON · ${guardModeLabel(choice)}`;

/**
 * Guard ON/OFF of the chat in this tab: the icon is the switch. Guard ON also shows Enforce and Monitor. While Guard is
 * on, pointing at the icon, holding it on a touch screen or the down arrow shows them without switching.
 * The Console has the same control in plain JavaScript (`initGuardMenu`).
 */
export function GuardMenu() {
  const { language } = useUiLanguage();
  const tx = GUARD_TEXT[language];
  const { status, choice, missing, choose, toggle, reload } = useGuard();
  const notify = useNotify();
  const [wanted, setWanted] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const on = choice !== 'off';
  const open = wanted && on;

  const show = (next: boolean, delay = 0) => {
    window.clearTimeout(timer.current);
    if (!delay) setWanted(next);
    else timer.current = window.setTimeout(() => setWanted(next), delay);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    void reload();
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setWanted(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open, reload]);

  const onSwitch = () => {
    if (held.current) {
      held.current = false;
      return;
    }
    if (on && status?.required) {
      show(true);
      notify(tx.required);
      return;
    }
    const next = toggle();
    show(next.choice !== 'off');
    notify(tx.changed(guardLabel(next.choice), next.follows));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' && on && !open) {
      event.preventDefault();
      show(true);
    } else if (event.key === 'Escape' && open) {
      // Escape closes this panel only, not the chat window under it.
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      show(false);
      root.current?.querySelector('button')?.focus();
    }
  };

  const onHold = (event: PointerEvent) => {
    held.current = false;
    if (event.pointerType !== 'touch' || !on) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      held.current = true;
      setWanted(true);
    }, HOLD_MS);
  };
  const onRelease = (event: PointerEvent) => {
    if (event.pointerType === 'touch') window.clearTimeout(timer.current);
  };

  const label = missing ? tx.missingFoot : guardLabel(choice);
  return (
    <div
      ref={root}
      className={`guard-menu ${open ? 'is-open' : ''}`}
      onKeyDown={onKeyDown}
      onPointerEnter={(event) => event.pointerType === 'mouse' && on && show(true, HOVER_OPEN_MS)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && show(false, HOVER_CLOSE_MS)}
    >
      <button
        type="button"
        className={`icon-btn guard-toggle ${status ? (missing ? 'is-warn' : on ? 'is-on' : 'is-off') : ''}`}
        aria-label={`${tx.title}: ${label}`}
        aria-pressed={on}
        aria-expanded={open}
        title={open ? undefined : label}
        onClick={onSwitch}
        onPointerDown={onHold}
        onPointerUp={onRelease}
        onPointerCancel={onRelease}
      >
        <Icon name={on ? 'toggleOn' : 'toggleOff'} size={20} />
      </button>
      {open && (
        <div className="site-settings-panel" role="group" aria-label={tx.title}>
          <div className={`guard-card ${missing ? 'is-warn' : ''}`}>
            <strong>
              <i /> Guard ON
            </strong>
            <div className={`guard-modes is-${choice}`}>
              <Segmented label={tx.modeGroup} activeKey={choice} open={open}>
                {(['enforce', 'monitor'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={choice === mode ? 'is-active' : ''}
                    aria-pressed={choice === mode}
                    onClick={() => choose(mode)}
                  >
                    {mode === 'enforce' && <Icon name="shield" size={12} />}
                    {guardModeLabel(mode)}
                  </button>
                ))}
              </Segmented>
              {missing && <small>{tx.missingHint}</small>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
