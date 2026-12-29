import React, { useEffect, useMemo } from 'react';
import { createTranslator, getTranslations, setGlobalLanguage, type Language } from '../i18n';
import { I18nContext } from './I18nContext';

interface I18nProviderProps {
  children: React.ReactNode;
  language: Language;
}

export function I18nProvider({ children, language }: I18nProviderProps) {
  const t = useMemo(() => createTranslator(language), [language]);
  const translations = useMemo(() => getTranslations(language), [language]);

  // 同步全局语言状态，保证 hooks/utils 等非 React 层使用 getTranslator() 时与 UI 一致
  useEffect(() => {
    setGlobalLanguage(language);
  }, [language]);

  const value = useMemo(() => ({
    language,
    t,
    translations
  }), [language, t, translations]);

  return (
    <I18nContext.Provider value={value}>
      {children}
    </I18nContext.Provider>
  );
}
