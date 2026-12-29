import { useState, useEffect, useRef } from 'react';
import { Globe, Image, Palette, Check, RotateCcw, Save, Volume2, VolumeX, Play, Square } from 'lucide-react';
import {
  usePreferences,
  DEFAULT_PREFERENCES,
  LOGO_OPTIONS,
  THEME_OPTIONS,
  getAudioOptions,
  getAudioDuration
} from '../hooks/usePreferences';
import { LANGUAGES } from '../i18n';
import { useI18n } from '../hooks/useI18n';
import type { PreferencesSettings, Language, Theme } from '../types';
import { getAudioSrc } from '../utils/audioAssets';

interface SettingsPageProps {
  language?: Language;
}

export function SettingsPage(_props: SettingsPageProps) {
  const { settings, loading, saveSettings, resetToDefault } = usePreferences();
  const { t } = useI18n();

  // 本地状态用于编辑
  const [localSettings, setLocalSettings] = useState<PreferencesSettings>(DEFAULT_PREFERENCES);
  const [saved, setSaved] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [playingAudio, setPlayingAudio] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // 初始化本地状态
  useEffect(() => {
    if (!loading) {
      setLocalSettings(settings);
    }
  }, [loading, settings]);

  // 处理语言切换
  const handleLanguageChange = (newLang: Language) => {
    setLocalSettings(prev => ({ ...prev, language: newLang }));
    setSaved(false);
  };

  // 处理 Logo 切换
  const handleLogoChange = (logo: string) => {
    setLocalSettings(prev => ({ ...prev, logo }));
    setSaved(false);
  };

  // 处理主题切换
  const handleThemeChange = (theme: Theme) => {
    setLocalSettings(prev => ({ ...prev, theme }));
    setSaved(false);
  };

  // 处理音频开关
  const handleAudioEnabledChange = (enabled: boolean) => {
    setLocalSettings(prev => ({ ...prev, audioEnabled: enabled }));
    setSaved(false);
  };

  // 处理音频文件切换
  const handleAudioFileChange = (audioFile: string) => {
    setLocalSettings(prev => ({ ...prev, audioFile }));
    setSaved(false);
  };

  // 播放音频试听
  const playAudioPreview = async (audioFile: string) => {
    // 如果正在播放同一个音频，则停止
    if (playingAudio === audioFile && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlayingAudio(null);
      return;
    }

    // 停止之前的音频
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }

    // 创建新音频并播放
    const audio = new Audio(getAudioSrc(audioFile));
    audio.volume = 0.5;
    audioRef.current = audio;

    audio.addEventListener('ended', () => {
      setPlayingAudio(null);
    });

    audio.addEventListener('error', () => {
      setPlayingAudio(null);
    });

    try {
      await audio.play();
      setPlayingAudio(audioFile);
    } catch {
      setPlayingAudio(null);
    }
  };

  // 组件卸载时停止音频
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);
  const handleSave = async () => {
    await saveSettings(localSettings);
    setSaved(true);
    setResetSuccess(false);
    setTimeout(() => setSaved(false), 2000);
  };

  // 恢复默认
  const handleReset = async () => {
    await resetToDefault();
    setLocalSettings(DEFAULT_PREFERENCES);
    setResetSuccess(true);
    setSaved(false);
    setTimeout(() => setResetSuccess(false), 2000);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {/* 标题 */}
      <div>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{t('settings.title')}</h2>
        <p className="text-gray-500 dark:text-gray-400 mt-1">{t('settings.description')}</p>
      </div>

      {/* 语言设置 */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <div className="mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <Globe size={20} className="text-blue-600" />
            {t('settings.language')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('settings.languageDesc')}</p>
        </div>
        <div className="grid grid-cols-3 md:grid-cols-5 gap-3">
          {LANGUAGES.map((option) => (
            <button
              key={option.value}
              onClick={() => handleLanguageChange(option.value)}
              className={`p-3 rounded-xl border-2 transition-all flex flex-col items-center gap-1 ${
                localSettings.language === option.value
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                  : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
              }`}
            >
              <span className={`text-sm font-medium ${
                localSettings.language === option.value ? 'text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'
              }`}>
                {option.nativeLabel}
              </span>
              {localSettings.language === option.value && (
                <Check size={16} className="text-blue-600 dark:text-blue-400" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 主题设置 */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <div className="mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <Palette size={20} className="text-purple-600" />
            {t('settings.theme')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('settings.themeDesc')}</p>
        </div>
        <div className="flex gap-4">
          {THEME_OPTIONS.map((option) => {
            const isActive = localSettings.theme === option.value;
            const icons = {
              light: '☀️',
              dark: '🌙',
              auto: '🔄'
            };
            const labels = {
              light: t('settings.light'),
              dark: t('settings.dark'),
              auto: t('settings.auto')
            };
            return (
              <button
                key={option.value}
                onClick={() => handleThemeChange(option.value)}
                className={`flex-1 p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                  isActive
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                    : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                }`}
              >
                <span className="text-2xl">{icons[option.value]}</span>
                <span className={`text-sm font-medium ${
                  isActive ? 'text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'
                }`}>
                  {labels[option.value]}
                </span>
                {isActive && (
                  <Check size={16} className="text-blue-600 dark:text-blue-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Logo 设置 */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <div className="mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <Image size={20} className="text-green-600" />
            {t('settings.logo')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('settings.logoDesc')}</p>
        </div>

        {/* Logo 选择区域 - 左右分栏布局 */}
        <div className="flex flex-col md:flex-row gap-6">
          {/* 左侧：Logo 预览区 */}
          <div className="md:w-48 flex-shrink-0">
            <div className="p-6 bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-700 dark:to-gray-800 rounded-xl border border-gray-200 dark:border-gray-600 flex items-center justify-center">
              <img
                src={LOGO_OPTIONS.find(o => o.value === localSettings.logo)?.src || '/logos/1.png'}
                alt="Current Logo"
                className="w-36 h-36 rounded-2xl shadow-xl transition-transform hover:scale-105"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/logos/1.png';
                }}
              />
            </div>
          </div>

          {/* 右侧：Logo 选择网格 */}
          <div className="flex-1">
            <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8 gap-3">
              {LOGO_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  onClick={() => handleLogoChange(option.value)}
                  className={`p-2 rounded-xl border-2 transition-all flex flex-col items-center gap-1 relative group ${
                    localSettings.logo === option.value
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30 shadow-md'
                      : 'border-gray-200 dark:border-gray-600 hover:border-blue-300 dark:hover:border-blue-500 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                  title={option.label}
                >
                  <div className="relative">
                    <img
                      src={option.src}
                      alt={option.label}
                      className="w-10 h-10 rounded-lg transition-transform group-hover:scale-110"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = '/logos/1.png';
                      }}
                    />
                    {localSettings.logo === option.value && (
                      <div className="absolute -top-1 -right-1 w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center shadow-sm">
                        <Check size={12} className="text-white" />
                      </div>
                    )}
                  </div>
                  <span className={`text-xs font-medium truncate max-w-full px-1 ${
                    localSettings.logo === option.value
                      ? 'text-blue-700 dark:text-blue-300'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}>
                    {option.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 音频设置 */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <div className="mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <Volume2 size={20} className="text-orange-600" />
            {t('settings.audio')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {t('settings.audioDesc')}
          </p>
        </div>

        {/* 音频开关 */}
        <div className="flex items-center gap-4 mb-6">
          <button
            onClick={() => handleAudioEnabledChange(true)}
            className={`flex-1 p-3 rounded-xl border-2 transition-all flex items-center justify-center gap-2 ${
              localSettings.audioEnabled
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
            }`}
          >
            <Volume2 size={18} className={localSettings.audioEnabled ? 'text-blue-600' : 'text-gray-500'} />
            <span className={`text-sm font-medium ${
              localSettings.audioEnabled ? 'text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'
            }`}>
              {t('settings.audioOn')}
            </span>
            {localSettings.audioEnabled && <Check size={16} className="text-blue-600" />}
          </button>
          <button
            onClick={() => handleAudioEnabledChange(false)}
            className={`flex-1 p-3 rounded-xl border-2 transition-all flex items-center justify-center gap-2 ${
              !localSettings.audioEnabled
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
            }`}
          >
            <VolumeX size={18} className={!localSettings.audioEnabled ? 'text-blue-600' : 'text-gray-500'} />
            <span className={`text-sm font-medium ${
              !localSettings.audioEnabled ? 'text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'
            }`}>
              {t('settings.audioOff')}
            </span>
            {!localSettings.audioEnabled && <Check size={16} className="text-blue-600" />}
          </button>
        </div>

        {/* 音频文件选择 */}
        {localSettings.audioEnabled && (
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t('settings.selectAudio')}
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {getAudioOptions().map((option) => {
                const isSelected = localSettings.audioFile === option.value;
                const isPlaying = playingAudio === option.value;
                const duration = getAudioDuration(option.value);

                return (
                  <button
                    key={option.value}
                    onClick={() => handleAudioFileChange(option.value)}
                    className={`p-3 rounded-xl border-2 transition-all flex flex-col gap-2 text-left ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                        : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-sm font-medium truncate ${
                        isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'
                      }`}>
                        {option.label}
                      </span>
                      {isSelected && <Check size={14} className="text-blue-600 flex-shrink-0" />}
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">{duration}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          playAudioPreview(option.value);
                        }}
                        className={`p-1.5 rounded-lg transition-colors ${
                          isPlaying
                            ? 'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-gray-600'
                        }`}
                        title={isPlaying ? t('settings.stop') : t('settings.play')}
                      >
                        {isPlaying ? <Square size={12} /> : <Play size={12} />}
                      </button>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 底部操作栏 */}
      <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 p-4 flex items-center justify-between z-10">
        <button
          onClick={handleReset}
          className="px-6 py-2.5 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 transition-colors flex items-center gap-2"
        >
          <RotateCcw size={18} />
          {t('settings.reset')}
        </button>
        <button
          onClick={handleSave}
          className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white rounded-xl text-sm font-medium transition-colors flex items-center gap-2 shadow-lg shadow-blue-500/25"
        >
          <Save size={18} />
          {t('settings.save')}
        </button>
      </div>

      {/* 提示消息 */}
      {saved && (
        <div className="fixed top-4 right-4 px-4 py-3 bg-green-500 text-white rounded-xl shadow-lg flex items-center gap-2 animate-fade-in">
          <Check size={18} />
          {t('settings.saved')}
        </div>
      )}

      {resetSuccess && (
        <div className="fixed top-4 right-4 px-4 py-3 bg-blue-500 text-white rounded-xl shadow-lg flex items-center gap-2 animate-fade-in">
          <Check size={18} />
          {t('settings.resetSuccess')}
        </div>
      )}
    </div>
  );
}
