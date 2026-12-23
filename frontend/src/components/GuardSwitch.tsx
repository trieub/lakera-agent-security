import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { guardModeLabel } from '../lib/chatContent';
import type { GuardMode } from '../types/chat';
import { Icon } from './Icon';

const HOVER_OPEN_MS = 180;
const HOVER_CLOSE_MS = 320;
const HOLD_MS = 450;

type Props = {
  on: boolean;
  mode: GuardMode;
  /** Guard is on but screens nothing, for example because Lakera has no key. */
  warn: boolean;
  /** The colour of the icon is held back until the state is known. */
  known?: boolean;
  title: string;
  label: string;
  hint?: string;
  warning?: string;
  disabled?: boolean;
  buttonClass: string;
  menuClass?: string;
  panelClass: string;
  iconSize: number;
  /** Switches Guard and returns whether it is on afterwards, which shows the panel. */
  onToggle: () => boolean | Promise<boolean>;
  onMode: (mode: GuardMode) => void;
  onOpen?: () => void;
  /** Wraps the two buttons in the segmented control of the surface. */
  segmented: (buttons: ReactNode, open: boolean) => ReactNode;
};

/**
 * Guard ON/OFF of Chat and POC: the icon is the switch. Guard ON also shows Enforce and Monitor. While Guard is on,
 * pointing at the icon, holding it on a touch screen or the down arrow shows them without switching.
 * The Console has the same control in plain JavaScript (`initGuardMenu`).
 */
export function GuardSwitch(props: Props) {
  const { on, mode, warn, known = true, title, label, hint, warning, disabled = false, onOpen } = props;
  const [wanted, setWanted] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const open = wanted && on;

  const show = (next: boolean, delay = 0) => {
    window.clearTimeout(timer.current);
    if (!delay) setWanted(next);
    else timer.current = window.setTimeout(() => setWanted(next), delay);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    onOpen?.();
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setWanted(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open, onOpen]);

  const onSwitch = async () => {
    if (held.current) {
      held.current = false;
      return;
    }
    show(false);
    show(await props.onToggle());
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' && on && !open) {
      event.preventDefault();
      show(true);
    } else if (event.key === 'Escape' && open) {
      // Escape closes this panel only, not the chat window or the case under it.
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

  const tone = !known ? '' : warn ? 'is-warn' : on ? 'is-on' : 'is-off';
  return (
    <div
      ref={root}
      className={`guard-menu ${props.menuClass ?? ''} ${open ? 'is-open' : ''}`}
      onKeyDown={onKeyDown}
      onPointerEnter={(event) => event.pointerType === 'mouse' && on && show(true, HOVER_OPEN_MS)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && show(false, HOVER_CLOSE_MS)}
    >
      <button
        type="button"
        className={`${props.buttonClass} guard-toggle ${tone}`}
        aria-label={`${title}: ${label}`}
        aria-pressed={on}
        aria-expanded={open}
        title={open ? undefined : (hint ?? label)}
        disabled={disabled}
        onClick={() => void onSwitch()}
        onPointerDown={onHold}
        onPointerUp={onRelease}
        onPointerCancel={onRelease}
      >
        <Icon name={on ? 'toggleOn' : 'toggleOff'} size={props.iconSize} />
      </button>
      {open && (
        <div className={props.panelClass} role="group" aria-label={title}>
          <div className={`guard-card ${warn ? 'is-warn' : ''}`}>
            <strong>
              <i /> Guard ON
            </strong>
            <div className={`guard-modes is-${mode}`}>
              {props.segmented(
                (['enforce', 'monitor'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={mode === option ? 'is-active' : ''}
                    aria-pressed={mode === option}
                    disabled={disabled}
                    onClick={() => props.onMode(option)}
                  >
                    {option === 'enforce' && <Icon name="shield" size={12} />}
                    {guardModeLabel(option)}
                  </button>
                )),
                open
              )}
              {warn && warning && <small>{warning}</small>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
