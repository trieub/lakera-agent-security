import { useEffect, useId, useState, type ReactNode } from 'react';

type Props = {
  value: number;
  size: number;
  stroke: number;
  label?: string;
  className?: string;
  gradient?: boolean;
  children?: ReactNode;
};

/** Animated SVG ring used by the catalog coverage, overview gauge and KPI card. */
export function PocRing({ value, size, stroke, label, className = '', gradient = false, children }: Props) {
  const [on, setOn] = useState(false);
  const rawId = useId();
  const gradientId = `poc-ring-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, value));
  const strokeValue = gradient ? `url(#${gradientId})` : 'var(--brand-primary)';
  return (
    <div className={`poc-ring ${className}`} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg className="poc-ring-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {gradient ? (
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--brand-primary)" />
              <stop offset="100%" stopColor="var(--brand-accent, var(--brand-primary))" />
            </linearGradient>
          </defs>
        ) : null}
        <circle
          className="poc-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--poc-ring-track, rgba(148, 163, 184, 0.2))"
          strokeWidth={stroke}
        />
        <circle
          className="poc-ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeValue}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeOpacity={on && clamped > 0 ? 1 : 0}
          strokeDasharray={`${on && clamped > 0 ? clamped * circumference : 0} ${circumference}`}
        />
      </svg>
      {children ? <div className="poc-ring-center">{children}</div> : null}
    </div>
  );
}
