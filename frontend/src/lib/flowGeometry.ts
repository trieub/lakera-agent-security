/** Pure geometry of the control-flow stage, shared by the SVG connectors and the canvas particle field so light
 * always travels exactly on the lines. No runtime imports: unit-tested through Node type stripping. */

export const CANVAS_H = 252;
export const SOURCE_H = 56;
export const OUTCOME_H = 46;
/** Streams stop here, just outside the dot rings around the gauge. */
const RIM = 124;
const EDGE = 7;

export type Point = { x: number; y: number };
export type Curve = [Point, Point, Point, Point];
export type FlowLayout = {
  mid: number;
  cx: number;
  inX: number;
  outX: number;
  hubX: number;
  sources: Curve[];
  outcomes: Curve[];
};

export function flowLayout(width: number, sourceCount: number, outcomeCount: number): FlowLayout {
  const mid = CANVAS_H / 2;
  const cx = width / 2;
  const rim = Math.min(RIM, cx * 0.62);
  const inX = cx - rim;
  const outX = cx + rim;
  const hubX = outX + (width - outX) * 0.3;
  const rowY = (index: number, count: number, height: number) => mid + (index - (count - 1) / 2) * height;
  const curve = (from: Point, to: Point, bend: number): Curve => {
    const x = from.x + (to.x - from.x) * bend;
    return [from, { x, y: from.y }, { x, y: to.y }, to];
  };
  return {
    mid,
    cx,
    inX,
    outX,
    hubX,
    sources: Array.from({ length: sourceCount }, (_, index) =>
      curve({ x: EDGE, y: rowY(index, sourceCount, SOURCE_H) }, { x: inX, y: mid }, 0.56)
    ),
    outcomes: Array.from({ length: outcomeCount }, (_, index) =>
      curve({ x: hubX, y: mid }, { x: width - EDGE, y: rowY(index, outcomeCount, OUTCOME_H) }, 0.46)
    ),
  };
}

export const curvePath = ([a, b, c, d]: Curve) => `M${a.x} ${a.y} C ${b.x} ${b.y}, ${c.x} ${c.y}, ${d.x} ${d.y}`;

/** Point and unit normal on a cubic at t. */
export function curveAt([a, b, c, d]: Curve, t: number) {
  const u = 1 - t;
  const x = u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x;
  const y = u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y;
  const dx = 3 * u * u * (b.x - a.x) + 6 * u * t * (c.x - b.x) + 3 * t * t * (d.x - c.x);
  const dy = 3 * u * u * (b.y - a.y) + 6 * u * t * (c.y - b.y) + 3 * t * t * (d.y - c.y);
  const length = Math.hypot(dx, dy) || 1;
  return { x, y, nx: -dy / length, ny: dx / length };
}

/** Splits a particle budget by recorded volume. A zero outcome gets none: the stage never shows traffic that did not
 * happen; a small non-zero outcome keeps a visible minimum. */
export function allocateParticles(values: number[], budget: number, minimum = 5): number[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  return values.map((value) => (value > 0 ? Math.max(minimum, Math.round((value / total) * budget)) : 0));
}
