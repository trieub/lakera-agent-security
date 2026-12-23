import { flushSync } from 'react-dom';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; ready: Promise<void> };
};

function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** Run a state update inside a View Transition scoped by a class on <html>; plain update where unsupported. */
export function withViewTransition(className: string, update: () => void) {
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion()) {
    update();
    return;
  }
  const root = document.documentElement;
  root.classList.add(className);
  const transition = doc.startViewTransition(() => flushSync(update));
  // `ready` rejects when the browser skips the animation (hidden tab, rapid navigation); the update still applied.
  transition.ready.catch(() => undefined);
  transition.finished.catch(() => undefined).finally(() => root.classList.remove(className));
}

export type RevealOrigin = { clientX?: number; clientY?: number };

/** Repaint the page as a circle growing from the pointer. Keyboard activation has no position, so it starts at the
 * top-right corner, where the display options live. Used for the skin. */
export function revealFrom(className: string, origin: RevealOrigin | undefined, update: () => void) {
  const x = origin?.clientX && origin.clientX > 0 ? origin.clientX : window.innerWidth - 48;
  const y = origin?.clientY && origin.clientY > 0 ? origin.clientY : 28;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const { style } = document.documentElement;
  style.setProperty('--vt-x', `${x}px`);
  style.setProperty('--vt-y', `${y}px`);
  style.setProperty('--vt-r', `${Math.ceil(r)}px`);
  withViewTransition(className, update);
}
