import { useContext } from 'react';
import { I18nContext } from '../components/I18nContext';
import { LANGUAGES, setGlobalLanguage, getGlobalLanguage, getTranslator, type Language } from '../i18n';
import { extensionStorage } from '../utils/extensionApi';

const PREFERENCES_KEY = 'preferences_settings';

async function persistLanguage(lang: Language): Promise<void> {
  // 读取现有偏好后仅覆盖 language 字段，避免丢失其他设置
  const result = await extensionStorage.get(PREFERENCES_KEY);
  const stored = (result[PREFERENCES_KEY] as Record<string, unknown> | undefined) ?? {};
  setGlobalLanguage(lang);
  await extensionStorage.set({ [PREFERENCES_KEY]: { ...stored, language: lang } });
}

export function useI18n() {
  const context = useContext(I18nContext);

  if (!context) {
    // Provider 外兜底：使用全局语言状态生成翻译器，语言切换依然全局生效
    return {
      language: getGlobalLanguage(),
      t: getTranslator(),
      translations: {},
      setLanguage: persistLanguage,
      availableLanguages: LANGUAGES
    };
  }

  return {
    ...context,
    // 全局切换语言：写入偏好设置，经由 usePreferences 的 storage 监听刷新整棵组件树
    setLanguage: persistLanguage,
    availableLanguages: LANGUAGES
  };
}
