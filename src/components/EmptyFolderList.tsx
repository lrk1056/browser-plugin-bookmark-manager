import { useState } from 'react';
import { FolderOpen, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { ConfirmDeleteDialog, ActionErrorToast } from './ConfirmDeleteDialog';
import type { EmptyFolder } from '../types';
import { useI18n } from '../hooks/useI18n';

interface EmptyFolderListProps {
  folders: EmptyFolder[];
  onDelete: (ids: string[]) => Promise<void>;
}

/** 页面内两个删除按钮共用的禁用视觉，保证任何不可用场景都呈现一致的置灰效果 */
const DELETE_DISABLED_STYLE =
  'disabled:cursor-not-allowed disabled:opacity-60 disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-gray-700 dark:disabled:text-gray-500';

const CHECKBOX_STYLE =
  'w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed';

export function EmptyFolderList({ folders, onDelete }: EmptyFolderListProps) {
  const { t } = useI18n();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // 数据源可能因隐私设置或同步发生变化：过滤失效选中项，
  // 让计数、全选状态、按钮可用性始终由同一份「有效选中」推导。
  const folderIds = new Set(folders.map((f) => f.id));
  const validSelectedIds = Array.from(selectedIds).filter((id) => folderIds.has(id));
  const selectedCount = validSelectedIds.length;
  const hasFolders = folders.length > 0;
  const hasSelection = selectedCount > 0;
  // 统一的删除前置条件：有可选文件夹 + 至少勾选一项 + 当前未在删除
  const deleteDisabled = !hasFolders || !hasSelection || deleting;
  const disabledReason = deleting
    ? t('privacy.emptyFolders.deleting')
    : !hasFolders
      ? t('privacy.emptyFolders.noFoldersAvail')
      : !hasSelection
        ? t('privacy.emptyFolders.selectFirst')
        : undefined;

  const toggleSelection = (id: string) => {
    const newSet = new Set(validSelectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const selectAll = () => {
    if (!hasFolders || deleting) return;
    if (selectedCount === folders.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(folders.map((f) => f.id)));
    }
  };

  const handleDeleteSelected = () => {
    if (deleteDisabled) return;
    setPendingDeleteIds(validSelectedIds);
  };

  // 「全部删除」仍清理整个列表，但要求先勾选至少一项，避免未选择时误删
  const handleDeleteAll = () => {
    if (deleteDisabled) return;
    setPendingDeleteIds(folders.map((f) => f.id));
  };

  // 确认后仅删除对应项，失败时保留选中状态并提示
  const confirmDelete = async () => {
    const ids = pendingDeleteIds;
    if (!ids || ids.length === 0) return;
    setPendingDeleteIds(null);
    setDeleting(true);
    try {
      await onDelete(ids);
      setSelectedIds(new Set());
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('privacy.emptyFolders.deleteFailedKept'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 警告提示：仅在存在可清理文件夹时展示 */}
      {hasFolders && (
        <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl p-4 flex items-start gap-3">
          <AlertTriangle size={20} className="text-yellow-600 dark:text-yellow-500 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="font-medium text-yellow-800 dark:text-yellow-400">{t('privacy.emptyFolders.foundCount', { count: folders.length })}</h4>
            <p className="text-sm text-yellow-700 dark:text-yellow-500 mt-1">
              {t('privacy.emptyFolders.desc')}
            </p>
          </div>
        </div>
      )}

      {/* 操作栏：空状态同样渲染，按钮统一禁用，避免页面结构与交互跳变 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <label className={`flex items-center gap-2 ${hasFolders && !deleting ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
            <input
              type="checkbox"
              checked={hasFolders && selectedCount === folders.length}
              onChange={selectAll}
              disabled={!hasFolders || deleting}
              className={CHECKBOX_STYLE}
            />
            <span className="text-sm text-gray-600 dark:text-gray-400">
              {t('privacy.emptyFolders.selectAll', { selected: selectedCount, total: folders.length })}
            </span>
          </label>
          <span className="text-sm text-gray-500 dark:text-gray-400" aria-live="polite">
            {!hasFolders
              ? t('privacy.emptyFolders.noFoldersAvail')
              : hasSelection
                ? t('privacy.emptyFolders.selectedCount', { count: selectedCount })
                : t('privacy.emptyFolders.selectForDelete')}
          </span>
        </div>
        <div className="flex gap-3">
          <button
            onClick={handleDeleteSelected}
            disabled={deleteDisabled}
            title={disabledReason ?? t('privacy.emptyFolders.deleteSelectedBtn')}
            className={`px-4 py-2 bg-red-500 enabled:hover:bg-red-600 text-white rounded-lg flex items-center gap-2 transition-colors ${DELETE_DISABLED_STYLE}`}
          >
            <Trash2 size={18} />
            {t('privacy.emptyFolders.deleteSelected')}{selectedCount > 0 ? ` (${selectedCount})` : ''}
          </button>
          <button
            onClick={handleDeleteAll}
            disabled={deleteDisabled}
            title={disabledReason ?? t('privacy.emptyFolders.deleteAllBtn', { count: folders.length })}
            className={`px-4 py-2 bg-orange-500 enabled:hover:bg-orange-600 text-white rounded-lg flex items-center gap-2 transition-colors ${DELETE_DISABLED_STYLE}`}
          >
            <Trash2 size={18} />
            {t('privacy.emptyFolders.deleteAll')}{folders.length > 0 ? ` (${folders.length})` : ''}
          </button>
        </div>
      </div>

      {/* 空文件夹列表 / 空状态 */}
      {hasFolders ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="max-h-[500px] overflow-auto">
            {folders.map((folder) => (
              <div
                key={folder.id}
                className="flex items-center gap-4 px-6 py-4 border-b border-gray-100 dark:border-gray-700 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(folder.id)}
                  onChange={() => toggleSelection(folder.id)}
                  disabled={deleting}
                  className={CHECKBOX_STYLE}
                />
                <div className="w-10 h-10 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                  <FolderOpen size={20} className="text-yellow-600 dark:text-yellow-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="font-medium text-gray-900 dark:text-white">{folder.title}</h4>
                  <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{folder.path}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-dashed border-gray-300 dark:border-gray-600 py-16 px-6 text-center">
          <div className="w-20 h-20 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={40} className="text-green-500" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">{t('privacy.emptyFolders.noneFound')}</h3>
          <p className="text-gray-500 dark:text-gray-400">{t('privacy.emptyFolders.noneAvail')}</p>
          <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">{t('privacy.emptyFolders.healthy')}</p>
        </div>
      )}

      <ConfirmDeleteDialog
        open={Boolean(pendingDeleteIds && pendingDeleteIds.length > 0)}
        title={(pendingDeleteIds?.length ?? 0) > 1 ? t('privacy.emptyFolders.batchDeleteTitle') : t('privacy.emptyFolders.deleteTitle')}
        description={(pendingDeleteIds?.length ?? 0) > 1
          ? t('privacy.emptyFolders.deleteConfirmMulti', { count: pendingDeleteIds?.length ?? 0 })
          : t('privacy.emptyFolders.deleteConfirmSingle')}
        isDeleting={deleting}
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ActionErrorToast message={actionError} onDismiss={() => setActionError(null)} />
    </div>
  );
}