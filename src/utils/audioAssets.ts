/** 音频资源统一以压缩后的 .mp3 分发，并兼容旧设置里保存的 .wav 文件名。 */
export function normalizeAudioFile(filename: string): string {
  const trimmed = (filename || '').trim();
  if (!trimmed) return '1.mp3';
  const withoutWav = trimmed.replace(/\.wav$/i, '');
  return withoutWav.includes('.') ? withoutWav : `${withoutWav}.mp3`;
}

export function getAudioSrc(filename: string): string {
  return `/audios/${normalizeAudioFile(filename)}`;
}
