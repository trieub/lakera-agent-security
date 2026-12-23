import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { IconName } from '../components/Icon';
import { createFlowField } from '../lib/flowField';
import { CANVAS_H, curvePath, flowLayout } from '../lib/flowGeometry';
import type { DialNotch } from './PocDial';

export type Tone = 'pass' | 'review' | 'fail' | 'bypassed' | 'idle';
export type Source = { id: string; icon: IconName; name: string; sub: string; state?: 'ok' | 'warn' };
export type Outcome = { tone: Tone; label: string; value: number; note?: string };

type Props = {
  sources: Source[];
  outcomes: Outcome[];
  notches: DialNotch[];
  active: boolean;
  done: boolean;
};

/** Decorative stage behind the gauge: SVG connectors drawn in real pixels, plus the canvas particle field. */
export function ControlFlow({ sources, outcomes, notches, active, done }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<ReturnType<typeof createFlowField> | null>(null);
  const [width, setWidth] = useState(0);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => setWidth(Math.round(svg.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = canvas?.closest<HTMLElement>('.poc-control-body');
    if (!canvas || !stage) return;
    const field = createFlowField(stage, canvas);
    fieldRef.current = field;
    return () => {
      field.destroy();
      fieldRef.current = null;
    };
  }, []);

  // Content key: the arrays are rebuilt on every parent render, the field only cares when the numbers change.
  const snapshot = JSON.stringify({
    sources: sources.map((source) => source.id),
    outcomes: outcomes.map(({ tone, value }) => ({ tone, value })),
    notches: notches.map((notch) => notch.tone),
    active,
    done,
  });
  useEffect(() => {
    fieldRef.current?.update(JSON.parse(snapshot));
  }, [snapshot]);

  const { sources: inCurves, outcomes: outCurves } = flowLayout(width, sources.length, outcomes.length);
  const max = Math.max(...outcomes.map((outcome) => outcome.value), 1);
  const rim = inCurves[0]?.[3].x ?? 0;

  return (
    <>
      <svg ref={svgRef} className="poc-flow-lines" viewBox={`0 0 ${Math.max(width, 1)} ${CANVAS_H}`} aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-in`} gradientUnits="userSpaceOnUse" x1="0" x2={rim} y1="0" y2="0">
            <stop className="poc-stop-brand" offset="0" stopOpacity="0.5" />
            <stop className="poc-stop-brand" offset="1" stopOpacity="0.12" />
          </linearGradient>
          {outcomes.map(({ tone }) => (
            <linearGradient
              key={tone}
              id={`${id}-${tone}`}
              className={`is-${tone}`}
              gradientUnits="userSpaceOnUse"
              x1={width - rim}
              x2={width}
              y1="0"
              y2="0"
            >
              <stop className="poc-stop-tone" offset="0" stopOpacity="0.2" />
              <stop className="poc-stop-tone" offset="1" stopOpacity="0.7" />
            </linearGradient>
          ))}
        </defs>
        {width ? (
          <>
            {sources.map((source, index) => (
              <g key={source.id} data-flow={source.id} className={source.state === 'warn' ? 'is-review' : 'is-source'}>
                <path className="poc-flow-base" d={curvePath(inCurves[index])} stroke={`url(#${id}-in)`} />
                <circle className="poc-flow-port" cx={inCurves[index][0].x} cy={inCurves[index][0].y} r={3.5} />
              </g>
            ))}
            {outcomes.map((outcome, index) => {
              const d = curvePath(outCurves[index]);
              const end = outCurves[index][3];
              const recorded = outcome.value > 0 && outcome.tone !== 'idle';
              const share = outcome.value / max;
              return (
                <g key={outcome.tone} data-flow={outcome.tone} className={`is-${outcome.tone}`}>
                  {recorded ? (
                    <>
                      <path
                        className="poc-flow-ribbon"
                        d={d}
                        stroke={`url(#${id}-${outcome.tone})`}
                        style={{ strokeWidth: 4 + share * 10 }}
                      />
                      <path
                        className="poc-flow-volume"
                        d={d}
                        stroke={`url(#${id}-${outcome.tone})`}
                        style={{ strokeWidth: 1.2 + share * 1.2 }}
                      />
                    </>
                  ) : (
                    <path className="poc-flow-base is-empty" d={d} />
                  )}
                  <circle className={`poc-flow-port ${recorded ? '' : 'is-idle'}`} cx={end.x} cy={end.y} r={3.5} />
                </g>
              );
            })}
          </>
        ) : null}
      </svg>
      <canvas ref={canvasRef} className="poc-flow-field" aria-hidden="true" />
    </>
  );
}
