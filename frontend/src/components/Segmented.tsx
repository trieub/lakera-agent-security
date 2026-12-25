import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type SegmentedProps = { label: string; activeKey: string; open: boolean; children: ReactNode };

/** POC-style segmented control whose raised thumb glides to the active option. */
export function Segmented({ label, activeKey, open, children }: SegmentedProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !open) {
      setThumb(null);
      return;
    }
    const active = root.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="page"]');
    if (!active) {
      setThumb(null);
      return;
    }
    const next = {
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    };
    setThumb((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next
    );
  }, [activeKey, open]);
  return (
    <div className="site-segmented" role="group" aria-label={label} ref={ref}>
      {thumb ? (
        <span
          className="site-seg-thumb"
          aria-hidden="true"
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: thumb.width,
            height: thumb.height,
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
