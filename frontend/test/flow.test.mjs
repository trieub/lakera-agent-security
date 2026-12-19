// Geometry of the POC control-flow stage (pure TypeScript, loaded through Node type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const skip = process.features.typescript ? false : 'cần Node >= 22.18 (type stripping)';
const flow = skip ? null : await import('../src/lib/flowGeometry.ts');

test('flow streams start at their row, meet the disk rim and leave from the hub', { skip }, () => {
  for (const width of [320, 557, 900]) {
    const layout = flow.flowLayout(width, 4, 5);
    assert.ok(layout.inX > 0 && layout.inX < layout.cx && layout.cx < layout.outX);
    assert.ok(layout.outX < layout.hubX && layout.hubX < width);
    layout.sources.forEach((curve, index) => {
      assert.equal(flow.curveAt(curve, 0).y, flow.CANVAS_H / 2 + (index - 1.5) * flow.SOURCE_H);
      const end = flow.curveAt(curve, 1);
      assert.deepEqual([end.x, end.y], [layout.inX, layout.mid]);
    });
    layout.outcomes.forEach((curve, index) => {
      assert.equal(flow.curveAt(curve, 0).x, layout.hubX);
      assert.equal(flow.curveAt(curve, 1).y, flow.CANVAS_H / 2 + (index - 2) * flow.OUTCOME_H);
    });
  }
});

test('particles follow recorded volume and never show traffic for a zero outcome', { skip }, () => {
  assert.deepEqual(flow.allocateParticles([0, 0, 0], 96), [0, 0, 0]);
  const [pass, review, fail, bypassed] = flow.allocateParticles([31, 4, 1, 0], 96);
  assert.ok(pass > review && review > fail);
  assert.equal(fail, 5);
  assert.equal(bypassed, 0);
});
