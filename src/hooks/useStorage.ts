import { useState, useEffect, useCallback } from 'react';

// 使用 Chrome Storage API 的 Hook
export function useStorage<T>(key: string, defaultValue: T) {
  const [value, setValue] = useState<T>(defaultValue);
  const [loading, setLoading] = useState(true);

  // 从 storage 读取值
  useEffect(() => {
    const loadValue = async () => {
      try {
        const result = await chrome.storage.local.get(key);
        if (result[key] !== undefined) {
          setValue(result[key] as T);
        }
      } catch (error) {
        console.error('读取存储失败:', error);
      } finally {
        setLoading(false);
      }
    };

    loadValue();
  }, [key]);

  // 保存值到 storage
  const saveValue = useCallback(
    async (newValue: T) => {
      try {
        await chrome.storage.local.set({ [key]: newValue });
        setValue(newValue);
        return true;
      } catch (error) {
        console.error('保存存储失败:', error);
        return false;
      }
    },
    [key]
  );

  // 删除值
  const removeValue = useCallback(async () => {
    try {
      await chrome.storage.local.remove(key);
      setValue(defaultValue);
      return true;
    } catch (error) {
      console.error('删除存储失败:', error);
      return false;
    }
  }, [key, defaultValue]);

  return { value, setValue: saveValue, removeValue, loading };
}

// 同步类型的 storage hook（使用 sync 区域）
export function useSyncStorage<T>(key: string, defaultValue: T) {
  const [value, setValue] = useState<T>(defaultValue);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadValue = async () => {
      try {
        const result = await chrome.storage.sync.get(key);
        if (result[key] !== undefined) {
          setValue(result[key] as T);
        }
      } catch (error) {
        console.error('读取同步存储失败:', error);
      } finally {
        setLoading(false);
      }
    };

    loadValue();
  }, [key]);

  const saveValue = useCallback(
    async (newValue: T) => {
      try {
        await chrome.storage.sync.set({ [key]: newValue });
        setValue(newValue);
        return true;
      } catch (error) {
        console.error('保存同步存储失败:', error);
        return false;
      }
    },
    [key]
  );

  return { value, setValue: saveValue, loading };
}
