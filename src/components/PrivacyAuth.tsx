import { useState } from 'react';
import { Lock, Eye, EyeOff, Key, ArrowRight, Shield } from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

interface PrivacyAuthProps {
  hasPassword: boolean;
  onAuthenticate: (password: string) => boolean;
  onSetupPassword: (password: string) => Promise<void>;
}

export function PrivacyAuth({ hasPassword, onAuthenticate, onSetupPassword }: PrivacyAuthProps) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isFirstTime, setIsFirstTime] = useState(!hasPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isFirstTime) {
      // 首次设置密码
      if (password.length < 4) {
        setError(t('privacy.pwdTooShort'));
        return;
      }
      if (password !== confirmPassword) {
        setError(t('privacy.pwdMismatch'));
        return;
      }
      await onSetupPassword(password);
    } else {
      // 验证密码
      if (!password.trim()) {
        setError(t('privacy.pwdRequired'));
        return;
      }
      const success = onAuthenticate(password);
      if (!success) {
        setError(t('privacy.pwdWrong'));
        setPassword('');
      }
    }
  };

  return (
    <div className="min-h-[400px] flex items-center justify-center">
      <div className="w-full max-w-md">
        {/* 图标和标题 */}
        <div className="text-center mb-8">
          <div className="w-20 h-20 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-lg">
            <Shield className="w-10 h-10 text-white" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">
            {isFirstTime ? t('privacy.setupTitle') : t('privacy.spaceName')}
          </h2>
          <p className="text-gray-500">
            {isFirstTime
              ? t('privacy.setupDesc')
              : t('privacy.authDesc')}
          </p>
        </div>

        {/* 表单 */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              {isFirstTime ? t('privacy.setupBtn') : t('privacy.authBtn')}
            </label>
            <div className="relative">
              <Key className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isFirstTime ? t('privacy.setupPlaceholder') : t('privacy.authPlaceholder')}
                className="w-full pl-10 pr-12 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {isFirstTime && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                {t('privacy.confirmPassword')}
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t('privacy.confirmPlaceholder')}
                  className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-xl hover:opacity-90 transition-opacity font-medium flex items-center justify-center gap-2"
          >
            {isFirstTime ? t('privacy.setupBtn') : t('privacy.enterBtn')}
            <ArrowRight className="w-5 h-5" />
          </button>

          {!isFirstTime && (
            <button
              type="button"
              onClick={async () => {
                setIsFirstTime(true);
                setPassword('');
                setConfirmPassword('');
                setError('');
                // 重置密码时清除验证状态
                await onSetupPassword('');
              }}
              className="w-full py-2 text-sm text-gray-500 hover:text-purple-600 transition-colors"
            >
              {t('privacy.resetPwd')}
            </button>
          )}
        </form>

        {/* 安全提示 */}
        <div className="mt-8 p-4 bg-purple-50 rounded-xl border border-purple-100">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-purple-600 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-purple-800">
              <p className="font-medium mb-1">{t('privacy.securityNote')}</p>
              <p className="text-purple-700">
                {t('privacy.isolationNote')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
