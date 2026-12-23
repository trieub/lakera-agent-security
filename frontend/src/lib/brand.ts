// Bank interface skin selection for the demo site. The bank names are fictional; the Console keeps the same list. Pure helpers (no runtime imports), unit-tested directly.
export type BrandId = 'blue' | 'red' | 'green';

export const BRAND_OPTIONS: { id: BrandId; label: string }[] = [
  { id: 'blue', label: 'Blue' },
  { id: 'red', label: 'Pink' },
  { id: 'green', label: 'Green' },
];

export const BRAND_STORAGE_KEY = 'bank-demo-brand';

export const BRAND_THEME_COLORS: Record<BrandId, { dark: string; light: string }> = {
  blue: { dark: '#0b1018', light: '#f4f6f9' },
  red: { dark: '#150d0f', light: '#fff8f6' },
  green: { dark: '#0a1410', light: '#f4f9f4' },
};

export function parseBrand(value: unknown): BrandId {
  return value === 'red' || value === 'green' ? value : 'blue';
}

export function readStoredBrand(): BrandId {
  try {
    return parseBrand(localStorage.getItem(BRAND_STORAGE_KEY));
  } catch {
    return 'blue';
  }
}
