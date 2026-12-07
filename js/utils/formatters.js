/**
 * EditOnGo - Utility Formatters & Math Helpers
 */

/**
 * Format time in seconds to HH:MM:SS:FF or MM:SS:FF format
 * @param {number} seconds 
 * @param {number} fps 
 * @param {boolean} includeHours 
 * @returns {string}
 */
export function formatTimecode(seconds = 0, fps = 30, includeHours = true) {
  if (isNaN(seconds) || seconds < 0) seconds = 0;
  
  const totalFrames = Math.floor(seconds * fps);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(seconds);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);

  const pad = (n, len = 2) => String(n).padStart(len, '0');

  if (includeHours || hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  }
  return `${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

/**
 * Format seconds to standard readable duration string (e.g. 01:23.4s)
 * @param {number} seconds 
 * @returns {string}
 */
export function formatDuration(seconds = 0) {
  if (isNaN(seconds) || seconds < 0) seconds = 0;
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(mins)}:${pad(secs)}s`;
}

/**
 * Format bytes to human-readable size
 * @param {number} bytes 
 * @returns {string}
 */
export function formatFileSize(bytes = 0) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

/**
 * Generate unique alphanumeric ID
 * @param {string} prefix 
 * @returns {string}
 */
export function generateId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
}

/**
 * Clamp a number between min and max
 * @param {number} val 
 * @param {number} min 
 * @param {number} max 
 * @returns {number}
 */
export function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

