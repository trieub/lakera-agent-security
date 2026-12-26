// Guards the shared left navigation rail contract between the Guardrail Console (/console) and the POC
// workbench (/poc): same width, rhythm, brand tokens and red/green skins so switching surfaces is seamless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
const consoleCss = read('../../backend/console-ui/styles.css');
const consoleHtml = read('../../backend/console-ui/index.html');
const pocShell = read('../src/styles/poc-shell.css');
const pocMotion = read('../src/styles/poc-motion.css');
const pocLight = read('../src/styles/poc-light.css');
const pocSkinRed = read('../src/styles/poc-skin-red.css');
const pocSkinGreen = read('../src/styles/poc-skin-green.css');
const pocHtml = read('../index.html');
const boot = read('../public/boot.js');
const pocApp = read('../src/poc/PocApp.tsx');
const header = read('../src/components/Header.tsx');
const siteMenu = ['components/SiteSettingsMenu.tsx', 'components/Segmented.tsx', 'hooks/useDetailsMenu.ts']
  .map((file) => read(`../src/${file}`))
  .join('\n');
const pageMenu = read('../src/components/PageMenu.tsx');
const premiumCss = read('../src/styles/premium.css');
const chatText = read('../src/lib/chatText.ts');
const heroTsx = read('../src/components/Hero.tsx');
const headerTsx = read('../src/components/Header.tsx');
const sectionsTsx = read('../src/components/Sections.tsx');

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const expectToken = (css, name, value, label) =>
  assert.match(css, new RegExp(`--${escape(name)}:\\s*${escape(value)}`), `${label}: --${name}`);

test('console and POC rails share the same width, padding and control sizes', () => {
  assert.match(pocShell, /--nav-w:\s*232px/);
  assert.match(consoleCss, /grid-template-columns:\s*232px minmax\(0, 1fr\)/);
  assert.doesNotMatch(consoleCss, /grid-template-columns:\s*216px/);
  assert.match(pocShell, /\.poc-nav-inner\s*\{[^}]*padding:\s*14px 12px/);
  assert.match(consoleCss, /\.rail\s*\{[^}]*padding:\s*14px 12px/);
  assert.doesNotMatch(consoleCss, /padding:\s*12px 10px/);
  for (const css of [consoleCss, pocShell]) {
    assert.match(css, /height:\s*40px/, 'nav items are 40px tall');
    assert.match(css, /gap:\s*12px/, 'nav items use a 12px icon gap');
    assert.match(css, /border-radius:\s*8px/, 'nav items share the 8px radius');
    assert.match(css, /width:\s*36px[\s\S]{0,80}height:\s*36px/, 'brand mark is 36px');
  }
  assert.match(consoleCss, /@media \(max-width: 960px\)/);
  assert.match(pocShell, /@media \(max-width: 960px\)/);
});

test('console and POC use identical blue, red and green nav tokens', () => {
  const blueLight = {
    'nav-bg': '#0a2347',
    'nav-ink': '#b9c7dc',
    'nav-faint': '#8799b5',
    'nav-line': 'rgba(255, 255, 255, 0.12)',
    'nav-mark': '#1b6fc4',
    'nav-tip': '#14315c',
  };
  const redLight = {
    'nav-bg': '#fff3f0',
    'nav-ink': '#5d4649',
    'nav-faint': '#876a6e',
    'nav-line': '#f2d9d5',
    'nav-hover': '#ffe9e5',
    'nav-mark': '#d71920',
    'nav-tip': '#2a1a1c',
  };
  const greenLight = {
    'nav-bg': '#043d27',
    'nav-ink': '#c7e2d2',
    'nav-faint': '#8fb6a1',
    'nav-line': 'rgba(255, 255, 255, 0.12)',
    'nav-hover': 'rgba(255, 255, 255, 0.07)',
    'nav-mark': '#0a8a52',
    'nav-tip': '#0b3b28',
  };
  for (const [name, value] of Object.entries(blueLight)) {
    expectToken(pocLight, name, value, 'POC blue light');
    expectToken(consoleCss, name, value, 'Console blue light');
  }
  for (const [name, value] of Object.entries(redLight)) {
    expectToken(pocLight, name, value, 'POC red light');
    expectToken(consoleCss, name, value, 'Console red light');
  }
  for (const [name, value] of Object.entries(greenLight)) {
    expectToken(pocLight, name, value, 'POC green light');
    expectToken(consoleCss, name, value, 'Console green light');
  }
  for (const shared of [
    'rgba(215, 25, 32, 0.1)',
    'rgba(255, 107, 53, 0.11)',
    '#fff3f0',
    '#f2d9d5',
    'rgba(190, 26, 26, 0.35)',
    '#f63c30',
    '#d71920 58%',
    'linear-gradient(135deg, #e0241a, #d71920 65%)',
  ]) {
    assert.ok(consoleCss.includes(shared), `console rail skin includes ${shared}`);
    assert.ok(pocSkinRed.includes(shared), `POC red skin includes ${shared}`);
  }
  for (const shared of [
    'rgba(140, 198, 63, 0.16)',
    'rgba(0, 107, 63, 0.32)',
    '#043d27',
    'linear-gradient(150deg, #a6d95b, #0a8a52 60%)',
    'linear-gradient(135deg, #0a8a52, #006b3f 65%)',
    '0 10px 22px -10px rgba(0, 107, 63, 0.55)',
  ]) {
    assert.ok(consoleCss.includes(shared), `console green rail skin includes ${shared}`);
    assert.ok(pocSkinGreen.includes(shared), `POC green skin includes ${shared}`);
  }
});

test('both surfaces apply the light theme and the shared skin before paint', () => {
  assert.match(consoleHtml, /src="\/boot\.js"/);
  assert.match(pocHtml, /src="\/boot\.js"/);
  assert.match(boot, /if \(isPocRoute \|\| isConsoleRoute\) \{\s*root\.dataset\.theme = 'light';/);
  assert.match(boot, /value === 'red' \|\| value === 'green'/);
  // The colour of the browser's bars is written in three places.
  for (const colour of ['#f4f6f9', '#fff8f6', '#f4f9f4']) {
    for (const source of [boot, read('../src/lib/brand.ts'), read('../../backend/console-ui/app.js')]) {
      assert.ok(source.includes(`'${colour}'`), colour);
    }
  }
});

test('there is one light theme: no switch, no dark rules, and a dark choice saved earlier is ignored', () => {
  const sources = [boot, consoleHtml, consoleCss, read('../../backend/console-ui/app.js'), pocApp, header];
  for (const name of readdirSync(new URL('../src/styles/', import.meta.url)))
    sources.push(read(`../src/styles/${name}`));
  for (const source of sources) {
    assert.doesNotMatch(
      source,
      /data-theme=['"]dark|prefers-color-scheme|color-scheme:\s*dark|toggleTheme|theme-toggle/
    );
    assert.doesNotMatch(source, /guardlab-theme/);
  }
  assert.match(consoleHtml, /<html lang="vi" data-theme="light"/);
});

test('every surface opts in to the page transition and opens as a circle, except with reduced motion', () => {
  const tokens = read('../src/styles/tokens.css');
  const block = (css) =>
    css.slice(css.indexOf('/* Between Chat, POC and Console'), css.indexOf('}', css.indexOf('circle(var(--vt-r)')));
  assert.match(
    tokens,
    /@media \(prefers-reduced-motion: no-preference\) \{\s*@view-transition \{\s*navigation: auto;\s*\}\s*\}/
  );
  assert.match(tokens, /\.vt-route::view-transition-new\(root\) \{\s*animation: route-reveal [^;]*paused;/);
  assert.match(tokens, /\.vt-route\.vt-go::view-transition-new\(root\) \{\s*animation-play-state: running;/);
  assert.ok(consoleCss.includes(block(tokens)), 'the Console has the same rules');
  // Chrome drops the transition when the page is styled once without the opt-in.
  assert.ok(consoleHtml.indexOf('href="./styles.css"') < consoleHtml.indexOf('src="/boot.js"'));
});

test('console content follows the POC shell layout: sticky topbar, 1360px page, large heading', () => {
  const topbar = (css) => {
    const match = css.match(/\.(?:poc-topbar|topbar)\s*\{[^}]*\}/);
    assert.ok(match, 'sticky topbar rule exists');
    return match[0];
  };
  const pocBar = topbar(pocShell);
  const consoleBar = topbar(consoleCss);
  for (const bar of [pocBar, consoleBar]) {
    assert.match(bar, /position:\s*sticky/);
    assert.match(bar, /height:\s*60px/);
  }
  for (const css of [pocShell, consoleCss]) {
    assert.match(css, /max-width:\s*1360px/);
    assert.match(css, /h1\s*\{[^}]*font-size:\s*32px/);
  }
  assert.match(consoleHtml, /class="topbar" id="console-topbar"/);
  assert.match(consoleHtml, /id="view-crumb"/);
});

test('POC skin reveal mirrors console and route arrival waits for the composed shell', () => {
  const reveal =
    /\.vt-theme::view-transition-new\(root\)\s*\{\s*animation:\s*theme-reveal 0\.55s cubic-bezier\(0\.65, 0, 0\.35, 1\)/;
  assert.match(consoleCss, reveal);
  assert.match(pocShell, reveal);
  assert.match(pocShell, /@keyframes theme-reveal/);
  assert.match(pocMotion, /html\.vt-theme\[data-theme\] body\.poc-mode \.poc-nav/);
  assert.match(pocMotion, /html\.vt-theme\[data-theme\] body\.poc-mode \.poc-main/);
  assert.match(pocMotion, /view-transition-name:\s*none;/);
  assert.match(pocMotion, /html\.route-arriving\[data-theme\] body\.poc-mode \.poc-overview/);
  assert.match(boot, /route-arriving/);
  assert.match(pocAPPReveal(pocApp), /if \(loading\) return;/);
  assert.match(pocApp, /classList\.remove\('route-arriving'\)/);
});

function pocAPPReveal(source) {
  return source.slice(source.indexOf('Reveal the workbench'), source.indexOf('After the first route arrival'));
}

test('console settings popover and icon buttons match the POC settings pattern', () => {
  assert.match(consoleCss, /\.settings-panel\s*\{[^}]*width:\s*296px/);
  assert.match(pocShell, /\.poc-menu-panel\s*\{[^}]*width:\s*296px/);
  assert.match(consoleCss, /\.segmented\s*\{[^}]*padding:\s*3px/);
  assert.match(pocShell, /\.poc-segmented\s*\{[^}]*padding:\s*3px/);
  assert.match(consoleCss, /\.topbar \.icon-btn\s*\{[^}]*width:\s*34px/);
  assert.match(pocShell, /\.poc-icon-btn\s*\{[^}]*width:\s*34px/);
  assert.match(consoleHtml, /id="settings-menu"/);
  assert.match(consoleHtml, /data-lang-choice="vi"/);
  assert.match(consoleHtml, /class="seg-thumb"/);
});

test('Chat, POC and the Console share one Page menu in the top bar, not in the rail', () => {
  const bar = consoleHtml.slice(
    consoleHtml.indexOf('class="topbar-actions"'),
    consoleHtml.indexOf('id="settings-menu"')
  );
  assert.match(
    bar,
    /id="page-menu"[\s\S]*?data-i18n-title="page\.group"[\s\S]*?<a href="\/">Chat<\/a>[\s\S]*?<a href="\/poc">POC<\/a>[\s\S]*?<a class="is-active" aria-current="page">Console<\/a>/
  );
  assert.ok(bar.indexOf('id="page-menu"') > 0);
  // The Lakera connection is left of the Guard switch on all three surfaces, and nowhere else.
  assert.ok(bar.indexOf('id="lakera-menu"') > 0 && bar.indexOf('id="lakera-menu"') < bar.indexOf('id="guard-menu"'));
  assert.match(header, /<LakeraMenu[\s\S]*?\/>\s*<GuardMenu \/>\s*<PageMenu/);
  assert.match(pocApp, /\{lakeraMenu\}\s*\{guardSwitch\}\s*\{pageMenu\}/);
  assert.equal(consoleHtml.match(/id="f-(?:apiKey|projectId|platformApiKey|baseUrl)"/g).length, 2);
  const rail = consoleHtml.slice(consoleHtml.indexOf('<header class="rail">'), consoleHtml.indexOf('<main'));
  assert.doesNotMatch(rail, /href="\/(?:poc)?"/);
  assert.doesNotMatch(header, /href="\/poc"|href="\/console\/"|name="flask"|name="gear"/);
  assert.doesNotMatch(pocApp, /poc-icon-btn[^>]*href="\/"|href="\/console\/"|name="gear"/);
  assert.doesNotMatch(pocApp, /desktopOnly: true[^\n]*\/console|id: 'console'/);
  // The same tab, so the shared page transition runs (boot.js skips links with a target).
  assert.doesNotMatch(bar, /target=/);
});

test('chat display options reuse the POC/Console brand and language popover pattern', () => {
  assert.match(header, /<PageMenu[\s\S]*?\/>\s*<SiteSettingsMenu \/>/);
  assert.doesNotMatch(header, /brand-switch/);
  assert.doesNotMatch(header, /className="lang"/);
  assert.doesNotMatch(siteMenu, /PageLinks|is-page|pageLabel|pageGroup/);
  assert.match(siteMenu, /site-settings-panel/);
  assert.match(siteMenu, /site-segmented/);
  assert.match(siteMenu, /languageLabel/);
  assert.match(premiumCss, /\.site-settings-panel\s*\{[^}]*width:\s*296px/);
  assert.match(premiumCss, /\.site-segmented\s*\{[^}]*padding:\s*3px/);
  assert.match(premiumCss, /\.site-seg-thumb\s*\{/);
  assert.match(chatText, /languageLabel: 'Ngôn ngữ'/);
  assert.match(chatText, /settings: 'Display options'/);
});

test('the Page menu of all three pages uses the same links outside the display options', () => {
  const pages = read('../src/lib/pages.ts');
  const options = [...pages.matchAll(/label: '([^']+)', href: '([^']+)'/g)].map(([, label, href]) => [label, href]);
  assert.deepEqual(options, [
    ['Chat', '/'],
    ['POC', '/poc'],
    ['Console', '/console/'],
  ]);
  const menu = consoleHtml.match(/id="page-menu"[\s\S]*?<\/details>/)[0];
  assert.deepEqual(
    [...menu.matchAll(/<a([^>]*)>([^<]+)<\/a>/g)].map(([, attributes, label]) => [label, attributes.trim()]),
    [
      ['Chat', 'href="/"'],
      ['POC', 'href="/poc"'],
      ['Console', 'class="is-active" aria-current="page"'],
    ]
  );
  assert.match(pageMenu, /<PageLinks current=\{current\} \/>/);
  assert.match(header, /<PageMenu[\s\S]*?current="chat"/);
  assert.match(pocApp, /<PageMenu[\s\S]*?current="poc"/);
  assert.doesNotMatch(consoleHtml.match(/id="settings-menu"[\s\S]*?<\/details>/)[0], /is-page|<a /);
  assert.doesNotMatch(siteMenu, /is-page|<PageLinks/);
  assert.doesNotMatch(pocApp.match(/<PocMenu [\s\S]*?<\/PocMenu>/)[0], /is-page|<PageLinks/);
});

test('assistant panel keeps a compact layout and text scale matching the site', () => {
  const chatCss = read('../src/styles/chat.css');
  assert.match(chatCss, /\.chat-panel\s*\{[^}]*width:\s*408px/);
  assert.match(chatCss, /\.bubble\s*\{[^}]*font-size:\s*13\.5px/);
  assert.match(chatCss, /\.bubble\s*\{[^}]*line-height:\s*1\.6/);
  assert.match(premiumCss, /\.chat-greeting h2\s*\{[^}]*font-size:\s*20px/);
  assert.match(chatCss, /\.quick-reply\s*\{[^}]*font-size:\s*12px/);
  assert.match(chatCss, /\.chat-input textarea\s*\{[^}]*font-size:\s*13\.5px/);
  assert.match(chatCss, /\.chat-settings select\s*\{[^}]*height:\s*34px/);
  assert.match(premiumCss, /\.site\[data-brand\] \.chat-title b\s*\{[^}]*font-size:\s*14px/);
  const widget = read('../src/components/ChatWidget.tsx');
  assert.match(widget, /className="chat-user-inline"/);
  assert.doesNotMatch(widget, /chat-user-chip/);
});

test('changing language only saves the language preference, never the brand', () => {
  const useBrand = read('../src/hooks/useBrand.tsx');
  const setterAt = useBrand.indexOf('const setBrand = useCallback');
  const writeAt = useBrand.indexOf('localStorage.setItem(BRAND_STORAGE_KEY, next)');
  const valueAt = useBrand.indexOf('const value = useMemo');
  assert.ok(setterAt >= 0 && writeAt > setterAt && writeAt < valueAt, 'brand writes only in the explicit setter');
  assert.equal((useBrand.match(/localStorage\.setItem\(BRAND_STORAGE_KEY/g) || []).length, 1);
  assert.match(useBrand, /useEffect\(\(\) => \{\s*document\.title = data\.pageTitle;\s*\}, \[data\.pageTitle\]\);/);
  assert.doesNotMatch(useBrand, /\[brand,\s*data\.pageTitle\]/);
  const useUiLanguage = read('../src/hooks/useUiLanguage.tsx');
  assert.doesNotMatch(useUiLanguage, /BRAND_STORAGE_KEY|bank-demo-brand/);
  const consoleApp = read('../../backend/console-ui/app.js');
  const initLanguage = consoleApp.slice(
    consoleApp.indexOf('function initLanguage()'),
    consoleApp.indexOf('// Sliding tab thumb')
  );
  assert.doesNotMatch(initLanguage, /BRAND_KEY|bank-demo-brand|applyBrand/);
  const pocLanguageSync = /Keep the shared language key[\s\S]*?\]\);/;
  assert.doesNotMatch(
    read('../src/hooks/usePocStorage.ts').match(pocLanguageSync)[0],
    /BRAND_STORAGE_KEY|bank-demo-brand/
  );
});

test('chat display options sit above an open chat panel and skin changes keep the chat mounted', () => {
  const chatPanelZ = Number(/\.site\[data-brand\] \.chat-panel\s*\{[^}]*z-index:\s*(\d+)/.exec(premiumCss)?.[1]);
  const openHeaderZ = Number(
    /\.site\[data-brand\]:has\(\.site-settings\[open\], \.guard-menu\.is-open\) \.site-header\s*\{[^}]*z-index:\s*(\d+)/.exec(
      premiumCss
    )?.[1]
  );
  assert.ok(chatPanelZ >= 90, 'chat panel keeps its elevated layer');
  assert.ok(openHeaderZ > chatPanelZ, 'open display options render above the chat panel');
  const app = read('../src/App.tsx');
  assert.doesNotMatch(app, /<div[^>]*key=\{brand\}/, 'skin switch must not remount the site root');
  assert.match(app, /<ChatWidget\s*\/>/);
  assert.match(siteMenu, /closeMenu\(true\)/);
  assert.match(siteMenu, /querySelector\('summary'\)\?\.focus\(\)/);
  const widget = read('../src/components/ChatWidget.tsx');
  assert.match(widget, /setSettingsOpen\(false\);\s*setGatewayOpen\(true\)/);
});

test('console panels keep full-width radio rows, and the page has no second list of the same values', () => {
  assert.match(consoleCss, /\.set-row:has\(\.choices\)\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(consoleCss, /\.card-head\s*\{[^}]*border-radius:\s*14px 14px 0 0/);
  assert.doesNotMatch(consoleHtml, /readiness-item|id="rd-/);
});

test('the system prompt switch applies at once, outside the Lakera form, and only the Console has it', () => {
  const form = consoleHtml.slice(consoleHtml.indexOf('<form id="config-form"'), consoleHtml.indexOf('</form>'));
  assert.doesNotMatch(form, /f-systemPrompt|f-thinkLevel/);
  assert.match(consoleHtml, /id="f-thinkLevel" aria-describedby="think-note"/);
  assert.match(consoleHtml, /id="f-systemPrompt"[\s\S]*?aria-describedby="prompt-note"/);
  const consoleApp = read('../../backend/console-ui/app.js');
  const pocText = read('../src/lib/pocText.ts');
  assert.match(consoleApp, /toàn hệ thống: Chat, POC và agent A2A/);
  assert.match(consoleApp, /whole system: Chat, POC and the A2A agent/);
  assert.doesNotMatch(pocText, /Nạp system prompt|Load system prompt/);
});

test('chat reserves stable text slots so switching language barely shifts layout', () => {
  assert.match(premiumCss, /\.site\[data-brand\] \.hero h1\s*\{[^}]*min-height:\s*2\.28em/);
  assert.match(premiumCss, /\.site\[data-brand\] \.footer-name\s*\{[^}]*min-height:\s*2\.9em/);
  assert.match(premiumCss, /\.site\[data-brand\] \.product-body p\s*\{[^}]*min-height:\s*calc\(1\.65em \* 3\)/);
  assert.match(premiumCss, /\.site\[data-brand\] \.quick-item\s*\{[^}]*min-height:\s*(?:94|112|116)px/);
  assert.match(premiumCss, /\.site\[data-brand\] \.mainbar-actions \.btn-orange\s*\{[^}]*min-width:\s*166px/);
});

test('chat keys stay stable across language switches to avoid remount flicker', () => {
  assert.doesNotMatch(heroTsx, /key=\{s\.tag\}/);
  assert.doesNotMatch(headerTsx, /key=\{item\.label\}/);
  assert.doesNotMatch(headerTsx, /key=\{g\.title\}/);
  assert.doesNotMatch(sectionsTsx, /key=\{q\.label\}/);
  assert.doesNotMatch(sectionsTsx, /key=\{p\.name\}/);
  assert.doesNotMatch(sectionsTsx, /key=\{p\.title\}/);
  assert.doesNotMatch(sectionsTsx, /key=\{n\.title\}/);
});

test('press feedback and the skin reveal are shared by all three surfaces', () => {
  const consoleApp = read('../../backend/console-ui/app.js');
  assert.match(consoleApp, /revealFrom\(event, commit\)/);
  assert.match(pocApp, /revealFrom\('vt-theme', event, \(\) => onBrandChange\(id\)\)/);
  assert.match(siteMenu, /revealFrom\('vt-brand', event, \(\) => setBrand\(option\.id\)\)/);
  assert.match(premiumCss, /\.vt-brand::view-transition-new\(root\)/);
  assert.match(consoleCss, /scale\(0\.97\)/);
  assert.match(premiumCss, /scale\(0\.97\)/);
  assert.match(pocMotion, /scale\(0\.97\)/);
  assert.match(consoleCss, /--seg-thumb|\.seg-thumb\[data-ready='true'\]/);
});

test('frontend entry preloads the critical self-hosted font files', () => {
  const fontsCss = readFileSync(new URL('../src/styles/fonts.css', import.meta.url), 'utf8');
  for (const subset of ['vietnamese', 'latin']) {
    assert.ok(pocHtml.includes(`rel="preload" href="/fonts/inter/inter-${subset}.woff2"`));
  }
  // The site, POC and Console use the same files, and each of them exists.
  for (const css of [fontsCss, consoleCss]) {
    const files = [...css.matchAll(/url\('(\/fonts\/[^']+)'\)/g)].map((match) => match[1]);
    // The last matching block wins: Vietnamese after latin-ext, or Vietnamese text loads the large latin-ext file.
    assert.deepEqual(files, [
      '/fonts/inter/inter-latin-ext.woff2',
      '/fonts/inter/inter-vietnamese.woff2',
      '/fonts/inter/inter-latin.woff2',
    ]);
    for (const file of files) assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)), file);
  }
});

test('customer chat never surfaces raw gateway errors in its outage banner', () => {
  const widget = readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8');
  assert.match(widget, /tx\.serviceUnavailable\(brand\.hotline\)/);
  assert.doesNotMatch(widget, /setStatusMsg\([^;]*d\.error/);
});

test('Chat and POC share one Guard control, the Console has the same one, and a case can override the POC mode', () => {
  const guardSwitch = pocApp.match(/const guardSwitch = \([\s\S]*?\n {2}\);/)[0];
  assert.match(guardSwitch, /<GuardSwitch\s/);
  assert.match(guardSwitch, /onToggle=\{\(\) => changeGuard\(\{ mode: mode === 'on' \? 'off' : 'on' \}\)\}/);
  assert.match(guardSwitch, /onMode=\{\(next\) => void changeGuard\(\{ guardMode: next \}\)\}/);
  assert.match(read('../src/components/GuardMenu.tsx'), /<GuardSwitch\s/);
  assert.match(pocApp, /setGuardMode\(caseId, next === pocGuardMode \? null : next\)/);
  assert.match(pocApp, /\{lakeraMenu\}\s*\{guardSwitch\}\s*\{pageMenu\}\s*\{settingsMenu\}/);
  assert.match(consoleHtml, /id="guard-menu"[\s\S]*?data-mode-choice="enforce"[\s\S]*?data-mode-choice="monitor"/);
  assert.doesNotMatch(consoleHtml, /name="mode"/, 'one place for the mode');
});

test('changing the mode of a POC case moves nothing', () => {
  const detail = read('../src/poc/PocDetail.tsx');
  const block = detail.match(/className=\{`poc-guard-mode[\s\S]*?<\/PocSegmented>/)[0];
  // Texts of different length belong in the tooltip, and with POC on Guard OFF the choice stays: it switches Guard on
  // for this case.
  assert.doesNotMatch(block, />\s*\{[^}]*t\.guardMode\.(own|follows)/);
  assert.match(block, /disabled=\{props\.busy \|\| props\.runDisabled\}/);
  assert.match(detail, /\{testCase\.runnable \? \(/);
  assert.match(pocShell, /\.poc-row-sub\s*\{[^}]*height:\s*18px/);
});

test('Lakera and Guard of the chat sit first among the header icons, and the Assistant has no switch of its own', () => {
  assert.match(header, /className="site-tools">\s*<LakeraMenu\s+surface="chat"[^/]*\/>\s*<GuardMenu \/>\s*<PageMenu/);
  const widget = read('../src/components/ChatWidget.tsx');
  assert.doesNotMatch(widget, /chat-guard-mode|value="enforce"|value="monitor"/);
  assert.equal((widget.match(/guardMode: guard\.requested,/g) || []).length, 2, 'messages and uploads send the choice');
  assert.match(read('../src/lib/chatConfig.ts'), /guardMode: 'bank-demo-guard-mode'/);
});

test('the assistant has a Scope Guard shield to the right of the Demo switch, on by default', () => {
  const widget = read('../src/components/ChatWidget.tsx');
  const demoAt = widget.indexOf('id="chat-demo"');
  const scopeAt = widget.indexOf('id="chat-scope-guard"');
  assert.ok(demoAt > 0 && scopeAt > demoAt, 'Scope Guard is right of Demo');
  const block = widget.slice(scopeAt, scopeAt + 600);
  assert.match(block, /role="switch"/);
  assert.match(block, /aria-checked=\{scopeGuard\}/);
  assert.match(block, /scopeGuard \? 'shield' : 'shieldOff'/);
  assert.match(widget, /readStoredScopeGuard[\s\S]*?!== 'off'/);
  assert.match(read('../src/lib/chatConfig.ts'), /scopeGuard: 'bank-demo-scope-guard'/);
  assert.match(read('../src/lib/chatStream.ts'), /scopeGuard,/);
  assert.match(read('../src/styles/premium.css'), /\.chat-scope\.is-on/);
});

test('restore defaults: the boot script wipes app storage only, and only when asked', () => {
  const wipe = boot.match(/const RESET_KEY = [\s\S]*?\n {2}\}\);/)[0];

  const storage = (entries) => {
    const target = { ...entries };
    Object.defineProperties(target, {
      getItem: { value: (key) => target[key] ?? null },
      setItem: { value: (key, value) => void (target[key] = value) },
      removeItem: { value: (key) => void delete target[key] },
    });
    return target;
  };
  const run = (session) => {
    const local = storage({
      'guardlab-theme': 'dark', // from a version that had a dark theme
      'bank-demo-brand': 'red',
      'guardlab-language': 'en',
      'bank-poc-dashboard-v6': '{}',
      other: 'keep',
    });
    let onStorage;
    let reloads = 0;
    runInNewContext(wipe, {
      localStorage: local,
      sessionStorage: session,
      window: { addEventListener: (_type, handler) => (onStorage = handler) },
      location: { reload: () => (reloads += 1) },
    });
    return { local, onStorage, reloads: () => reloads };
  };
  assert.equal(run(storage({})).local['guardlab-language'], 'en');
  const flagged = storage({ 'guardlab-reset': '1', 'bank-demo-session': 'x' });
  const reset = run(flagged);
  // The skin on screen is kept; everything else of the app goes.
  assert.deepEqual({ ...reset.local }, { 'bank-demo-brand': 'red', other: 'keep' });
  assert.deepEqual(Object.keys(flagged), []);
  // Another tab: follows the announcement, ignores the key being cleaned up.
  reset.onStorage({ key: 'guardlab-reset', newValue: null });
  assert.equal(reset.reloads(), 0);
  reset.onStorage({ key: 'guardlab-reset', newValue: '1' });
  assert.equal(reset.reloads(), 1);
  assert.equal(flagged['guardlab-reset'], '1');
});

test('restore defaults: an icon beside the display options in Chat, POC and Console', () => {
  assert.match(
    pocApp,
    /\{settingsMenu\}\s*<button[^<]*className="poc-icon-btn is-danger"[^<]*factoryReset\(\)[^<]*<Icon name="trash"/
  );
  assert.doesNotMatch(pocApp.match(/<PocMenu [\s\S]*?<\/PocMenu>/)[0], /factoryReset/);
  assert.match(header, /<SiteSettingsMenu \/>\s*<RestoreDefaultsButton \/>/);
  assert.match(consoleHtml, /<\/details>\s*<button\s+id="reset-btn"[^>]*data-i18n-title="reset\.action"/);
  assert.doesNotMatch(consoleHtml.match(/id="settings-menu"[\s\S]*?<\/details>/)[0], /reset/);
  assert.match(read('../src/components/RestoreDefaultsButton.tsx'), /className="icon-btn is-danger"/);
});

test('the header tools of Chat have the size and place of those in POC and the Console', () => {
  const rule = (css, selector) => css.slice(css.indexOf(`${selector} {`)).match(/\{([^}]*)\}/)[1];
  const value = (block, name) => block.match(new RegExp(`(?:^|\\s)${name}:\\s*([^;]+);`))[1];
  const surfaces = {
    chat: [
      '.site[data-brand] .site-header .icon-btn',
      '.site-tools',
      '.site-settings-panel',
      '.guard-menu .site-settings-panel',
    ],
    poc: ['.poc-icon-btn', '.poc-topbar-actions', '.poc-menu-panel', '.guard-menu .poc-menu-panel'],
    console: ['.topbar .icon-btn', '.topbar-actions', '.settings-panel', '.guard-menu .settings-panel'],
  };
  const css = { chat: premiumCss, poc: pocShell, console: consoleCss };
  const measure = (name) => {
    const [button, row, panel, guard] = surfaces[name].map((selector) => rule(css[name], selector));
    return {
      button: ['width', 'height', 'border-radius'].map((key) => value(button, key)),
      gap: value(row, 'gap'),
      panel: ['top', 'right', 'width', 'padding', 'gap', 'border-radius'].map((key) => value(panel, key)),
      guard: ['width', 'padding'].map((key) => value(guard, key)),
      gutter: css[name].match(/--gutter:\s*([^;]+);/)[1],
    };
  };
  assert.deepEqual(measure('chat'), measure('console'));
  assert.deepEqual(measure('poc'), measure('console'));
  assert.match(premiumCss, /--mainbar-h:\s*60px/);
  assert.match(
    rule(premiumCss, '.site[data-brand] .mainbar-inner'),
    /height:\s*var\(--mainbar-h\)[\s\S]*padding:\s*0 var\(--gutter\)/
  );
});

// Beside the menu the log is much narrower than the window: results broke into "Cho / phé / p" and the ID was cut off.
test('the Console log follows the width of its card, and a result never breaks inside a word', () => {
  assert.match(consoleCss, /\.events-card\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(consoleCss, /td \.badge\s*\{[^}]*white-space:\s*nowrap/);
  const cards = consoleCss.slice(consoleCss.indexOf('@container (max-width: 760px)'));
  assert.match(cards, /\.events-card thead\s*\{[^}]*display:\s*none/);
});

// A password field next to a text field looks like a sign-up form: extensions then cover it with "New email alias".
test('no surface has a password field, and every text field tells password managers to stay away', () => {
  const sources = readdirSync(new URL('../src', import.meta.url), { recursive: true })
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => [name, read(`../src/${name}`)]);
  for (const [name, text] of [...sources, ['Console', consoleHtml]]) {
    assert.doesNotMatch(text, /type="password"/, name);
    const fields = text.split(/<(?=input\b|textarea\b)/).slice(1);
    for (const field of fields) {
      if (/^input/.test(field) && !/^[^<]*?type="(?:text|search)"/.test(field)) continue;
      assert.match(field, /^(?:input|textarea)\s+(?:\{\.\.\.NO_AUTOFILL\}|autocomplete="off"\s+data-1p-ignore)/, name);
    }
  }
  const [shared, page] = [read('../src/lib/noAutofill.ts'), consoleHtml];
  for (const text of [shared, page])
    for (const name of ['data-1p-ignore', 'data-bwignore', 'data-lpignore', 'data-protonpass-ignore', 'data-form-type'])
      assert.ok(text.includes(name), name);
  for (const css of [consoleCss, read('../src/styles/lakera-menu.css')]) {
    assert.match(css, /\.secret-input \{\s*-webkit-text-security: disc/, 'the key stays hidden');
  }
});
