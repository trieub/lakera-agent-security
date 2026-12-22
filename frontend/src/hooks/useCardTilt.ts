import { useEffect, type RefObject } from 'react';

/** Time for the card to close about two thirds of the gap to the pointer, in ms. */
const FOLLOW = 110;
/** Where the band of light rests on the card, in percent of the band's own width. */
const SHEEN_REST = -13.5;

/**
 * Tilts the stage under the pointer (`selector` inside `root`) as if the card had weight: it eases toward the pointer
 * instead of snapping to every event, and settles flat when the pointer leaves. Reads and writes once per frame and
 * stops when it is at rest. Fine pointers only, off for reduced motion.
 */
export function useCardTilt(root: RefObject<HTMLElement | null>, selector: string) {
  useEffect(() => {
    const element = root.current;
    if (!element || !window.matchMedia?.('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    let previous = 0;
    let stage: HTMLElement | null = null;
    let pointer: { x: number; y: number } | null = null;
    let x = 0;
    let y = 0;
    const step = (now: number) => {
      if (!stage) return;
      let goalX = 0;
      let goalY = 0;
      if (pointer) {
        const rect = stage.getBoundingClientRect();
        goalX = Math.min(0.5, Math.max(-0.5, (pointer.x - rect.left) / rect.width - 0.5));
        goalY = Math.min(0.5, Math.max(-0.5, (pointer.y - rect.top) / rect.height - 0.5));
      }
      const pull = 1 - Math.exp(-Math.min(now - previous, 50) / FOLLOW);
      previous = now;
      x += (goalX - x) * pull;
      y += (goalY - y) * pull;
      const resting = Math.abs(goalX - x) + Math.abs(goalY - y) < 0.002;
      if (resting) {
        x = goalX;
        y = goalY;
      }
      stage.style.setProperty('--tilt-x', `${(y * -8).toFixed(2)}deg`);
      stage.style.setProperty('--tilt-y', `${(x * 12).toFixed(2)}deg`);
      // The light on the card travels against the tilt, as on a real glossy card.
      stage.style.setProperty('--sheen', `${(SHEEN_REST + x * 60).toFixed(2)}%`);
      frame = resting ? 0 : requestAnimationFrame(step);
    };
    const wake = () => {
      if (frame) return;
      previous = performance.now();
      frame = requestAnimationFrame(step);
    };
    const onMove = (event: PointerEvent) => {
      const next = (event.target as Element | null)?.closest?.<HTMLElement>(selector) ?? null;
      if (next) {
        // A new slide brings its own stage: start it flat.
        if (stage && next !== stage) x = y = 0;
        stage = next;
      } else if (!pointer) return;
      pointer = next ? { x: event.clientX, y: event.clientY } : null;
      wake();
    };
    const onLeave = () => {
      if (!pointer) return;
      pointer = null;
      wake();
    };
    element.addEventListener('pointermove', onMove, { passive: true });
    element.addEventListener('pointerleave', onLeave);
    return () => {
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frame);
    };
  }, [root, selector]);
}
