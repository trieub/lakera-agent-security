import { Suspense, useEffect, useRef, type MouseEvent } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { AppBanner, News, Products, Promotions, QuickActions } from './components/Sections';
import { BrandProvider, useBrand } from './hooks/useBrand';
import { GuardProvider } from './hooks/useGuard';
import { UiLanguageProvider } from './hooks/useUiLanguage';
import { usePointerGlow } from './hooks/usePointerGlow';
import { lazyWithReload } from './lib/lazyWithReload';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import './styles.css';
import './styles/polish.css';
import './styles/skin-red.css';
import './styles/skin-blue.css';
import './styles/skin-green.css';
import './styles/chat.css';
import './styles/premium.css';
import './styles/guard-menu.css';
import './styles/lakera-menu.css';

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
  usePointerGlow(rootRef, '.product-card, .quick-item, .hero-card-stage');

  useEffect(() => {
    const reveal = () => {
      const fn = (window as typeof window & { __guardlabRevealPage?: () => void }).__guardlabRevealPage;
      fn?.();
    };
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(reveal);
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, []);

  // No key on the site root: switching skin must keep the chat widget mounted (open panel, draft input and
  // in-flight turn survive); brand colours flow through the data-brand attribute and CSS variables.
  return (
    <div ref={rootRef} className={`site brand-${brand}`} data-brand={brand} onClick={blockDeadLinks}>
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
        <GuardProvider>
          <ToastProvider>
            <Site />
          </ToastProvider>
        </GuardProvider>
      </BrandProvider>
    </UiLanguageProvider>
  );
}
