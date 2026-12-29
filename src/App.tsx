import { useEffect, useState } from 'react';
import { Manager } from './pages/Manager';
import { I18nProvider } from './components/I18nProvider';
import { ThemeProvider } from './components/ThemeProvider';
import { usePreferences, applyTheme } from './hooks/usePreferences';
import { useI18n } from './hooks/useI18n';
import type { Language } from './types';
import './styles/index.css';

// 根据 logo 值获取图标路径
function getLogoSrc(logo: string): string {
  if (logo.startsWith('logo')) {
    const num = logo.replace('logo', '');
    return `/logos/${num}.png`;
  }
  return '/icons/icon48.png';
}

// 更新浏览器标签页图标
function updateTabFavicon(logo: string): void {
  const iconPath = getLogoSrc(logo);
  // 查找或创建 favicon link 元素
  let link = document.querySelector('link[rel*="icon"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = iconPath.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
  link.href = iconPath;
}

// 加载态组件：渲染在 I18nProvider 内部，文案跟随全局语言
function LoadingScreen() {
  const { t } = useI18n();
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-600">{t('common.loading')}</p>
      </div>
    </div>
  );
}

function AppContent() {
  const { settings, loading } = usePreferences();
  const [ready, setReady] = useState(false);

  // 等待设置加载完成
  useEffect(() => {
    if (!loading) {
      applyTheme(settings.theme);
      setReady(true);
    }
  }, [loading, settings.theme]);

  // 监听 logo 变化，更新标签页图标
  useEffect(() => {
    if (!loading && settings.logo) {
      updateTabFavicon(settings.logo);
    }
  }, [loading, settings.logo]);

  // I18nProvider 始终包裹，保证加载态文案也走统一国际化机制
  return (
    <I18nProvider language={settings.language as Language}>
      {!ready ? (
        <LoadingScreen />
      ) : (
        <ThemeProvider>
          <Manager />
        </ThemeProvider>
      )}
    </I18nProvider>
  );
}

function App() {
  return <AppContent />;
}

export default App;