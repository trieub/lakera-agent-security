import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTheme, readTheme } from './lib/theme';
import { readStoredBrand } from './lib/brand';
import { lazyWithReload } from './lib/lazyWithReload';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/fonts.css';
import './styles/tokens.css';

// Route-level code splitting (JS + CSS): the chat page never downloads the POC workbench and vice versa.
const App = lazyWithReload(() => import('./App'));
const PocApp = lazyWithReload(() => import('./poc/PocApp'));

function BootFallback() {
  return (
    <div className="app-boot" role="status" aria-label="Đang tải giao diện…">
      <span className="app-boot-mark" aria-hidden="true" />
      <span className="app-boot-bar" aria-hidden="true" />
    </div>
  );
}

const isPocRoute = /^\/poc(\/|$)/.test(window.location.pathname);
// The dark/light preference only applies to the POC workbench; the customer site keeps its light palette.
if (isPocRoute) {
  applyTheme(readTheme());
  document.documentElement.dataset.brand = readStoredBrand();
  document.body.classList.add('poc-mode');
  const brand = readStoredBrand();
  if (brand === 'red' || brand === 'green') document.body.classList.add(`poc-brand-${brand}`);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={<BootFallback />}>{isPocRoute ? <PocApp /> : <App />}</Suspense>
    </ErrorBoundary>
  </StrictMode>
);
