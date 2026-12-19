import { createContext, useContext } from 'react';
import { BRANDS, type BrandData } from '../data';
import { POC_TEXT, type PocText } from '../lib/pocText';

export const PocTextContext = createContext<PocText>(POC_TEXT.vi);
export const usePocText = () => useContext(PocTextContext);
export const PocBrandContext = createContext<BrandData>(BRANDS.blue);
export const usePocBrand = () => useContext(PocBrandContext);
