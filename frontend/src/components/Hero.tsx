import { useEffect, useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { SITE_TEXT } from '../lib/chatText';
import { prefersReducedMotion } from '../lib/theme';
import { Icon } from './Icon';

export function Hero() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  const slides = data.slides;
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || prefersReducedMotion()) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [paused, slides.length]);

  const go = (d: number) => setIdx((i) => (i + d + slides.length) % slides.length);
  // Switching skins can change the slide count; modulo keeps the active slide valid.
  const current = idx % slides.length;

  return (
    <section
      className="hero"
      aria-roledescription="carousel"
      aria-label={site.heroOffersAria}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="hero-track" style={{ transform: `translateX(-${current * 100}%)` }}>
        {slides.map((s, index) => {
          const activeSlide = index === current;
          return (
            <div
              key={s.tag}
              className={`hero-slide theme-${s.theme}`}
              aria-hidden={!activeSlide || undefined}
              aria-roledescription="slide"
              aria-label={`${index + 1}/${slides.length}`}
            >
              <div className="hero-ambient" aria-hidden="true">
                <span className="hero-orb hero-orb-a" />
                <span className="hero-orb hero-orb-b" />
                <span className="hero-orb hero-orb-c" />
                <span className="hero-grid" />
                <span className="hero-sheen" />
              </div>
              <div className="container hero-inner">
                <div className="hero-text">
                  <span className="hero-tag">{s.tag}</span>
                  <h1>
                    {s.title.split('\n').map((l, i) => (
                      <span key={i}>
                        {l}
                        <br />
                      </span>
                    ))}
                  </h1>
                  <p>{s.desc}</p>
                  <div className="hero-ctas">
                    <a href="#" className="btn btn-orange btn-lg" tabIndex={activeSlide ? undefined : -1}>
                      {s.cta}
                    </a>
                    <a href="#" className="btn btn-ghost btn-lg" tabIndex={activeSlide ? undefined : -1}>
                      {site.heroMore}
                    </a>
                  </div>
                  {data.id === 'blue' ? (
                    <div className="hero-trust" aria-label={site.blueAdvantagesAria}>
                      <span>
                        <Icon name="shield" size={15} /> {site.secure}
                      </span>
                      <span>
                        <Icon name="sparkles" size={15} /> {site.exclusive}
                      </span>
                      <span>
                        <Icon name="headset" size={15} /> {site.support247}
                      </span>
                    </div>
                  ) : null}
                </div>
                <div
                  className="hero-art hero-card-stage"
                  aria-hidden="true"
                  onPointerMove={(event) => {
                    if (!window.matchMedia?.('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches)
                      return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    const x = (event.clientX - rect.left) / rect.width - 0.5;
                    const y = (event.clientY - rect.top) / rect.height - 0.5;
                    event.currentTarget.style.setProperty('--tilt-x', `${(y * -8).toFixed(2)}deg`);
                    event.currentTarget.style.setProperty('--tilt-y', `${(x * 12).toFixed(2)}deg`);
                  }}
                  onPointerLeave={(event) => {
                    event.currentTarget.style.setProperty('--tilt-x', '0deg');
                    event.currentTarget.style.setProperty('--tilt-y', '0deg');
                  }}
                >
                  <div className="hero-art-glow" />
                  <div className="art-circle" />
                  <div className="art-card art-card-1">
                    <span className="chip" />
                    <span className="brand">{data.name}</span>
                    <span className="num">{data.cardNumbers[0]}</span>
                  </div>
                  <div className="art-card art-card-2">
                    <span className="chip" />
                    <span className="brand">{data.name}</span>
                    <span className="num">{data.cardNumbers[1]}</span>
                  </div>
                  <div className="hero-ai-badge">
                    <span className="hero-ai-pulse" />
                    <div>
                      <b>{site.aiAssistant(data.name)}</b>
                      <small>{site.protectedGuard}</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" className="hero-arrow left" onClick={() => go(-1)} aria-label={site.previous}>
        <Icon name="chevronLeft" />
      </button>
      <button type="button" className="hero-arrow right" onClick={() => go(1)} aria-label={site.next}>
        <Icon name="chevronRight" />
      </button>
      <div className="hero-dots">
        {slides.map((s, i) => (
          <button
            key={s.tag}
            type="button"
            className={i === current ? 'active' : ''}
            onClick={() => setIdx(i)}
            aria-label={`Slide ${i + 1}`}
            aria-current={i === current || undefined}
          />
        ))}
      </div>
    </section>
  );
}
