import { Suspense, useEffect, useRef, type MouseEvent } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { AppBanner, News, Products, Promotions, QuickActions } from './components/Sections';
import { BrandProvider, useBrand } from './hooks/useBrand';
import { UiLanguageProvider } from './hooks/useUiLanguage';
import { usePointerGlow } from './hooks/usePointerGlow';
import { useReveal } from './hooks/useReveal';
import { lazyWithReload } from './lib/lazyWithReload';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';
import './styles/polish.css';
import './styles/skin-red.css';
import './styles/skin-blue.css';
import './styles/skin-green.css';
import './styles/chat.css';
import './styles/premium.css';

// Chat widget and its observability panel are split out so the marketing shell paints first.
const ChatWidget = lazyWithReload(() => import('./components/ChatWidget').then((mod) => ({ default: mod.ChatWidget })));

// Chỉ clone giao diện: chặn mọi liên kết giả "#" để không điều hướng.
const blockDeadLinks = (e: MouseEvent) => {
  const a = (e.target as HTMLElement).closest('a');
  if (a && a.getAttribute('href') === '#') e.preventDefault();
};

function Site() {
  const { brand } = useBrand();
  const rootRef = useRef<HTMLDivElement>(null);
  usePointerGlow(rootRef, '.product-card, .promo-card, .news-card, .quick-item, .hero-card-stage');
  useReveal(rootRef);

  useEffect(() => {
    const reveal = () => {
      const fn = (window as typeof window & { __guardlabRevealVeil?: () => void }).__guardlabRevealVeil;
      fn?.();
    };
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(reveal);
    });
    const settle = window.setTimeout(() => document.documentElement.classList.remove('route-arriving'), 700);
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
      window.clearTimeout(settle);
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      document.documentElement.style.setProperty('--scroll-progress', ratio.toFixed(4));
      root?.classList.toggle('is-compact', window.scrollY > 64);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      root?.classList.remove('is-compact');
    };
  }, []);

  // No key on the site root: switching skin must keep the chat widget mounted (open panel, draft input and
  // in-flight turn survive); brand colours flow through the data-brand attribute and CSS variables.
  return (
    <div ref={rootRef} className={`site brand-${brand}`} data-brand={brand} onClick={blockDeadLinks}>
      <div className="scroll-progress" aria-hidden="true" />
      <Header />
      <main>
        <Hero />
        <QuickActions />
        <Products />
        <Promotions />
        <AppBanner />
        <News />
      </main>
      <Footer />
      <ErrorBoundary fallback={null}>
        <Suspense fallback={null}>
          <ChatWidget />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

export default function App() {
  return (
    <UiLanguageProvider>
      <BrandProvider>
        <Site />
      </BrandProvider>
    </UiLanguageProvider>
  );
}
