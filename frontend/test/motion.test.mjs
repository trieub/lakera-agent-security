// Guards the motion rules in docs/CODING_STANDARDS.md that a review easily misses: work stays on the compositor, every
// animation exists, all surfaces share one spring, and reduced motion stops the hero timer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const at = (relative) => new URL(relative, import.meta.url);
const sheets = [
  ...readdirSync(at('../src/styles')).map((name) => [name, at(`../src/styles/${name}`)]),
  ['styles.css', at('../src/styles.css')],
  ['console', at('../../backend/console-ui/styles.css')],
].map(([name, url]) => [name, readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);
const css = (name) => sheets.find(([sheet]) => sheet === name)[1];

// Small, absolutely positioned or fixed-height parts whose size change cannot move anything else.
const SIZE_MAY_CHANGE = /(\.poc-thumb|\.poc-list-pill|\.poc-severity-bar i|\.site-seg-thumb|\.tabs-thumb|\.seg-thumb)/;
const LAYOUT =
  /(?:^|[\s,])(?:width|height|top|left|right|bottom|margin|padding|gap|inset|max-height|font-size)(?:-\w+)?\s+[\d.]+m?s/;

test('transitions do not animate layout', () => {
  for (const [name, text] of sheets) {
    for (const [, selector, body] of text.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      const value = /(?:^|[;\s])transition:\s*([^;]+)/.exec(body)?.[1];
      if (!value || SIZE_MAY_CHANGE.test(selector) || selector.includes('.link-arrow')) continue;
      assert.doesNotMatch(value, LAYOUT, `${name}: ${selector.trim()}`);
      assert.doesNotMatch(value, /^\s*all\b/, `${name}: ${selector.trim()}`);
    }
  }
});

test('every animation that is used has keyframes', () => {
  const defined = new Set(sheets.flatMap(([, text]) => [...text.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1])));
  for (const [name, text] of sheets) {
    for (const [, value] of text.matchAll(/[;{\s]animation:\s*([^;}]+)/g)) {
      if (/^none\b/.test(value.trim())) continue;
      const words = value.replace(/[\w-]+\((?:[^()]|\([^()]*\))*\)/g, ' ').split(/[\s,]+/);
      assert.ok(
        words.some((word) => defined.has(word)),
        `${name}: no @keyframes for "${value.trim()}"`
      );
    }
  }
});

test('the site, POC and Console share one spring', () => {
  const spring = /--ease-spring:\s*(linear\([^)]*\))/.exec(css('tokens.css').replace(/\s+/g, ' '))?.[1];
  assert.ok(spring, 'tokens.css defines the spring');
  assert.ok(css('console').replace(/\s+/g, ' ').includes(`--lift-ease: ${spring}`), 'Console copy matches');
  assert.match(css('poc-shell.css'), /--ease-lift:\s*var\(--ease-spring\)/);
  assert.match(css('chat.css'), /--lift:\s*var\(--ease-spring\)/);
});

test('reduced motion stops the hero timer, and scroll-linked motion never applies there', () => {
  // The bar's animationend turns the slide, so a shortened animation would flip through slides instead of stopping.
  assert.match(
    css('premium.css'),
    /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.hero-dots \.active i \{\s*animation: none;/
  );
  assert.match(
    css('premium.css'),
    /@supports \(animation-timeline: view\(\)\) \{\s*@media \(prefers-reduced-motion: no-preference\)/
  );
});
