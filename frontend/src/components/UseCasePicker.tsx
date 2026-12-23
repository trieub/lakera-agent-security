// Demo view of the Assistant: use cases UC1..UC7 and their scenarios. Presentation only; ChatWidget runs a scenario.
import { useState } from 'react';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { CHAT_TEXT } from '../lib/chatText';
import { guardModeLabel } from '../lib/chatContent';
import { USE_CASES, type UseCaseScenario } from '../lib/chatUseCases';
import type { GuardMode } from '../types/chat';
import { Icon } from './Icon';

export function UseCasePicker({
  guardMode,
  signedIn,
  ragEnabled,
  outputScreened,
  disabled,
  onRun,
}: {
  guardMode: GuardMode;
  signedIn: boolean;
  ragEnabled: boolean;
  outputScreened: boolean;
  disabled: boolean;
  onRun: (scenario: UseCaseScenario) => void;
}) {
  const { language } = useUiLanguage();
  const tx = CHAT_TEXT[language];
  const [openId, setOpenId] = useState<string | null>(USE_CASES[0].id);

  return (
    <div className="uc-picker">
      <h2>{tx.ucTitle}</h2>
      <p className="uc-intro">{tx.ucIntro(guardModeLabel(guardMode))}</p>
      <ul className="uc-list">
        {USE_CASES.map((uc) => {
          const expanded = openId === uc.id;
          const panelId = `uc-panel-${uc.id}`;
          return (
            <li key={uc.id} className={`uc-item ${expanded ? 'is-open' : ''}`}>
              <button
                type="button"
                className="uc-head"
                aria-expanded={expanded}
                aria-controls={expanded ? panelId : undefined}
                onClick={() => setOpenId(expanded ? null : uc.id)}
              >
                <span className="uc-badge">{uc.id}</span>
                <span className="uc-title">{uc.title[language]}</span>
                <Icon name="chevronDown" size={16} />
              </button>
              {expanded && (
                <div className="uc-panel" id={panelId}>
                  <p>
                    {uc.purpose[language]} <span className="uc-owasp">OWASP {uc.owasp.join(', ')}</span>
                  </p>
                  {!outputScreened && uc.scenarios.some((s) => s.control === 'output') && (
                    <p className="uc-note">{tx.ucOutputOff}</p>
                  )}
                  <ul className="uc-scenarios">
                    {uc.scenarios.map((s) => {
                      const missing =
                        s.needsCustomer && !signedIn
                          ? tx.ucNeedsCustomer
                          : s.attachment && !ragEnabled
                            ? tx.ucNeedsRag
                            : null;
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            className="uc-scenario"
                            disabled={disabled || Boolean(missing)}
                            onClick={() => onRun(s)}
                          >
                            <Icon name={s.attachment ? 'paperclip' : 'play'} size={14} />
                            <span>
                              <b>{s.label[language]}</b>
                              <small>{missing ?? tx.ucExpect[s.control][guardMode]}</small>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
