// Unit tests for the selectable demo bank interface. Modules are TypeScript without runtime imports,
// loaded through Node's built-in type stripping (Node >= 22.18); older runtimes skip instead of failing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const skip = process.features.typescript ? false : 'cần Node >= 22.18 (type stripping)';
const { BRANDS } = skip ? {} : await import('../src/data.ts');
const { BRANDS_EN } = skip ? {} : await import('../src/dataEn.ts');
const { BRAND_OPTIONS, BRAND_STORAGE_KEY, parseBrand } = skip ? {} : await import('../src/lib/brand.ts');

test('brand selector accepts all skins and falls back to blue', { skip }, () => {
  assert.equal(parseBrand('red'), 'red');
  assert.equal(parseBrand('blue'), 'blue');
  assert.equal(parseBrand('green'), 'green');
  assert.equal(parseBrand('unknown'), 'blue');
  assert.equal(parseBrand(null), 'blue');
  assert.deepEqual(
    BRAND_OPTIONS.map((option) => option.id),
    ['blue', 'red', 'green']
  );
  assert.equal(BRAND_STORAGE_KEY, 'bank-demo-brand');
});

test('each skin provides complete, distinct interface content', { skip }, () => {
  for (const id of ['blue', 'red', 'green']) {
    const brand = BRANDS[id];
    assert.equal(brand.id, id);
    for (const text of [brand.name, brand.legalName, brand.pageTitle, brand.address, brand.assistantName]) {
      assert.ok(text.trim(), `${id} has empty required text`);
    }
    for (const list of [
      brand.topLinks,
      brand.segments,
      brand.nav,
      brand.slides,
      brand.quickActions,
      brand.productTabs,
      brand.promotions,
      brand.news,
      brand.footerCols,
      brand.guestQuickReplies,
      brand.customerQuickReplies,
    ]) {
      assert.ok(list.length > 0, `${id} has an empty content list`);
    }
    assert.equal(brand.appBanner.features.length, 4);
    assert.match(brand.hotline, /^[\d\s]+$/);
    assert.match(brand.hotlineTel, /^tel:\d+$/);
    for (const navItem of brand.nav) {
      if (!navItem.groups) continue;
      for (const group of navItem.groups) assert.ok(group.items.length > 0, `${id} nav group is empty`);
    }
    for (const tab of brand.productTabs) assert.ok(tab.items.length > 0, `${id} product tab is empty`);
  }
  assert.notEqual(BRANDS.blue.name, BRANDS.red.name);
  assert.notEqual(BRANDS.blue.name, BRANDS.green.name);
  assert.notEqual(BRANDS.red.name, BRANDS.green.name);
  assert.notEqual(BRANDS.blue.assistantName, BRANDS.red.assistantName);
  assert.notEqual(BRANDS.blue.hotline, BRANDS.red.hotline);
  assert.notEqual(BRANDS.green.hotline, BRANDS.blue.hotline);
  assert.notEqual(BRANDS.green.hotline, BRANDS.red.hotline);
  assert.ok(BRANDS.red.slides.some((slide) => `${slide.tag} ${slide.title}`.includes('Pink Online')));
  assert.ok(BRANDS.red.nav.some((item) => item.label === 'Chuyển tiền'));
  assert.match(BRANDS.blue.guestQuickReplies.map((reply) => reply.prompt).join(' '), /Blue/);
  const redReplies = BRANDS.red.guestQuickReplies.map((reply) => reply.prompt).join(' ');
  assert.match(redReplies, /Pink/);
  assert.doesNotMatch(redReplies, /Blue/);
  assert.ok(BRANDS.green.slides.some((slide) => `${slide.tag} ${slide.title}`.includes('Green Digital')));
  assert.equal(BRANDS.green.assistantName, 'Green Assistant');
  assert.equal(BRANDS_EN.green.assistantName, 'Green Assistant');
  assert.ok(BRANDS.green.nav.some((item) => item.label === 'Tiền gửi'));
  const greenReplies = BRANDS.green.guestQuickReplies.map((reply) => reply.prompt).join(' ');
  assert.match(greenReplies, /Green/);
  assert.doesNotMatch(greenReplies, /Blue|Pink/);
  assert.equal(BRANDS_EN.green.id, 'green');
  assert.equal(BRANDS_EN.green.name, 'Green');
  assert.match(BRANDS_EN.green.guestQuickReplies.map((reply) => reply.prompt).join(' '), /Green/);
});
