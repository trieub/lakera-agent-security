import { PAGE_OPTIONS, type PageId } from '../lib/pages';

/** Options of the "Page" control. Real links, so boot.js runs the page transition and a new tab works; the page on
 * screen has no address. */
export function PageLinks({ current }: { current: PageId }) {
  return PAGE_OPTIONS.map(({ id, label, href }) =>
    id === current ? (
      <a key={id} className="is-active" aria-current="page">
        {label}
      </a>
    ) : (
      <a key={id} href={href}>
        {label}
      </a>
    )
  );
}
