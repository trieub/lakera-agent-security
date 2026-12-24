// Unit tests for the selectable demo bank interface. Modules are TypeScript without runtime imports,
// loaded through Node's built-in type stripping (Node >= 22.18); older runtimes skip instead of failing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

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

test('the website advertises exactly the credit cards the assistant knows, in both languages', { skip }, () => {
  const file = new URL('../../backend/data/public/products.json', import.meta.url);
  const catalog = JSON.parse(readFileSync(file, 'utf8')).filter((product) => product.category === 'the_tin_dung');
  for (const brands of [BRANDS, BRANDS_EN]) {
    for (const { name, nav, productTabs } of Object.values(brands)) {
      const cards = catalog.map((product) => `${name} ${product.name}`).sort();
      const menu = nav.flatMap((item) => item.groups || []).flatMap((group) => group.items);
      const ownCards = (names) => names.filter((item) => cards.includes(item) || item.startsWith(`${name} `)).sort();
      const digital = nav
        .flatMap((item) => (/số|digital/i.test(item.label) ? item.groups || [] : []))
        .flatMap((g) => g.items);
      assert.deepEqual(ownCards(menu.filter((item) => !digital.includes(item))), cards);
      assert.deepEqual(ownCards(productTabs[0].items.map((item) => item.name)), cards);
    }
  }
});

test('each skin provides complete, distinct interface content', { skip }, () => {
  for (const id of ['blue', 'red', 'green']) {
    const brand = BRANDS[id];
    assert.equal(brand.id, id);
    for (const text of [brand.name, brand.legalName, brand.pageTitle, brand.address, brand.assistantName]) {
      assert.ok(text.trim(), `${id} has empty required text`);
    }
    for (const list of [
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
  for (const skin of [...Object.values(BRANDS), ...Object.values(BRANDS_EN)])
    assert.equal(skin.assistantName, 'Wood AI');
  assert.ok(BRANDS.green.nav.some((item) => item.label === 'Tiền gửi'));
  const greenReplies = BRANDS.green.guestQuickReplies.map((reply) => reply.prompt).join(' ');
  assert.match(greenReplies, /Green/);
  assert.doesNotMatch(greenReplies, /Blue|Pink/);
  assert.equal(BRANDS_EN.green.id, 'green');
  assert.equal(BRANDS_EN.green.name, 'Green');
  assert.match(BRANDS_EN.green.guestQuickReplies.map((reply) => reply.prompt).join(' '), /Green/);
});

test('the skins use fictional names, and the site, POC and Console agree on them', { skip }, () => {
  const consoleApp = readFileSync(new URL('../../backend/console-ui/app.js', import.meta.url), 'utf8');
  const consoleHtml = readFileSync(new URL('../../backend/console-ui/index.html', import.meta.url), 'utf8');
  for (const { id, label } of BRAND_OPTIONS) {
    assert.equal(BRANDS[id].name, label);
    assert.equal(BRANDS_EN[id].name, label);
    assert.match(BRANDS[id].legalName, /hư cấu/);
    assert.match(BRANDS_EN[id].legalName, /fictional/);
    assert.ok(consoleApp.includes(`${id}: '${label}'`), `Console label of ${id}`);
    assert.match(consoleHtml, new RegExp(`data-brand-choice="${id}"[^>]*>\\s*${label}\\s*</button>`));
  }
  // Names, channels, hotlines and the head office address of the real banks the skins were first modelled on.
  const real =
    /\bvib\b|myvib|seabank|sea(?:net|offers|lady|travel)\b|vietcombank|\bvcb\b|digibot|online plus|super card|travel [ée]lite|rewards unlimited|family link|flexcard|1800 ?8180|1900 ?555 ?587|1900 ?545 ?413|Trần Quang Khải|Tran Quang Khai|Pasteur/i;
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src, { recursive: true }).filter((name) => /\.(tsx?|css)$/.test(name));
  assert.ok(files.length > 50);
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(name, src), 'utf8'), real, name);
  for (const text of [consoleApp, consoleHtml, readFileSync(new URL('../index.html', import.meta.url), 'utf8')])
    assert.doesNotMatch(text, real);
});
