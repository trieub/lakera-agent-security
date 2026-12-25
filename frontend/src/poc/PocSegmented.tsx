import { useRef, type ReactNode } from 'react';
import { useIndicator } from '../hooks/useIndicator';

type Props = { label: string; activeKey: string; className?: string; title?: string; children: ReactNode };

/** Button group whose raised thumb glides to the active option. */
export function PocSegmented({ label, activeKey, className = 'poc-segmented', title, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const thumb = useIndicator(ref, '[aria-pressed="true"], [aria-current="page"]', [activeKey]);
  return (
    <div className={className} role="group" aria-label={label} title={title} ref={ref}>
      {thumb ? (
        <span
          className="poc-thumb"
          aria-hidden="true"
          data-ready={thumb.ready ? 'true' : 'false'}
          style={{ transform: `translateX(${thumb.left}px)`, top: thumb.top, width: thumb.width, height: thumb.height }}
        />
      ) : null}
      {children}
    </div>
  );
}
