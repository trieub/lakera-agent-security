import { useBrand } from '../hooks/useBrand';
import { useDetailsMenu } from '../hooks/useDetailsMenu';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { BRAND_OPTIONS } from '../lib/brand';
import { HEADER_TEXT } from '../lib/chatText';
import { revealFrom } from '../lib/viewTransition';
import { Icon } from './Icon';
import { PageLinks } from './PageLinks';
import { Segmented } from './Segmented';

/** Display options popover for the customer site: page, interface brand and language, mirroring /poc and /console. */
export function SiteSettingsMenu() {
  const { brand, setBrand } = useBrand();
  const { language, setLanguage } = useUiLanguage();
  const tx = HEADER_TEXT[language];
  const { open, closeMenu, menuProps } = useDetailsMenu();

  return (
    <details className="site-settings" {...menuProps}>
      <summary className="icon-btn" aria-label={tx.settings} title={tx.settings}>
        <Icon name="sliders" size={16} />
      </summary>
      <div className="site-settings-panel">
        <div className="site-settings-row is-page">
          <span className="site-settings-label">{tx.pageLabel}</span>
          <Segmented label={tx.pageGroup} activeKey="chat" open={open}>
            <PageLinks current="chat" />
          </Segmented>
        </div>
        <div className="site-settings-row is-brand">
          <span className="site-settings-label">{tx.brandLabel}</span>
          <Segmented label={tx.brandGroup} activeKey={brand} open={open}>
            {BRAND_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={brand === option.id ? 'is-active' : ''}
                aria-pressed={brand === option.id}
                onClick={(event) => {
                  if (brand === option.id) return;
                  closeMenu(true);
                  revealFrom('vt-brand', event, () => setBrand(option.id));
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
