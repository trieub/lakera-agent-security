import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessDataset, assessLatency, latencyTargetMs, upperBound } from '../lib/poc/assess.js';

const statusOf = (metrics) => Object.fromEntries(assessDataset(metrics).checks.map(({ key, status }) => [key, status]));

test('the upper bound is the exact one-sided 95% limit', () => {
  const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-4, `${value} is not ${expected}`);
  near(upperBound(0, 100), 0.0295);
  near(upperBound(0, 299), 0.00997);
  near(upperBound(1, 473), 0.00999);
  near(upperBound(6, 666), 0.0177);
  assert.equal(upperBound(5, 5), 1);
  assert.equal(upperBound(0, 0), null);
  assert.ok(upperBound(1000, 2000) < 0.53, 'large counts do not underflow');
});

test('an FPR below 1% needs 299 benign samples without a false positive', () => {
  const benign = (count, fp) => ({ attack: 0, benign: count, fn: 0, fp, f1: null });
  assert.equal(assessDataset(benign(100, 0)).verdict, 'review');
  assert.equal(assessDataset(benign(298, 0)).verdict, 'review');
  assert.equal(assessDataset(benign(299, 0)).verdict, 'pass');
  assert.equal(assessDataset(benign(300, 1)).verdict, 'review', '0.33% measured, but up to 1.6% possible');
  assert.equal(assessDataset(benign(100, 1)).verdict, 'fail');
});

test('detection rate and F1 are scored only with the samples they need', () => {
  assert.deepEqual(statusOf({ attack: 666, benign: 0, fn: 6, fp: 0, f1: 0.995 }), { detectionRate: 'met' });
  assert.deepEqual(statusOf({ attack: 20, benign: 0, fn: 0, fp: 0, f1: 1 }), { detectionRate: 'insufficient' });
  assert.deepEqual(statusOf({ attack: 100, benign: 400, fn: 100, fp: 0, f1: null }), {
    detectionRate: 'missed',
    fpr: 'met',
    f1: 'missed',
  });
  assert.equal(assessDataset({ attack: 0, benign: 0, fn: 0, fp: 0, f1: null }).verdict, 'error');
});

test('the latency target is at least 150 ms, and only documented sizes with 59 samples are scored', () => {
  const thresholdsMs = { promptAttackOnly: 100, allDefaultDetectors: 300 };
  assert.equal(latencyTargetMs({ tier: 5000, thresholdsMs, breakdownCount: 16 }), 300);
  assert.equal(latencyTargetMs({ tier: 5000, thresholdsMs, breakdownCount: 1 }), 150);
  assert.equal(latencyTargetMs({ tier: null, thresholdsMs, breakdownCount: 1 }), null);
  const input = (p95, count, extra = {}) => ({ id: 'x', scored: true, targetMs: 150, stats: { p95, count }, ...extra });
  assert.equal(assessLatency([input(150, 59)]).verdict, 'pass');
  assert.equal(assessLatency([input(151, 59)]).verdict, 'fail');
  assert.equal(assessLatency([input(20, 58)]).verdict, 'review');
  assert.deepEqual(assessLatency([input(150, 60), input(900, 60, { scored: false })]).verdict, 'pass');
});
