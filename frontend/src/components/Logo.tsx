import { useBrand } from '../hooks/useBrand';

export function Logo({ light = false }: { light?: boolean }) {
  const { brand, data } = useBrand();
  if (brand === 'red') {
    return (
      <a href="#" className="logo logo-sb" aria-label={`Trang chủ ${data.name}`}>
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
  return (
    <a href="#" className={`logo logo-blue${light ? ' is-light' : ''}`} aria-label={`Trang chủ ${data.name}`}>
      <img
        className="logo-bank-img"
        src={light ? '/blue-logo-white.png' : '/blue-logo.png'}
        alt="Blue"
        width="356"
        height="168"
      />
    </a>
  );
}
