import { useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useGuard } from '../hooks/useGuard';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { HEADER_TEXT } from '../lib/chatText';
import { GuardMenu } from './GuardMenu';
import { Icon } from './Icon';
import { LakeraMenu } from './LakeraMenu';
import { Logo } from './Logo';
import { PageMenu } from './PageMenu';
import { RestoreDefaultsButton } from './RestoreDefaultsButton';
import { Segmented } from './Segmented';
import { SiteSettingsMenu } from './SiteSettingsMenu';
import { useNotify } from './Toast';

export function Header() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const tx = HEADER_TEXT[language];
  const guard = useGuard();
  const notify = useNotify();
  const [segment, setSegment] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <header className="site-header">
        <div className="mainbar">
          <div className="mainbar-inner">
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
              <button type="button" className="icon-btn site-search" aria-label={tx.search}>
                <Icon name="search" size={18} />
              </button>
              <a href="#" className="btn btn-orange">
                {data.headerCta}
              </a>
              {/* Same size and place as in the top bar of POC and the Console. */}
              <div className="site-tools">
                <LakeraMenu
                  surface="chat"
                  language={language}
                  buttonClass="icon-btn"
                  menuClass="site-settings"
                  panelClass="site-settings-panel"
                  notify={notify}
                  onChange={() => void guard.reload()}
                />
                <GuardMenu />
                <PageMenu
                  current="chat"
                  label={tx.pageGroup}
                  rowLabel={tx.pageLabel}
                  buttonClass="icon-btn"
                  menuClass="site-settings"
                  panelClass="site-settings-panel"
                  rowClass="site-settings-row is-page"
                  labelClass="site-settings-label"
                  segmented={(children, open) => (
                    <Segmented label={tx.pageGroup} activeKey="chat" open={open}>
                      {children}
                    </Segmented>
                  )}
                />
                <SiteSettingsMenu />
                <RestoreDefaultsButton />
              </div>
            </div>
          </div>
        </div>
      </header>
      <div className="topbar" role="region" aria-label={tx.demoLabel}>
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
    </>
  );
}
