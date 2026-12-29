import { useState } from 'react';
import { Info, ChevronDown, ChevronUp, ShieldCheck, AlertTriangle, XCircle, RefreshCw } from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

interface StatusCodeRule {
  code: string;
  labelKey: string;
  result: 'ok' | 'error';
}

interface StatusCodeCategory {
  titleKey: string;
  icon: React.ReactNode;
  color: string;
  bgColor: string;
  descriptionKey: string;
  rules: StatusCodeRule[];
}

// 状态码判定规则（文案经由 i18n 键在渲染处翻译）
const STATUS_CODE_CATEGORIES: StatusCodeCategory[] = [
  {
    titleKey: 'validator.hints.cat2xxTitle',
    icon: <ShieldCheck className="w-5 h-5" />,
    color: 'text-emerald-600',
    bgColor: 'bg-emerald-50',
    descriptionKey: 'validator.hints.cat2xxDesc',
    rules: [
      { code: '200', labelKey: 'validator.hints.r200Name', result: 'ok' },
      { code: '201-299', labelKey: 'validator.hints.r2xxOtherName', result: 'ok' }
    ]
  },
  {
    titleKey: 'validator.hints.cat3xxTitle',
    icon: <RefreshCw className="w-5 h-5" />,
    color: 'text-amber-600',
    bgColor: 'bg-amber-50',
    descriptionKey: 'validator.hints.cat3xxDesc',
    rules: [
      { code: '301', labelKey: 'validator.hints.r301Name', result: 'ok' },
      { code: '302/307', labelKey: 'validator.hints.r302Name', result: 'ok' },
      { code: '304', labelKey: 'validator.hints.r304Name', result: 'ok' },
      { code: '3xx', labelKey: 'validator.hints.r3xxOtherName', result: 'ok' }
    ]
  },
  {
    titleKey: 'validator.hints.catSpecialTitle',
    icon: <ShieldCheck className="w-5 h-5" />,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50',
    descriptionKey: 'validator.hints.catSpecialDesc',
    rules: [
      { code: '401', labelKey: 'validator.hints.r401Name', result: 'ok' },
      { code: '403', labelKey: 'validator.hints.r403Name', result: 'ok' },
      { code: '405', labelKey: 'validator.hints.r405Name', result: 'ok' },
      { code: '406', labelKey: 'validator.hints.r406Name', result: 'ok' },
      { code: '407', labelKey: 'validator.hints.r407Name', result: 'ok' },
      { code: '408', labelKey: 'validator.hints.r408Name', result: 'ok' },
      { code: '412', labelKey: 'validator.hints.r412Name', result: 'ok' },
      { code: '418', labelKey: 'validator.hints.r418Name', result: 'ok' },
      { code: '429', labelKey: 'validator.hints.r429Name', result: 'ok' }
    ]
  },
  {
    titleKey: 'validator.hints.cat4xxTitle',
    icon: <XCircle className="w-5 h-5" />,
    color: 'text-rose-600',
    bgColor: 'bg-rose-50',
    descriptionKey: 'validator.hints.cat4xxDesc',
    rules: [
      { code: '400', labelKey: 'validator.hints.r400Name', result: 'error' },
      { code: '404', labelKey: 'validator.hints.r404Name', result: 'error' },
      { code: '410', labelKey: 'validator.hints.r410Name', result: 'error' },
      { code: '4xx', labelKey: 'validator.hints.r4xxOtherName', result: 'error' }
    ]
  },
  {
    titleKey: 'validator.hints.cat5xxTitle',
    icon: <AlertTriangle className="w-5 h-5" />,
    color: 'text-orange-600',
    bgColor: 'bg-orange-50',
    descriptionKey: 'validator.hints.cat5xxDesc',
    rules: [
      { code: '500', labelKey: 'validator.hints.r500Name', result: 'error' },
      { code: '502', labelKey: 'validator.hints.r502Name', result: 'error' },
      { code: '503', labelKey: 'validator.hints.r503Name', result: 'error' },
      { code: '504', labelKey: 'validator.hints.r504Name', result: 'error' },
      { code: '5xx', labelKey: 'validator.hints.r5xxOtherName', result: 'error' }
    ]
  }
];

// 请求策略（文案经由 i18n 键在渲染处翻译）
const REQUEST_STRATEGY = [
  {
    step: 1,
    titleKey: 'validator.hints.s1Name',
    descriptionKey: 'validator.hints.s1Desc'
  },
  {
    step: 2,
    titleKey: 'validator.hints.s2Name',
    descriptionKey: 'validator.hints.s2Desc'
  },
  {
    step: 3,
    titleKey: 'validator.hints.s3Name',
    descriptionKey: 'validator.hints.s3Desc'
  },
  {
    step: 4,
    titleKey: 'validator.hints.s4Name',
    descriptionKey: 'validator.hints.s4Desc'
  }
];

export function ValidationStrategyHint() {
  const { t } = useI18n();
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="bg-gradient-to-r from-blue-50/80 to-indigo-50/80 border border-blue-200 rounded-xl overflow-hidden">
      {/* 标题栏 */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-blue-100/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-blue-600" />
          <span className="text-sm font-medium text-blue-900">{t('validator.hints.title')}</span>
          <span className="text-xs text-blue-600/70">{t('validator.hints.clickExpand')}</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-blue-600" />
        ) : (
          <ChevronDown className="w-4 h-4 text-blue-600" />
        )}
      </button>

      {/* 展开内容 */}
      {isExpanded && (
        <div className="px-4 pb-4 border-t border-blue-200/50">
          {/* 请求策略 */}
          <div className="mt-4">
            <h4 className="text-xs font-semibold text-gray-700 mb-2 uppercase tracking-wider">{t('validator.hints.requestStrategy')}</h4>
            <div className="grid grid-cols-2 gap-2">
              {REQUEST_STRATEGY.map((item) => (
                <div
                  key={item.step}
                  className="flex items-start gap-2 bg-white/70 rounded-lg p-2.5"
                >
                  <span className="flex-shrink-0 w-5 h-5 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-xs font-bold">
                    {item.step}
                  </span>
                  <div>
                    <div className="text-xs font-medium text-gray-900">{t(item.titleKey)}</div>
                    <div className="text-[10px] text-gray-500 mt-0.5 leading-tight">{t(item.descriptionKey)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 状态码分类 */}
          <div className="mt-4">
            <h4 className="text-xs font-semibold text-gray-700 mb-2 uppercase tracking-wider">{t('validator.hints.statusRules')}</h4>
            <div className="space-y-2">
              {STATUS_CODE_CATEGORIES.map((category) => (
                <div
                  key={category.titleKey}
                  className={`${category.bgColor} rounded-lg p-3 border border-opacity-50`}
                  style={{ borderColor: 'currentColor' }}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className={category.color}>{category.icon}</span>
                    <span className={`text-xs font-semibold ${category.color}`}>{t(category.titleKey)}</span>
                  </div>
                  <p className="text-[11px] text-gray-600 mb-2">{t(category.descriptionKey)}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {category.rules.map((rule) => (
                      <div
                        key={rule.code}
                        className={`flex items-center gap-1.5 text-[10px] px-2 py-1 rounded ${
                          rule.result === 'ok'
                            ? 'bg-white/80 text-emerald-700'
                            : 'bg-white/80 text-rose-700'
                        }`}
                      >
                        <span className="font-mono font-bold">{rule.code}</span>
                        <span className="text-gray-500">-</span>
                        <span className="text-gray-600">{t(rule.labelKey)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 特殊协议说明 */}
          <div className="mt-4 bg-gray-50 rounded-lg p-3 border border-gray-200">
            <h4 className="text-xs font-semibold text-gray-700 mb-2">{t('validator.hints.safeProtocolsTitle')}</h4>
            <p className="text-[11px] text-gray-600 mb-2">
              {t('validator.hints.safeProtocolsDesc')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {['chrome://', 'chrome-extension://', 'edge://', 'brave://', 'about:', 'file://', 'data:', 'javascript:'].map(
                (protocol) => (
                  <span
                    key={protocol}
                    className="px-2 py-0.5 bg-white text-gray-600 text-[10px] rounded border border-gray-200 font-mono"
                  >
                    {protocol}
                  </span>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
