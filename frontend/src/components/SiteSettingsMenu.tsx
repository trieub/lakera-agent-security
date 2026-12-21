import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { BRAND_OPTIONS } from '../lib/brand';
import { HEADER_TEXT } from '../lib/chatText';
import { withViewTransition } from '../lib/viewTransition';
import { Icon } from './Icon';

type SegmentedProps = { label: string; activeKey: string; open: boolean; children: ReactNode };

/** POC-style segmented control whose raised thumb glides to the active option. */
function Segmented({ label, activeKey, open, children }: SegmentedProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !open) {
      setThumb(null);
      return;
    }
    const active = root.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) {
      setThumb(null);
      return;
    }
    const next = {
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    };
    setThumb((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next
    );
  }, [activeKey, open]);
  return (
    <div className="site-segmented" role="group" aria-label={label} ref={ref}>
      {thumb ? (
        <span
          className="site-seg-thumb"
          aria-hidden="true"
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: thumb.width,
            height: thumb.height,
          }}
        />
      ) : null}
      {children}
    </div>
  );
}

/** Display options popover for the customer site: interface brand and language, mirroring /poc and /console. */
export function SiteSettingsMenu() {
  const { brand, setBrand } = useBrand();
  const { language, setLanguage } = useUiLanguage();
  const tx = HEADER_TEXT[language];
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  const closeMenu = (returnFocus = false) => {
    const menu = menuRef.current;
    if (menu?.open) menu.open = false;
    setOpen(false);
    if (returnFocus) menu?.querySelector('summary')?.focus();
  };

  useEffect(() => {
    const close = (event: Event) => {
      const menu = menuRef.current;
      if (menu?.open && !menu.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, []);

  return (
    <details
      className="site-settings"
      ref={menuRef}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menuRef.current?.open) return;
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        menuRef.current.open = false;
        setOpen(false);
        menuRef.current.querySelector('summary')?.focus();
      }}
    >
      <summary className="icon-btn" aria-label={tx.settings} title={tx.settings}>
        <Icon name="sliders" size={18} />
      </summary>
      <div className="site-settings-panel">
        <div className="site-settings-row is-brand">
          <span className="site-settings-label">{tx.brandLabel}</span>
          <Segmented label={tx.brandGroup} activeKey={brand} open={open}>
            {BRAND_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={brand === option.id ? 'is-active' : ''}
                aria-pressed={brand === option.id}
                onClick={() => {
                  if (brand === option.id) return;
                  closeMenu(true);
                  withViewTransition('vt-brand', () => setBrand(option.id));
                }}
              >
                {option.label}
              </button>
            ))}
          </Segmented>
        </div>
        <div className="site-settings-row">
          <span className="site-settings-label">{tx.languageLabel}</span>
          <Segmented label={tx.languageGroup} activeKey={language} open={open}>
            <button
              type="button"
              lang="vi"
              className={language === 'vi' ? 'is-active' : ''}
              aria-pressed={language === 'vi'}
              onClick={() => setLanguage('vi')}
            >
              VI
            </button>
            <button
              type="button"
              lang="en"
              className={language === 'en' ? 'is-active' : ''}
              aria-pressed={language === 'en'}
              onClick={() => setLanguage('en')}
            >
              EN
            </button>
          </Segmented>
        </div>
      </div>
    </details>
  );
}
