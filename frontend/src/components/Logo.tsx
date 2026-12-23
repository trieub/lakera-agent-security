import type { ReactNode } from 'react';
import { useBrand } from '../hooks/useBrand';
import { useUiLanguage } from '../hooks/useUiLanguage';
import type { BrandId } from '../lib/brand';
import { SITE_TEXT } from '../lib/chatText';

/** One drawing per fictional bank name: blue star, pink lotus, green leaf. The tile colour comes from the skin. */
const MARKS: Record<BrandId, ReactNode> = {
  blue: (
    <>
      <path
        d="m22.5 12 4.1 8.8 9.6 1.2-7.1 6.6 1.9 9.5-8.5-4.7-8.5 4.7 1.9-9.5-7.1-6.6 9.6-1.2Z"
        fill="#fff"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M37 7.5c.6 3 1.9 4.4 5 5-3.1.6-4.4 1.9-5 5-.6-3.1-1.9-4.4-5-5 3.1-.6 4.4-2 5-5Z" fill="#ffc145" />
    </>
  ),
  red: (
    <>
      <g fill="#fff" opacity="0.62">
        <path d="M6.5 23.5c8-.8 14.5 3.2 17.5 12-8.5 2.5-15.5-2.5-17.5-12Z" />
        <path d="M41.5 23.5c-8-.8-14.5 3.2-17.5 12 8.5 2.5 15.5-2.5 17.5-12Z" />
      </g>
      <g fill="#fff" opacity="0.84">
        <path d="M13.5 14.5c7 3.5 10.5 10.5 10.5 21-8.5-3.5-12.5-11-10.5-21Z" />
        <path d="M34.5 14.5c-7 3.5-10.5 10.5-10.5 21 8.5-3.5 12.5-11 10.5-21Z" />
      </g>
      <path d="M24 9.5c6.5 8 6.5 17.5 0 26-6.5-8.5-6.5-18 0-26Z" fill="#fff" />
    </>
  ),
  green: (
    <>
      <path d="M38.5 9.5c1 17-5.5 27.5-17.5 27.5-7.5 0-11.5-5-10.5-11.5C12 15.5 22.5 9.5 38.5 9.5Z" fill="#fff" />
      <path
        d="M9.5 40c4-9.5 10.5-16.5 19.5-21.5"
        fill="none"
        stroke="var(--logo-vein)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </>
  ),
};

export function Logo() {
  const { brand, data } = useBrand();
  const { language } = useUiLanguage();
  return (
    <a href="#" className="logo" aria-label={`${SITE_TEXT[language].homeAria} ${data.name}`}>
      <svg className="logo-mark" viewBox="0 0 48 48" aria-hidden="true">
        {MARKS[brand]}
      </svg>
      <span className="logo-word">{data.name}</span>
    </a>
  );
}
