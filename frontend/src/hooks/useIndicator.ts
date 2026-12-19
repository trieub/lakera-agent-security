import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

interface IndicatorBox {
  left: number;
  top: number;
  width: number;
  height: number;
  ready: boolean;
}

/**
 * Geometry of the active child (`selector`) inside `container`, kept current on resize.
 * Drives sliding thumbs behind tabs/segmented controls. `ready` stays false on the first
 * measurement so the thumb appears in place instead of flying in from the corner.
 */
export function useIndicator(
  container: RefObject<HTMLElement | null>,
  selector: string,
  deps: unknown[]
): IndicatorBox | null {
  const [box, setBox] = useState<IndicatorBox | null>(null);
  const measured = useRef(false);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const measure = () => {
      const el = root.querySelector<HTMLElement>(selector);
      if (!el) {
        setBox(null);
        return;
      }
      const ready = measured.current;
      measured.current = true;
      setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight, ready });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    root.querySelectorAll(':scope > *').forEach((child) => ro.observe(child));
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return box;
}
