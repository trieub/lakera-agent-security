import type { CSSProperties, ReactNode } from 'react';

export type DialNotch = { id: string; tone: string; busy: boolean };

type Props = { notches: DialNotch[]; label: string; children?: ReactNode };

const SIZE = 200;
const RADIUS = 90;
/** Space between two notches, in pixels on the ring. */
const GAP = 3.2;

const point = (angle: number) => `${SIZE / 2 + Math.cos(angle) * RADIUS} ${SIZE / 2 + Math.sin(angle) * RADIUS}`;

/** Gauge with one notch per case, clockwise in catalogue order: it fills while a run goes on, each notch in the colour
 * of its verdict. */
export function PocDial({ notches, label, children }: Props) {
  const turn = (Math.PI * 2) / Math.max(notches.length, 1);
  const inset = GAP / RADIUS / 2;
  return (
    <div className="poc-dial" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
        {notches.map(({ id, tone, busy }, index) => {
          const start = index * turn - Math.PI / 2;
          return (
            <path
              key={id}
              className={`poc-notch is-${tone} ${busy ? 'is-busy' : ''}`}
              style={{ '--i': index } as CSSProperties}
              d={`M${point(start + inset)} A${RADIUS} ${RADIUS} 0 0 1 ${point(start + turn - inset)}`}
            />
          );
        })}
      </svg>
      <div className="poc-dial-center">{children}</div>
    </div>
  );
}
