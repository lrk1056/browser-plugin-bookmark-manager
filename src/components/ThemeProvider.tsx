import { useEffect } from 'react';
import { usePreferences, applyTheme } from '../hooks/usePreferences';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings, loading } = usePreferences();

  useEffect(() => {
    if (!loading) {
      applyTheme(settings.theme);
    }
  }, [settings.theme, loading]);

  // 监听系统主题变化
  useEffect(() => {
    const handleThemeChange = () => {
      if (settings.theme === 'auto') {
        applyTheme('auto');
      }
    };

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', handleThemeChange);

    return () => {
      mediaQuery.removeEventListener('change', handleThemeChange);
    };
  }, [settings.theme]);

  return <>{children}</>;
}