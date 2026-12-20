import { useState } from 'react';
import { Icon } from '../components/Icon';
import { usePocText } from '../hooks/usePocText';

type Props = {
  prompt: string;
  /** Attack samples from public jailbreak corpora contain profanity and sexual content. */
  sensitive: boolean;
  /** Reveal from outside, e.g. a list-wide toggle or an expanded row. */
  revealed?: boolean;
  className?: string;
};

/** Prompt block that stays blurred, and hidden from assistive tech, until the viewer asks for it. */
export function PocSensitivePrompt({ prompt, sensitive, revealed = false, className = '' }: Props) {
  const t = usePocText().dataset;
  const [shown, setShown] = useState(false);
  const hidden = sensitive && !shown && !revealed;
  const body = (
    <pre className={`poc-dataset-prompt ${className}`} aria-hidden={hidden || undefined}>
      {prompt}
    </pre>
  );
  if (!sensitive) return body;
  return (
    <div className={`poc-sensitive ${hidden ? 'is-hidden' : ''}`}>
      {body}
      {hidden ? (
        <button type="button" className="poc-sensitive-reveal" onClick={() => setShown(true)}>
          <Icon name="lock" size={13} /> {t.revealPrompt}
        </button>
      ) : null}
    </div>
  );
}
