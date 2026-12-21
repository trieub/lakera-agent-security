import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { SITE_TEXT } from '../lib/chatText';

export function Logo({ light = false }: { light?: boolean }) {
  const { brand, data } = useBrand();
  const { language } = useUiLanguage();
  const homeLabel = `${SITE_TEXT[language].homeAria} ${data.name}`;
  if (brand === 'red') {
    return (
      <a href="#" className="logo logo-sb" aria-label={homeLabel}>
        <svg className="logo-sb-mark" viewBox="0 0 48 48" aria-hidden="true">
          <rect width="48" height="48" rx="10" fill="#d71920" />
          <circle cx="24" cy="24" r="17" fill="none" stroke="#fff" strokeWidth="2.4" />
          <path
            d="M12 24h24M24 12v24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </svg>
        <span className="logo-sb-word">Pink</span>
      </a>
    );
  }
  if (brand === 'green') {
    return (
      <a href="#" className={`logo logo-green${light ? ' is-light' : ''}`} aria-label={homeLabel}>
        <svg className="logo-green-mark" viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="green-logo-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#8cc63f" />
              <stop offset="0.55" stopColor="#0a8a52" />
              <stop offset="1" stopColor="#005030" />
            </linearGradient>
          </defs>
          <path
            fillRule="evenodd"
            fill="url(#green-logo-gradient)"
            d="M12 12h24v24H12Z"
          />
        </svg>
        <span className="logo-green-word">Green</span>
      </a>
    );
  }
  return (
    <a href="#" className={`logo logo-blue${light ? ' is-light' : ''}`} aria-label={homeLabel}>
      <img
        className="logo-blue-img"
        src={light ? '/logo-blue-white.png' : '/logo-blue.png'}
        alt="Blue"
        width="356"
        height="168"
      />
    </a>
  );
}
