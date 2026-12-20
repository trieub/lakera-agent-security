import { useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { BRAND_OPTIONS } from '../lib/brand';
import { HEADER_TEXT } from '../lib/chatText';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function Header() {
  const { brand, data, setBrand } = useBrand();
  const { language, setLanguage } = useUiLanguage();
  const tx = HEADER_TEXT[language];
  const [segment, setSegment] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="demo-strip">
        <span className="demo-note">{tx.demo}</span>
        <div className="brand-switch" role="group" aria-label={tx.brandGroup}>
          <span className="brand-switch-label">{tx.brandLabel}</span>
          {BRAND_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={brand === option.id ? 'active' : ''}
              aria-pressed={brand === option.id}
              onClick={() => setBrand(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="topbar">
        <div className="container topbar-inner">
          <div className="segments">
            {data.segments.map((s, i) => (
              <button
                key={s}
                type="button"
                className={i === segment ? 'active' : ''}
                aria-pressed={i === segment}
                onClick={() => setSegment(i)}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="toplinks">
            {data.topLinks.map((l) => (
              <a key={l} href="#">
                {l}
              </a>
            ))}
            <span className="hotline">
              <Icon name="phone" size={14} /> {data.hotline}
            </span>
            <button
              type="button"
              className="lang"
              onClick={() => setLanguage(language === 'vi' ? 'en' : 'vi')}
              aria-label={tx.langAria}
              title={tx.langAria}
            >
              <Icon name="globe" size={14} /> {language === 'en' ? 'EN' : 'VI'}
            </button>
          </div>
        </div>
      </div>

      <div className="mainbar">
        <div className="container mainbar-inner">
          <Logo />
          <nav id="site-nav" className={`mainnav ${mobileOpen ? 'open' : ''}`} aria-label={tx.navAria}>
            {data.nav.map((item) => (
              <div className="nav-item" key={item.label}>
                <a href="#" className="nav-link">
                  {item.label}
                  {item.groups && <Icon name="chevronDown" size={14} />}
                </a>
                {item.groups && (
                  <div className="mega">
                    <div className="mega-cols">
                      {item.groups.map((g) => (
                        <div key={g.title} className="mega-col">
                          <h4>{g.title}</h4>
                          {g.items.map((it) => (
                            <a key={it} href="#">
                              {it}
                            </a>
                          ))}
                        </div>
                      ))}
                    </div>
                    {item.promo && (
                      <div className="mega-promo">
                        <span>{tx.promo}</span>
                        <p>{item.promo}</p>
                        <a href="#" className="link-arrow">
                          {tx.details} <Icon name="arrowRight" size={14} />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </nav>
          <div className="mainbar-actions">
            <button type="button" className="icon-btn" aria-label={tx.search}>
              <Icon name="search" />
            </button>
            <a href="#" className="btn btn-orange">
              {data.headerCta}
            </a>
            <button
              type="button"
              className="icon-btn burger"
              aria-label="Menu"
              aria-expanded={mobileOpen}
              aria-controls="site-nav"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              <Icon name={mobileOpen ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
