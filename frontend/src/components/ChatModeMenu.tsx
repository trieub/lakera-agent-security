import { useEffect, useRef, useState } from 'react';
import type { CHAT_TEXT } from '../lib/chatText';
import { Icon } from './Icon';

type Props = {
  tx: (typeof CHAT_TEXT)['vi'];
  demo: boolean;
  disabled: boolean;
  onNewChat: () => void;
  onDemoChange: (next: boolean) => void;
};

/** Menu of the compose icon: start a new conversation, and switch between the default assistant and Demo (UC1..UC7). */
export function ChatModeMenu({ tx, demo, disabled, onNewChat, onDemoChange }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      // The chat focuses its input by itself, for example when an answer ends. That must not close the menu.
      if (event.type === 'focusin' && event.target instanceof HTMLTextAreaElement) return;
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open]);

  const closeAndFocus = () => {
    setOpen(false);
    rootRef.current?.querySelector('button')?.focus();
  };

  return (
    <div
      className="chat-mode"
      ref={rootRef}
      onKeyDown={(event) => {
        // Escape closes this menu only, not the whole chat window.
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        closeAndFocus();
      }}
    >
      <button
        type="button"
        className={`chat-hbtn ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={tx.chatMenu}
        aria-label={tx.chatMenu}
      >
        <Icon name="compose" size={18} />
      </button>
      {open && (
        <div className="chat-mode-panel" role="group" aria-label={tx.chatMenu}>
          <button
            type="button"
            className="chat-mode-new"
            onClick={() => {
              closeAndFocus();
              onNewChat();
            }}
          >
            <Icon name="compose" size={16} /> {tx.newChat}
          </button>
          <div className="chat-setting-row">
            <button
              type="button"
              id="chat-demo"
              className="chat-switch"
              role="switch"
              aria-checked={demo}
              aria-label={tx.demoLabel}
              aria-describedby="chat-demo-hint"
              onClick={() => {
                if (!demo) closeAndFocus(); // the list of use cases is what the user wants to see now
                onDemoChange(!demo);
              }}
              disabled={disabled}
            >
              <span className="chat-setting-label">{tx.demoLabel}</span>
              <span className="chat-switch-state">{demo ? 'On' : 'Off'}</span>
              <span className="chat-switch-track" />
            </button>
            <small className="chat-setting-hint" id="chat-demo-hint">
              {demo ? tx.demoOnHint : tx.demoOffHint}
            </small>
          </div>
        </div>
      )}
    </div>
  );
}
