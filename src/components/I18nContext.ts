import { createContext } from 'react';
import { getTranslations, type Language, type TranslationKeys } from '../i18n';

export interface I18nContextValue {
  language: Language;
  t: (path: string, params?: Record<string, string | number>) => string;
  translations: TranslationKeys;
}

export const I18nContext = createContext<I18nContextValue>({
  language: 'zh',
  t: (path) => path,
  translations: getTranslations('zh')
});
