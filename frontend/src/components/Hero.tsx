import { useEffect, useRef, useState } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useCardTilt } from '../hooks/useCardTilt';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { SITE_TEXT } from '../lib/chatText';

export function Hero() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const site = SITE_TEXT[language];
  const slides = data.slides;
  const [idx, setIdx] = useState(0);
  const heroRef = useRef<HTMLElement>(null);
  useCardTilt(heroRef, '.hero-slide.is-active .hero-card-stage');

  // Out of sight, the timer rests: no work for the browser, and nobody comes back to a different slide.
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => hero.toggleAttribute('data-away', !entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  // Switching skins can change the slide count; modulo keeps the active slide valid.
  const current = idx % slides.length;

  return (
    <section className="hero" ref={heroRef} aria-roledescription="carousel" aria-label={site.heroOffersAria}>
      <div className="hero-track">
        {slides.map((s, index) => {
          const activeSlide = index === current;
          return (
            <div
              key={index}
              className={`hero-slide theme-${s.theme} ${activeSlide ? 'is-active' : ''}`}
              aria-hidden={!activeSlide || undefined}
              aria-roledescription="slide"
              aria-label={`${index + 1}/${slides.length}`}
            >
              <div className="container hero-inner">
                <div className="hero-text">
                  <span className="hero-tag">{s.tag}</span>
                  <h1>
                    {s.title.split('\n').map((line, i) => (
                      <span key={i} className="hero-line">
                        <span>{line} </span>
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
                </div>
                <div className="hero-art hero-card-stage" aria-hidden="true">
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
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {/* The active bar fills while its slide is on show and turns the page when it is full. CSS pauses it on hover,
          on focus and out of sight, and drops it for reduced motion, so the bar and the slide can never disagree. */}
      <div className="hero-dots">
        {slides.map((_, i) => (
          <button
            key={i}
            type="button"
            className={i === current ? 'active' : ''}
            onClick={() => setIdx(i)}
            aria-label={`Slide ${i + 1}`}
            aria-current={i === current || undefined}
          >
            <i onAnimationEnd={() => setIdx((current + 1) % slides.length)} />
          </button>
        ))}
      </div>
    </section>
  );
}
