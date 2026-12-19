import { flushSync } from 'react-dom';
import { prefersReducedMotion } from './theme';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; ready: Promise<void> };
};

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
