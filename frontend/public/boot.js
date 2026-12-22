/* Loaded by every surface, the Console included. Apply the shared theme/brand preferences before /poc and /console
   paint and run the full-viewport veil transition between them, so switching stays seamless. CSP-safe external script;
   blocked storage or unsupported APIs degrade to a normal navigation. */
/* global location, document, window, Element, URL, localStorage, sessionStorage, matchMedia, setTimeout */
(function () {
  const VEIL_KEY = 'guardlab-route-veil';
  const VEIL_MS = 320;
  const REVEAL_MS = 360;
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

  let incomingVeil = null;
  function revealVeil() {
    if (!incomingVeil) return;
    const veil = incomingVeil;
    incomingVeil = null;
    if (!veil.isConnected) return;
    if (typeof veil.animate === 'function') {
      const anim = veil.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: REVEAL_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      });
      anim.finished.catch(() => {}).finally(() => veil.remove());
      setTimeout(() => veil.remove(), REVEAL_MS + 200);
    } else {
      veil.remove();
    }
  }
  try {
    if (sessionStorage.getItem(VEIL_KEY)) {
      sessionStorage.removeItem(VEIL_KEY);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        incomingVeil = createVeil(palette(theme, brand));
        root.appendChild(incomingVeil);
        window.__guardlabRevealVeil = revealVeil;
        root.classList.add('route-arriving');
        setTimeout(revealVeil, isPocRoute ? 3200 : 2200);
      }
    }
  } catch {
    /* storage blocked */
  }
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    root.querySelectorAll('[data-guardlab-veil]').forEach((el) => el.remove());
    incomingVeil = null;
    try {
      sessionStorage.removeItem(VEIL_KEY);
    } catch {
      /* ignore */
    }
  });

  function isRouteSwitch(from, to) {
    const fromPoc = /^\/poc(\/|$)/.test(from);
    const fromConsole = /^\/console(\/|$)/.test(from);
    const toPoc = /^\/poc(\/|$)/.test(to);
    const toConsole = /^\/console(\/|$)/.test(to);
    return (fromPoc && toConsole) || (fromConsole && toPoc) || ((fromPoc || fromConsole) && to === '/');
  }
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
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname || !isRouteSwitch(location.pathname, url.pathname)) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    try {
      sessionStorage.setItem(VEIL_KEY, '1');
    } catch {
      /* ignore */
    }
    const veil = createVeil(palette(readTheme(), readBrand()));
    root.appendChild(veil);
    const x = event.clientX > 0 ? event.clientX : window.innerWidth / 2;
    const y = event.clientY > 0 ? event.clientY : window.innerHeight / 2;
    const radius = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)));
    let navigated = false;
    const go = () => {
      if (navigated) return;
      navigated = true;
      window.location.href = url.href;
    };
    if (typeof veil.animate === 'function') {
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
    } else {
      go();
    }
  });
})();
