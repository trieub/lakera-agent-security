import { useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { SITE_TEXT } from '../lib/chatText';
import { Icon } from './Icon';
import type { IconName } from './Icon';

const APP_FEATURE_ICONS: IconName[] = ['shield', 'exchange', 'piggy', 'bot'];
const NEWS_ICONS: IconName[] = ['sparkles', 'shield', 'checks'];

export function QuickActions() {
  const { data } = useBrand();
  return (
    <section className="quick container">
      {data.quickActions.map((q) => (
        <a key={q.label} href="#" className="quick-item">
          <span className="quick-icon">
            <Icon name={q.icon} size={26} />
          </span>
          <span>{q.label}</span>
        </a>
      ))}
    </section>
  );
}

export function Products() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  const [tab, setTab] = useState(0);
  const activeTab = data.productTabs[Math.min(tab, data.productTabs.length - 1)];
  return (
    <section className="section section-products container">
      <div className="section-head">
        <div className="section-head-copy">
          <span className="section-eyebrow">{site.curated}</span>
          <h2>{site.productsTitle}</h2>
        </div>
        <div className="tabs" role="tablist" aria-label={site.productGroups}>
          {data.productTabs.map((t, i) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={i === tab}
              className={i === tab ? 'active' : ''}
              onClick={() => setTab(i)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="product-grid">
        {activeTab.items.map((p) => (
          <article key={p.name} className="product-card">
            <div className={`product-visual ${p.tone}`}>
              {p.badge && <span className="badge">{p.badge}</span>}
              <span className="mini-card">
                <span className="mini-card-top">
                  <span className="chip" />
                  <span className="contactless" aria-hidden="true">
                    )))
                  </span>
                </span>
                <span className="mini-card-brand">{data.name}</span>
                <span className="mini-card-num">{data.cardNumbers[0]}</span>
              </span>
            </div>
            <div className="product-body">
              <h3>{p.name}</h3>
              <p>{p.desc}</p>
              <div className="product-actions">
                <a href="#" className="btn btn-blue btn-sm">
                  {site.register}
                </a>
                <a href="#" className="link-arrow">
                  {site.details} <Icon name="arrowRight" size={14} />
                </a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Promotions() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  return (
    <section className="section section-alt section-promos">
      <div className="container">
        <div className="section-head">
          <div className="section-head-copy">
            <span className="section-eyebrow">{site.limitedOffers}</span>
            <h2>{site.featuredOffers}</h2>
          </div>
          <a href="#" className="link-arrow">
            {site.viewAll} <Icon name="arrowRight" size={14} />
          </a>
        </div>
        <div className="promo-grid">
          {data.promotions.map((p) => (
            <article key={p.title} className="promo-card">
              <div className={`promo-visual ${p.tone}`}>
                <span>%</span>
              </div>
              <div className="promo-body">
                <h3>{p.title}</h3>
                <small>{p.date}</small>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AppBanner() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  const banner = data.appBanner;
  return (
    <section className="app-banner">
      <div className="container app-inner">
        <div className="app-text">
          <span className="hero-tag">{banner.tag}</span>
          <h2>{banner.title}</h2>
          <ul>
            {banner.features.map((feature, i) => (
              <li key={feature}>
                <Icon name={APP_FEATURE_ICONS[i % APP_FEATURE_ICONS.length]} size={18} /> {feature}
              </li>
            ))}
          </ul>
          <div className="store-btns">
            <a href="#" className="store">
              <small>{site.downloadOn}</small>App Store
            </a>
            <a href="#" className="store">
              <small>{site.downloadOn}</small>Google Play
            </a>
            <div className="qr" aria-hidden="true">
              {Array.from({ length: 49 }).map((_, i) => (
                <i key={i} className={(i * 7 + (i % 5)) % 3 === 0 ? 'on' : ''} />
              ))}
            </div>
          </div>
        </div>
        <div className="phone" aria-hidden="true">
          <div className="phone-screen">
            <div className="ps-status">
              <span>9:41</span>
              <span className="ps-status-icons">
                <i />
                <i />
                <i />
              </span>
            </div>
            <div className="ps-head">
              <span>{site.phoneHello}</span>
              <b>{site.phoneGuest}</b>
            </div>
            <div className="ps-balance">
              <small>{site.availableBalance}</small>
              <b>•••••••• VND</b>
            </div>
            <div className="ps-grid">
              {banner.phoneTiles.map((x) => (
                <span key={x}>{x}</span>
              ))}
            </div>
            <div className="ps-banner">
              <span>{site.offers}</span>
              <b>{site.cashback10}</b>
            </div>
            <div className="ps-nav" aria-hidden="true">
              <i className="on" />
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function News() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  return (
    <section className="section section-news container">
      <div className="section-head">
        <div className="section-head-copy">
          <span className="section-eyebrow">{site.infoCorner}</span>
          <h2>{site.newsEvents}</h2>
        </div>
        <a href="#" className="link-arrow">
          {site.viewAll} <Icon name="arrowRight" size={14} />
        </a>
      </div>
      <div className="news-grid">
        {data.news.map((n, i) => (
          <article key={n.title} className="news-card">
            <div className={`news-visual n${i + 1}`}>
              <Icon name={NEWS_ICONS[i % NEWS_ICONS.length]} size={30} />
            </div>
            <div className="news-body">
              <span className="news-cat">{n.cat}</span>
              <h3>{n.title}</h3>
              <small>{n.date}</small>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
