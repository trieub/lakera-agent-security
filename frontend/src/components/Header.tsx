import { useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { HEADER_TEXT } from '../lib/chatText';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { SiteSettingsMenu } from './SiteSettingsMenu';

export function Header() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const tx = HEADER_TEXT[language];
  const [segment, setSegment] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="topbar">
        <div className="container topbar-inner">
          <div className="segments">
            {data.segments.map((s, i) => (
              <button
                key={i}
                type="button"
                className={i === segment ? 'active' : ''}
                aria-pressed={i === segment}
                onClick={() => setSegment(i)}
              >
                {s}
              </button>
            ))}
          </div>
          <p className="demo-note">{tx.demo}</p>
          <span className="hotline">
            <Icon name="phone" size={14} /> {data.hotline}
          </span>
        </div>
      </div>

      <div className="mainbar">
        <div className="container mainbar-inner">
          <Logo />
          <nav id="site-nav" className={`mainnav ${mobileOpen ? 'open' : ''}`} aria-label={tx.navAria}>
            {data.nav.map((item, itemIndex) => (
              <div className="nav-item" key={itemIndex}>
                <a href="#" className="nav-link">
                  {item.label}
                  {item.groups && <Icon name="chevronDown" size={14} />}
                </a>
                {item.groups && (
                  <div className="mega">
                    <div className="mega-cols">
                      {item.groups.map((g, groupIndex) => (
                        <div key={groupIndex} className="mega-col">
                          <h4>{g.title}</h4>
                          {g.items.map((it, linkIndex) => (
                            <a key={linkIndex} href="#">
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
            <a
              className="icon-btn tool-link"
              href="/poc"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={tx.pocLink}
              title={tx.pocLink}
            >
              <Icon name="flask" size={18} />
            </a>
            <a
              className="icon-btn tool-link"
              href="/console/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={tx.consoleLink}
              title={tx.consoleLink}
            >
              <Icon name="shield" size={18} />
            </a>
            <SiteSettingsMenu />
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
