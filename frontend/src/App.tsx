import { lazy, Suspense, type MouseEvent } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { AppBanner, News, Products, Promotions, QuickActions } from './components/Sections';
import { BrandProvider, useBrand } from './hooks/useBrand';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';
import './styles/polish.css';
import './styles/red.css';
import './styles/blue.css';

// Chat widget and its observability panel are split out so the marketing shell paints first.
const ChatWidget = lazy(() => import('./components/ChatWidget').then((mod) => ({ default: mod.ChatWidget })));

// Chỉ clone giao diện: chặn mọi liên kết giả "#" để không điều hướng.
const blockDeadLinks = (e: MouseEvent) => {
  const a = (e.target as HTMLElement).closest('a');
  if (a && a.getAttribute('href') === '#') e.preventDefault();
};

function Site() {
  const { brand } = useBrand();
  return (
    <div key={brand} className={`site brand-${brand}`} data-brand={brand} onClick={blockDeadLinks}>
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
    <BrandProvider>
      <Site />
    </BrandProvider>
  );
}
