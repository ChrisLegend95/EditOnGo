/**
 * EditOnGo - MOV / QuickTime auto-conversion utility (modular source).
 * NOTE: the live page runs src/js/app.bundle.js + src/js/bundle-patches.js,
 * so the active fix lives in bundle-patches.js (wireMovAutoConvert).
 * This module is the source-of-truth for future bundle rebuilds.
 */

const FFMPEG_VERSION = '0.12.15';
const UTIL_VERSION = '0.12.2';
const CORE_VERSION = '0.12.10';
const CORE_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`;

export const CONVERT_EXTS = ['mov', 'qt', 'm4v', 'mkv', 'avi', 'wmv', 'flv', 'm2ts', 'mts', 'ts', 'vob', 'mpg', 'mpeg', '3gp', '3g2', 'dav'];

export function isMovLikeFile(file) {
  const name = (file && file.name) || '';
  const ext = name.split('.').pop().toLowerCase().split('?')[0];
  const t = (file && file.type) || '';
  return CONVERT_EXTS.includes(ext) || t === 'video/quicktime' || t === 'video/x-m4v';
}

/** Guess a media kind even when file.type is empty (some OS/browsers report "" for .mov/.mkv). */
export function guessKindFromName(file) {
  const t = (file && file.type) || '';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('image/')) return 'image';
  const ext = String((file && file.name) || '').split('.').pop().toLowerCase();
  if (['mp4', 'm4v', 'mov', 'qt', 'mkv', 'webm', 'ogv', 'avi', 'wmv', 'flv', 'm2ts', 'mts', 'ts', 'vob', 'mpg', 'mpeg', '3gp', '3g2', 'dav'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return 'image';
  return null;
}

let _ffmpeg = null;
let _loading = null;

export async function loadFFmpeg(onProgress) {
  if (_ffmpeg) return _ffmpeg;
  if (_loading) return _loading;
  _loading = (async () => {
    const { FFmpeg } = await import(`https://esm.sh/@ffmpeg/ffmpeg@${FFMPEG_VERSION}`);
    const ff = new FFmpeg();
    ff.on('progress', ({ progress }) => { try { onProgress && onProgress(progress); } catch (_) {} });
    const workerCode = `import "https://esm.sh/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/es2022/worker.mjs";`;
    const classWorkerURL = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
    await ff.load({ classWorkerURL, coreURL: CORE_BASE + '/ffmpeg-core.js', wasmURL: CORE_BASE + '/ffmpeg-core.wasm' });
    _ffmpeg = ff;
    return ff;
  })();
  try {
    return await _loading;
  } catch (e) {
    _loading = null;
    throw e;
  }
}

export async function transcodeToMp4(file, onProgress) {
  const ff = await loadFFmpeg(onProgress);
  const { fetchFile } = await import(`https://esm.sh/@ffmpeg/util@${UTIL_VERSION}`);
  const safe = String(file.name || 'video').replace(/[^a-zA-Z0-9.]+/g, '_');
  const inName = 'in_' + Date.now() + '_' + safe;
  const outName = 'out_' + Date.now() + '.mp4';
  try { await ff.deleteFile(inName); } catch (_) {}
  try { await ff.deleteFile(outName); } catch (_) {}
  await ff.writeFile(inName, await fetchFile(file));
  const ret = await ff.exec(['-i', inName, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', outName]);
  if (ret !== 0) throw new Error('converter exited with code ' + ret);
  const data = await ff.readFile(outName);
  const bytes = data && data.buffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data;
  try { await ff.deleteFile(inName); } catch (_) {}
  try { await ff.deleteFile(outName); } catch (_) {}
  const baseName = String(file.name || 'video').replace(/\.[^.]+$/, '') || 'video';
  return new File([bytes], baseName + '.mp4', { type: 'video/mp4' });
}
