import zh from './locales/zh.json';
import en from './locales/en.json';
import zhTW from './locales/zh-TW.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';

export type Language = 'zh' | 'en' | 'zh-TW' | 'ja' | 'ko';

export interface LanguageOption {
  value: Language;
  label: string;
  nativeLabel: string;
}

// 语言列表唯一数据源：所有页面（含新增页面）统一从此处获取
export const LANGUAGES: LanguageOption[] = [
  { value: 'zh', label: '简体中文', nativeLabel: '简体中文' },
  { value: 'zh-TW', label: '繁体中文', nativeLabel: '繁體中文' },
  { value: 'en', label: 'English', nativeLabel: 'English' },
  { value: 'ja', label: '日本語', nativeLabel: '日本語' },
  { value: 'ko', label: '한국어', nativeLabel: '한국어' }
];

export type TranslationKeys = typeof zh;

const translations: Record<Language, TranslationKeys> = {
  'zh': zh,
  'en': en,
  'zh-TW': zhTW,
  'ja': ja,
  'ko': ko
};

export function getTranslations(language: Language): TranslationKeys {
  return translations[language] || translations.zh;
}

// 在指定语言中按点号路径查找，找不到返回 undefined
function lookup(trans: TranslationKeys, path: string): string | undefined {
  const keys = path.split('.');
  let value: unknown = trans;

  for (const key of keys) {
    if (value && typeof value === 'object' && key in value) {
      value = (value as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }

  return typeof value === 'string' ? value : undefined;
}

function interpolate(value: string, params?: Record<string, string | number>): string {
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (_, key) => {
    return params[key]?.toString() ?? `{${key}}`;
  });
}

export type Translator = (path: string, params?: Record<string, string | number>) => string;

// 带兜底链的翻译器：当前语言缺失条目时回退到中文（基准语言）
export function createTranslator(language: Language): Translator {
  const trans = getTranslations(language);

  return function t(path: string, params?: Record<string, string | number>): string {
    const value = lookup(trans, path) ?? lookup(translations.zh, path);
    return value === undefined ? path : interpolate(value, params);
  };
}

// ===== 全局语言状态 =====
// 供 React 之外的层（hooks、utils、Service Worker 等）统一获取翻译器，
// 保证语言切换在全局（包括增量编辑/新增页面）生效。
let currentLanguage: Language = 'zh';
let currentTranslator: Translator = createTranslator(currentLanguage);

export function setGlobalLanguage(language: Language): void {
  if (language === currentLanguage) return;
  currentLanguage = translations[language] ? language : 'zh';
  currentTranslator = createTranslator(currentLanguage);
}

export function getGlobalLanguage(): Language {
  return currentLanguage;
}

export function getTranslator(): Translator {
  return currentTranslator;
}
