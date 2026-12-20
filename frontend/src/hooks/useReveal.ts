import { useEffect, type RefObject } from 'react';

const REVEAL_SELECTOR = [
  '.section-head-copy',
  '.quick-item',
  '.product-card',
  '.promo-card',
  '.news-card',
  '.app-text',
  '.phone',
  '.footer-brand',
  '.footer-col',
].join(',');

/** Reveal content as it enters the viewport; everything stays visible for reduced-motion users or old browsers. */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const targets = Array.from(element.querySelectorAll<HTMLElement>(REVEAL_SELECTOR));
    if (!targets.length) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const rootClasses = document.documentElement.classList;
    if (
      reduce ||
      !('IntersectionObserver' in window) ||
      rootClasses.contains('route-arriving') ||
      rootClasses.contains('vt-brand')
    ) {
      targets.forEach((target) => target.classList.add('reveal-in'));
      return;
    }
    targets.forEach((target) => target.classList.add('reveal-up'));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('reveal-in');
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -36px' }
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [root]);
}
