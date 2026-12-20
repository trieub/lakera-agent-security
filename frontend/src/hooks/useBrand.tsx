import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BRANDS, type BrandData } from '../data';
import { BRANDS_EN } from '../dataEn';
import { BRAND_STORAGE_KEY, readStoredBrand, type BrandId } from '../lib/brand';
import { useUiLanguage } from './useUiLanguage';

type BrandValue = { brand: BrandId; data: BrandData; setBrand: (brand: BrandId) => void };

const BrandContext = createContext<BrandValue | null>(null);

// The skin is a per-browser demo preference only: chat session, history and backend data are shared by all skins; every component reads the selected brand's content from here.
export function BrandProvider({ children }: { children: ReactNode }) {
  const [brand, setBrandState] = useState<BrandId>(readStoredBrand);
  const { language } = useUiLanguage();
  const data = (language === 'en' ? BRANDS_EN : BRANDS)[brand];

  useEffect(() => {
    try {
      localStorage.setItem(BRAND_STORAGE_KEY, brand);
    } catch {
      /* storage blocked: keep the selection in memory */
    }
    document.title = data.pageTitle;
  }, [brand, data.pageTitle]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== BRAND_STORAGE_KEY) return;
      setBrandState(readStoredBrand());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo(() => ({ brand, data, setBrand: setBrandState }), [brand, data]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  const value = useContext(BrandContext);
  if (!value) throw new Error('useBrand must be used inside BrandProvider');
  return value;
}
