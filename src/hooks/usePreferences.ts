import { useState, useEffect, useCallback } from 'react';
import { extensionStorage, type StorageChangeMap } from '../utils/extensionApi';
import { normalizeAudioFile } from '../utils/audioAssets';
import { setGlobalLanguage, getTranslator } from '../i18n';
import type { PreferencesSettings, Language, Theme } from '../types';

const PREFERENCES_KEY = 'preferences_settings';

export const DEFAULT_PREFERENCES: PreferencesSettings = {
  language: 'zh',
  logo: 'logo1',
  theme: 'auto',
  audioEnabled: true,
  audioFile: '1.mp3'
};

export interface UsePreferencesReturn {
  settings: PreferencesSettings;
  loading: boolean;
  updateSettings: (newSettings: Partial<PreferencesSettings>) => Promise<void>;
  resetToDefault: () => Promise<void>;
  saveSettings: (settings: PreferencesSettings) => Promise<void>;
}

// Logo 选项列表 - 从 public/logos 目录读取
export const LOGO_OPTIONS = [
  ...Array.from({ length: 18 }, (_, i) => {
    const num = i + 1;
    return {
      value: `logo${num}`,
      label: `Logo ${num}`,
      src: `/logos/${num}.png`
    };
  }),
] as const;

// 语言选项列表已统一收敛到 src/i18n/index.ts 的 LANGUAGES，此处不再重复维护

// 主题选项列表
export const THEME_OPTIONS = [
  { value: 'light' as Theme, label: 'light' },
  { value: 'dark' as Theme, label: 'dark' },
  { value: 'auto' as Theme, label: 'auto' }
] as const;

// 音频选项列表 - 从 public/audios 目录
// 改为函数：调用时通过 getTranslator() 取当前语言，保证语言切换后标签同步更新
export function getAudioOptions() {
  return Array.from({ length: 15 }, (_, i) => {
    const num = i + 1;
    return {
      value: `${num}.mp3`,
      label: getTranslator()('settings.soundOption', { n: num }),
      src: `/audios/${num}.mp3`
    };
  }) as Array<{ value: string; label: string; src: string }>;
}

// 音频文件时长映射（单位：秒）
const AUDIO_DURATIONS: Record<string, number> = {
  '1.mp3': 1, '2.mp3': 1, '3.mp3': 2, '4.mp3': 3, '5.mp3': 1,
  '6.mp3': 3, '7.mp3': 3, '8.mp3': 5, '9.mp3': 1, '10.mp3': 5,
  '11.mp3': 1, '12.mp3': 2, '13.mp3': 3, '14.mp3': 1, '15.mp3': 1
};

// 获取音频时长
export function getAudioDuration(filename: string): string {
  if (!filename?.trim()) return '--:--';
  const duration = AUDIO_DURATIONS[normalizeAudioFile(filename)];
  if (!duration) return '--:--';
  const minutes = Math.floor(duration / 60);
  const seconds = duration % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// 主题应用函数
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;

  if (theme === 'auto') {
    // 跟随系统主题
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
  } else {
    root.classList.toggle('dark', theme === 'dark');
  }
}

// 监听系统主题变化
export function setupThemeListener(): () => void {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

  const handleChange = (e: MediaQueryListEvent) => {
    // 只有在自动模式时才跟随系统主题
    const root = document.documentElement;
    if (root.classList.contains('dark') !== e.matches) {
      // 需要重新检查主题设置，这里简化处理
    }
  };

  mediaQuery.addEventListener('change', handleChange);
  return () => mediaQuery.removeEventListener('change', handleChange);
}

export function usePreferences(): UsePreferencesReturn {
  const [settings, setSettings] = useState<PreferencesSettings>(DEFAULT_PREFERENCES);
  const [loading, setLoading] = useState(true);

  // 从 storage 加载设置
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const result = await extensionStorage.get(PREFERENCES_KEY);
        const stored = result[PREFERENCES_KEY] as PreferencesSettings | undefined;
        if (stored) {
          const loaded = {
            ...DEFAULT_PREFERENCES,
            ...stored,
            audioFile: normalizeAudioFile(stored.audioFile ?? DEFAULT_PREFERENCES.audioFile)
          };
          setSettings(loaded);
          // 应用主题与全局语言
          applyTheme(loaded.theme);
          setGlobalLanguage(loaded.language as Language);
        }
      } catch (error) {
        console.error('加载偏好设置失败:', error);
      } finally {
        setLoading(false);
      }
    };

    loadSettings();

    // 监听 storage 变化，当其他标签页或组件修改设置时同步更新
    const handleStorageChange = (changes: StorageChangeMap) => {
      if (changes[PREFERENCES_KEY]) {
        const newSettings = {
          ...DEFAULT_PREFERENCES,
          ...changes[PREFERENCES_KEY].newValue,
          audioFile: normalizeAudioFile(changes[PREFERENCES_KEY].newValue?.audioFile ?? DEFAULT_PREFERENCES.audioFile)
        };
        setSettings(newSettings);
        // 应用主题与全局语言（其他标签页/组件修改设置时同样全局生效）
        applyTheme(newSettings.theme);
        setGlobalLanguage(newSettings.language as Language);
      }
    };

    extensionStorage.onChanged.addListener(handleStorageChange);

    // 设置主题监听
    const cleanup = setupThemeListener();

    return () => {
      extensionStorage.onChanged.removeListener(handleStorageChange);
      cleanup();
    };
  }, []);

  // 更新设置
  const updateSettings = useCallback(async (newSettings: Partial<PreferencesSettings>) => {
    try {
      const updated = {
        ...settings,
        ...newSettings,
        audioFile: normalizeAudioFile(newSettings.audioFile ?? settings.audioFile)
      };
      await extensionStorage.set({ [PREFERENCES_KEY]: updated });
      setSettings(updated);

      // 如果主题变更，立即应用
      if (newSettings.theme) {
        applyTheme(newSettings.theme);
      }
    } catch (error) {
      console.error('保存偏好设置失败:', error);
      throw error;
    }
  }, [settings]);

  // 保存整个设置对象
  const saveSettings = useCallback(async (newSettings: PreferencesSettings) => {
    try {
      await extensionStorage.set({ [PREFERENCES_KEY]: newSettings });
      setSettings(newSettings);
      applyTheme(newSettings.theme);
    } catch (error) {
      console.error('保存偏好设置失败:', error);
      throw error;
    }
  }, []);

  // 重置为默认设置
  const resetToDefault = useCallback(async () => {
    await saveSettings(DEFAULT_PREFERENCES);
  }, [saveSettings]);

  return {
    settings,
    loading,
    updateSettings,
    resetToDefault,
    saveSettings
  };
}