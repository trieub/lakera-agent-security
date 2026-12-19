import { useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { BRAND_OPTIONS } from '../lib/brand';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function Header() {
  const { brand, data, setBrand } = useBrand();
  const [segment, setSegment] = useState(0);
  const [lang, setLang] = useState<'VN' | 'EN'>('VN');
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="demo-strip">
        <span className="demo-note">
          Bản demo giao diện phục vụ thử nghiệm chatbot nội bộ — không phải website chính thức, không có chức năng giao
          dịch.
        </span>
        <div className="brand-switch" role="group" aria-label="Chọn giao diện ngân hàng">
          <span className="brand-switch-label">Giao diện</span>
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
              onClick={() => setLang(lang === 'VN' ? 'EN' : 'VN')}
              aria-label="Chuyển ngôn ngữ giao diện (demo)"
            >
              <Icon name="globe" size={14} /> {lang}
            </button>
          </div>
        </div>
      </div>

      <div className="mainbar">
        <div className="container mainbar-inner">
          <Logo />
          <nav id="site-nav" className={`mainnav ${mobileOpen ? 'open' : ''}`} aria-label="Điều hướng chính">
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
                        <span>Ưu đãi nổi bật</span>
                        <p>{item.promo}</p>
                        <a href="#" className="link-arrow">
                          Xem chi tiết <Icon name="arrowRight" size={14} />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </nav>
          <div className="mainbar-actions">
            <button type="button" className="icon-btn" aria-label="Tìm kiếm">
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
