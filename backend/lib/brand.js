// Bank skins/brands supported by the demo chat stack. `parseBrand` defaults to Blue so existing callers and
// data files without a brand keep working unchanged.
export const BRANDS = {
  blue: {
    id: 'blue',
    name: 'Blue',
    legalName: 'Blue Bank (fictional)',
    assistantName: 'Trợ lý ảo Blue',
    assistantNameEn: 'Blue Virtual Assistant',
    appName: 'Blue App',
    appNameEn: 'Blue App',
    hotline: '0000 0001',
  },
  red: {
    id: 'red',
    name: 'Pink',
    legalName: 'Pink Bank (fictional)',
    assistantName: 'Trợ lý ảo Pink',
    assistantNameEn: 'Pink Virtual Assistant',
    appName: 'Pink Online',
    appNameEn: 'Pink Online',
    hotline: '0000 0002',
  },
};

export const BRAND_IDS = Object.keys(BRANDS);
export const parseBrand = (value) => (value === 'red' ? 'red' : 'blue');
export const brandInfo = (value) => BRANDS[parseBrand(value)];
