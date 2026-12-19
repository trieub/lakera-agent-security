import { useEffect, useState, type ReactNode } from 'react';

type DonutSegment = { tone: string; value: number };

type Props = {
  segments: DonutSegment[];
  total: number;
  size: number;
  stroke: number;
  label: string;
  children?: ReactNode;
};

const GAP = 3;

/** Verdict distribution ring: one arc per verdict, the unfilled track is what has not run yet. */
export function PocDonut({ segments, total, size, stroke, label, children }: Props) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const visible = segments.filter((segment) => segment.value > 0);
  const gap = visible.length > 1 ? GAP : 0;
  const arcs = visible.map((segment, index) => {
    const before = visible.slice(0, index).reduce((sum, item) => sum + item.value, 0);
    return {
      tone: segment.tone,
      start: (before / Math.max(total, 1)) * circumference,
      length: Math.max((segment.value / Math.max(total, 1)) * circumference - gap, 1),
    };
  });
  return (
    <div className="poc-donut" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="poc-donut-track" cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} />
        {arcs.map(({ tone, start, length }) => (
          <circle
            key={tone}
            className={`poc-donut-arc is-${tone}`}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeDasharray={`${on ? length : 0} ${circumference}`}
            strokeDashoffset={-start}
          />
        ))}
      </svg>
      <div className="poc-donut-center">{children}</div>
    </div>
  );
}
