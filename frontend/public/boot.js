/* Loaded by every surface, the Console included. Apply the shared theme/brand preferences before /poc and /console
   paint, and carry the page transition between Chat, POC and Console: the next page opens as a circle from the icon that
   was pressed, like the light/dark switch. CSP-safe external script; blocked storage or unsupported APIs degrade to a
   normal navigation. */
/* global location, document, window, Element, URL, localStorage, sessionStorage, matchMedia, setTimeout */
(function () {
  // Set by the page being left: where the circle starts. Browsers without cross-document view transitions get a veil in
  // the colour of the rail instead: it closes over the old page and fades out on the new one.
  const ROUTE_KEY = 'guardlab-route-origin';
  const nativeTransition = 'PageRevealEvent' in window && 'CSSViewTransitionRule' in window;
  const VEIL_MS = 320;
  const REVEAL_MS = 360;
  const REVEAL_LIMIT_MS = 2500; // a page that cannot load its data is shown anyway
  const root = document.documentElement;
  const isPocRoute = /^\/poc(\/|$)/.test(location.pathname);
  const isConsoleRoute = /^\/console(\/|$)/.test(location.pathname);

  // "Restore defaults" leaves this flag and reloads. Storage is wiped here, before anything reads it, because the page
  // being left still saves its state on the way out. Other open tabs follow through the storage event.
  const RESET_KEY = 'guardlab-reset';
  const KEEP = ['bank-demo-brand', 'guardlab-theme']; // the skin and light/dark on screen survive a reset
  try {
    if (sessionStorage.getItem(RESET_KEY)) {
      for (const storage of [localStorage, sessionStorage]) {
        for (const key of Object.keys(storage)) {
          if (/^(bank|guardlab)-/.test(key) && !KEEP.includes(key)) storage.removeItem(key);
        }
      }
    }
  } catch {
    /* storage blocked */
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== RESET_KEY || !event.newValue) return;
    sessionStorage.setItem(RESET_KEY, '1');
    location.reload();
  });

  function readTheme() {
    try {
      return localStorage.getItem('guardlab-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
  function readBrand() {
    try {
      const value = localStorage.getItem('bank-demo-brand');
      return value === 'red' || value === 'green' ? value : 'blue';
    } catch {
      return 'blue';
    }
  }
  function palette(theme, brand) {
    if (brand === 'red') {
      return theme === 'dark'
        ? 'radial-gradient(130% 38% at 0% 0%, rgba(255, 82, 72, 0.3), transparent 74%), radial-gradient(120% 30% at 100% 100%, rgba(255, 82, 72, 0.18), transparent 76%), #170e10'
        : 'radial-gradient(130% 28% at 0% 0%, rgba(215, 25, 32, 0.1), transparent 72%), radial-gradient(120% 24% at 100% 100%, rgba(255, 107, 53, 0.11), transparent 74%), #fff3f0';
    }
    if (brand === 'green') {
      return theme === 'dark'
        ? 'radial-gradient(130% 38% at 0% 0%, rgba(95, 208, 142, 0.26), transparent 74%), radial-gradient(120% 30% at 100% 100%, rgba(140, 198, 63, 0.16), transparent 76%), #0a1410'
        : 'radial-gradient(130% 28% at 0% 0%, rgba(0, 107, 63, 0.12), transparent 72%), radial-gradient(120% 24% at 100% 100%, rgba(140, 198, 63, 0.14), transparent 74%), #f4f9f4';
    }
    return theme === 'dark'
      ? 'radial-gradient(130% 34% at 0% 0%, rgba(29, 109, 191, 0.48), transparent 74%), radial-gradient(120% 28% at 100% 100%, rgba(29, 109, 191, 0.24), transparent 76%), #081528'
      : 'radial-gradient(130% 34% at 0% 0%, rgba(27, 111, 196, 0.48), transparent 74%), radial-gradient(120% 28% at 100% 100%, rgba(27, 111, 196, 0.24), transparent 76%), #0a2347';
  }
  function createVeil(background) {
    const veil = document.createElement('div');
    veil.dataset.guardlabVeil = '';
    veil.setAttribute('aria-hidden', 'true');
    const s = veil.style;
    s.position = 'fixed';
    s.top = '0';
    s.right = '0';
    s.bottom = '0';
    s.left = '0';
    s.width = '100vw';
    s.height = '100vh';
    s.margin = '0';
    s.padding = '0';
    s.border = '0';
    s.borderRadius = '0';
    s.maxWidth = 'none';
    s.maxHeight = 'none';
    s.zIndex = '2147483647';
    s.pointerEvents = 'none';
    s.background = background;
    s.willChange = 'clip-path, opacity';
    return veil;
  }

  const theme = readTheme();
  const brand = readBrand();
  if (isPocRoute || isConsoleRoute) {
    root.dataset.theme = theme;
    root.dataset.brand = brand;
    root.style.colorScheme = theme;
    const colors =
      brand === 'red'
        ? { dark: '#150d0f', light: '#fff8f6' }
        : brand === 'green'
          ? { dark: '#0a1410', light: '#f4f9f4' }
          : { dark: '#0b1018', light: '#f4f6f9' };
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors[theme]);
  }

  /** Each surface is its own document. */
  function surfaceOf(path) {
    const name = /^\/(poc|console)(\/|$)/.exec(path)?.[1];
    return name || (path === '/' ? 'site' : null);
  }
  function isRouteSwitch(from, to) {
    const a = surfaceOf(from);
    const b = surfaceOf(to);
    return Boolean(a && b && a !== b);
  }
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let origin = null;
  try {
    origin = JSON.parse(sessionStorage.getItem(ROUTE_KEY));
    sessionStorage.removeItem(ROUTE_KEY);
  } catch {
    /* storage blocked */
  }

  // The page says when it is on screen in full (each app calls this once). Until then the old page stays visible.
  let composed = false;
  let incomingVeil = null;
  function revealPage() {
    composed = true;
    root.classList.add('vt-go');
    const veil = incomingVeil;
    incomingVeil = null;
    if (!veil?.isConnected) return;
    if (typeof veil.animate !== 'function') {
      veil.remove();
      return;
    }
    const anim = veil.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: REVEAL_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    });
    anim.finished.catch(() => {}).finally(() => veil.remove());
    setTimeout(() => veil.remove(), REVEAL_MS + 200);
  }
  window.__guardlabRevealPage = revealPage;

  // The styles for .vt-route are in tokens.css (site, POC) and the Console style sheet.
  window.addEventListener('pageswap', (event) => {
    if (!event.viewTransition) return;
    const to = event.activation?.entry?.url;
    if (to && !isRouteSwitch(location.pathname, new URL(to).pathname)) event.viewTransition.skipTransition();
    else root.classList.add('vt-route');
  });
  window.addEventListener('pagereveal', (event) => {
    const transition = event.viewTransition;
    if (!transition) return;
    const { innerWidth: width, innerHeight: height } = window;
    // Back and forward have no pressed icon: start where the icons are.
    const x = origin?.x ?? width - 48;
    const y = origin?.y ?? 28;
    origin = null;
    root.style.setProperty('--vt-x', `${x}px`);
    root.style.setProperty('--vt-y', `${y}px`);
    root.style.setProperty('--vt-r', `${Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y)))}px`);
    root.classList.toggle('vt-go', composed);
    root.classList.add('vt-route');
    if (!composed) {
      root.classList.add('route-arriving');
      setTimeout(revealPage, REVEAL_LIMIT_MS);
    }
    transition.ready.catch(() => {});
    transition.finished.catch(() => {}).finally(() => root.classList.remove('vt-route'));
  });

  // With reduced motion the page being left stores no origin.
  if (origin) {
    root.classList.add('route-arriving');
    if (!nativeTransition) {
      incomingVeil = createVeil(palette(theme, brand));
      root.appendChild(incomingVeil);
      setTimeout(revealPage, REVEAL_LIMIT_MS);
    }
  }
  // Restored from the back/forward cache with the state it was left in.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    root.querySelectorAll('[data-guardlab-veil]').forEach((el) => el.remove());
    root.classList.remove('vt-route');
    origin = null;
    try {
      sessionStorage.removeItem(ROUTE_KEY);
    } catch {
      /* ignore */
    }
  });

  document.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const target = event.target;
    const anchor = target instanceof Element ? target.closest('a[href]') : null;
    if (!anchor || anchor.hasAttribute('download')) return;
    if (anchor.target && anchor.target !== '_self') return;
    const url = new URL(anchor.getAttribute('href'), location.href);
    if (url.origin !== location.origin || !isRouteSwitch(location.pathname, url.pathname)) return;
    if (reducedMotion()) return;
    // The middle of the icon, also for the keyboard.
    const box = anchor.getBoundingClientRect();
    const x = Math.round(box.left + box.width / 2);
    const y = Math.round(box.top + box.height / 2);
    try {
      sessionStorage.setItem(ROUTE_KEY, JSON.stringify({ x, y }));
    } catch {
      /* ignore */
    }
    if (nativeTransition) return;

    event.preventDefault();
    const veil = createVeil(palette(readTheme(), readBrand()));
    root.appendChild(veil);
    const radius = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)));
    let navigated = false;
    const go = () => {
      if (navigated) return;
      navigated = true;
      window.location.href = url.href;
    };
    try {
      veil.style.clipPath = `circle(0px at ${x}px ${y}px)`;
      const anim = veil.animate(
        [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${radius}px at ${x}px ${y}px)` }],
        { duration: VEIL_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      );
      anim.finished.then(go).catch(go);
      setTimeout(go, VEIL_MS + 200);
    } catch {
      go();
    }
  });
})();
