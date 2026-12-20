import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import { FOOTER_TEXT } from '../lib/chatText';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function Footer() {
  const { data } = useBrand();
  const { language } = useUiLanguage();
  const tx = FOOTER_TEXT[language];
  return (
    <footer className="footer">
      <div className="container footer-top">
        <div className="footer-brand">
          <Logo light />
          <p className="footer-name">{data.legalName}</p>
          <p>{data.address}</p>
          <div className="footer-hotline">
            <Icon name="phone" size={18} />
            <div>
              <small>Hotline 24/7</small>
              <b>{data.hotline}</b>
            </div>
          </div>
        </div>
        {data.footerCols.map((c) => (
          <div key={c.title} className="footer-col">
            <h4>{c.title}</h4>
            {c.links.map((l) => (
              <a key={l} href="#">
                {l}
              </a>
            ))}
          </div>
        ))}
        <div className="footer-col">
          <h4>{tx.connect}</h4>
          <div className="socials">
            {['f', 'in', '▶', 'zl'].map((s) => (
              <a key={s} href="#" className="social">
                {s}
              </a>
            ))}
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <div className="container footer-bottom-inner">
          <span>{tx.copyright}</span>
          <span>
            <a href="#">{tx.terms}</a> · <a href="#">{tx.privacy}</a>
          </span>
        </div>
      </div>
    </footer>
  );
}
