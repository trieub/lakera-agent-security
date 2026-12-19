import { useEffect, type RefObject } from 'react';

/** Feeds --mx/--my to the surface under the pointer so its edge catches the light. One write per frame, fine
 * pointers only, off for reduced motion. */
export function usePointerGlow(root: RefObject<HTMLElement | null>, selector: string) {
  useEffect(() => {
    const element = root.current;
    if (!element || !window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      frame = 0;
      const surface = (last?.target as Element | null)?.closest?.<HTMLElement>(selector);
      if (!surface || !last) return;
      const rect = surface.getBoundingClientRect();
      surface.style.setProperty('--mx', `${last.clientX - rect.left}px`);
      surface.style.setProperty('--my', `${last.clientY - rect.top}px`);
    };
    const onMove = (event: PointerEvent) => {
      last = event;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    element.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      element.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
    };
  }, [root, selector]);
}
