/**
 * EditOnGo - Constants and Configuration
 */

export const TRACK_TYPES = {
  VIDEO: 'video',
  AUDIO: 'audio',
};

export const DEFAULT_PROJECT = {
  name: 'Untitled Project',
  fps: 30,
  duration: 60, // default timeline duration in seconds (can grow dynamically)
  aspectRatio: '16:9',
  width: 1920,
  height: 1080,
};

export const ASPECT_RATIOS = {
  '16:9': { width: 1920, height: 1080, label: '16:9 (Landscape)' },
  '9:16': { width: 1080, height: 1920, label: '9:16 (Portrait / Reels / TikTok)' },
  '1:1': { width: 1080, height: 1080, label: '1:1 (Square)' },
  '4:3': { width: 1440, height: 1080, label: '4:3 (Classic)' },
  '21:9': { width: 2560, height: 1080, label: '21:9 (Ultrawide)' },
};

export const TIMELINE_CONFIG = {
  MIN_ZOOM: 10,   // px per second
  MAX_ZOOM: 400,  // px per second
  DEFAULT_ZOOM: 50, // 50px = 1 second
  TRACK_HEIGHT: 64,
  RULER_HEIGHT: 32,
  SNAP_THRESHOLD_PX: 10,
  MIN_CLIP_DURATION: 0.1, // seconds
};

export const CLIP_COLORS = {
  VIDEO: [
    '#3b82f6', // blue
    '#6366f1', // indigo
    '#8b5cf6', // violet
    '#ec4899', // pink
    '#06b6d4', // cyan
  ],
  AUDIO: [
    '#10b981', // emerald
    '#14b8a6', // teal
    '#84cc16', // lime
    '#eab308', // yellow
    '#f97316', // orange
  ],
};

