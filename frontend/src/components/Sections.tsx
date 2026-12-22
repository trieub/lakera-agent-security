import { useRef, useState, type CSSProperties } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useIndicator } from '../hooks/useIndicator';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { SITE_TEXT } from '../lib/chatText';
import { Icon } from './Icon';
import type { IconName } from './Icon';

const APP_FEATURE_ICONS: IconName[] = ['shield', 'exchange', 'piggy', 'bot'];
const STORY_ICONS: IconName[] = ['shield', 'sparkles'];
// Every skin lists the same products in the same order after the card tab: loans, savings, insurance.
const PRODUCT_ICONS: IconName[][] = [
  [],
  ['home', 'car', 'wallet', 'briefcase'],
  ['piggy', 'wallet', 'clock'],
  ['user', 'heart', 'shield'],
];

/** The number an offer is about ("20%"), taken from its title so the voucher never repeats data by hand. */
const offerValue = (title: string) => /(\d+(?:[.,]\d+)?)\s?%/.exec(title)?.[1] ?? null;

export function QuickActions() {
  const { data } = useBrand();
  return (
    <section className="quick container">
      {data.quickActions.map((q, i) => (
        <a key={i} href="#" className="quick-item">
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
  // Which way the shelf moves: new products come in from the side of the tab that was pressed.
  const [shift, setShift] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const thumb = useIndicator(tabsRef, '[aria-selected="true"]', [tab, data, language]);
  const activeTab = data.productTabs[Math.min(tab, data.productTabs.length - 1)];
  return (
    <section className="section section-products">
      <div className="container">
        <div className="section-head">
          <div className="section-head-copy">
            <h2>{site.productsTitle}</h2>
          </div>
          <div className="tabs" role="tablist" aria-label={site.productGroups} ref={tabsRef}>
            {thumb ? (
              <span
                className="tabs-thumb"
                aria-hidden="true"
                data-ready={thumb.ready ? 'true' : 'false'}
                style={{
                  transform: `translate(${thumb.left}px, ${thumb.top}px)`,
                  width: thumb.width,
                  height: thumb.height,
                }}
              />
            ) : null}
            {data.productTabs.map((t, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === tab}
                className={i === tab ? 'active' : ''}
                onClick={() => {
                  setShift(Math.sign(i - tab));
                  setTab(i);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="product-grid" key={tab} style={{ '--shift': shift } as CSSProperties}>
          {activeTab.items.map((p, i) => (
            <article key={`${tab}-${i}`} className="product-card" style={{ '--i': i } as CSSProperties}>
              <div className={`product-visual ${p.tone}`}>
                {p.badge && <span className="badge">{p.badge}</span>}
                {tab === 0 ? (
                  <span className="mini-card" aria-hidden="true">
                    <span className="mini-card-top">
                      <span className="chip" />
                      <span className="contactless">)))</span>
                    </span>
                    <span className="mini-card-brand">{data.name}</span>
                    <span className="mini-card-num">{data.cardNumbers[0]}</span>
                  </span>
                ) : (
                  <span className="product-token" aria-hidden="true">
                    <Icon name={PRODUCT_ICONS[tab]?.[i] ?? 'card'} size={38} />
                  </span>
                )}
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
      </div>
    </section>
  );
}

export function Promotions() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  return (
    <section className="section section-offers">
      <div className="container">
        <div className="section-head">
          <div className="section-head-copy">
            <h2>{site.featuredOffers}</h2>
          </div>
          <a href="#" className="link-arrow">
            {site.viewAll} <Icon name="arrowRight" size={14} />
          </a>
        </div>
        <div className="offer-grid">
          {data.promotions.map((p, i) => {
            const value = offerValue(p.title);
            return (
              <article key={i} className={`offer ${i === 0 ? 'is-lead' : ''}`}>
                <div className="offer-stub" aria-hidden="true">
                  {value ? (
                    <b>
                      {value}
                      <sup>%</sup>
                    </b>
                  ) : (
                    <Icon name="sparkles" size={34} />
                  )}
                </div>
                <div className="offer-body">
                  <h3>{p.title}</h3>
                  <p>{p.date}</p>
                </div>
              </article>
            );
          })}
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
    <section className="app-section container">
      <div className="app-banner app-inner">
        <div className="app-text">
          <span className="hero-tag">{banner.tag}</span>
          <h2>{banner.title}</h2>
          <ul>
            {banner.features.map((feature, i) => (
              <li key={i}>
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
          </div>
        </div>
        <div className="phone-stage" aria-hidden="true">
          <div className="phone">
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
                {banner.phoneTiles.map((x, i) => (
                  <span key={i}>{x}</span>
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
      </div>
    </section>
  );
}

export function News() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  const [lead, ...others] = data.news;
  return (
    <section className="section section-news">
      <div className="container">
        <div className="section-head">
          <div className="section-head-copy">
            <h2>{site.newsEvents}</h2>
          </div>
          <a href="#" className="link-arrow">
            {site.viewAll} <Icon name="arrowRight" size={14} />
          </a>
        </div>
        <div className="story-grid">
          <article className="story is-lead">
            {/* The lead story is the assistant launch: show the product itself, with questions it really answers. */}
            <div className="story-art" aria-hidden="true">
              {data.guestQuickReplies.slice(0, 3).map((reply, i) => (
                <span key={i}>
                  <Icon name={reply.icon} size={16} /> {reply.label}
                </span>
              ))}
              <i>
                <Icon name="bot" size={26} />
              </i>
            </div>
            <div className="story-body">
              <p className="story-meta">
                <b>{lead.cat}</b> <time>{lead.date}</time>
              </p>
              <h3>{lead.title}</h3>
            </div>
          </article>
          {others.map((n, i) => (
            <article key={i} className="story">
              <span className="story-icon" aria-hidden="true">
                <Icon name={STORY_ICONS[i % STORY_ICONS.length]} size={22} />
              </span>
              <div className="story-body">
                <p className="story-meta">
                  <b>{n.cat}</b> <time>{n.date}</time>
                </p>
                <h3>{n.title}</h3>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
