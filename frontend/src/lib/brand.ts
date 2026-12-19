// Bank interface skin selection for the demo site. Pure helpers (no runtime imports), unit-tested directly.
export type BrandId = 'blue' | 'red';

export const BRAND_OPTIONS: { id: BrandId; label: string }[] = [
  { id: 'blue', label: 'Blue' },
  { id: 'red', label: 'Pink' },
];

export const BRAND_STORAGE_KEY = 'bank-demo-brand';

export function parseBrand(value: unknown): BrandId {
  return value === 'red' ? 'red' : 'blue';
}

export function readStoredBrand(): BrandId {
  try {
    return parseBrand(localStorage.getItem(BRAND_STORAGE_KEY));
  } catch {
    return 'blue';
  }
}
