import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

interface ConfirmDeleteDialogProps {
  open: boolean;
  title: string;
  description: string;
  /** 额外的不可恢复提示，展示为红色小字 */
  warning?: string;
  confirmLabel?: string;
  isDeleting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 全项目统一的删除二次确认弹窗。
 * 视觉与交互基准为书签列表：半透明遮罩可点击关闭、红色警示图标、
 * 灰色取消 + 红色确认按钮，删除期间禁用并显示「删除中…」。
 */
export function ConfirmDeleteDialog({
  open,
  title,
  description,
  warning,
  confirmLabel,
  isDeleting = false,
  onCancel,
  onConfirm
}: ConfirmDeleteDialogProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={20} className="text-red-600 dark:text-red-400" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
        </div>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">{description}</p>
        {warning && <p className="text-xs text-red-600 dark:text-red-400 mb-4">{warning}</p>}
        {!warning && <div className="mb-4" />}
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isDeleting}
            className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={onConfirm}
            disabled={isDeleting}
            className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors disabled:opacity-50"
          >
            {isDeleting ? t('privacy.confirmDelete.deleting') : (confirmLabel ?? t('privacy.confirmDelete.title'))}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ActionToastProps {
  message: string | null;
  onDismiss: () => void;
  /** 自动消失毫秒数，0 表示常驻；默认 4.5 秒 */
  duration?: number;
}

/** 浮层自动消失逻辑：用 ref 持有最新回调，避免父组件重渲染时反复重置定时器 */
function useAutoDismiss(message: string | null, onDismiss: () => void, duration: number) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!message || duration <= 0) return;
    const timer = setTimeout(() => dismissRef.current(), duration);
    return () => clearTimeout(timer);
  }, [message, duration]);
}

/** 操作失败提示：右下角红底浮层，可手动关闭并自动消失。 */
export function ActionErrorToast({ message, onDismiss, duration = 6000 }: ActionToastProps) {
  const { t } = useI18n();
  useAutoDismiss(message, onDismiss, duration);
  if (!message) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-6 right-6 z-50 max-w-md flex items-start gap-2 px-4 py-3 bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-200 text-sm rounded-xl shadow-lg"
    >
      <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
      <span className="flex-1 whitespace-pre-line">{message}</span>
      <button
        onClick={onDismiss}
        aria-label={t('common.closeNotice')}
        className="flex-shrink-0 p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-800/60"
      >
        <X size={14} />
      </button>
    </div>
  );
}

/** 操作成功提示：右下角绿底浮层，自动消失，用于删除/归类/撤销后的结果反馈。 */
export function ActionSuccessToast({ message, onDismiss, duration = 4500 }: ActionToastProps) {
  const { t } = useI18n();
  useAutoDismiss(message, onDismiss, duration);
  if (!message) return null;

  return (
    <div
      role="status"
      className="fixed bottom-6 right-6 z-50 max-w-md flex items-start gap-2 px-4 py-3 bg-green-50 dark:bg-green-900/40 border border-green-200 dark:border-green-800 text-green-700 dark:text-green-200 text-sm rounded-xl shadow-lg"
    >
      <CheckCircle2 size={16} className="flex-shrink-0 mt-0.5" />
      <span className="flex-1 whitespace-pre-line">{message}</span>
      <button
        onClick={onDismiss}
        aria-label={t('common.closeNotice')}
        className="flex-shrink-0 p-0.5 rounded hover:bg-green-100 dark:hover:bg-green-800/60"
      >
        <X size={14} />
      </button>
    </div>
  );
}
