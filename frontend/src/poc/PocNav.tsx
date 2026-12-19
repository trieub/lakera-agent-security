import { useEffect, useRef } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { useIndicator } from '../hooks/useIndicator';
import { usePocBrand, usePocText } from '../hooks/usePocText';

export type NavItem = {
  id: string;
  icon: IconName;
  label: string;
  badge?: number;
  badgeLabel?: string;
  /** Hidden from the phone tab bar, where only the primary views fit. */
  desktopOnly?: boolean;
} & ({ onSelect: () => void; href?: undefined } | { href: string; external?: boolean; onSelect?: undefined });

type Props = {
  activeId: string;
  primary: NavItem[];
  measure: NavItem[];
  links: NavItem[];
  guardActive: boolean;
  guardLabel: string;
  gatewayOnline?: boolean;
};

function Entry({ item, active }: { item: NavItem; active: boolean }) {
  const className = `poc-nav-item ${item.desktopOnly ? 'is-desktop' : ''}`;
  const body = (
    <>
      <Icon name={item.icon} size={18} />
      <span className="poc-nav-label">{item.label}</span>
      {item.badge ? (
        <span className="poc-nav-badge" title={item.badgeLabel}>
          {item.badge}
        </span>
      ) : null}
    </>
  );
  if (item.href !== undefined) {
    return (
      <a
        className={className}
        href={item.href}
        data-label={item.label}
        {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {body}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      data-label={item.label}
      aria-current={active ? 'page' : undefined}
      onClick={item.onSelect}
    >
      {body}
    </button>
  );
}

/** Primary navigation: labelled on the overview, an icon rail next to the case list, a tab bar on phones. */
export function PocNav({ activeId, primary, measure, links, guardActive, guardLabel, gatewayOnline }: Props) {
  const t = usePocText();
  const brand = usePocBrand();
  const listRef = useRef<HTMLDivElement>(null);
  const pill = useIndicator(listRef, '[aria-current="page"]', [activeId, measure.length]);
  return (
    <nav className="poc-nav" aria-label={t.navigation}>
      <div className="poc-nav-inner">
        <a className="poc-nav-brand" href="/poc" aria-label={`${brand.name} AI Guardrail`}>
          <span className="poc-nav-mark">
            <Icon name="shield" size={19} />
          </span>
          <span className="poc-nav-label">
            <strong>{brand.name}</strong> AI Guardrail
          </span>
        </a>
        <div className="poc-nav-list" ref={listRef}>
          {pill ? (
            <span
              className="poc-nav-pill"
              aria-hidden="true"
              data-ready={pill.ready ? 'true' : 'false'}
              style={{ left: pill.left, top: pill.top, width: pill.width, height: pill.height }}
            />
          ) : null}
          {primary.map((item) => (
            <Entry key={item.id} item={item} active={activeId === item.id} />
          ))}
          {measure.length ? <span className="poc-nav-group">{t.nav.measure}</span> : null}
          {measure.map((item) => (
            <Entry key={item.id} item={item} active={activeId === item.id} />
          ))}
          <span className="poc-nav-group">{t.nav.links}</span>
          {links.map((item) => (
            <Entry key={item.id} item={item} active={false} />
          ))}
        </div>
        <div
          className={`poc-nav-status ${guardActive ? 'is-ok' : 'is-off'}`}
          title={guardActive ? `Lakera Guard: ${guardLabel}` : t.guardOff}
        >
          <i aria-hidden="true" />
          <span className="poc-nav-label">
            <strong>{guardActive ? `Lakera Guard: ${guardLabel}` : t.guardOff}</strong>
            {gatewayOnline == null ? null : gatewayOnline ? t.nav.gatewayOnline : t.nav.gatewayOffline}
          </span>
        </div>
      </div>
    </nav>
  );
}

/** Popover menu built on <details>: closes on outside click, Escape and focus leaving. */
export function PocMenu({ label, icon, children }: { label: string; icon: IconName; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current;
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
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
      className="poc-menu"
      ref={ref}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !ref.current?.open) return;
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }}
    >
      <summary className="poc-icon-btn" aria-label={label} title={label}>
        <Icon name={icon} size={16} />
      </summary>
      <div className="poc-menu-panel">{children}</div>
    </details>
  );
}
