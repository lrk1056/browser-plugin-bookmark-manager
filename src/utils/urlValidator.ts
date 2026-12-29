/**
 * 验证URL是否可访问
 * @param url - 要验证的URL
 * @param timeout - 超时时间（毫秒）
 * @returns Promise<boolean> - URL是否有效
 */
export async function validateUrl(url: string, timeout = 10000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    // 尝试使用HEAD请求
    await fetch(url, {
      method: 'HEAD',
      mode: 'no-cors',
      signal: controller.signal,
      headers: {
        'Accept': '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      }
    });
    clearTimeout(timer);
    return true;
  } catch {
    clearTimeout(timer);
    // HEAD请求失败，尝试GET请求
    try {
      const controller2 = new AbortController();
      const timer2 = setTimeout(() => controller2.abort(), timeout);
      await fetch(url, {
        method: 'GET',
        mode: 'no-cors',
        signal: controller2.signal,
      });
      clearTimeout(timer2);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * 批量验证URL
 * @param urls - URL列表
 * @param options - 配置选项
 * @returns Promise<Map<string, boolean>> - 每个URL的验证结果
 */
export async function batchValidateUrls(
  urls: { id: string; url: string; title: string }[],
  options: {
    timeout?: number;
    concurrentLimit?: number;
    onProgress?: (progress: { current: number; total: number; percentage: number; currentUrl: string }) => void;
  } = {}
): Promise<{ id: string; url: string; title: string; isValid: boolean }[]> {
  const { timeout = 10000, concurrentLimit = 5, onProgress } = options;
  const results: { id: string; url: string; title: string; isValid: boolean }[] = [];

  // 使用队列控制并发
  const queue = [...urls];
  let processed = 0;

  async function processNext(): Promise<void> {
    const item = queue.shift();
    if (!item) return;

    try {
      const isValid = await validateUrl(item.url, timeout);
      results.push({ ...item, isValid });
    } catch {
      results.push({ ...item, isValid: false });
    }

    processed++;
    if (onProgress) {
      onProgress({
        current: processed,
        total: urls.length,
        percentage: Math.round((processed / urls.length) * 100),
        currentUrl: item.url
      });
    }

    // 继续处理下一个
    await processNext();
  }

  // 启动多个并发任务
  const workers = Array(Math.min(concurrentLimit, urls.length))
    .fill(null)
    .map(() => processNext());

  await Promise.all(workers);

  return results;
}
