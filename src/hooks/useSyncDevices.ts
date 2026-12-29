import { useCallback, useEffect, useState } from 'react';
import { getTranslator } from '../i18n';

/**
 * 已同步设备注册表
 * 记录在本机执行过同步操作的设备信息，持久化到 chrome.storage.local
 */

export interface SyncDeviceRecord {
  /** 设备唯一 ID（localStorage 持久化） */
  id: string;
  /** 设备显示名称，如 "macOS · Chrome" */
  name: string;
  /** 操作系统，如 macOS / Windows / Android */
  platform: string;
  /** 浏览器名称 */
  browser: string;
  /** 最后一次同步时间戳 */
  lastSyncTime: number;
  /** 最后一次同步动作 */
  lastAction: 'upload' | 'download';
  /** 最后一次同步使用的服务器名称 */
  lastServerName: string;
  /** 最后一次同步的书签数量 */
  lastBookmarkCount?: number;
}

const STORAGE_DEVICES_KEY = 'sync_devices_registry';
const DEVICE_ID_KEY = 'sync_device_id';

function detectPlatform(): string {
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  if (uaData?.platform) return uaData.platform;
  const p = navigator.platform || '';
  if (/Win/i.test(p)) return 'Windows';
  if (/Mac/i.test(p)) return 'macOS';
  if (/Linux/i.test(p)) return 'Linux';
  if (/iPhone|iPad|iPod/i.test(p)) return 'iOS';
  if (/Android/i.test(p)) return 'Android';
  return getTranslator()('sync.unknownSystem');
}

function detectBrowser(): string {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return getTranslator()('sync.browserGeneric');
}

function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = `device_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export function getCurrentDeviceName(): string {
  return `${detectPlatform()} · ${detectBrowser()}`;
}

export function useSyncDevices() {
  const [devices, setDevices] = useState<SyncDeviceRecord[]>([]);
  const [currentDeviceId] = useState<string>(() => getDeviceId());

  const loadDevices = useCallback(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    chrome.storage.local.get([STORAGE_DEVICES_KEY], (result) => {
      const list = (result?.[STORAGE_DEVICES_KEY] as SyncDeviceRecord[]) || [];
      setDevices(
        [...list].sort((a, b) => b.lastSyncTime - a.lastSyncTime)
      );
    });
  }, []);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  /** 在本机执行一次成功同步后，登记/更新本机设备记录 */
  const registerSync = useCallback(
    (action: 'upload' | 'download', serverName: string, bookmarkCount?: number) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
      const record: SyncDeviceRecord = {
        id: getDeviceId(),
        name: getCurrentDeviceName(),
        platform: detectPlatform(),
        browser: detectBrowser(),
        lastSyncTime: Date.now(),
        lastAction: action,
        lastServerName: serverName,
        lastBookmarkCount: bookmarkCount,
      };
      chrome.storage.local.get([STORAGE_DEVICES_KEY], (result) => {
        const list: SyncDeviceRecord[] = (result?.[STORAGE_DEVICES_KEY] as SyncDeviceRecord[]) || [];
        const idx = list.findIndex(d => d.id === record.id);
        if (idx >= 0) {
          list[idx] = record;
        } else {
          list.push(record);
        }
        chrome.storage.local.set({ [STORAGE_DEVICES_KEY]: list }, loadDevices);
      });
    },
    [loadDevices]
  );

  return { devices, currentDeviceId, registerSync, refreshDevices: loadDevices };
}
