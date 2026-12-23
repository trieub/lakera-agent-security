// Geometry of the POC control-flow stage (pure TypeScript, loaded through Node type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const skip = process.features.typescript ? false : 'cần Node >= 22.18 (type stripping)';
const flow = skip ? null : await import('../src/lib/flowGeometry.ts');

test('every line joins the middle of its row to the rim of the gauge', { skip }, () => {
  for (const width of [320, 557, 900]) {
    const layout = flow.flowLayout(width, 4, 5);
    const rim = ({ x, y }) => Math.round(Math.hypot(x - layout.cx, y - layout.mid));
    const radius = rim(layout.outcomes[2][0]);
    assert.ok(radius > 0 && radius < layout.cx);
    layout.sources.forEach((curve, index) => {
      assert.equal(flow.curveAt(curve, 0).y, flow.CANVAS_H / 2 + (index - 1.5) * flow.SOURCE_H);
      assert.equal(flow.curveAt(curve, 0).x, 0);
      assert.equal(rim(curve[3]), radius);
      assert.ok(curve[3].x < layout.cx);
    });
    layout.outcomes.forEach((curve, index) => {
      assert.equal(rim(curve[0]), radius);
      assert.ok(curve[0].x > layout.cx);
      assert.equal(flow.curveAt(curve, 1).x, width);
      assert.equal(flow.curveAt(curve, 1).y, flow.CANVAS_H / 2 + (index - 2) * flow.OUTCOME_H);
    });
  }
});

test('both columns of rows fill the stage exactly', { skip }, () => {
  assert.equal(4 * flow.SOURCE_H - flow.ROW_GAP, flow.CANVAS_H);
  assert.equal(5 * flow.OUTCOME_H - flow.ROW_GAP, flow.CANVAS_H);
});

test('particles follow recorded volume and never show traffic for a zero outcome', { skip }, () => {
  assert.deepEqual(flow.allocateParticles([0, 0, 0], 96), [0, 0, 0]);
  const [pass, review, fail, bypassed] = flow.allocateParticles([31, 4, 1, 0], 96);
  assert.ok(pass > review && review > fail);
  assert.equal(fail, 5);
  assert.equal(bypassed, 0);
});
