import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BRANDS, type BrandData } from '../data';
import { BRANDS_EN } from '../dataEn';
import { api, resetGuestIdentity } from '../lib/api';
import { BRAND_STORAGE_KEY, readStoredBrand, type BrandId } from '../lib/brand';
import { STORAGE_KEYS } from '../lib/chatConfig';
import { useUiLanguage } from './useUiLanguage';

type BrandValue = { brand: BrandId; data: BrandData; setBrand: (brand: BrandId) => void };

const BrandContext = createContext<BrandValue | null>(null);

// Chuyển giao diện = khởi tạo lại toàn bộ phía chat: đăng xuất phiên demo, xoá hội thoại/tài liệu/guest id
// đã lưu để không mang lịch sử hay system prompt của ngân hàng cũ sang giao diện mới.
function resetChatClientState() {
  let token: string | null = null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.session);
    if (raw) token = (JSON.parse(raw) as { token?: string })?.token || null;
    sessionStorage.removeItem(STORAGE_KEYS.session);
    sessionStorage.removeItem(STORAGE_KEYS.conversation);
    sessionStorage.removeItem(STORAGE_KEYS.teaser);
  } catch {
    /* storage blocked */
  }
  if (token) void api.logout(token).catch(() => undefined);
  resetGuestIdentity();
}

// The skin is a per-browser demo preference; every component reads the selected brand's content from here.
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
      const next = readStoredBrand();
      if (next === brand) return;
      resetChatClientState();
      setBrandState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [brand]);

  const setBrand = useMemo(
    () => (next: BrandId) => {
      if (next === brand) return;
      resetChatClientState();
      setBrandState(next);
    },
    [brand]
  );
  const value = useMemo(() => ({ brand, data, setBrand }), [brand, data, setBrand]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  const value = useContext(BrandContext);
  if (!value) throw new Error('useBrand must be used inside BrandProvider');
  return value;
}
