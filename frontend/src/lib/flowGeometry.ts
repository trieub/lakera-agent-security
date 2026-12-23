/** Pure geometry of the control-flow stage, shared by the SVG connectors and the canvas particle field so light
 * always travels exactly on the lines. No runtime imports: unit-tested through Node type stripping. */

export const CANVAS_H = 272;
/** Distance from one row to the next. Both columns fill the stage exactly: 4 x 70 = 5 x 56 = the height plus one gap. */
export const SOURCE_H = 70;
export const OUTCOME_H = 56;
export const ROW_GAP = 8;
/** Lines meet the gauge here, just outside its dot rings, spread over this height. */
const RIM = 124;
const SPREAD = 92;

export type Point = { x: number; y: number };
export type Curve = [Point, Point, Point, Point];
export type FlowLayout = {
  mid: number;
  cx: number;
  sources: Curve[];
  outcomes: Curve[];
};

export function flowLayout(width: number, sourceCount: number, outcomeCount: number): FlowLayout {
  const mid = CANVAS_H / 2;
  const cx = width / 2;
  const rim = Math.min(RIM, cx * 0.7);
  const rowY = (index: number, count: number, height: number) => mid + (index - (count - 1) / 2) * height;
  /** Where line `index` meets the rim: `side` is -1 on the left of the gauge and 1 on the right. */
  const onRim = (index: number, count: number, side: number): Point => {
    const rise = (count > 1 ? index / (count - 1) - 0.5 : 0) * Math.min(SPREAD, rim);
    return { x: cx + side * Math.sqrt(rim * rim - rise * rise), y: mid + rise };
  };
  const curve = (from: Point, to: Point): Curve => {
    const x = (from.x + to.x) / 2;
    return [from, { x, y: from.y }, { x, y: to.y }, to];
  };
  return {
    mid,
    cx,
    sources: Array.from({ length: sourceCount }, (_, index) =>
      curve({ x: 0, y: rowY(index, sourceCount, SOURCE_H) }, onRim(index, sourceCount, -1))
    ),
    outcomes: Array.from({ length: outcomeCount }, (_, index) =>
      curve(onRim(index, outcomeCount, 1), { x: width, y: rowY(index, outcomeCount, OUTCOME_H) })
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
