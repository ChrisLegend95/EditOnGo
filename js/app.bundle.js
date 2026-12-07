/**
 * EditOnGo - Standalone Application Bundle
 * (build: current session — mark points, multi-select, split-linked-audio)
 * Complete NLE Engine with Timeline Playhead-Anchored Zoom & Ctrl+Wheel, Interactive 8-Point + Rotation Gizmo,
 * Automatic Gizmo Track Switching, Loop In/Out Mark Points, Extended Transitions with Easing Curves/Splines,
 * and Clean Multi-track Audio Synthesis.
 */

(function () {
  'use strict';

  // Prevent browser default behavior of navigating away when dropping files
  window.addEventListener('dragover', (e) => e.preventDefault(), false);
  window.addEventListener('drop', (e) => e.preventDefault(), false);

  // ==========================================
  // 1. CONSTANTS & CONFIG
  // ==========================================

  const TRACK_TYPES = {
    VIDEO: 'video',
    AUDIO: 'audio',
    TEXT: 'text',
    GROUP: 'group',
  };

  const DEFAULT_PROJECT = {
    name: 'Untitled Project',
    fps: 30,
    duration: 60,
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
  };

  const ASPECT_RATIOS = {
    '16:9': { width: 1920, height: 1080, label: '16:9 (Landscape)' },
    '9:16': { width: 1080, height: 1920, label: '9:16 (Portrait / Reels / TikTok)' },
    '1:1': { width: 1080, height: 1080, label: '1:1 (Square)' },
    '4:3': { width: 1440, height: 1080, label: '4:3 (Classic)' },
    '21:9': { width: 2560, height: 1080, label: '21:9 (Ultrawide)' },
  };

  const RESOLUTION_PRESETS = {
    '16:9': [[3840, 2160, '4K UHD'], [2560, 1440, '2K QHD'], [1920, 1080, '1080p Full HD'], [1280, 720, '720p HD'], [640, 360, '360p']],
    '9:16': [[2160, 3840, '4K Portrait'], [1080, 1920, '1080×1920'], [720, 1280, '720×1280'], [480, 854, '480×854']],
    '1:1': [[2048, 2048, '2048×2048'], [1080, 1080, '1080×1080'], [720, 720, '720×720']],
    '4:3': [[1920, 1440, '1920×1440'], [1600, 1200, '1600×1200'], [1440, 1080, '1440×1080'], [800, 600, '800×600']],
    '21:9': [[3440, 1440, '3440×1440'], [2560, 1080, '2560×1080'], [1280, 540, '1280×540']],
  };

  const FPS_OPTIONS = [24, 25, 30, 48, 50, 60];

  const TIMELINE_CONFIG = {
    MIN_ZOOM: 10,
    MAX_ZOOM: 400,
    DEFAULT_ZOOM: 50,
    TRACK_HEIGHT: 64,
    MIN_ROW_HEIGHT: 28,
    MAX_ROW_HEIGHT: 140,
    RULER_HEIGHT: 30,
    SNAP_THRESHOLD_PX: 12,
    MIN_CLIP_DURATION: 0.1,
  };

  // Effective per-track row height: an explicit per-track `height` wins,
  // otherwise the global TRACK_HEIGHT applies (tracks created without a
  // custom height inherit the global default).
  function trackRowHeight(track) {
    return track && track.height != null ? track.height : TIMELINE_CONFIG.TRACK_HEIGHT;
  }

  // Still images have no intrinsic length (they're created with a 5s default),
  // so their clips may be extended far beyond the default — 12h is effectively
  // "as long as you want" while keeping the ruler/scroll sane.
  const MAX_STILL_EXTEND_SECONDS = 12 * 60 * 60;

  // Animated backgrounds pulse on integer harmonics of this fundamental period,
  // so the whole animation returns to its exact start state every N seconds and
  // loops seamlessly (no jump) at any loop point that's a multiple of it.
  const BG_LOOP_SECONDS = 8;

  const CLIP_COLORS = {
    VIDEO: ['#3b82f6', '#6366f1', '#8b5cf6', '#ec4899', '#06b6d4'],
    AUDIO: ['#10b981', '#14b8a6', '#84cc16', '#eab308', '#f97316'],
    TEXT: ['#7c3aed', '#9333ea', '#a855f7', '#c026d3', '#db2777'],
    GROUP: ['#8b5cf6', '#a78bfa', '#6d28d9', '#9333ea'],
  };

  // Premade colors a user can assign to a track (badge, lane stripe, header tint)
  const TRACK_COLOR_PRESETS = ['#2563eb', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0891b2', '#ca8a04', '#475569'];

  function getTrackColor(track) {
    return (track && track.color) || TRACK_COLOR_PRESETS[0];
  }

  // --- Track color picker popover (fixed-position, appended to body so it never clips) ---
  let _colorPopover = null;
  let _colorPopoverAnchor = null;
  function closeTrackColorPopover() {
    if (_colorPopover) { _colorPopover.remove(); _colorPopover = null; _colorPopoverAnchor = null; }
    document.removeEventListener('mousedown', _onColorPopoverDocDown);
  }
  function _onColorPopoverDocDown(e) {
    if (_colorPopover && _colorPopoverAnchor && !_colorPopover.contains(e.target) && !_colorPopoverAnchor.contains(e.target)) {
      closeTrackColorPopover();
    }
  }
  function showTrackColorPicker(anchor, track, onPick) {
    closeTrackColorPopover();
    const pop = document.createElement('div');
    pop.className = 'track-color-popover';
    const title = document.createElement('div');
    title.className = 'track-color-popover-title';
    title.textContent = 'Track color';
    pop.appendChild(title);
    const grid = document.createElement('div');
    grid.className = 'track-color-grid';
    const current = getTrackColor(track);
    TRACK_COLOR_PRESETS.forEach((c) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'track-color-swatch' + (c === current ? ' active' : '');
      sw.style.background = c;
      sw.title = c;
      sw.addEventListener('click', () => {
        closeTrackColorPopover();
        onPick(c);
      });
      grid.appendChild(sw);
    });
    pop.appendChild(grid);
    document.body.appendChild(pop);
    _colorPopover = pop;
    _colorPopoverAnchor = anchor;

    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth || 176;
    let left = r.left;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
    let top = r.bottom + 6;
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    document.addEventListener('mousedown', _onColorPopoverDocDown);
  }

  // ==========================================
  // TRANSITIONS (single-clip in/out + cross-clip "connect" transitions)
  // ==========================================

  const TRANSITION_OPTIONS = {
    none: 'None (Cut)',
    fade: 'Fade (Dissolve)',
    'cross-dissolve': 'Cross Dissolve',
    'dip-black': 'Dip to Black',
    'zoom-in': 'Zoom In',
    'zoom-out': 'Zoom Out',
    'scale-fade': 'Scale + Fade',
    'blur-in': 'Blur Fade In',
    'blur-out': 'Blur Fade Out',
    'slide-up': 'Slide Up',
    'slide-down': 'Slide Down',
    'slide-left': 'Slide Left',
    'slide-right': 'Slide Right',
    'drop-in': 'Drop In',
    'drop-out': 'Drop Out',
    spin: 'Spin 360°',
    'flip-h': 'Flip Horizontal',
    'flip-v': 'Flip Vertical',
    'wipe-left': 'Wipe Left',
    'wipe-right': 'Wipe Right',
    'wipe-up': 'Wipe Up',
    'wipe-down': 'Wipe Down',
    'wipe-tl': 'Wipe Top-Left',
    'wipe-tr': 'Wipe Top-Right',
    'wipe-bl': 'Wipe Bottom-Left',
    'wipe-br': 'Wipe Bottom-Right',
    'iris-in': 'Iris Circle In',
    'iris-out': 'Iris Circle Out',
    'box-in': 'Box Reveal',
    'box-out': 'Box Close',
    'diamond-in': 'Diamond Reveal',
    'diamond-out': 'Diamond Close',
    'star-in': 'Star Reveal',
    'star-out': 'Star Close',
    curtain: 'Curtain Blinds',
    ripple: 'Ripple Waves',
    'shake-in': 'Shake In',
    'shake-out': 'Shake Out',
    flash: 'White Flash',
    glitch: 'Glitch Static',
    lightning: 'Lightning Strike',
    fire: 'Fire Burn',
    wheel: 'Clock Sweep',
    grid: 'Grid Mosaic',
  };

  // Cross transitions live on the LATER clip of an adjacent pair and span the
  // boundary between the two clips on the same track.
  const CROSS_TRANSITION_OPTIONS = {
    fade: 'Fade (Dissolve)',
    'dip-black': 'Dip to Black',
    'zoom-in': 'Zoom In',
    'zoom-out': 'Zoom Out',
    'slide-left': 'Slide Left',
    'slide-right': 'Slide Right',
    'slide-up': 'Slide Up',
    'slide-down': 'Slide Down',
    'push-left': 'Push Left',
    'push-right': 'Push Right',
    'push-up': 'Push Up',
    'push-down': 'Push Down',
    'wipe-left': 'Wipe Left',
    'wipe-right': 'Wipe Right',
    'wipe-up': 'Wipe Up',
    'wipe-down': 'Wipe Down',
    'wipe-tl': 'Wipe Top-Left',
    'wipe-tr': 'Wipe Top-Right',
    'wipe-bl': 'Wipe Bottom-Left',
    'wipe-br': 'Wipe Bottom-Right',
    iris: 'Iris Circle',
    box: 'Box Reveal',
    diamond: 'Diamond Reveal',
    star: 'Star Reveal',
    curtain: 'Curtain Blinds',
    'blur-in': 'Blur Fade',
    spin: 'Spin 360°',
    'flip-h': 'Flip Horizontal',
    'flip-v': 'Flip Vertical',
    ripple: 'Ripple Waves',
    'shake-in': 'Shake In',
    glitch: 'Glitch Static',
    lightning: 'Lightning Strike',
    fire: 'Fire Burn',
    flash: 'White Flash',
    wheel: 'Clock Sweep',
    grid: 'Grid Mosaic',
  };

  // Cross types whose incoming clip reveals over the outgoing one via a growing
  // clip-path (wipes + center reveals). The outgoing stays fully visible and is
  // simply covered — no mirrored clip of its own (a mirror opened a background
  // gap that swept across mid-window).
  const CROSS_COVER_TYPES = new Set([
    'wipe-left', 'wipe-right', 'wipe-up', 'wipe-down',
    'wipe-tl', 'wipe-tr', 'wipe-bl', 'wipe-br',
    'iris', 'box', 'diamond', 'star', 'curtain',
    'wheel', 'grid',
  ]);

  // Cross types that cross-fade both halves while a full-frame FX overlay
  // (glitch / lightning / fire / colored flash) plays across the boundary.
  const CROSS_OVERLAY_TYPES = new Set(['glitch', 'lightning', 'fire', 'flash']);

  // Single-clip transition types whose accent color the user can choose
  // (Flash / Lightning / Fire / Glitch). Picker + inspectors use this.
  const COLORABLE_TRANSITIONS = new Set(['flash', 'glitch', 'lightning', 'fire']);

  function defaultTransColor(type) {
    return ({ flash: '#ffffff', glitch: '#00f0ff', lightning: '#9adcff', fire: '#ff7a1a' })[type] || '#ffffff';
  }
  function transColorHex(color, type) {
    return /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : defaultTransColor(type);
  }

  // --- transition rendering helpers -------------------------------------
  function shortTransLabel(type) {
    if (!type || type === 'none') return null;
    return ({
      'fade': 'fade', 'cross-dissolve': 'dissolve', 'dip-black': 'dip',
      'zoom-in': 'zoom+', 'zoom-out': 'zoom−', 'scale-fade': 'scale',
      'blur-in': 'blur+', 'blur-out': 'blur−',
      'slide-up': 'up', 'slide-down': 'down', 'slide-left': 'left', 'slide-right': 'right',
      'drop-in': 'drop+', 'drop-out': 'drop−', 'spin': 'spin',
      'flip-h': 'flip↔', 'flip-v': 'flip↕',
      'wipe-left': 'w◀', 'wipe-right': 'w▶', 'wipe-up': 'w▲', 'wipe-down': 'w▼',
      'wipe-tl': 'w↖', 'wipe-tr': 'w↗', 'wipe-bl': 'w↙', 'wipe-br': 'w↘',
      'iris-in': 'iris+', 'iris-out': 'iris−',
      'box-in': 'box+', 'box-out': 'box−',
      'diamond-in': '◇+', 'diamond-out': '◇−',
      'star-in': '★+', 'star-out': '★−', 'curtain': 'curtain',
      'ripple': 'ripple', 'shake-in': 'shake+', 'shake-out': 'shake−', 'flash': 'flash',
      'glitch': 'glitch', 'lightning': '⚡', 'fire': '🔥', 'wheel': 'clock', 'grid': 'grid',
      'push-left': 'push◀', 'push-right': 'push▶', 'push-up': 'push▲', 'push-down': 'push▼',
      'iris': 'iris', 'box': 'box', 'diamond': '◇', 'star': '★',
    })[type] || 'trans';
  }

  function _clipRect(ctx, x, y, w, h) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  function _clipCircle(ctx, cx, cy, r) {
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, r), 0, Math.PI * 2);
    ctx.clip();
  }

  function _clipDiamond(ctx, w, h, from) {
    const hw = (w / 2) * from;
    const hh = (h / 2) * from;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 - hh);
    ctx.lineTo(w / 2 + hw, h / 2);
    ctx.lineTo(w / 2, h / 2 + hh);
    ctx.lineTo(w / 2 - hw, h / 2);
    ctx.closePath();
    ctx.clip();
  }

  function _clipStar(ctx, w, h, from) {
    const cx = w / 2, cy = h / 2;
    const R = Math.max(w, h) * 0.62 * from;
    const r = R * 0.42;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? R : r;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.clip();
  }

  function _clipCurtain(ctx, w, h, from) {
    const bars = 6;
    const barW = w / bars;
    ctx.beginPath();
    for (let i = 0; i < bars; i++) {
      const bx = i * barW;
      const cx = bx + barW / 2;
      const hw = (barW / 2) * from;
      ctx.rect(cx - hw, 0, Math.max(0, hw * 2), h);
    }
    ctx.clip();
  }

  // Diagonal wipe: reveals from one corner to the opposite. Computes the
  // half-plane { n·X <= threshold } clipped to the rect and clips to it.
  function _diagonalWipe(ctx, w, h, p, corner) {
    const cxs = { tl: 0, tr: w, bl: 0, br: w }[corner];
    const cys = { tl: 0, tr: 0, bl: h, br: h }[corner];
    const oxs = { tl: w, tr: 0, bl: w, br: 0 }[corner];
    const oys = { tl: h, tr: h, bl: 0, br: 0 }[corner];
    const nx = oxs - cxs, ny = oys - cys;
    const f0 = nx * cxs + ny * cys;
    const f1 = nx * oxs + ny * oys;
    const thr = f0 + (f1 - f0) * p;
    const pts = [];
    const corners = [[0, 0], [w, 0], [w, h], [0, h]];
    for (const [x, y] of corners) {
      if (nx * x + ny * y <= thr) pts.push([x, y]);
    }
    const edges = [[[0, 0], [w, 0]], [[w, 0], [w, h]], [[w, h], [0, h]], [[0, h], [0, 0]]];
    for (const [[x1, y1], [x2, y2]] of edges) {
      const fe1 = nx * x1 + ny * y1;
      const fe2 = nx * x2 + ny * y2;
      if ((fe1 - thr) * (fe2 - thr) < 0) {
        const t = (thr - fe1) / (fe2 - fe1);
        pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
      }
    }
    if (pts.length < 3) return;
    let sx = 0, sy = 0;
    for (const [x, y] of pts) { sx += x; sy += y; }
    sx /= pts.length; sy /= pts.length;
    pts.sort((a, b) => Math.atan2(a[1] - sy, a[0] - sx) - Math.atan2(b[1] - sy, b[0] - sx));
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.clip();
  }

  // Clock sweep: a wedge sweeps around from 12 o'clock. `frac` = fraction of
  // the circle covered so far. In: the visible area IS the swept wedge. Out:
  // the wedge sweeps everything away — the visible area is the frame MINUS the
  // wedge (rect + opposite-winding wedge = punched hole via the nonzero rule).
  function _clipWheel(ctx, w, h, frac, out) {
    const cx = w / 2, cy = h / 2;
    const R = Math.hypot(w, h) * 0.75;
    const a0 = -Math.PI / 2;
    const aEnd = a0 - clamp(frac, 0, 1) * Math.PI * 2;
    ctx.beginPath();
    if (out) ctx.rect(0, 0, w, h);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
    ctx.arc(cx, cy, R, a0, aEnd, true);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.clip();
  }

  // Mosaic grid reveal: every cell grows from its own center, cascading
  // diagonally (top-left cell finishes first). Works for both directions —
  // when `out` mirrors the ramp the cells collapse away.
  function _clipGrid(ctx, w, h, from, cols = 10, rows = 6) {
    const cw = w / cols, ch = h / rows;
    ctx.beginPath();
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const k = (i + j) / (cols + rows - 2);
        const g = clamp((from - k * 0.55) / 0.45, 0, 1);
        if (g <= 0.001) continue;
        const cx = i * cw + cw / 2, cy = j * ch + ch / 2;
        ctx.rect(cx - (cw / 2) * g, cy - (ch / 2) * g, cw * g, ch * g);
      }
    }
    ctx.clip();
  }

  // --- seeded pseudo-random helpers (deterministic per clip+time bucket, so
  //     exports and paused frames stay stable instead of shimmering) ------
  function _hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function _unitRand(str) {
    return (_hashStr(str) % 10000) / 10000;
  }

  // --- full-frame FX overlay painters -----------------------------------
  // These draw in screen space (identity transform) over the whole frame AFTER
  // the clip body + dip, so glitch/lightning/fire/colored-flash transitions
  // read as genuine camera effects rather than clip-local decorations.
  let _fxScratch = null;
  function _fxBuffer(w, h) {
    if (!_fxScratch || _fxScratch.width !== w || _fxScratch.height !== h) {
      _fxScratch = document.createElement('canvas');
      _fxScratch.width = w;
      _fxScratch.height = h;
    }
    return _fxScratch;
  }

  function _fxRgba(rgb, a) {
    return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${a})`;
  }
  function _fxMix(rgb, target, amt) {
    return { r: rgb.r + (target - rgb.r) * amt, g: rgb.g + (target - rgb.g) * amt, b: rgb.b + (target - rgb.b) * amt };
  }

  function paintTransitionOverlay(ctx, w, h, o) {
    if (!o || !o.color || o.amount <= 0.01) return;
    if (o.type === 'flash') _paintFlashOverlay(ctx, w, h, o);
    else if (o.type === 'glitch') _paintGlitchOverlay(ctx, w, h, o);
    else if (o.type === 'lightning') _paintLightningOverlay(ctx, w, h, o);
    else if (o.type === 'fire') _paintFireOverlay(ctx, w, h, o);
  }

  function _paintFlashOverlay(ctx, w, h, o) {
    const A = clamp(o.amount, 0, 1);
    const rgb = hexToRgb(o.color);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = _fxRgba(rgb, 0.96 * Math.pow(A, 0.65));
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function _paintGlitchOverlay(ctx, w, h, o) {
    const A = clamp(o.amount, 0, 1);
    const t = o.time || 0;
    const bucket = Math.floor(t * 16);
    const seed = o.seed || '';
    const rgb = hexToRgb(o.color);
    const buf = _fxBuffer(w, h);
    const bctx = buf.getContext('2d');

    // chromatic-ghost pass: the whole frame is re-shifted and tinted red/cyan
    const ghost = (dx, fill, alpha) => {
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.globalAlpha = 1;
      bctx.globalCompositeOperation = 'source-over';
      bctx.filter = 'none';
      bctx.clearRect(0, 0, w, h);
      bctx.drawImage(ctx.canvas, 0, 0);
      bctx.globalCompositeOperation = 'source-in';
      bctx.fillStyle = fill;
      bctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(buf, dx, 0);
      ctx.restore();
    };

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const off = 3 + A * 10;
    ghost(-off, 'rgba(255,0,80,1)', 0.3 * A);
    ghost(off, 'rgba(0,255,255,1)', 0.3 * A);

    // torn horizontal slice bands ripped sideways across the frame
    const bands = 5 + Math.floor(A * 7);
    let y = 0;
    for (let i = 0; i < bands && y < h; i++) {
      const gap = Math.floor(_unitRand(`${seed}g${bucket}gap${i}`) * h * 0.12) + 2;
      y += gap;
      if (y >= h) break;
      const bh = Math.min(h - y, 2 + Math.floor(_unitRand(`${seed}g${bucket}h${i}`) * (8 + 42 * A)));
      if (_unitRand(`${seed}g${bucket}on${i}`) > 0.15) {
        const dx = (_unitRand(`${seed}g${bucket}dx${i}`) - 0.5) * (24 + 150 * A);
        ctx.drawImage(ctx.canvas, 0, y, w, bh, dx, y, w, bh);
      }
      if (_unitRand(`${seed}g${bucket}c${i}`) > 0.5) {
        ctx.fillStyle = _fxRgba(rgb, 0.05 + 0.2 * A);
        ctx.fillRect(0, y, w, bh);
      }
      y += bh;
    }
    // full-frame flicker + faint accent haze
    if (_unitRand(`${seed}g${bucket}fl`) > 0.6) {
      ctx.fillStyle = `rgba(255,255,255,${0.05 + 0.22 * A * _unitRand(`${seed}g${bucket}fla`)})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.fillStyle = _fxRgba(rgb, 0.045 * A);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function _paintLightningOverlay(ctx, w, h, o) {
    const A = clamp(o.amount, 0, 1);
    const t = o.time || 0;
    const bucket = Math.floor(t * 20);
    const seed = o.seed || '';
    const rgb = hexToRgb(o.color);
    const on = _unitRand(`${seed}l${bucket}on`);
    const flick = 0.5 + 0.5 * _unitRand(`${seed}l${bucket}f`);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';

    const strike = (baseX, tag) => {
      const pts = [[baseX, -10]];
      let px = baseX, py = -10;
      const yEnd = h * (0.35 + 0.6 * _unitRand(`${seed}l${bucket}ye${tag}`));
      const segs = 8 + Math.floor(_unitRand(`${seed}l${bucket}sg${tag}`) * 6);
      for (let i = 1; i <= segs; i++) {
        px += (_unitRand(`${seed}l${bucket}x${i}${tag}`) - 0.5) * w * 0.1;
        py += ((yEnd + 10) / segs) * (0.55 + _unitRand(`${seed}l${bucket}ys${i}${tag}`) * 0.9);
        pts.push([px, py]);
      }
      const path = new Path2D();
      path.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
      return path;
    };

    if (on > 0.12) {
      const baseX = w * (0.15 + 0.7 * _unitRand(`${seed}l${bucket}x0`));
      const main = strike(baseX, 'm');
      const sec = strike(Math.min(w - 10, baseX + w * 0.07), 's');
      ctx.shadowColor = _fxRgba(rgb, 0.9);
      ctx.shadowBlur = 16 + 40 * A * flick;
      ctx.strokeStyle = _fxRgba(rgb, 0.4 + 0.5 * A * flick);
      ctx.lineWidth = 2.4;
      ctx.stroke(main);
      ctx.stroke(sec);
      ctx.shadowBlur = 6;
      ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.45 * A * flick})`;
      ctx.lineWidth = 1;
      ctx.stroke(main);
      // crown glow blooming down from the strike point
      const grad = ctx.createRadialGradient(baseX, -w * 0.05, 0, baseX, -w * 0.05, w * 0.3);
      grad.addColorStop(0, _fxRgba(rgb, 0.4 * A * flick));
      grad.addColorStop(1, _fxRgba(rgb, 0));
      ctx.shadowBlur = 0;
      ctx.fillStyle = grad;
      ctx.fillRect(baseX - w * 0.3, -w * 0.35, w * 0.6, w * 0.35);
    }
    // hard white sheet-flash flicker
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(255,255,255,${0.04 + 0.26 * A * flick * (on > 0.4 ? 1 : 0.35)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function _hslRgb(H, S, L) {
    const a = S * Math.min(L, 1 - L);
    const f = (n) => {
      const k = (n + H * 12) % 12;
      return L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
  }

  // --- fire body helpers: cached value-noise FBM lattice + a reusable
  //     low-res ImageData scratch buffer (the flame body is shaded per pixel
  //     each frame, then upscaled, so it stays deterministic per time value) --
  const _fireNS = 256;
  let _fireLattice = null;
  function _fireNoise(x, y) {
    if (!_fireLattice) {
      const Lt = new Float32Array(_fireNS * _fireNS);
      let s = 987654321;
      for (let i = 0; i < Lt.length; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        Lt[i] = s / 4294967296;
      }
      _fireLattice = Lt;
    }
    const S = _fireNS;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % S) + S) % S, x1 = (x0 + 1) % S;
    const y0 = ((yi % S) + S) % S, y1 = (y0 + 1) % S;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const Lt = _fireLattice;
    const a = Lt[y0 * S + x0], b = Lt[y0 * S + x1], c = Lt[y1 * S + x0], d = Lt[y1 * S + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function _fireFbm(x, y, oct = 3) {
    let v = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < oct; o++) {
      v += amp * _fireNoise(x, y);
      tot += amp;
      x = x * 2.17 + 7.31;
      y = y * 2.17 + 1.19;
      amp *= 0.5;
    }
    return v / tot;
  }
  let _fireScratchBuf = null;
  function _fireScratchGet(cols, rows) {
    if (_fireScratchBuf && _fireScratchBuf.cols === cols && _fireScratchBuf.rows === rows) return _fireScratchBuf;
    const cv = document.createElement('canvas');
    cv.width = cols;
    cv.height = rows;
    const cctx = cv.getContext('2d');
    const img = cctx.createImageData(cols, rows);
    _fireScratchBuf = { cols, rows, cv, cctx, img };
    return _fireScratchBuf;
  }

  function _paintFireOverlay(ctx, w, h, o) {
    const A = clamp(o.amount, 0, 1);
    if (A <= 0.004) return;
    const t = o.time || 0;
    const seed = o.seed || '';
    const c = hexToRgb(o.color);
    // Build a full flame ramp from the chosen hue (default warm orange) —
    // charcoal/smoke near-black, deep ember red, saturated body, pale hot tip.
    const M = Math.max(c.r, c.g, c.b), m = Math.min(c.r, c.g, c.b);
    const d = M - m;
    const L0 = (M + m) / 510;
    const S0 = M === 0 ? 0 : d / M;
    let H0 = 0;
    if (d > 0) {
      if (M === c.r) H0 = ((c.g - c.b) / d) % 6;
      else if (M === c.g) H0 = (c.b - c.r) / d + 2;
      else H0 = (c.r - c.g) / d + 4;
      H0 = ((H0 / 6) + 1) % 1;
    }
    const hs = (S, L) => _hslRgb(H0, Math.min(1, Math.max(0, S)), Math.min(1, Math.max(0, L)));
    const hss = (dh, S, L) => _hslRgb(((H0 + dh) % 1 + 1) % 1, Math.min(1, Math.max(0, S)), Math.min(1, Math.max(0, L)));
    const warmShift = H0 < 0.16 ? -0.06 : 0;
    const colChar = hs(S0 * 0.35, 0.07);
    const colSmoke = hs(S0 * 0.3, 0.16);
    const colDeep = hss(warmShift, Math.min(1, S0 * 1.1), 0.24);
    const colBase = _fxMix(c, 255, 0.15);
    const colHot = _fxMix(c, 255, 0.35);
    const colCore = _fxMix(c, 255, 0.88);
    const emberCol = hss(warmShift, Math.min(1, S0 + 0.25), 0.3);
    const flick = 0.87 + 0.26 * _unitRand(`${seed}flick${Math.floor(t * 13)}`);
    const A2 = Math.min(1, A * flick);
    const gA = A > 0.32 ? 1 : (() => { const q = Math.max(0, (A - 0.08) / 0.24); return q * q * (3 - 2 * q); })();
    const fireH = h * (0.45 + 0.85 * A2);
    const wallTop = h - fireH;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;

    // 1) charred backdrop (source-over): the whole burn zone goes near-black
    //    (with a hint of the flame hue) so the additive fire pops hard even
    //    when the footage underneath is bright
    ctx.globalCompositeOperation = 'source-over';
    const charTop = Math.max(0, h - fireH * 1.35);
    const char = ctx.createLinearGradient(0, h, 0, charTop);
    char.addColorStop(0, _fxRgba(colChar, Math.min(1, 0.5 * A2 + 0.66) * gA));
    char.addColorStop(0.55, _fxRgba(colChar, Math.min(1, 0.5 * A2 + 0.66) * gA));
    char.addColorStop(0.74, _fxRgba(colChar, Math.min(1, 0.3 * A2 + 0.42) * gA));
    char.addColorStop(0.9, _fxRgba(colChar, Math.min(1, 0.16 * A2 + 0.2) * gA));
    char.addColorStop(1, _fxRgba(colChar, Math.min(0.4, 0.14 * A2) * gA));
    ctx.fillStyle = char;
    ctx.fillRect(0, charTop, w, h - charTop);

    // upper smoke haze — the reveal zone fills with drifting smoke so flame
    // tips and embers never sit against raw bright footage
    const haze = ctx.createLinearGradient(0, 0, 0, h * 0.82);
    haze.addColorStop(0, _fxRgba(colSmoke, Math.min(0.65, 0.5 * A2) * gA));
    haze.addColorStop(0.5, _fxRgba(colSmoke, Math.min(0.4, 0.26 * A2) * gA));
    haze.addColorStop(1, _fxRgba(colSmoke, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, h * 0.82);

    // 2) smoke plumes licking up through the burn zone — ragged dark columns
    //    give the char layer an organic, turbulent top edge
    const plumes = 9;
    for (let i = 0; i < plumes; i++) {
      const ri = _unitRand(`${seed}sm${i}`);
      const ph = _unitRand(`${seed}smp${i}`) * 1000;
      const px = ((i + 0.6 * (ri - 0.5)) / plumes) * w + Math.sin(t * 1.1 + ph) * w * 0.02;
      const pw = Math.max(w * (0.085 + 0.05 * ri) * (0.5 + 0.55 * A2), w * 0.02);
      const pH = fireH * (0.6 + 0.55 * ri) * (0.72 + 0.28 * Math.sin(t * 1.7 + ph * 2.3));
      const alpha = Math.min(1, (0.34 + 0.34 * ri) * A2) * gA;
      const g = ctx.createLinearGradient(0, h, 0, h - pH);
      g.addColorStop(0, _fxRgba(colSmoke, Math.min(0.9, alpha * 2)));
      g.addColorStop(0.6, _fxRgba(colSmoke, alpha * 0.4));
      g.addColorStop(1, _fxRgba(colSmoke, 0));
      ctx.beginPath();
      ctx.moveTo(px - pw, h);
      ctx.quadraticCurveTo(px - pw * 0.55, h - pH * 0.55, px + (ri - 0.5) * pw * 0.6, h - pH);
      ctx.quadraticCurveTo(px + pw * 0.6, h - pH * 0.42, px + pw, h);
      ctx.closePath();
      ctx.filter = `blur(${Math.max(3, w * 0.005).toFixed(1)}px)`;
      ctx.fillStyle = g;
      ctx.fill();
      ctx.filter = 'none';
    }

    // drifting smoke puffs rolling through the upper reveal zone — a few soft
    // grey bodies give the space above the flame depth instead of flat black
    ctx.filter = `blur(${Math.max(6, w * 0.008).toFixed(1)}px)`;
    const puffN = 12;
    for (let i = 0; i < puffN; i++) {
      const ri = _unitRand(`${seed}pf${i}`);
      const ph = _unitRand(`${seed}pfp${i}`) * 1000;
      const pfx = ((i + 0.5 + 0.5 * (ri - 0.5)) / puffN) * w + Math.sin(t * 0.5 + ph) * w * 0.07;
      const pfy = h * (0.03 + 0.4 * _unitRand(`${seed}pfr${i}`));
      const pr = w * (0.06 + 0.08 * _unitRand(`${seed}pfs${i}`)) * (0.85 + 0.3 * Math.sin(t * 0.6 + ph * 1.4));
      const pg = ctx.createRadialGradient(pfx, pfy, 0, pfx, pfy, pr);
      pg.addColorStop(0, _fxRgba(colSmoke, Math.min(0.4, 0.26 * A2 + 0.06) * gA));
      pg.addColorStop(1, _fxRgba(colSmoke, 0));
      ctx.fillStyle = pg;
      ctx.fillRect(pfx - pr, pfy - pr, pr * 2, pr * 2);
    }
    ctx.filter = 'none';

    // 3) fire - software-shaded turbulent flame body. A low-res buffer is
    //    shaded per pixel from FBM noise (ragged height envelope, dissolving
    //    tongue tips, interior swirls) then upscaled over the frame, so the
    //    fire reads as an organic turbulent wall, not stacked gradient blobs.
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(w * 0.5, h * 1.06, 0, w * 0.5, h * 1.06, Math.max(w, h) * 0.9);
    halo.addColorStop(0, _fxRgba(colBase, Math.min(1, 0.3 * A2) * gA));
    halo.addColorStop(0.55, _fxRgba(colHot, Math.min(1, 0.08 * A2) * gA));
    halo.addColorStop(1, _fxRgba(colDeep, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    const sstep = (e0, e1, x) => {
      const q = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
      return q * q * (3 - 2 * q);
    };
    const rampC = [
      { f: 0.0, c: { r: 255, g: 240, b: 200 } },
      { f: 0.13, c: hss(0.02, Math.min(1, S0 * 1.3), 0.75) },
      { f: 0.32, c: hss(0.035, Math.min(1, S0 * 1.7), 0.65) },
      { f: 0.5, c: hss(0.015, Math.min(1, S0 * 1.8), 0.52) },
      { f: 0.62, c: hss(-0.045, Math.min(1, S0 * 1.75), 0.48) },
      { f: 0.78, c: hss(-0.05, Math.min(1, S0 * 1.3), 0.42) },
      { f: 0.92, c: hss(-0.055, Math.min(1, S0 * 1.05), 0.4) },
      { f: 1.0, c: hss(-0.06, Math.min(1, S0 * 0.9), 0.38) }
    ];
    const rampColor = (f) => {
      const ff = Math.min(1, Math.max(0, f));
      for (let i = 0; i < rampC.length - 1; i++) {
        if (ff <= rampC[i + 1].f) {
          const a = rampC[i].c, b = rampC[i + 1].c;
          const k = (ff - rampC[i].f) / (rampC[i + 1].f - rampC[i].f);
          return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
        }
      }
      return rampC[rampC.length - 1].c;
    };

    const FH = Math.min(h, Math.max(h * 0.18, fireH * 0.92));
    const rows = Math.max(36, Math.min(216, Math.round(FH * 216 / h)));
    const cols = Math.max(80, Math.min(423, Math.round(w * 216 / h)));
    const sc = _fireScratchGet(cols, rows);
    const pix = sc.img.data;
    const hgt = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const xf = (i + 0.5) / cols;
      const xw = xf + (_fireFbm(xf * 2.3 + t * 0.22, 7.7) - 0.5) * 0.16;
      const env = 0.42 * _fireFbm(xw * 4.3 + t * 0.4, 9.7) + 0.58 * _fireFbm(xw * 9.1 + t * 0.55, 3.3 - t * 0.2);
      hgt[i] = 0.12 + 0.9 * env * (0.45 + 0.55 * A2);
    }
    for (let j = 0; j < rows; j++) {
      const yf = (rows - j - 0.5) / rows;
      let oi = j * cols * 4;
      for (let i = 0; i < cols; i++) {
        const xf = (i + 0.5) / cols;
        const sideM = Math.min(1, Math.min(xf, 1 - xf) / 0.03);
        if (yf > hgt[i] + 0.3) { oi += 4; continue; }
        const u1 = _fireFbm(xf * 4.6 + t * 0.25, yf * 3.2 - t * 0.7);
        const u2 = _fireFbm(xf * 13.5 - t * 0.5, yf * 9.5 + t * 1.2);
        const baseH = hgt[i] * (0.68 + 0.32 * sideM) + (u1 - 0.5) * 0.22;
        let C;
        if (yf <= baseH - 0.17) {
          C = baseH + 0.25;
        } else {
          const u3 = _fireFbm(xf * 14 + t * 0.35, 2.1 + yf * 1.6 - t * 0.25, 2);
          const u4 = _fireFbm(xf * 26 + t * 0.55, 5.5 + yf * 1.2 - t * 0.35, 2);
          C = baseH + (u2 - 0.5) * 0.13 * sstep(0.45, 1, yf) + (u3 - 0.5) * 0.13 + (u4 - 0.5) * 0.09;
        }
        let a = 1 - sstep(C - 0.008, C + 0.02, yf);
        if (a <= 0.02) { oi += 4; continue; }
        const aa0 = Math.min(1, a);
        let aa = aa0;
        const tex = u1 * 0.35 + u2 * 0.65;
        const tRise = 0.5 + 0.5 * sstep(0.18, 0.75, yf);
        const yw = Math.min(0.88, Math.max(0, yf + (0.5 - tex) * 0.62 * tRise));
        const base = rampColor(yw);
        let cr = base.r, cg = base.g, cb = base.b;
        const lum = 0.62 + 1.1 * tex;
        if (lum < 1 && yf < 0.5) { const dk = 0.62 + 0.38 * lum; cr *= dk; cg *= dk; cb *= dk; }
        else {
          const wk = Math.min(0.9, (lum - 1.08) * 0.85);
          cr += (255 - cr) * wk; cg += (255 - cg) * wk; cb += (255 - cb) * wk;
        }
        const sootK = Math.min(1, Math.max(0, (0.47 - tex) * 2.9)) * sstep(0.0, 0.5, yf) * sstep(0.75, 0.95, a);
        if (sootK > 0.01) { cr += (colChar.r - cr) * sootK; cg += (colChar.g - cg) * sootK; cb += (colChar.b - cb) * sootK; }
        const coreF = 1 - sstep(0.006, 0.06, yf);
        if (coreF > 0.01) {
          const wk = 0.5 * coreF;
          cr += (255 - cr) * wk; cg += (255 - cg) * wk; cb += (255 - cb) * wk;
        }
        const rim = Math.sin(Math.min(1, a / 0.7) * Math.PI);
        if (rim > 0.02) {
          const rk = 0.15 * rim;
          cr += (255 - cr) * rk; cg += (246 - cg) * rk; cb += (208 - cb) * rk;
          aa = Math.min(1, aa + 0.22 * rim);
        }
        pix[oi++] = cr; pix[oi++] = cg; pix[oi++] = cb; pix[oi++] = aa * 255;
      }
    }
    sc.cctx.putImageData(sc.img, 0, 0);
    // interior texture: dark sooty threads and thin bright filaments drawn
    // into the low-res body give the fire high-frequency vertical structure
    // (rising gas lanes) instead of a smooth gradient wash
    const bctx = sc.cctx;
    const bW = cols, bH = rows;
    const threadN = 24;
    const threadBase = bH - Math.max(4, Math.round(bH * 0.13));
    for (let k = 0; k < threadN; k++) {
      const bright = k % 2 === 0;
      const ri = _unitRand(`${seed}ft${k}`);
      const ph = _unitRand(`${seed}ftp${k}`) * 1000;
      const colI = Math.max(0, Math.min(cols - 1, Math.floor((0.02 + 0.96 * ri) * cols)));
      const ceil = Math.max(0.3, hgt[colI]) * (0.85 + 0.2 * _unitRand(`${seed}fth${k}`));
      const topY = Math.max(1, bH - bH * ceil * (0.5 + 0.5 * _unitRand(`${seed}ftl${k}`)));
      const x0 = (0.02 + 0.96 * ri) * bW;
      const swayA = (1.5 + 2.6 * _unitRand(`${seed}fts${k}`)) * (bW * 0.016);
      const swayB = (0.6 + 1.8 * _unitRand(`${seed}ftb${k}`)) * (bW * 0.016);
      const xm1 = x0 + Math.sin(t * (1.4 + ri * 1.6) + ph) * swayA;
      const xTop = x0 + Math.sin(t * (2.1 + ri * 1.9) + ph * 1.3) * swayA * 1.4 + Math.sin(t * (0.9 + ri) + ph * 2.2) * swayB;
      const pulse = 0.55 + 0.45 * Math.sin(t * (1.8 + ri * 2.2) + ph * 0.7);
      const fade = Math.pow(A2, 1.3);
      bctx.globalCompositeOperation = bright ? 'lighter' : 'source-over';
      if (bright) {
        const wcol = { r: 255, g: 248, b: 234 };
        bctx.globalAlpha = Math.min(0.5, (0.06 + 0.2 * pulse) * fade);
        const grad = bctx.createLinearGradient(0, threadBase, 0, topY);
        grad.addColorStop(0, _fxRgba(wcol, 1));
        grad.addColorStop(0.6, _fxRgba(wcol, 0.4));
        grad.addColorStop(1, _fxRgba(wcol, 0));
        bctx.strokeStyle = grad;
        bctx.lineWidth = Math.max(0.7, bW * 0.0024 * (0.6 + 0.8 * _unitRand(`${seed}ftw${k}`)));
        bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(x0, threadBase);
        bctx.bezierCurveTo(xm1, threadBase - (threadBase - topY) * 0.3, xm1 + swayB * 0.5, threadBase - (threadBase - topY) * 0.75, xTop, topY);
        bctx.stroke();
      } else {
        bctx.globalAlpha = Math.min(0.35, (0.06 + 0.18 * pulse) * fade);
        const grad = bctx.createLinearGradient(0, threadBase, 0, topY);
        grad.addColorStop(0, _fxRgba(colChar, 1));
        grad.addColorStop(1, _fxRgba(colChar, 0));
        bctx.strokeStyle = grad;
        bctx.lineWidth = Math.max(0.8, bW * 0.0032 * (0.5 + 0.7 * _unitRand(`${seed}ftw${k}`)));
        bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(x0, threadBase);
        bctx.bezierCurveTo(xm1, threadBase - (threadBase - topY) * 0.3, xm1 + swayB * 0.5, threadBase - (threadBase - topY) * 0.7, xTop, topY);
        bctx.stroke();
      }
    }
    bctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = gA;
    ctx.filter = 'blur(' + Math.max(0.8, w * 0.0005).toFixed(1) + 'px)';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sc.cv, 0, 0, cols, rows, 0, h - FH, w, FH);
    // soft luminous aura: a blurred additive copy of the body makes the
    // silhouette glow into the surrounding smoke instead of ending in a hard
    // dark-edged cutout against the backdrop
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, 0.4 * A2) * gA;
    ctx.filter = 'blur(' + (w * 0.016).toFixed(1) + 'px)';
    ctx.drawImage(sc.cv, 0, 0, cols, rows, 0, h - FH, w, FH);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // licking flame tongues: bright tapered curls thrown up above the wall
    // front so the silhouette reads as active combustion, not a smooth hill
    ctx.globalCompositeOperation = 'lighter';
    const tongueN = 20;
    for (let k = 0; k < tongueN; k++) {
      const ri = _unitRand(`${seed}tg${k}`);
      const ph = _unitRand(`${seed}tgp${k}`) * 1000;
      const xf0 = 0.03 + 0.94 * ri;
      const ci = Math.max(0, Math.min(cols - 1, Math.floor(xf0 * cols)));
      const front = h - FH * Math.min(1.02, Math.max(0.25, hgt[ci] * (0.9 + 0.2 * _unitRand(`${seed}tgh${k}`))));
      const len = FH * (0.15 + 0.36 * Math.pow(_unitRand(`${seed}tgl${k}`), 1.6)) * (0.62 + 0.55 * Math.sin(t * (2.4 + ri * 2.3) + ph));
      if (len < FH * 0.025) continue;
      const x0 = xf0 * w + Math.sin(t * (1.6 + ri * 2.6) + ph * 1.3) * w * 0.01;
      const sway = Math.sin(t * (1.9 + ri * 2.2) + ph * 1.7) * w * 0.022 * (0.5 + len / FH);
      const tc = rampColor(0.24 + 0.4 * _unitRand(`${seed}tgc${k}`));
      const tg = ctx.createLinearGradient(0, front, 0, Math.max(1, front - len));
      tg.addColorStop(0, _fxRgba(tc, 0));
      tg.addColorStop(0.4, _fxRgba(tc, Math.min(0.95, 0.7 * A2) * gA));
      tg.addColorStop(1, _fxRgba(tc, 0));
      ctx.strokeStyle = tg;
      ctx.lineWidth = Math.max(1.5, w * (0.0011 + 0.0022 * _unitRand(`${seed}tgw${k}`)));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, front + h * 0.015);
      ctx.quadraticCurveTo(x0 + sway * 0.5, front - len * 0.55, x0 + sway, Math.max(1, front - len));
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    // 3b) crimson ember bed glowing along the base (deep red pools between
    //     the flame bases)
    ctx.filter = `blur(${(w * 0.006).toFixed(1)}px)`;
    const bedN = 12;
    for (let i = 0; i < bedN; i++) {
      const ri = _unitRand(`${seed}bed${i}`);
      const ph = _unitRand(`${seed}bedp${i}`) * 1000;
      const bx = ((i + 0.5 + 0.5 * (ri - 0.5)) / bedN) * w + Math.sin(t * 2.2 + ph) * w * 0.03;
      const br = w * (0.05 + 0.06 * ri) * (0.6 + 0.6 * A2);
      const bg2 = ctx.createRadialGradient(bx, h * 1.01, 0, bx, h * 1.01, br * 1.7);
      bg2.addColorStop(0, _fxRgba(emberCol, Math.min(1, 0.65 * A2) * gA));
      bg2.addColorStop(0.55, _fxRgba(colBase, Math.min(1, 0.28 * A2) * gA));
      bg2.addColorStop(1, _fxRgba(colBase, 0));
      ctx.fillStyle = bg2;
      ctx.fillRect(bx - br * 1.7, h - br * 2.7, br * 3.4, br * 2.7);
    }

    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'lighter';
    // 4) rising embers and sparks (tiny glowing motes, brighter earlier in life)
    const embers = 30;
    for (let k = 0; k < embers; k++) {
      const ph = _unitRand(`${seed}ep${k}`) * 1000;
      const spd = 0.9 + _unitRand(`${seed}es${k}`) * 1.8;
      const cyc = ((t * spd + ph * 0.5) % 1) / 1;
      if (cyc > 0.96) continue;
      const ex = _unitRand(`${seed}ex${k}`) * w + Math.sin(t * 2.4 + ph) * w * 0.035;
      const ey = h * (1.03 - cyc * (0.1 + 0.9 * _unitRand(`${seed}eh${k}`)));
      const ea = Math.min(1, Math.pow(1 - cyc, 1.3) * A2 * (0.3 + 0.5 * _unitRand(`${seed}ea${k}`)) * gA);
      const sz = (1.6 + 2.8 * _unitRand(`${seed}ez${k}`)) * (0.65 + 0.5 * A2);
      const warm = _unitRand(`${seed}ew${k}`);
      const eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, sz * 2.4);
      eg.addColorStop(0, _fxRgba(warm > 0.3 ? colCore : colHot, Math.max(0, ea)));
      eg.addColorStop(0.45, _fxRgba(colHot, Math.max(0, ea * 0.55)));
      eg.addColorStop(1, _fxRgba(colHot, 0));
      ctx.fillStyle = eg;
      ctx.fillRect(ex - sz * 2.4, ey - sz * 2.4, sz * 4.8, sz * 4.8);
    }
    ctx.restore();
  }

  // Applies one transition to a mutable state object `s` and (for shape-based
  // transitions) sets a clip path on `ctx`. `p` is the EASED progress (in:
  // 0→1 across the window; out: 1→0, the clip is gone at p=0). `from` = reveal
  // amount, so every effect plays from "full visibility" toward "gone" when
  // `out` is true — the mirror of the in version. `out` only re-points the
  // directional effects (zoom, drop, spin) so the motion still matches the
  // transition's name.
  function applyTransition(effect, p, out, s, ctx, w, h, side = null) {
    const from = p;
    switch (effect) {
      case 'fade':
      case 'cross-dissolve':
        s.alpha *= from;
        if (effect === 'cross-dissolve') s.blur = Math.max(s.blur, (1 - from) * 6);
        break;
      case 'dip-black':
        s.alpha *= from;
        s.dip = Math.max(s.dip, 1 - from);
        break;
      // 'zoom-in' always scales the clip UP over time, 'zoom-out' DOWN — so
      // when exiting, out flips the ramp to match the name.
      case 'zoom-in': s.scale *= (out ? (1 + 0.9 * (1 - from)) : (0.1 + 0.9 * from)); s.alpha *= from; break;
      case 'zoom-out': s.scale *= (out ? (0.1 + 0.9 * from) : (1.9 - 0.9 * from)); s.alpha *= from; break;
      case 'scale-fade': s.scale *= (0.3 + 0.7 * from); s.alpha *= from; break;
      case 'blur-in':
      case 'blur-out': s.alpha *= from; s.blur = Math.max(s.blur, (1 - from) * 24); break;
      case 'slide-up': s.oy += (out ? -1 : 1) * h * (1 - from); s.alpha *= Math.min(1, from * 2.5); break;
      case 'slide-down': s.oy -= (out ? -1 : 1) * h * (1 - from); s.alpha *= Math.min(1, from * 2.5); break;
      case 'slide-left': s.ox += (out ? -1 : 1) * w * (1 - from); s.alpha *= Math.min(1, from * 2.5); break;
      case 'slide-right': s.ox -= (out ? -1 : 1) * w * (1 - from); s.alpha *= Math.min(1, from * 2.5); break;
      case 'drop-in':
      case 'drop-out': s.oy += (out ? 1 : -1) * h * (1 - from) * (1 - from); s.alpha *= from; break;
      case 'spin': s.rot += (1 - from) * 360; s.scale *= (0.2 + 0.8 * from); s.alpha *= from; break;
      case 'flash': s.flash = Math.max(s.flash, (1 - from) * 1.5); s.alpha *= Math.min(1, from * 2); s.overlay = { type: 'flash', amount: 1 - from, side }; break;
      case 'glitch':
        s.alpha *= Math.min(1, from * 3);
        {
          const gr = _unitRand(`${s.seed}gl${Math.floor((s.time || 0) * 14)}`);
          s.ox += (gr - 0.5) * w * 0.05 * (1 - from);
          s.oy += (0.5 - gr) * h * 0.02 * (1 - from);
        }
        s.overlay = { type: 'glitch', amount: 1 - from, side };
        break;
      case 'lightning':
        s.alpha *= Math.min(1, from * 1.8 + 0.2);
        s.dip = Math.max(s.dip, (1 - from) * 0.85);
        s.overlay = { type: 'lightning', amount: 1 - from, side };
        break;
      case 'fire':
        s.alpha *= from;
        s.overlay = { type: 'fire', amount: 1 - from, side };
        break;
      case 'wheel': _clipWheel(ctx, w, h, out ? (1 - from) : from, out); break;
      case 'grid': _clipGrid(ctx, w, h, from); break;
      case 'flip-h': s.sx *= Math.abs(Math.cos(Math.PI * (1 - from))); s.alpha *= from; break;
      case 'flip-v': s.sy *= Math.abs(Math.cos(Math.PI * (1 - from))); s.alpha *= from; break;
      case 'wipe-left': _clipRect(ctx, 0, 0, w * from, h); break;
      case 'wipe-right': _clipRect(ctx, w * (1 - from), 0, w * from, h); break;
      case 'wipe-up': _clipRect(ctx, 0, 0, w, h * from); break;
      case 'wipe-down': _clipRect(ctx, 0, h * (1 - from), w, h * from); break;
      case 'wipe-tl': _diagonalWipe(ctx, w, h, from, 'tl'); break;
      case 'wipe-tr': _diagonalWipe(ctx, w, h, from, 'tr'); break;
      case 'wipe-bl': _diagonalWipe(ctx, w, h, from, 'bl'); break;
      case 'wipe-br': _diagonalWipe(ctx, w, h, from, 'br'); break;
      case 'iris-in':
      case 'iris-out': _clipCircle(ctx, w / 2, h / 2, Math.hypot(w, h) * 0.5 * from); break;
      case 'box-in':
      case 'box-out': _clipRect(ctx, (w / 2) * (1 - from), (h / 2) * (1 - from), w * from, h * from); break;
      case 'diamond-in':
      case 'diamond-out': _clipDiamond(ctx, w, h, from); break;
      case 'star-in':
      case 'star-out': _clipStar(ctx, w, h, from); break;
      case 'curtain': _clipCurtain(ctx, w, h, from); break;
      case 'ripple':
        s.alpha *= from;
        s.oy += Math.sin(from * Math.PI * 6) * h * 0.05 * (1 - from);
        break;
      case 'shake-in':
      case 'shake-out':
        s.alpha *= from;
        s.ox += (Math.sin(from * 47.3) + Math.sin(from * 89.7) * 0.6) * w * 0.03 * (1 - from);
        s.oy += (Math.cos(from * 61.1) + Math.cos(from * 31.9) * 0.6) * h * 0.03 * (1 - from);
        break;
    }
  }

  // --- cross-transition picker popover (timeline badge click) ------------
  let _xPopover = null;
  let _xPopoverAnchor = null;
  function closeCrossTransitionPopover() {
    if (_xPopover) { _xPopover.remove(); _xPopover = null; _xPopoverAnchor = null; }
    document.removeEventListener('mousedown', _onXPopoverDocDown);
  }
  function _onXPopoverDocDown(e) {
    if (_xPopover && _xPopoverAnchor && !_xPopover.contains(e.target) && !_xPopoverAnchor.contains(e.target)) {
      closeCrossTransitionPopover();
    }
  }
  function showCrossTransitionPicker(anchor, clip, onChange) {
    closeCrossTransitionPopover();
    const xt = clip.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' };
    const fxColorable = COLORABLE_TRANSITIONS.has(xt.type);
    const pop = document.createElement('div');
    pop.className = 'cross-trans-popover';
    const title = document.createElement('div');
    title.className = 'cross-trans-popover-title';
    title.textContent = `Connect transition — ${clip.name}`;
    pop.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'cross-trans-grid';
    const opts = [['none', '✕ None'], ...Object.entries(CROSS_TRANSITION_OPTIONS)];
    opts.forEach(([key, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cross-trans-opt' + (xt.type === key ? ' active' : '');
      b.textContent = label;
      b.addEventListener('click', () => {
        const next = { type: key, duration: xt.duration || 0.5, easing: xt.easing || 'ease-in-out', color: xt.color || '' };
        onChange(next, true);
        closeCrossTransitionPopover();
      });
      grid.appendChild(b);
    });
    pop.appendChild(grid);

    const row = document.createElement('div');
    row.className = 'cross-trans-row';
    row.innerHTML = `
      <label class="prop-label">Duration</label>
      <input type="range" class="prop-slider" min="0.1" max="3.0" step="0.1" value="${xt.duration || 0.5}"/>
      <span class="cross-trans-dur-val">${(xt.duration || 0.5).toFixed(1)}s</span>
    `;
    const durSlider = row.querySelector('input');
    const durVal = row.querySelector('.cross-trans-dur-val');
    durSlider.addEventListener('input', () => {
      durVal.textContent = `${parseFloat(durSlider.value).toFixed(1)}s`;
      onChange({ type: xt.type, duration: parseFloat(durSlider.value), easing: xt.easing || 'ease-in-out', color: xt.color || '' }, false);
    });
    pop.appendChild(row);

    const row2 = document.createElement('div');
    row2.className = 'cross-trans-row';
    row2.innerHTML = `
      <label class="prop-label">Speed Curve</label>
      <select class="prop-select">
        <option value="ease-in-out">Smooth (Ease In-Out)</option>
        <option value="ease-out">Ease Out</option>
        <option value="ease-in">Ease In</option>
        <option value="smoothstep">Smoothstep</option>
        <option value="bounce">Bounce</option>
        <option value="elastic">Elastic</option>
        <option value="linear">Linear</option>
      </select>
    `;
    const easeSel = row2.querySelector('select');
    easeSel.value = xt.easing || 'ease-in-out';
    easeSel.addEventListener('change', () => {
      onChange({ type: xt.type, duration: xt.duration || 0.5, easing: easeSel.value, color: xt.color || '' }, true);
    });
    pop.appendChild(row2);

    if (fxColorable) {
      const colorRow = document.createElement('div');
      colorRow.className = 'cross-trans-row';
      colorRow.innerHTML = `
        <label class="prop-label">FX Color</label>
        <input type="color" class="prop-color-input" value="${transColorHex(xt.color, xt.type)}"/>
      `;
      const colorInput = colorRow.querySelector('input');
      colorInput.addEventListener('input', () => {
        onChange({ type: xt.type, duration: xt.duration || 0.5, easing: xt.easing || 'ease-in-out', color: colorInput.value }, false);
      });
      colorInput.addEventListener('change', () => {
        onChange({ type: xt.type, duration: xt.duration || 0.5, easing: xt.easing || 'ease-in-out', color: colorInput.value }, true);
      });
      pop.appendChild(colorRow);
    }

    document.body.appendChild(pop);
    _xPopover = pop;
    _xPopoverAnchor = anchor;

    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth || 240;
    let left = r.left;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
    let top = r.bottom + 6;
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    document.addEventListener('mousedown', _onXPopoverDocDown);
  }

  // --- right-click context menu for timeline clips ----------------------
  let _ctxMenu = null;
  function closeClipContextMenu() {
    if (_ctxMenu) { _ctxMenu.remove(); _ctxMenu = null; }
    document.removeEventListener('mousedown', _onCtxMenuDocDown);
    document.removeEventListener('keydown', _onCtxMenuKeyDown);
  }
  function _onCtxMenuDocDown(e) {
    if (_ctxMenu && !_ctxMenu.contains(e.target)) closeClipContextMenu();
  }
  function _onCtxMenuKeyDown(e) {
    if (e.key === 'Escape') closeClipContextMenu();
  }
  function showClipContextMenu(clientX, clientY, clip, project) {
    closeClipContextMenu();
    if (!clip) return;

    const group = project._getLinkedGroup(clip.id);
    const isInUnit = group.length > 1;
    const groupTypes = new Set(group.map((c) => c.type));
    const hasVideoType = groupTypes.has(TRACK_TYPES.VIDEO);
    const hasAudioType = groupTypes.has(TRACK_TYPES.AUDIO);
    const unlinkLabel = (hasVideoType && hasAudioType)
      ? (clip.type === TRACK_TYPES.AUDIO ? 'Unlink from Video' : 'Unlink from Audio')
      : 'Unlink Clip';

    const menu = document.createElement('div');
    menu.className = 'clip-context-menu';

    const head = document.createElement('div');
    head.className = 'clip-context-head';
    head.textContent = clip.name;
    menu.appendChild(head);

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'clip-context-item';
    copy.textContent = '⧉ Copy';
    copy.title = 'Copy this clip to the clipboard (Ctrl+C)';
    copy.addEventListener('click', () => {
      closeClipContextMenu();
      project.copySelectionToClipboard();
    });
    menu.appendChild(copy);

    const paste = document.createElement('button');
    paste.type = 'button';
    paste.className = 'clip-context-item';
    paste.textContent = '📋 Paste';
    paste.title = 'Paste the clipboard at the playhead (Ctrl+V)';
    paste.addEventListener('click', () => {
      closeClipContextMenu();
      project.pasteClipboard();
    });
    menu.appendChild(paste);

    if (isInUnit) {
      const unlink = document.createElement('button');
      unlink.type = 'button';
      unlink.className = 'clip-context-item';
      unlink.textContent = `⇔ ${unlinkLabel}`;
      unlink.title = 'Break the link so this clip can be moved/trimmed on its own';
      unlink.addEventListener('click', () => {
        closeClipContextMenu();
        project.unlinkClip(clip.id);
      });
      menu.appendChild(unlink);
    }

    if (project.selectedClipIds.size >= 2 && project.selectedClipIds.has(clip.id)) {
      const grp = document.createElement('button');
      grp.type = 'button';
      grp.className = 'clip-context-item';
      grp.textContent = `🗂 Group Selected (${project.selectedClipIds.size})`;
      grp.title = 'Group the selected clips into one composite clip';
      grp.addEventListener('click', () => {
        closeClipContextMenu();
        project.groupSelectedClips();
      });
      menu.appendChild(grp);

      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'clip-context-item';
      link.textContent = `🔗 Link Selected (${project.selectedClipIds.size})`;
      link.title = 'Link the selected clips so they move, trim, split and delete together';
      link.addEventListener('click', () => {
        closeClipContextMenu();
        project.linkSelectedClips();
      });
      menu.appendChild(link);

      if ([...project.selectedClipIds].some((id) => {
        const c = project.clips.get(id);
        return !!c && project._getLinkedGroup(id).length > 1;
      })) {
        const unlinkSel = document.createElement('button');
        unlinkSel.type = 'button';
        unlinkSel.className = 'clip-context-item';
        unlinkSel.textContent = `⇔ Unlink Selected (${project.selectedClipIds.size})`;
        unlinkSel.title = 'Break every selected clip out of its link unit so each one moves/trims on its own';
        unlinkSel.addEventListener('click', () => {
          closeClipContextMenu();
          project.unlinkSelectedClips();
        });
        menu.appendChild(unlinkSel);
      }
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'clip-context-item clip-context-danger';
    del.textContent = '✕ Delete';
    del.title = 'Delete this clip (and its linked companions)';
    del.addEventListener('click', () => {
      closeClipContextMenu();
      project.deleteClip(clip.id);
    });
    menu.appendChild(del);

    document.body.appendChild(menu);
    _ctxMenu = menu;

    const pw = menu.offsetWidth || 180;
    const ph = menu.offsetHeight || 60;
    let left = clientX;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
    let top = clientY;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, window.innerHeight - ph - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    document.addEventListener('mousedown', _onCtxMenuDocDown);
    document.addEventListener('keydown', _onCtxMenuKeyDown);
  }

  function showTimelineContextMenu(clientX, clientY, project) {
    closeClipContextMenu();
    const menu = document.createElement('div');
    menu.className = 'clip-context-menu';
    const head = document.createElement('div');
    head.className = 'clip-context-head';
    head.textContent = 'Timeline';
    menu.appendChild(head);

    if (project._clipboard && project._clipboard.entries && project._clipboard.entries.length) {
      const paste = document.createElement('button');
      paste.type = 'button';
      paste.className = 'clip-context-item';
      paste.textContent = '📋 Paste';
      paste.title = 'Paste the clipboard at the playhead (Ctrl+V)';
      paste.addEventListener('click', () => {
        closeClipContextMenu();
        project.pasteClipboard();
      });
      menu.appendChild(paste);
    }

    if (project.selectedClipIds.size >= 2) {
      const grp = document.createElement('button');
      grp.type = 'button';
      grp.className = 'clip-context-item';
      grp.textContent = `🗂 Group Selected (${project.selectedClipIds.size})`;
      grp.title = 'Group the selected clips into one composite clip';
      grp.addEventListener('click', () => {
        closeClipContextMenu();
        project.groupSelectedClips();
      });
      menu.appendChild(grp);

      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'clip-context-item';
      link.textContent = `🔗 Link Selected (${project.selectedClipIds.size})`;
      link.title = 'Link the selected clips so they move, trim, split and delete together';
      link.addEventListener('click', () => {
        closeClipContextMenu();
        project.linkSelectedClips();
      });
      menu.appendChild(link);

      if ([...project.selectedClipIds].some((id) => {
        const c = project.clips.get(id);
        return !!c && project._getLinkedGroup(id).length > 1;
      })) {
        const unlinkSel = document.createElement('button');
        unlinkSel.type = 'button';
        unlinkSel.className = 'clip-context-item';
        unlinkSel.textContent = `⇔ Unlink Selected (${project.selectedClipIds.size})`;
        unlinkSel.title = 'Break every selected clip out of its link unit so each one moves/trims on its own';
        unlinkSel.addEventListener('click', () => {
          closeClipContextMenu();
          project.unlinkSelectedClips();
        });
        menu.appendChild(unlinkSel);
      }
    }

    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'clip-context-item';
    clear.textContent = '✕ Deselect';
    clear.addEventListener('click', () => {
      closeClipContextMenu();
      project.selectClip(null);
    });
    menu.appendChild(clear);

    document.body.appendChild(menu);
    _ctxMenu = menu;

    const pw = menu.offsetWidth || 180;
    const ph = menu.offsetHeight || 60;
    let left = clientX;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
    let top = clientY;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, window.innerHeight - ph - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    document.addEventListener('mousedown', _onCtxMenuDocDown);
    document.addEventListener('keydown', _onCtxMenuKeyDown);
  }

  const FONTS = [
    'Inter, sans-serif',
    'Poppins, sans-serif',
    'Raleway, sans-serif',
    'Montserrat, sans-serif',
    'Oswald, sans-serif',
    'Bebas Neue, sans-serif',
    'Anton, sans-serif',
    'Archivo Black, sans-serif',
    'Righteous, sans-serif',
    'Bangers, cursive',
    'Lobster, cursive',
    'Pacifico, cursive',
    'Caveat, cursive',
    'Playfair Display, serif',
    'Abril Fatface, serif',
    'Georgia, serif',
    'Times New Roman, serif',
    'Arial, sans-serif',
    'Impact, sans-serif',
    'Courier New, monospace',
    'Comic Sans MS, cursive',
    'Verdana, sans-serif',
    'Trebuchet MS, sans-serif',
    // ——— expanded set ———
    'Rubik, sans-serif',
    'Nunito, sans-serif',
    'Comfortaa, sans-serif',
    'Quicksand, sans-serif',
    'Josefin Sans, sans-serif',
    'Barlow Condensed, sans-serif',
    'Space Grotesk, sans-serif',
    'Archivo, sans-serif',
    'Titillium Web, sans-serif',
    'Exo 2, sans-serif',
    'Rajdhani, sans-serif',
    'Amaranth, sans-serif',
    'Francois One, sans-serif',
    'Passion One, sans-serif',
    'Fugaz One, sans-serif',
    'Concert One, sans-serif',
    'Lilita One, sans-serif',
    'Fredoka One, sans-serif',
    'Yanone Kaffeesatz, sans-serif',
    'Orbitron, sans-serif',
    'Russo One, sans-serif',
    'Audiowide, sans-serif',
    'Alfa Slab One, serif',
    'Patua One, serif',
    'Lora, serif',
    'Merriweather, serif',
    'DM Serif Display, serif',
    'Cormorant Garamond, serif',
    'Zilla Slab, serif',
    'Libre Baskerville, serif',
    'Bungee, sans-serif',
    'Monoton, sans-serif',
    'Black Ops One, sans-serif',
    'Luckiest Guy, cursive',
    'Press Start 2P, monospace',
    'Great Vibes, cursive',
    'Dancing Script, cursive',
    'Sacramento, cursive',
    'Permanent Marker, cursive',
    'Indie Flower, cursive',
  ];

  // Easing Curves / Spline Functions
  const EASING_FUNCTIONS = {
    'linear': (p) => p,
    'ease-in-out': (p) => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2,
    'ease-out': (p) => 1 - Math.pow(1 - p, 2),
    'ease-in': (p) => p * p,
    'smoothstep': (p) => p * p * (3 - 2 * p),
    'bounce': (p) => {
      const n1 = 7.5625, d1 = 2.75;
      if (p < 1 / d1) return n1 * p * p;
      if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + 0.75;
      if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + 0.9375;
      return n1 * (p -= 2.625 / d1) * p + 0.984375;
    },
    'elastic': (p) => {
      if (p === 0 || p === 1) return p;
      return Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    },
  };

  // ==========================================
  // 2. UTILITIES & FORMATTERS
  // ==========================================

  function formatTimecode(seconds = 0, fps = 30, includeHours = true) {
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

  function formatDuration(seconds = 0) {
    if (isNaN(seconds) || seconds < 0) seconds = 0;
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(1);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(mins)}:${pad(secs)}s`;
  }

  function formatFileSize(bytes = 0) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function generateId(prefix = 'id') {
    return `${prefix}_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  // --- Project file (save/import) helpers --------------------------------
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error || new Error('read failed'));
      fr.readAsDataURL(blob);
    });
  }

  async function dataUrlToBlob(dataUrl) {
    const res = await fetch(dataUrl);
    if (!res.ok) throw new Error('data url fetch failed');
    return await res.blob();
  }

  function sanitizeFilename(name) {
    return String(name || 'project').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'project';
  }

  // Deterministic pseudo-random pulse-source positions for a background clip,
  // derived from its id so the "random" layout is stable frame-to-frame (and
  // the inspector can show the same effective values). Returns percents for the
  // two color sources plus two phase offsets (radians).
  function bgSeed(id) {
    let h = 2166136261;
    const s = String(id || 'bg');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    let state = h >>> 0;
    const rnd = () => {
      state ^= state << 13;
      state >>>= 0;
      state ^= state >> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 4294967296;
    };
    return {
      ax: 12 + rnd() * 76,
      ay: 12 + rnd() * 76,
      bx: 12 + rnd() * 76,
      by: 12 + rnd() * 76,
      pa: rnd() * Math.PI * 2,
      pb: rnd() * Math.PI * 2,
    };
  }

  // ==========================================
  // Static background gradient stops
  // ==========================================

  let bgStopSeq = 1;

  function rgbToHex(r, g, b) {
    const h = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function toHexColor(str, fallback = '#3b82f6') {
    const c = parseColor(str);
    return rgbToHex(c.r, c.g, c.b);
  }

  // Mixes a color string toward another color by `amt` (0..1); returns an
  // `rgb(...)` string. Used by the 3D-text renderer to derive extrusion side
  // colors and the subtle top-lit face sheen from the clip's own textColor.
  function _mixColor(str, toward, amt) {
    const c = parseColor(str);
    const t = parseColor(toward);
    const m = (a, b) => Math.round(a + (b - a) * clamp(amt, 0, 1));
    return `rgb(${m(c.r, t.r)}, ${m(c.g, t.g)}, ${m(c.b, t.b)})`;
  }

  // Normalized, offset-sorted gradient stops with stable `_id`s (so the
  // inspector's gradient editor can track a stop while it's dragged/sorted).
  function normalizeBgStops(stops) {
    const norm = (stops || []).map(s => ({
      _id: s._id || bgStopSeq++,
      offset: clamp(parseFloat(s.offset) || 0, 0, 1),
      color: toHexColor(s.color),
    }));
    norm.sort((a, b) => a.offset - b.offset);
    return norm;
  }

  // Ordered stops for a background clip. An explicit clip.bgGradient wins;
  // otherwise a 2-stop gradient is derived from the legacy bgColorA/bgColorB
  // (or the asset's gradientA/B) so older saved projects keep rendering.
  function bgStopsFor(clip, asset) {
    if (clip.bgGradient && clip.bgGradient.length) return normalizeBgStops(clip.bgGradient);
    const cA = clip.bgColorA || (asset && asset.gradientA) || '#3b82f6';
    const cB = clip.bgColorB || (asset && asset.gradientB) || '#8b5cf6';
    return [
      { _id: bgStopSeq++, offset: 0, color: toHexColor(cA) },
      { _id: bgStopSeq++, offset: 1, color: toHexColor(cB) },
    ];
  }

  // The hex color a linear gradient through `stops` shows at offset `off` —
  // used to pick the color for a newly-added gradient stop.
  function bgColorAtOffset(stops, off) {
    const sorted = normalizeBgStops(stops);
    if (sorted.length === 0) return '#3b82f6';
    if (sorted.length === 1) return sorted[0].color;
    let lo = sorted[0], hi = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (off >= sorted[i].offset && off <= sorted[i + 1].offset) { lo = sorted[i]; hi = sorted[i + 1]; break; }
    }
    const span = Math.max(1e-6, hi.offset - lo.offset);
    const t = clamp((off - lo.offset) / span, 0, 1);
    const a = parseColor(lo.color), b = parseColor(hi.color);
    return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
  }

  // Parse '#rgb' / '#rrggbb' / rgba(...) strings into {r,g,b} (0-255).
  function parseColor(str, fallback = { r: 59, g: 130, b: 246 }) {
    if (!str || typeof str !== 'string') return { ...fallback };
    let s = str.trim();
    if (s.startsWith('#')) {
      s = s.slice(1);
      if (s.length === 3) s = s.split('').map(c => c + c).join('');
      if (s.length === 6) {
        const v = parseInt(s, 16);
        if (!isNaN(v)) return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
      }
      return { ...fallback };
    }
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const parts = m[1].split(',').map(x => parseFloat(x));
      if (parts.length >= 3 && parts.slice(0, 3).every(n => !isNaN(n))) {
        return { r: clamp(parts[0], 0, 255), g: clamp(parts[1], 0, 255), b: clamp(parts[2], 0, 255) };
      }
    }
    return { ...fallback };
  }

  function rgbToStr(c) {
    return `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
  }

  // ==========================================
  // 3. SYNTHESIZER & WAVEFORM HELPERS
  // ==========================================

  function generateSyntheticPeaks(numSamples = 160) {
    const peaks = [];
    for (let i = 0; i < numSamples; i++) {
      const t = i / numSamples;
      const wave = Math.sin(t * 28) * 0.4 + Math.sin(t * 67) * 0.3 + (Math.random() * 0.25);
      peaks.push(Math.max(0.12, Math.min(0.98, Math.abs(wave))));
    }
    return peaks;
  }

  // Decode the ACTUAL audio (PCM) and reduce it to a per-bucket min/max envelope.
  // Returns { min: number[], max: number[] } — plain arrays so they survive
  // JSON round-trips (undo/redo, project snapshots). numSamples=0 means "auto":
  // roughly 24 buckets per second, clamped to 160..2048.
  async function getWaveformData(source, numSamples = 0) {
    try {
      let arrayBuffer;
      if (source instanceof Blob) {
        arrayBuffer = await source.arrayBuffer();
      } else {
        const response = await fetch(source);
        arrayBuffer = await response.arrayBuffer();
      }

      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtxClass) return generateSyntheticPeaks(numSamples || 256);

      const audioCtx = new AudioCtxClass();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      const n = numSamples || Math.max(160, Math.min(2048, Math.round((audioBuffer.duration || 8) * 24)));
      const numCh = audioBuffer.numberOfChannels || 1;
      const len = audioBuffer.length;
      const blockSize = Math.max(1, Math.floor(len / n));
      const min = new Array(n).fill(0);
      const max = new Array(n).fill(0);

      for (let i = 0; i < n; i++) {
        const start = i * blockSize;
        const end = Math.min(len, start + blockSize);
        let mn = 0, mx = 0;
        for (let j = start; j < end; j++) {
          let v = 0;
          for (let ch = 0; ch < numCh; ch++) v += audioBuffer.getChannelData(ch)[j];
          v /= numCh;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        min[i] = mn;
        max[i] = mx;
      }

      let gmax = 0;
      for (let i = 0; i < n; i++) {
        const a = Math.abs(min[i]); if (a > gmax) gmax = a;
        const b = Math.abs(max[i]); if (b > gmax) gmax = b;
      }
      if (gmax > 0) {
        for (let i = 0; i < n; i++) { min[i] /= gmax; max[i] /= gmax; }
      }

      audioCtx.close().catch(() => {});
      return { min, max };
    } catch (e) {
      return generateSyntheticPeaks(numSamples || 256);
    }
  }

  // Coerce any stored peak representation into { min: number[], max: number[] }.
  // Handles plain arrays, Float32Arrays, and JSON-serialized objects (undo/redo).
  function _peaksAsArray(v) {
    if (!v) return null;
    if (Array.isArray(v)) return v;
    if (ArrayBuffer.isView(v)) return Array.from(v);
    if (typeof v === 'object') {
      if (typeof v.length === 'number') return Array.from(v);
      return Object.keys(v).map(k => v[k]);
    }
    return null;
  }

  function normalizePeaks(peaks) {
    if (!peaks) return null;
    if (peaks.min && peaks.max) {
      const min = _peaksAsArray(peaks.min);
      const max = _peaksAsArray(peaks.max);
      if (min && max && min.length > 0 && min.length === max.length) return { min, max };
    }
    const arr = _peaksAsArray(peaks);
    if (arr && arr.length > 0) return { min: arr.map(v => -v), max: arr };
    return null;
  }

  // Build { min, max } waveform peaks from a decoded AudioBuffer, normalized to
  // ±1 (same algorithm/format as getWaveformData).
  function buildPeaksFromBuffer(audioBuffer) {
    const n = Math.max(160, Math.min(2048, Math.round((audioBuffer.duration || 8) * 24)));
    const numCh = audioBuffer.numberOfChannels || 1;
    const len = audioBuffer.length;
    const blockSize = Math.max(1, Math.floor(len / n));
    const min = new Array(n).fill(0);
    const max = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const start = i * blockSize;
      const end = Math.min(len, start + blockSize);
      let mn = 0, mx = 0;
      for (let j = start; j < end; j++) {
        let v = 0;
        for (let ch = 0; ch < numCh; ch++) v += audioBuffer.getChannelData(ch)[j];
        v /= numCh;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      min[i] = mn;
      max[i] = mx;
    }
    let gmax = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(min[i]); if (a > gmax) gmax = a;
      const b = Math.abs(max[i]); if (b > gmax) gmax = b;
    }
    if (gmax > 0) for (let i = 0; i < n; i++) { min[i] /= gmax; max[i] /= gmax; }
    return { min, max };
  }

  // For videos with SEVERAL audio streams, demux each stream (mp4box) and remux
  // it into its own tiny standalone .m4a plus its own waveform peaks. That is
  // what lets an "Audio 2" clip actually PLAY in ANY browser (a plain <audio>
  // element) instead of being silent, and gives every audio clip a DISTINCT
  // waveform rather than all sharing the first stream's. Returns [{url, peaks}]
  // in stream order, or null on failure (caller falls back to single-stream).
  async function extractPerStreamAudio(file) {
    try {
      if (file.size > 128 * 1024 * 1024) return null;
      const buffer = await file.arrayBuffer();
      buffer.fileStart = 0;
      const mod = await import('https://esm.sh/mp4box@0.5.2');
      const reader = mod.createFile();
      let info = null;
      const samples = {};
      reader.onError = () => {};
      reader.onReady = (i) => {
        info = i;
        for (const t of i.tracks) {
          if (t.codec && t.codec.startsWith('mp4a')) {
            samples[t.id] = [];
            reader.setExtractionOptions(t.id, null, { nbSamples: Infinity });
          }
        }
      };
      reader.onSamples = (id, u, s) => { samples[id] = (samples[id] || []).concat(s); };
      reader.start();
      reader.appendBuffer(buffer);
      reader.flush();
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const aud = info ? info.tracks.filter(t => t.codec && t.codec.startsWith('mp4a')) : [];
        const all = aud.every(t => (samples[t.id] || []).length >= t.nb_samples);
        if (info && all) break;
        await new Promise(res => setTimeout(res, 20));
      }
      if (!info) return null;
      const audioTracks = info.tracks.filter(t => t.codec && t.codec.startsWith('mp4a'));
      if (!audioTracks.length) return null;
      const out = [];
      for (const t of audioTracks) {
        const trackSamples = samples[t.id] || [];
        if (!trackSamples.length) continue;
        const moovT = reader.moov.traks.find(tr => tr.tkhd && tr.tkhd.track_id === t.id);
        if (!moovT) continue;
        const entry = moovT.mdia.minf.stbl.stsd.entries.find(e => e.type === 'mp4a');
        if (!entry || !entry.esds) continue;
        const esdsBox = new mod.BoxParser.esdsBox();
        esdsBox.type = 'esds';
        esdsBox.hdr_size = 8;
        esdsBox.data = entry.esds.data;
        const writer = mod.createFile();
        const sampleRate = entry.samplerate || 48000;
        const wId = writer.addTrack({
          type: 'mp4a',
          timescale: t.timescale || sampleRate,
          duration: t.duration,
          media_duration: t.duration,
          track_width: 0,
          track_height: 0,
          movie_duration: t.duration,
          movie_timescale: t.timescale || sampleRate,
          brands: ['isom', 'iso2', 'mp42'],
          codec: t.codec,
          hdlr: 'soun',
          channel_count: 2,
          samplerate: sampleRate,
          description: esdsBox,
        });
        for (const s of trackSamples) writer.addSample(wId, s.data, s);
        writer.flush();
        const ds = new mod.DataStream(undefined, 0, mod.DataStream.BIG_ENDIAN);
        writer.write(ds);
        const bytes = new Uint8Array(ds.buffer, 0, ds.position);
        if (!bytes.length) continue;
        const m4aBlob = new Blob([bytes], { type: 'audio/mp4' });
        let peaks = null;
        try {
          const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
          if (AudioCtxClass) {
            const ac = new AudioCtxClass();
            const ab = await ac.decodeAudioData(await m4aBlob.arrayBuffer());
            peaks = buildPeaksFromBuffer(ab);
            ac.close().catch(() => {});
          }
        } catch (_) { peaks = null; }
        out.push({ url: URL.createObjectURL(m4aBlob), peaks });
      }
      return out.length ? out : null;
    } catch (_) {
      return null;
    }
  }

  function createWaveformSVG(peaks, width = 300, height = 40, color = 'rgba(255, 255, 255, 0.45)') {
    const norm = normalizePeaks(peaks) || normalizePeaks(generateSyntheticPeaks(80));
    const { min, max } = norm;
    const n = min.length;
    const step = width / n;
    const centerY = height / 2;
    const ampMax = Math.max(1, centerY - 2);
    const sw = Math.max(1, step * 0.72);
    let d = '';
    for (let i = 0; i < n; i++) {
      const x = (i * step + step * 0.5).toFixed(1);
      const yTop = (centerY - Math.max(0, max[i]) * ampMax).toFixed(1);
      const yBot = (centerY - Math.min(0, min[i]) * ampMax).toFixed(1);
      d += `M${x} ${yTop}L${x} ${yBot}`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="clip-waveform-svg">
      <path d="${d}" fill="none" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round"/>
    </svg>`;
  }

  // Extracts `frames` evenly-spaced video frame thumbnails from a media URL and
  // returns them as small JPEG data-URLs (the "filmstrip" shown on video clips
  // in the timeline instead of an audio waveform). Returns null on any failure.
  async function extractVideoFilmstrip(url, duration, frames = 12) {    try {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;
      video.src = url;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error('load failed'));
        setTimeout(() => reject(new Error('timeout')), 8000);
      });
      const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : (duration || 10);
      const w = 96, h = 54;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const strip = [];
      for (let i = 0; i < frames; i++) {
        const t = dur > 0 ? Math.min(dur - 0.05, (i / (frames - 1)) * dur) : 0;
        try {
          video.currentTime = Math.max(0, t);
          await new Promise((resolve) => {
            video.onseeked = resolve;
            setTimeout(resolve, 2500);
          });
        } catch (_) {}
        ctx.fillStyle = '#0b0f19';
        ctx.fillRect(0, 0, w, h);
        try {
          ctx.drawImage(video, 0, 0, w, h);
        } catch (_) {}
        strip.push(canvas.toDataURL('image/jpeg', 0.72));
      }
      video.removeAttribute('src');
      return strip;
    } catch (e) {
      return null;
    }
  }

  // --- Container-level audio-stream counting -------------------------------
  // The HTMLMediaElement.audioTracks API (used to count audio streams and to
  // pick which stream each audio clip plays) is NOT available in every browser
  // (e.g. some Opera builds). So we also count audio streams by parsing the
  // container headers directly — MP4 (moov/trak) and WebM/MKV (EBML Tracks).
  // Returns the number of audio tracks, or null if the container is unknown /
  // couldn't be parsed (caller then falls back to the audioTracks API or 1).

  function _readU32(data, off) {
    return (data[off] << 24) | (data[off + 1] << 16) | (data[off + 2] << 8) | data[off + 3];
  }

  function _mp4Boxes(data, start, end) {
    const boxes = [];
    let off = start;
    while (off + 8 <= end) {
      let size = _readU32(data, off);
      const type = String.fromCharCode(data[off + 4], data[off + 5], data[off + 6], data[off + 7]);
      let bodyStart = off + 8;
      if (size === 1) {
        if (off + 16 > end) break;
        const hi = _readU32(data, off + 8), lo = _readU32(data, off + 12);
        size = hi * 4294967296 + lo;
        bodyStart = off + 16;
      } else if (size === 0) {
        size = end - off;
      }
      if (size < 8 || off + size > end) break;
      boxes.push({ type, start: bodyStart, end: off + size });
      off += size;
    }
    return boxes;
  }

  function _countMp4AudioTracks(data) {
    const top = _mp4Boxes(data, 0, data.length);
    const moov = top.find((b) => b.type === 'moov');
    if (!moov) return null;
    let count = 0;
    let foundAnyTrak = false;
    for (const trak of _mp4Boxes(data, moov.start, moov.end)) {
      if (trak.type !== 'trak') continue;
      foundAnyTrak = true;
      for (const mdia of _mp4Boxes(data, trak.start, trak.end)) {
        if (mdia.type !== 'mdia') continue;
        for (const box of _mp4Boxes(data, mdia.start, mdia.end)) {
          if (box.type === 'hdlr' && box.end - box.start >= 12) {
            const hs = box.start + 8; // skip version(1)+flags(3)+pre_defined(4)
            const handler = String.fromCharCode(data[hs], data[hs + 1], data[hs + 2], data[hs + 3]);
            if (handler === 'soun') count++;
          }
        }
      }
    }
    return foundAnyTrak ? count : null;
  }

  function _readEbmlVint(data, off, keepMarker = false) {
    if (off >= data.length) return null;
    const first = data[off];
    let mask = 0x80, len = 1;
    while (mask && !(first & mask)) { mask >>= 1; len++; }
    if (!mask) return null;
    if (off + len > data.length) return null;
    // EBML IDs keep the length-marker bit as part of the value; sizes strip it.
    let value = keepMarker ? first : (first & (mask - 1));
    for (let i = 1; i < len; i++) value = value * 256 + data[off + i];
    return { value, len };
  }

  function _ebmlElements(data, start, end) {
    const out = [];
    let off = start;
    while (off < end) {
      const id = _readEbmlVint(data, off, true);
      if (!id) break;
      off += id.len;
      const size = _readEbmlVint(data, off);
      if (!size) break;
      off += size.len;
      let sz = size.value;
      if (sz < 0 || off + sz > end) sz = end - off;
      out.push({ id: id.value, start: off, end: off + sz });
      off += sz;
    }
    return out;
  }

  function _countEbmlAudioTracks(data) {
    for (const el of _ebmlElements(data, 0, data.length)) {
      if (el.id !== 0x18538067) continue; // Segment
      for (const seg of _ebmlElements(data, el.start, el.end)) {
        if (seg.id !== 0x1654AE6B) continue; // Tracks
        let audio = 0;
        for (const tr of _ebmlElements(data, seg.start, seg.end)) {
          if (tr.id !== 0xAE) continue; // TrackEntry
          let type = null;
          for (const f of _ebmlElements(data, tr.start, tr.end)) {
            if (f.id === 0x83 && f.end - f.start >= 1) type = data[f.start]; // TrackType: 1=video 2=audio
          }
          if (type === 2) audio++;
        }
        return audio;
      }
      return null;
    }
    return null;
  }

  function _scanForType(data, text, from = 0, limit = 0) {
    const needle = [];
    for (let i = 0; i < text.length; i++) needle.push(text.charCodeAt(i));
    const max = limit > 0 ? Math.min(data.length, from + limit) : data.length;
    outer:
    for (let i = from; i + needle.length <= max; i++) {
      for (let j = 0; j < needle.length; j++) if (data[i + j] !== needle[j]) continue outer;
      return i;
    }
    return -1;
  }

  function _findBox(data, t0, t1, t2, t3, requireFit = true) {
    for (let off = 0; off + 8 <= data.length; off++) {
      if (data[off + 4] !== t0 || data[off + 5] !== t1 || data[off + 6] !== t2 || data[off + 7] !== t3) continue;
      let size = _readU32(data, off);
      let headerLen = 8;
      if (size === 1 && off + 16 <= data.length) {
        const hi = _readU32(data, off + 8), lo = _readU32(data, off + 12);
        size = hi * 4294967296 + lo;
        headerLen = 16;
      } else if (size === 0) {
        size = data.length - off;
      }
      // requireFit=false is for hunting big boxes (e.g. mdat) whose declared
      // size legitimately exceeds the 4MB slice we read — only the header needs
      // to be present for identification.
      if (size >= 8 && (!requireFit || off + size <= data.length)) return { off, size, headerLen };
    }
    return null;
  }

  function _findMoovBox(data) {
    const b = _findBox(data, 0x6d, 0x6f, 0x6f, 0x76);
    return b ? b.off : -1;
  }

  // Some encoders write an mdat length field that runs PAST the moov atom table
  // (e.g. a recorder padding the size, then placing moov inside the declared
  // mdat range). Sequential demuxers then parse garbage where the moov should
  // be and the video never loads. Detect that overlap and rewrite the mdat size
  // so the box ends exactly where moov begins, returning a repaired File (null
  // when the file is fine / not an MP4 / unparseable). Cheap: only the 4MB head
  // + 4MB tail slices are read, and the repaired file is a lazy Blob concat.
  async function repairMp4File(file) {
    try {
      const size = file.size;
      const sliceSize = 4 * 1024 * 1024;
      if (size < 32) return null;
      const head = new Uint8Array(await file.slice(0, Math.min(size, sliceSize)).arrayBuffer());
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return null;

      const mdat = _findBox(head, 0x6d, 0x64, 0x61, 0x74, false);
      if (!mdat) return null;
      const mdatEnd = mdat.off + mdat.size; // declared end within the head slice
      if (mdatEnd <= head.length) return null; // mdat fully inside the head: fine as-is

      // Locate moov: in the head (faststart) or the trailing slice.
      let moovStart = -1;
      const headMoov = _findBox(head, 0x6d, 0x6f, 0x6f, 0x76);
      if (headMoov) moovStart = headMoov.off;
      else if (size > sliceSize) {
        const tail = new Uint8Array(await file.slice(Math.max(0, size - sliceSize), size).arrayBuffer());
        const t = _findBox(tail, 0x6d, 0x6f, 0x6f, 0x76);
        if (t) moovStart = Math.max(0, size - sliceSize) + t.off;
      }
      if (moovStart < 0) return null;

      // Absolute declared mdat end: mdat.off (absolute in file) + size.
      // If it doesn't reach past moov, nothing to fix.
      const absMdatEnd = mdat.off + mdat.size;
      if (absMdatEnd <= moovStart) return null;

      const newSize = moovStart - mdat.off - mdat.headerLen;
      if (newSize < 8) return null;

      const headCopy = head.slice();
      const sizeField = mdat.off + (mdat.headerLen === 16 ? 8 : 0);
      const writeU32 = (o, v) => { headCopy[o] = (v >>> 24) & 255; headCopy[o + 1] = (v >>> 16) & 255; headCopy[o + 2] = (v >>> 8) & 255; headCopy[o + 3] = v & 255; };
      if (mdat.headerLen === 16) {
        writeU32(sizeField, 0);
        writeU32(sizeField + 4, newSize);
      } else {
        writeU32(sizeField, newSize);
      }
      const fixedHead = new Blob([headCopy]);
      return new File([fixedHead, file.slice(headCopy.length)], file.name, { type: file.type });
    } catch (_) {
      return null;
    }
  }

  // Count audio streams by reading just the header/tail of the file (never the
  // whole thing, so large recordings stay cheap). Returns count or null.
  async function countAudioStreamsInFile(file) {
    try {
      const size = file.size;
      const sliceSize = 4 * 1024 * 1024;
      const head = new Uint8Array(await file.slice(0, Math.min(size, sliceSize)).arrayBuffer());
      if (head.length < 16) return null;

      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
        return _countEbmlAudioTracks(head);
      }

      // MP4: moov may live at the front (faststart) or the end (most recorders).
      // Try the head first; a plain recording has ftyp+mdat up front and its
      // moov atom table right before EOF, so fall back to the trailing 4MB
      // slice. A raw byte-string scan for 'moov' can false-positive inside the
      // mdat payload, so locate it as a VALID sized box before parsing.
      let count = _countMp4AudioTracks(head);
      if (count !== null) return count;
      if (size <= sliceSize) return null;
      const tail = new Uint8Array(await file.slice(Math.max(0, size - sliceSize), size).arrayBuffer());
      const moovAt = _findMoovBox(tail);
      if (moovAt < 0) return null;
      return _countMp4AudioTracks(tail.subarray(moovAt));
    } catch (_) {
      return null;
    }
  }

  function createPlayableWavBlob(durationSec = 8, type = 'beat') {
    const sampleRate = 44100;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    function writeString(offset, string) {
      for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;
      if (type === 'beat') {
        const kick = Math.sin(2 * Math.PI * 90 * Math.exp(-((t % 0.5) * 20)) * t) * Math.exp(-((t % 0.5) * 8)) * 0.45;
        const hihat = (Math.random() - 0.5) * Math.exp(-((t % 0.25) * 35)) * 0.2;
        const chord = Math.sin(2 * Math.PI * 220 * t) * 0.08 * Math.sin(t * 2);
        sample = kick + hihat + chord;
      } else if (type === 'synth') {
        const freq = [261.63, 329.63, 392.00, 523.25][Math.floor(t * 2) % 4];
        sample = Math.sin(2 * Math.PI * freq * t) * Math.exp(-((t % 0.5) * 3)) * 0.35 +
                 Math.sin(2 * Math.PI * 110 * t) * 0.15;
      } else {
        sample = (Math.sin(2 * Math.PI * 174.61 * t) * 0.2) + (Math.sin(2 * Math.PI * 261.63 * t) * 0.15);
      }
      sample = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
      offset += 2;
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  // ==========================================
  // 4. PROJECT STATE MANAGEMENT
  // ==========================================

  class ProjectState extends EventTarget {
    constructor() {
      super();
      this.id = generateId('proj');
      this.name = DEFAULT_PROJECT.name;
      this.fps = DEFAULT_PROJECT.fps;
      this.duration = DEFAULT_PROJECT.duration;
      this.aspectRatio = DEFAULT_PROJECT.aspectRatio;
      this.width = DEFAULT_PROJECT.width;
      this.height = DEFAULT_PROJECT.height;

      this.assets = new Map();

      // Video tracks
      this.videoTracks = [
        { id: 'v_track_2', name: 'Video 2', type: TRACK_TYPES.VIDEO, visible: true, locked: false, opacity: 1 },
        { id: 'v_track_1', name: 'Video 1', type: TRACK_TYPES.VIDEO, visible: true, locked: false, opacity: 1 },
      ];

      // Audio tracks
      this.audioTracks = [
        { id: 'a_track_1', name: 'Audio 1', type: TRACK_TYPES.AUDIO, muted: false, solo: false, volume: 1.0, pan: 0 },
        { id: 'a_track_2', name: 'Audio 2', type: TRACK_TYPES.AUDIO, muted: false, solo: false, volume: 1.0, pan: 0 },
      ];
      this.ensureTrackColors();

      this.clips = new Map();

      this.currentTime = 0;
      this.isPlaying = false;
      this.selectedClipId = null;
      this.selectedClipIds = new Set(); // Multi-select
      this.zoom = TIMELINE_CONFIG.DEFAULT_ZOOM;
      this.scrollLeft = 0;
      this.isSnappingEnabled = true;
      this.activeTool = 'select';

      // Loop In / Out Markers
      this.loopIn = null;
      this.loopOut = null;

      // Track Groups
      this.trackGroups = [];

      this.undoStack = [];
      this.redoStack = [];
      this.maxHistory = 30;
      this._isUndoRedo = false;
    }

    captureState() {
      return {
        videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
        audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
        clips: Array.from(this.clips.values()).map(c => JSON.parse(JSON.stringify(c))),
        duration: this.duration,
        aspectRatio: this.aspectRatio,
        width: this.width,
        height: this.height,
        fps: this.fps,
        loopIn: this.loopIn,
        loopOut: this.loopOut,
      };
    }

    // Live/continuous edits (clip drags, gizmo drags, slider drags, keyframe
    // toggles) mutate state incrementally; each of their mutation methods calls
    // _lazyCapture() once so the PRE-edit state is remembered, and the single
    // saveHistoryState() that fires when the gesture completes pushes that
    // pre-edit snapshot — making undo restore the state before the gesture.
    _lazyCapture() {
      if (this._isUndoRedo || this._pendingCapture) return;
      this._pendingCapture = this.captureState();
    }

    pushHistory(snapshot) {
      this.undoStack.push(snapshot);
      if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
      this.redoStack = [];
      this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
    }

    saveHistoryState(action = 'Edit') {
      if (this._isUndoRedo) return;
      let snapshot;
      if (this._pendingCapture) {
        snapshot = this._pendingCapture;
        this._pendingCapture = null;
      } else {
        snapshot = this.captureState();
      }
      snapshot.action = action;
      this.pushHistory(snapshot);
    }

    canUndo() { return this.undoStack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }

    undo() {
      if (!this.canUndo()) return;
      this._isUndoRedo = true;
      this._pendingCapture = null;
      const current = {
        action: 'Current',
        videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
        audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
        clips: Array.from(this.clips.values()).map(c => JSON.parse(JSON.stringify(c))),
        duration: this.duration,
        aspectRatio: this.aspectRatio,
        width: this.width,
        height: this.height,
        fps: this.fps,
        loopIn: this.loopIn,
        loopOut: this.loopOut,
      };
      this.redoStack.push(current);
      const prev = this.undoStack.pop();
      this._restore(prev);
      this._isUndoRedo = false;
      this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
      this.dispatchEvent(new CustomEvent('trackschange'));
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    redo() {
      if (!this.canRedo()) return;
      this._isUndoRedo = true;
      this._pendingCapture = null;
      const current = {
        action: 'Current',
        videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
        audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
        clips: Array.from(this.clips.values()).map(c => JSON.parse(JSON.stringify(c))),
        duration: this.duration,
        aspectRatio: this.aspectRatio,
        width: this.width,
        height: this.height,
        fps: this.fps,
        loopIn: this.loopIn,
        loopOut: this.loopOut,
      };
      this.undoStack.push(current);
      const next = this.redoStack.pop();
      this._restore(next);
      this._isUndoRedo = false;
      this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
      this.dispatchEvent(new CustomEvent('trackschange'));
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    _restore(snapshot) {
      this.videoTracks = JSON.parse(JSON.stringify(snapshot.videoTracks));
      this.audioTracks = JSON.parse(JSON.stringify(snapshot.audioTracks));
      this.ensureTrackColors();
      this.clips.clear();
      for (const c of snapshot.clips) this.clips.set(c.id, { ...c });
      this.duration = snapshot.duration;
      this.aspectRatio = snapshot.aspectRatio;
      this.width = snapshot.width;
      this.height = snapshot.height;
      this.fps = snapshot.fps ?? this.fps;
      this.loopIn = snapshot.loopIn ?? null;
      this.loopOut = snapshot.loopOut ?? null;
      if (this.selectedClipId && this.clips.has(this.selectedClipId)) {
        this.selectedClipIds = new Set([this.selectedClipId]);
      } else {
        this.selectedClipId = null;
        this.selectedClipIds.clear();
      }
    }

    setMarkIn(time = this.currentTime) {
      this.loopIn = Math.max(0, time);
      if (this.loopOut !== null && this.loopOut <= this.loopIn) {
        this.loopOut = this.loopIn + 2;
      }
      this.dispatchEvent(new CustomEvent('loopmarkschange', { detail: { loopIn: this.loopIn, loopOut: this.loopOut } }));
    }

    setMarkOut(time = this.currentTime) {
      this.loopOut = Math.max(0.1, time);
      if (this.loopIn !== null && this.loopIn >= this.loopOut) {
        this.loopIn = Math.max(0, this.loopOut - 2);
      }
      this.dispatchEvent(new CustomEvent('loopmarkschange', { detail: { loopIn: this.loopIn, loopOut: this.loopOut } }));
    }

    clearMarks() {
      this.loopIn = null;
      this.loopOut = null;
      this.dispatchEvent(new CustomEvent('loopmarkschange', { detail: { loopIn: null, loopOut: null } }));
    }

    setAspectRatio(ratioKey) {
      if (ASPECT_RATIOS[ratioKey]) {
        this.saveHistoryState('Aspect Ratio');
        this.aspectRatio = ratioKey;
        this.width = ASPECT_RATIOS[ratioKey].width;
        this.height = ASPECT_RATIOS[ratioKey].height;
        this.dispatchEvent(new CustomEvent('projectsettingschanged'));
      }
    }

    setFps(fps) {
      const f = Math.round(Number(fps));
      if (!Number.isFinite(f) || f < 1 || f > 240 || f === this.fps) return;
      this.saveHistoryState('Frame Rate');
      this.fps = f;
      this.dispatchEvent(new CustomEvent('projectsettingschanged'));
    }

    setResolution(width, height) {
      const w = Math.round(Number(width));
      const h = Math.round(Number(height));
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 16 || h < 16 || w > 7680 || h > 7680) return;
      if (w === this.width && h === this.height) return;
      this.saveHistoryState('Resolution');
      this.width = w;
      this.height = h;
      // Keep the aspect-ratio setting in sync if the new resolution matches a preset.
      const ratio = w / h;
      let best = this.aspectRatio;
      let bestDiff = Infinity;
      for (const [key, r] of Object.entries(ASPECT_RATIOS)) {
        const d = Math.abs(r.width / r.height - ratio);
        if (d < bestDiff) { bestDiff = d; best = key; }
      }
      if (bestDiff < 0.03) this.aspectRatio = best;
      this.dispatchEvent(new CustomEvent('projectsettingschanged'));
    }

    addVideoTrack(name = null, saveHistory = true) {
      if (saveHistory) this.saveHistoryState('Add Video Track');
      const track = {
        id: generateId('v_track'),
        name: name || `Video ${this.videoTracks.length + 1}`,
        type: TRACK_TYPES.VIDEO,
        height: null,
        visible: true,
        locked: false,
        opacity: 1,
        color: TRACK_COLOR_PRESETS[this.videoTracks.length % TRACK_COLOR_PRESETS.length],
      };
      this.videoTracks.unshift(track);
      this.dispatchEvent(new CustomEvent('trackschange'));
      return track;
    }

    addAudioTrack(name = null, saveHistory = true, position = 'end') {
      if (saveHistory) this.saveHistoryState('Add Audio Track');
      const track = {
        id: generateId('a_track'),
        name: name || `Audio ${this.audioTracks.length + 1}`,
        type: TRACK_TYPES.AUDIO,
        height: null,
        muted: false,
        solo: false,
        volume: 1.0,
        pan: 0,
        color: TRACK_COLOR_PRESETS[(this.audioTracks.length + 4) % TRACK_COLOR_PRESETS.length],
      };
      if (position === 'start') this.audioTracks.unshift(track);
      else this.audioTracks.push(track);
      this.dispatchEvent(new CustomEvent('trackschange'));
      return track;
    }

    removeTrack(trackId) {
      const isVideo = this.videoTracks.some(t => t.id === trackId);
      const isAudio = this.audioTracks.some(t => t.id === trackId);
      if (!isVideo && !isAudio) return;
      if (isVideo && this.videoTracks.length <= 1) return;
      if (isAudio && this.audioTracks.length <= 1) return;

      this.saveHistoryState('Remove Track');
      const toRemove = new Set();
      const fallbackAudioTrack = this.audioTracks.find(t => t.id !== trackId)?.id || null;
      for (const [id, c] of this.clips) {
        if (c.trackId !== trackId) continue;
        if (c.type === TRACK_TYPES.GROUP) {
          // Removing a track removes any group living on it as one unit
          // (matches deleteClip semantics), so no orphaned children remain.
          toRemove.add(id);
          for (const childId of c.childIds || []) {
            const ch = this.clips.get(childId);
            if (!ch) continue;
            toRemove.add(childId);
            if (ch.linkedClipId && this.clips.has(ch.linkedClipId)) toRemove.add(ch.linkedClipId);
          }
          continue;
        }
        if (c.groupParentId) {
          const g = this.clips.get(c.groupParentId);
          if (g && g.trackId !== trackId) {
            // Child of a group that lives on another track: keep it by moving
            // it onto the group's track (audio children go to a remaining
            // audio track so they stay audible instead of vanishing).
            if (c.type === TRACK_TYPES.AUDIO && fallbackAudioTrack) c.trackId = fallbackAudioTrack;
            else c.trackId = g.trackId;
            continue;
          }
        }
        toRemove.add(id);
      }
      for (const id of toRemove) this.clips.delete(id);

      if (isVideo) this.videoTracks = this.videoTracks.filter(t => t.id !== trackId);
      else this.audioTracks = this.audioTracks.filter(t => t.id !== trackId);

      this.dispatchEvent(new CustomEvent('trackschange'));
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    getTrack(trackId) {
      return this.videoTracks.find(t => t.id === trackId) || this.audioTracks.find(t => t.id === trackId) || null;
    }

    ensureTrackColors() {
      this.videoTracks.forEach((t, i) => { if (!t.color) t.color = TRACK_COLOR_PRESETS[i % TRACK_COLOR_PRESETS.length]; });
      this.audioTracks.forEach((t, i) => { if (!t.color) t.color = TRACK_COLOR_PRESETS[(i + 4) % TRACK_COLOR_PRESETS.length]; });
    }

    addAsset(assetData) {
      const asset = {
        id: assetData.id || generateId('asset'),
        name: assetData.name || 'Media Asset',
        type: assetData.type || 'video',
        url: assetData.url,
        audioUrl: assetData.audioUrl || null,
        blob: assetData.blob || null,
        duration: assetData.duration || 5,
        width: assetData.width || 1920,
        height: assetData.height || 1080,
        thumbnailUrl: assetData.thumbnailUrl || null,
        hasAudio: assetData.hasAudio ?? true,
        audioStreamCount: assetData.audioStreamCount ?? 1,
        audioPeaks: assetData.audioPeaks || null,
        audioStreams: assetData.audioStreams || null,
        filmstrip: assetData.filmstrip || null,
        fileSize: assetData.fileSize || 0,
        library: assetData.library || null,
        gradientA: assetData.gradientA || null,
        gradientB: assetData.gradientB || null,
        gradientAngle: assetData.gradientAngle || null,
        animate: assetData.animate ?? false,
        animSpeed: assetData.animSpeed ?? 1,
      };
      this.assets.set(asset.id, asset);
      this.dispatchEvent(new CustomEvent('assetschange', { detail: { asset } }));
      return asset;
    }

    getAsset(assetId) {
      return this.assets.get(assetId) || null;
    }

    removeAsset(assetId) {
      if (this.assets.has(assetId)) {
        this.assets.delete(assetId);
        this.dispatchEvent(new CustomEvent('assetschange'));
      }
    }

    hasTrackCollision(trackId, startTime, duration, excludeClipId = null) {
      const endTime = startTime + duration;
      for (const [id, clip] of this.clips) {
        if (id === excludeClipId || clip.trackId !== trackId) continue;
        const clipEnd = clip.startTime + clip.duration;
        if (startTime < clipEnd - 0.001 && endTime > clip.startTime + 0.001) return true;
      }
      return false;
    }

    findOrCreateAvailableAudioTrack(startTime, duration, preferredTrackId = null, excludeClipId = null) {
      const a1Track = this.audioTracks[0];
      if (a1Track && !this.hasTrackCollision(a1Track.id, startTime, duration, excludeClipId)) {
        return a1Track.id;
      }
      if (preferredTrackId && !this.hasTrackCollision(preferredTrackId, startTime, duration, excludeClipId)) {
        return preferredTrackId;
      }
      for (const track of this.audioTracks) {
        if (!this.hasTrackCollision(track.id, startTime, duration, excludeClipId)) return track.id;
      }
      const newTrack = this.addAudioTrack(`Audio ${this.audioTracks.length + 1}`);
      return newTrack.id;
    }

    addClip(clipData, createCompanionAudio = true) {
      this.saveHistoryState('Add Clip');
      const asset = this.getAsset(clipData.assetId);
      const isText = clipData.type === TRACK_TYPES.TEXT || clipData.type === 'text';
      const clipType = isText ? TRACK_TYPES.TEXT : (clipData.type || (asset ? asset.type : TRACK_TYPES.VIDEO));
      const duration = clipData.duration || (asset ? asset.duration : 5);
      const startTime = Math.max(0, clipData.startTime ?? this.currentTime);

      let colorPalette = CLIP_COLORS.VIDEO;
      if (clipType === TRACK_TYPES.AUDIO) colorPalette = CLIP_COLORS.AUDIO;
      else if (clipType === TRACK_TYPES.TEXT) colorPalette = CLIP_COLORS.TEXT;
      const color = clipData.color || colorPalette[this.clips.size % colorPalette.length];

      const clip = {
        id: clipData.id || generateId(clipType === TRACK_TYPES.TEXT ? 't_clip' : (clipType === TRACK_TYPES.VIDEO ? 'v_clip' : 'a_clip')),
        assetId: clipData.assetId || null,
        name: clipData.name || (isText ? 'Title Text' : (asset ? asset.name : 'Clip')),
        type: clipType,
        trackId: clipData.trackId,
        startTime: startTime,
        duration: duration,
        trimStart: clipData.trimStart || 0,
        sourceDuration: asset ? asset.duration : duration,
        color: color,
        // Transforms
        opacity: clipData.opacity ?? 1,
        scale: clipData.scale ?? 1,
        positionX: clipData.positionX ?? 0,
        positionY: clipData.positionY ?? 0,
        rotation: clipData.rotation ?? 0,
        // Keyframe animation: { [prop]: [{ t: clipLocalSeconds, v: value, easing: 'linear'|... }] }
        keyframes: clipData.keyframes || {},
        blendMode: clipData.blendMode || 'source-over',
        // Transitions & Speed Splines
        transitionIn: clipData.transitionIn || 'none',
        transitionInDuration: clipData.transitionInDuration || 0.5,
        transitionInEasing: clipData.transitionInEasing || 'ease-in-out',
        transitionInColor: clipData.transitionInColor || '',
        transitionOut: clipData.transitionOut || 'none',
        transitionOutDuration: clipData.transitionOutDuration || 0.5,
        transitionOutEasing: clipData.transitionOutEasing || 'ease-in-out',
        transitionOutColor: clipData.transitionOutColor || '',
        // Cross-clip "connect" transition — lives on the LATER clip of an
        // adjacent same-track pair and spans the boundary between them.
        crossTransition: clipData.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' },
        // Visual Filters
        brightness: clipData.brightness ?? 100,
        contrast: clipData.contrast ?? 100,
        saturation: clipData.saturation ?? 100,
        blur: clipData.blur ?? 0,
        sepia: clipData.sepia ?? 0,
        grayscale: clipData.grayscale ?? 0,
        // Extended Effects
        filterPreset: clipData.filterPreset || 'normal',
        glow: clipData.glow ?? 0,
        glowColor: clipData.glowColor || '#ffffff',
        shakeAmp: clipData.shakeAmp ?? 0,
        shakeSpeed: clipData.shakeSpeed ?? 4,
        // Text Properties (Default transparent)
        text: clipData.text || (isText ? 'YOUR TITLE HERE' : ''),
        fontFamily: clipData.fontFamily || 'Inter, sans-serif',
        fontSize: clipData.fontSize || 56,
        fontWeight: clipData.fontWeight || 'bold',
        textColor: clipData.textColor || '#ffffff',
        bgColor: clipData.bgColor || 'transparent',
        strokeColor: clipData.strokeColor || '#000000',
        strokeWidth: clipData.strokeWidth || 0,
        shadowColor: clipData.shadowColor || 'rgba(0,0,0,0.85)',
        shadowBlur: clipData.shadowBlur || 8,
        textAlign: clipData.textAlign || 'center',
        // 3D text extrusion (sample "3D text intro" cards): textDepth is the
        // extrusion length in px (0 = flat 2D text as before); textDepthColor
        // tints the extruded side faces (defaults to a darkened textColor).
        textDepth: clipData.textDepth ?? 0,
        textDepthColor: clipData.textDepthColor || '',
        // Effect-title backdrop ("Sample" tab premade effect videos): text clip
        // flagged isEffect paints a full-frame gradient + vignette behind itself.
        isEffect: clipData.isEffect === true,
        letterSpacing: clipData.letterSpacing ?? 0,
        bgStyle: clipData.bgStyle || 'gradient',
        bgAngle: clipData.bgAngle ?? 135,
        bgGradient: clipData.bgGradient || null,
        effectVignette: clipData.effectVignette === true,
        // Audio
        volume: clipData.volume ?? 1,
        audioPeaks: asset?.audioPeaks || clipData.audioPeaks || null,
        linkedClipId: clipData.linkedClipId || null,
      };

      this.clips.set(clip.id, clip);

      if (clipType === TRACK_TYPES.VIDEO && asset?.hasAudio && createCompanionAudio) {
        const streamCount = Math.max(1, asset.audioStreamCount || 1);
        const created = [];
        for (let i = 0; i < streamCount; i++) {
          const audioTrackId = this.findOrCreateAvailableAudioTrack(startTime, duration);
          const audioClip = {
            id: generateId('a_clip'),
            assetId: asset.id,
            name: streamCount > 1 ? `${clip.name} (Audio ${i + 1})` : `${clip.name} (Audio)`,
            type: TRACK_TYPES.AUDIO,
            trackId: audioTrackId,
            startTime: startTime,
            duration: duration,
            trimStart: clip.trimStart,
            sourceDuration: asset.duration,
            color: CLIP_COLORS.AUDIO[this.clips.size % CLIP_COLORS.AUDIO.length],
            volume: 1.0,
            audioPeaks: asset.audioStreams?.[i]?.peaks ?? asset.audioPeaks,
            audioStreamIndex: streamCount > 1 ? i : null,
            audioUrl: asset.audioStreams?.[i]?.url ?? null,
            linkedClipId: clip.id,
          };
          this.clips.set(audioClip.id, audioClip);
          created.push(audioClip);
        }
        // Single-link (video <-> first audio) for legacy code paths, plus a
        // linkedClipIds set covering EVERY audio clip so _getLinkedGroup keeps
        // the whole unit together on move/trim/split/delete.
        clip.linkedClipId = created[0].id;
        clip.linkedClipIds = created.map((c) => c.id);
      }

      this._updateProjectDuration();
      this.selectClip(clip.id);
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return clip;
    }

    updateClipPosition(clipId, newStartTime, newTrackId = null) {
      const clip = this.clips.get(clipId);
      if (!clip) return;
      this._lazyCapture();

      if (clip.type === TRACK_TYPES.GROUP) {
        // Moving a group moves every child with it (their relative offsets and
        // original tracks are preserved — the group is a single unit).
        const shift = newStartTime - clip.startTime;
        clip.startTime = Math.max(0, newStartTime);
        for (const id of clip.childIds || []) {
          const c = this.clips.get(id);
          if (c) c.startTime = Math.max(0, c.startTime + shift);
        }
        if (newTrackId) {
          const track = this.getTrack(newTrackId);
          if (track && track.type === TRACK_TYPES.VIDEO) clip.trackId = newTrackId;
        }
        this._updateProjectDuration();
        this.dispatchEvent(new CustomEvent('projectchanged'));
        return;
      }

      const timeDelta = newStartTime - clip.startTime;
      clip.startTime = Math.max(0, newStartTime);

      if (newTrackId) {
        const track = this.getTrack(newTrackId);
        if (track) {
          if ((clip.type === TRACK_TYPES.VIDEO || clip.type === TRACK_TYPES.TEXT) && track.type === TRACK_TYPES.VIDEO) {
            clip.trackId = newTrackId;
          } else if (clip.type === TRACK_TYPES.AUDIO && track.type === TRACK_TYPES.AUDIO) {
            clip.trackId = newTrackId;
          }
        }
      }

      for (const linked of this._getLinkedGroup(clipId)) {
        if (linked.id === clip.id) continue;
        linked.startTime = Math.max(0, linked.startTime + timeDelta);
        if (linked.type === TRACK_TYPES.AUDIO) {
          linked.trackId = this.findOrCreateAvailableAudioTrack(linked.startTime, linked.duration, null, linked.id);
        }
      }

      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    trimClip(clipId, handle, newTime) {
      const clip = this.clips.get(clipId);
      if (!clip) return;
      if (clip.type === TRACK_TYPES.GROUP) return; // groups are trimmed by trimming their children
      this._lazyCapture();

      // Still images have no intrinsic length, so they can be extended freely
      // instead of being capped at the asset's short default duration.
      const asset = this.getAsset(clip.assetId);
      const isStillImage = !!(asset && asset.type === 'image');
      // Text clips have no intrinsic length — let them extend as long as the
      // user wants (like still images) instead of capping at sourceDuration.
      const isFreelyExtendable = isStillImage || clip.type === TRACK_TYPES.TEXT;

      if (handle === 'start') {
        const maxStart = clip.startTime + clip.duration - TIMELINE_CONFIG.MIN_CLIP_DURATION;
        const clampedStart = clamp(newTime, Math.max(0, clip.startTime - clip.trimStart), maxStart);
        const diff = clampedStart - clip.startTime;
        clip.trimStart += diff;
        clip.duration -= diff;
        clip.startTime = clampedStart;

        if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
          for (const linked of this._getLinkedGroup(clipId)) {
            if (linked.id === clip.id) continue;
            linked.trimStart = clip.trimStart;
            linked.duration = clip.duration;
            linked.startTime = clip.startTime;
          }
        }
      } else if (handle === 'end') {
        const minEnd = clip.startTime + TIMELINE_CONFIG.MIN_CLIP_DURATION;
        const maxEnd = isFreelyExtendable
          ? clip.startTime + MAX_STILL_EXTEND_SECONDS
          : clip.startTime + (clip.sourceDuration - clip.trimStart);
        const clampedEnd = clamp(newTime, minEnd, maxEnd);
        clip.duration = clampedEnd - clip.startTime;

        if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
          for (const linked of this._getLinkedGroup(clipId)) {
            if (linked.id === clip.id) continue;
            linked.duration = clip.duration;
          }
        }
      }

      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    splitClip(clipId, splitTime = this.currentTime) {
      const clip = this.clips.get(clipId);
      if (!clip) return null;
      if (clip.type === TRACK_TYPES.GROUP) return null; // not supported yet

      const clipStart = clip.startTime;
      const clipEnd = clip.startTime + clip.duration;
      if (splitTime <= clipStart + TIMELINE_CONFIG.MIN_CLIP_DURATION || splitTime >= clipEnd - TIMELINE_CONFIG.MIN_CLIP_DURATION) {
        return null;
      }

      this.saveHistoryState('Split Clip');

      const group = this._getLinkedGroup(clipId).filter((c) => c.type !== TRACK_TYPES.GROUP);
      const secondHalves = [];
      const idToSecond = new Map();
      let visualSecond = null;

      for (const c of group) {
        const cStart = c.startTime;
        const cEnd = c.startTime + c.duration;
        if (splitTime <= cStart + TIMELINE_CONFIG.MIN_CLIP_DURATION || splitTime >= cEnd - TIMELINE_CONFIG.MIN_CLIP_DURATION) continue;

        const firstDur = splitTime - cStart;
        const secondDur = c.duration - firstDur;
        const secondTrim = c.trimStart + firstDur;

        c.duration = firstDur;

        const second = {
          ...c,
          id: generateId(c.type === TRACK_TYPES.TEXT ? 't_clip' : (c.type === TRACK_TYPES.VIDEO ? 'v_clip' : 'a_clip')),
          startTime: splitTime,
          duration: secondDur,
          trimStart: secondTrim,
          linkedClipId: null,
          linkedClipIds: null,
        };
        this.clips.set(second.id, second);
        secondHalves.push(second);
        idToSecond.set(c.id, second);
        if (c.type !== TRACK_TYPES.AUDIO) visualSecond = second;
      }

      // Re-link the second halves into one unit so they keep moving together.
      const head = visualSecond || secondHalves[0];
      head.linkedClipIds = secondHalves.map((s) => s.id);
      head.linkedClipId = (secondHalves.find((s) => s !== head) || {}).id || null;
      for (const s of secondHalves) {
        if (s !== head) s.linkedClipId = head.id;
      }

      const requestedSecond = idToSecond.get(clipId);
      this.selectClip(requestedSecond ? requestedSecond.id : secondHalves[0].id);
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return requestedSecond || secondHalves[0];
    }

    deleteClip(clipId, deleteLinked = true) {
      const clip = this.clips.get(clipId);
      if (!clip) return;

      this.saveHistoryState('Delete Clip');
      const toDelete = new Set([clipId]);
      if (clip.type === TRACK_TYPES.GROUP) {
        for (const id of clip.childIds || []) {
          const c = this.clips.get(id);
          if (!c) continue;
          toDelete.add(c.id);
          if (c.linkedClipId && this.clips.has(c.linkedClipId)) toDelete.add(c.linkedClipId);
        }
      } else if (deleteLinked) {
        for (const c of this._getLinkedGroup(clipId)) toDelete.add(c.id);
      }
      for (const g of this.clips.values()) {
        if (g.type === TRACK_TYPES.GROUP && g.childIds) g.childIds = g.childIds.filter(id => !toDelete.has(id));
      }
      for (const id of toDelete) this.clips.delete(id);

      if (this.selectedClipId === clipId) this.selectedClipId = null;
      if (this.selectedClipIds.has(clipId)) this.selectedClipIds.delete(clipId);
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    updateClipProperties(clipId, properties, saveHistory = false) {
      const clip = this.clips.get(clipId);
      if (!clip) return;
      this._lazyCapture();
      if (saveHistory) this.saveHistoryState('Edit Property');
      Object.assign(clip, properties);
      this.dispatchEvent(new CustomEvent('clipupdated', { detail: { clip } }));
    }

    selectClip(clipId) {
      this.selectedClipId = clipId;
      if (clipId) {
        this.selectedClipIds = new Set([clipId]);
      } else {
        this.selectedClipIds.clear();
      }
      this.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId, clip: this.clips.get(clipId) || null } }));
    }

    selectClips(clipIds) {
      this.selectedClipIds = new Set(clipIds);
      this.selectedClipId = clipIds.length > 0 ? clipIds[clipIds.length - 1] : null;
      this.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId: this.selectedClipId, clip: this.clips.get(this.selectedClipId) || null } }));
    }

    deleteSelectedClips() {
      if (this.selectedClipIds.size === 0) return;
      this.saveHistoryState('Delete Selected');
      const toDelete = new Set();
      for (const id of this.selectedClipIds) {
        const clip = this.clips.get(id);
        if (!clip) continue;
        toDelete.add(clip.id);
        if (clip.type === TRACK_TYPES.GROUP) {
          for (const childId of clip.childIds || []) {
            const c = this.clips.get(childId);
            if (!c) continue;
            toDelete.add(c.id);
            if (c.linkedClipId && this.clips.has(c.linkedClipId)) toDelete.add(c.linkedClipId);
          }
        } else if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
          toDelete.add(clip.linkedClipId);
        }
      }
      for (const g of this.clips.values()) {
        if (g.type === TRACK_TYPES.GROUP && g.childIds) g.childIds = g.childIds.filter(id => !toDelete.has(id));
      }
      for (const id of toDelete) this.clips.delete(id);
      this.selectedClipIds.clear();
      this.selectedClipId = null;
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
      this.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId: null, clip: null } }));
    }

    // ---------- Copy / Paste / Duplicate ----------

    // The set of clips that must travel together when `clipId` is copied,
    // duplicated or dragged: its whole link unit (video + companion audio), or
    // the whole composite group (+ its children + their linked audio) when the
    // clip is a group or belongs to one.
    _getCopyUnit(clipId) {
      const clip = this.clips.get(clipId);
      if (!clip) return [];
      const ids = new Set();
      if (clip.groupParentId) {
        const g = this.clips.get(clip.groupParentId);
        if (g) {
          ids.add(g.id);
          for (const cid of g.childIds || []) ids.add(cid);
        }
      } else if (clip.type === TRACK_TYPES.GROUP) {
        ids.add(clip.id);
        for (const cid of clip.childIds || []) ids.add(cid);
      } else {
        for (const c of this._getLinkedGroup(clipId)) ids.add(c.id);
      }
      for (const id of [...ids]) {
        const c = this.clips.get(id);
        if (!c) continue;
        if (c.linkedClipId && this.clips.has(c.linkedClipId)) ids.add(c.linkedClipId);
        for (const lid of c.linkedClipIds || []) if (this.clips.has(lid)) ids.add(lid);
      }
      return [...ids].map((id) => this.clips.get(id)).filter(Boolean);
    }

    // Deep-clones a set of clip objects into fresh clips with fresh ids and all
    // internal links (linkedClipId / linkedClipIds / groupParentId / childIds)
    // rewired to the new ids. `startTimeFor(srcClip)` decides each clone's
    // start time. No history, no events — the caller owns those.
    _cloneClipDataSet(sourceClips, startTimeFor) {
      const clones = [];
      const idMap = new Map();
      for (const c of sourceClips) {
        const clone = JSON.parse(JSON.stringify(c));
        const nid = generateId(
          clone.type === TRACK_TYPES.TEXT ? 't_clip'
          : clone.type === TRACK_TYPES.GROUP ? 'grp'
          : clone.type === TRACK_TYPES.VIDEO ? 'v_clip'
          : 'a_clip');
        idMap.set(c.id, nid);
        clone.id = nid;
        clone.startTime = Math.max(0, startTimeFor(c));
        clone.trackId = this.getTrack(clone.trackId)
          ? clone.trackId
          : (clone.type === TRACK_TYPES.AUDIO ? this.audioTracks[0]?.id : this.videoTracks[0]?.id);
        clone.linkedClipId = null;
        clone.linkedClipIds = null;
        clone.groupParentId = null;
        clone.childIds = null;
        clones.push(clone);
      }
      for (let i = 0; i < sourceClips.length; i++) {
        const c = sourceClips[i];
        const clone = clones[i];
        if (c.linkedClipId && idMap.has(c.linkedClipId)) clone.linkedClipId = idMap.get(c.linkedClipId);
        if (c.linkedClipIds) clone.linkedClipIds = c.linkedClipIds.filter((id) => idMap.has(id)).map((id) => idMap.get(id));
        if (c.groupParentId && idMap.has(c.groupParentId)) clone.groupParentId = idMap.get(c.groupParentId);
        if (clone.type === TRACK_TYPES.GROUP && c.childIds) {
          clone.childIds = c.childIds.filter((id) => idMap.has(id)).map((id) => idMap.get(id));
        }
      }
      return { clones, idMap };
    }

    // Copies the whole unit(s) around every selected clip into the internal
    // clipboard (deep-cloned data + timeline offsets). Returns the clip count.
    copySelectionToClipboard() {
      const sel = [...this.selectedClipIds];
      if (!sel.length) return 0;
      const unitIds = new Set();
      for (const id of sel) {
        for (const c of this._getCopyUnit(id)) unitIds.add(c.id);
      }
      const clips = [...unitIds].map((id) => this.clips.get(id)).filter(Boolean);
      if (!clips.length) return 0;
      const anchor = Math.min(...clips.map((c) => c.startTime));
      this._clipboard = {
        anchor,
        entries: clips.map((c) => ({ data: JSON.parse(JSON.stringify(c)), offset: c.startTime - anchor })),
      };
      return this._clipboard.entries.length;
    }

    // Inserts the clipboard contents at `pastePos` (snapped), one undo step.
    // Returns the new clips (empty if the clipboard is empty).
    pasteClipboard(pastePos = this.currentTime) {
      const cb = this._clipboard;
      if (!cb || !cb.entries || !cb.entries.length) return [];
      this.saveHistoryState('Paste Clips');
      const offsetBy = new Map(cb.entries.map((e) => [e.data.id, e.offset]));
      const sourceClips = cb.entries.map((e) => e.data);
      const { clones } = this._cloneClipDataSet(sourceClips, (c) => pastePos + (offsetBy.get(c.id) || 0));
      for (const clone of clones) this.clips.set(clone.id, clone);
      this._updateProjectDuration();
      this.selectClips(clones.map((c) => c.id));
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return clones;
    }

    // Duplicates the unit around `clipId` in place (fresh ids), optionally
    // recording one undo step. Returns the new primary clip or null.
    duplicateClipUnit(clipId, opts = {}) {
      const { recordHistory = true, select = true } = opts;
      const unit = this._getCopyUnit(clipId);
      if (!unit.length) return null;
      const src = this.clips.get(clipId);
      if (recordHistory) this.saveHistoryState('Duplicate Clips');
      const { clones } = this._cloneClipDataSet(unit, (c) => c.startTime);
      for (const clone of clones) this.clips.set(clone.id, clone);
      const primarySrc = (src && src.groupParentId && this.clips.get(src.groupParentId)) || src;
      const primary = clones[unit.indexOf(primarySrc)] || clones[0];
      if (select) this.selectClip(primary.id);
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return primary;
    }

    // Groups the currently multi-selected clips into ONE composite clip ("small
    // video" / Photoshop-layer style). Every child keeps its own settings
    // (transitions, keyframes, transforms, effects) and the group adds a fresh
    // transform layer that moves/scales/rotates/fades the whole unit together.
    groupSelectedClips() {
      const children = [];
      const seen = new Set();
      for (const id of this.selectedClipIds) {
        const c = this.clips.get(id);
        if (!c || c.groupParentId || seen.has(id)) continue;
        children.push(c);
        seen.add(id);
        if (c.linkedClipId && this.clips.has(c.linkedClipId)) {
          const linked = this.clips.get(c.linkedClipId);
          children.push(linked);
          seen.add(c.linkedClipId);
        }
      }
      const visuals = children.filter(c => c.type !== TRACK_TYPES.AUDIO);
      if (visuals.length < 2) return null;

      this.saveHistoryState('Group Clips');

      const start = Math.min(...children.map(c => c.startTime));
      const end = Math.max(...children.map(c => c.startTime + c.duration));

      // Group lives on the frontmost (top-most) video track among its children.
      let trackId = null;
      for (const t of this.videoTracks) {
        if (children.some(c => c.trackId === t.id)) { trackId = t.id; break; }
      }
      if (!trackId) trackId = this.videoTracks[0]?.id;
      if (!trackId) {
        this.undo();
        return null;
      }

      const span = Math.max(TIMELINE_CONFIG.MIN_CLIP_DURATION, end - start);
      const group = {
        id: generateId('grp'),
        assetId: null,
        name: `Group of ${visuals.length}`,
        type: TRACK_TYPES.GROUP,
        trackId,
        startTime: start,
        duration: span,
        trimStart: 0,
        sourceDuration: span,
        color: CLIP_COLORS.GROUP[this.clips.size % CLIP_COLORS.GROUP.length],
        opacity: 1,
        scale: 1,
        positionX: 0,
        positionY: 0,
        rotation: 0,
        keyframes: {},
        blendMode: 'source-over',
        transitionIn: 'none',
        transitionInDuration: 0.5,
        transitionInEasing: 'ease-in-out',
        transitionInColor: '',
        transitionOut: 'none',
        transitionOutDuration: 0.5,
        transitionOutEasing: 'ease-in-out',
        transitionOutColor: '',
        crossTransition: { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' },
        brightness: 100,
        contrast: 100,
        saturation: 100,
        blur: 0,
        sepia: 0,
        grayscale: 0,
        hueRotate: 0,
        invert: 0,
        filterPreset: 'normal',
        glow: 0,
        glowColor: '#ffffff',
        shakeAmp: 0,
        shakeSpeed: 4,
        volume: 1,
        childIds: children.map(c => c.id),
      };
      this.clips.set(group.id, group);
      for (const c of children) c.groupParentId = group.id;

      this.selectClip(group.id);
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return group;
    }

    // Dissolves a group back into its individual clips (all settings intact).
    ungroupClip(groupId) {
      const group = this.clips.get(groupId);
      if (!group || group.type !== TRACK_TYPES.GROUP) return;
      this.saveHistoryState('Ungroup Clips');
      for (const id of group.childIds || []) {
        const c = this.clips.get(id);
        if (c) delete c.groupParentId;
      }
      this.clips.delete(groupId);
      this.selectClip(null);
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
    }

    groupTracks(trackId1, trackId2) {
      const t1 = this.getTrack(trackId1);
      const t2 = this.getTrack(trackId2);
      if (!t1 || !t2) return null;
      // Remove tracks from any existing group
      this.trackGroups = this.trackGroups.filter(g => !g.trackIds.includes(trackId1) && !g.trackIds.includes(trackId2));
      const group = {
        id: generateId('grp'),
        name: `${t1.name} / ${t2.name}`,
        trackIds: [trackId1, trackId2],
      };
      this.trackGroups.push(group);
      this.dispatchEvent(new CustomEvent('trackschange'));
      return group;
    }

    ungroupTracks(groupId) {
      this.trackGroups = this.trackGroups.filter(g => g.id !== groupId);
      this.dispatchEvent(new CustomEvent('trackschange'));
    }

    getGroupForTrack(trackId) {
      return this.trackGroups.find(g => g.trackIds.includes(trackId)) || null;
    }

    seek(time) {
      this.currentTime = clamp(time, 0, this.duration);
      this.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: this.currentTime } }));
    }

    setZoom(zoomVal) {
      this.zoom = clamp(zoomVal, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
      this.dispatchEvent(new CustomEvent('zoomchange', { detail: { zoom: this.zoom } }));
    }

    setTool(tool) {
      this.activeTool = tool;
      this.dispatchEvent(new CustomEvent('toolchange', { detail: { tool: this.activeTool } }));
    }

    toggleSnapping() {
      this.isSnappingEnabled = !this.isSnappingEnabled;
      this.dispatchEvent(new CustomEvent('snapchange', { detail: { enabled: this.isSnappingEnabled } }));
    }

    _updateProjectDuration() {
      let maxEnd = DEFAULT_PROJECT.duration;
      for (const clip of this.clips.values()) {
        const end = clip.startTime + clip.duration;
        if (end > maxEnd - 10) maxEnd = end + 20;
      }
      this.duration = Math.max(DEFAULT_PROJECT.duration, maxEnd);
      this.dispatchEvent(new CustomEvent('durationchange', { detail: { duration: this.duration } }));
    }

    getActiveClips(time = this.currentTime) {
      const videoClips = [];
      const audioClips = [];
      const visibleVideos = new Set(this.videoTracks.filter(t => t.visible).map(t => t.id));
      const hasSolo = this.audioTracks.some(t => t.solo);
      const audibleAudios = new Set(this.audioTracks.filter(t => (hasSolo ? t.solo : !t.muted)).map(t => t.id));

      for (const clip of this.clips.values()) {
        // Grouped visual clips render inside their group clip (the group's own
        // track visibility governs them); grouped audio still plays normally.
        if (clip.groupParentId && clip.type !== TRACK_TYPES.AUDIO) continue;
        if (time >= clip.startTime && time < clip.startTime + clip.duration) {
          if ((clip.type === TRACK_TYPES.VIDEO || clip.type === TRACK_TYPES.TEXT || clip.type === TRACK_TYPES.GROUP) && visibleVideos.has(clip.trackId)) {
            videoClips.push(clip);
          } else if (clip.type === TRACK_TYPES.AUDIO && audibleAudios.has(clip.trackId)) {
            audioClips.push(clip);
          }
        }
      }

      const trackIndexMap = new Map();
      [...this.videoTracks].reverse().forEach((t, i) => trackIndexMap.set(t.id, i));
      videoClips.sort((a, b) => (trackIndexMap.get(a.trackId) || 0) - (trackIndexMap.get(b.trackId) || 0));

      return { videoClips, audioClips };
    }

    // Returns this clip plus every clip linked to it (either direction),
    // following single links transitively. Used by move/trim/split/delete so a
    // video clip and ALL its companion audio clips (incl. multi-stream videos,
    // which create several audio clips) stay in sync as one unit.
    _getLinkedGroup(clipId) {
      const seen = new Set([clipId]);
      const queue = [clipId];
      while (queue.length) {
        const id = queue.pop();
        const c = this.clips.get(id);
        if (!c) continue;
        if (c.linkedClipId && !seen.has(c.linkedClipId)) { seen.add(c.linkedClipId); queue.push(c.linkedClipId); }
        for (const lid of c.linkedClipIds || []) {
          if (!seen.has(lid)) { seen.add(lid); queue.push(lid); }
        }
      }
      return [...seen].map((id) => this.clips.get(id)).filter(Boolean);
    }

    // Breaks the link between a clip and its companion clip(s) so they can be
    // moved/trimmed independently. The remaining members stay linked among
    // themselves (e.g. unlink the video -> its two audio streams still move
    // together). No-op (returns false) when the clip isn't part of a unit.
    unlinkClip(clipId) {
      const clip = this.clips.get(clipId);
      if (!clip) return false;
      if (this._getLinkedGroup(clipId).length <= 1) return false;
      this.saveHistoryState('Unlink Clip');
      this._unlinkClip(clipId);
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return true;
    }

    // Core single-clip unlink (no history/events) — breaks the link between a
    // clip and its companion clip(s) so they can be moved/trimmed independently.
    // The remaining members stay linked among themselves (e.g. unlink the video
    // -> its two audio streams still move together). Returns whether it changed.
    _unlinkClip(clipId) {
      const clip = this.clips.get(clipId);
      if (!clip) return false;
      const group = this._getLinkedGroup(clipId);
      if (group.length <= 1) return false;

      // Clear every reference TO this clip held by the other members.
      const others = group.filter((c) => c.id !== clipId);
      for (const c of others) {
        if (c.linkedClipId === clipId) c.linkedClipId = null;
        if (c.linkedClipIds) c.linkedClipIds = c.linkedClipIds.filter((id) => id !== clipId);
      }
      // Clear this clip's own references.
      clip.linkedClipId = null;
      clip.linkedClipIds = null;

      // Re-link the remaining members among themselves so they stay a unit.
      if (others.length > 1) {
        const head = others[0];
        head.linkedClipIds = others.map((c) => c.id);
        head.linkedClipId = (others.find((c) => c !== head) || {}).id || null;
        for (const c of others) {
          if (c !== head) c.linkedClipId = head.id;
        }
      }
      return true;
    }

    // Unlinks EVERY selected clip from its link unit(s) in one undo step, so a
    // whole multi-selection can be broken apart (or only some of it — each
    // selected clip comes out on its own while the rest of its unit stays
    // linked). Returns how many clips were actually unlinked.
    unlinkSelectedClips() {
      if (this.selectedClipIds.size === 0) return 0;
      const ids = [...this.selectedClipIds];
      const willChange = ids.some((id) => {
        const c = this.clips.get(id);
        return !!c && this._getLinkedGroup(id).length > 1;
      });
      if (!willChange) return 0;
      this.saveHistoryState('Unlink Selected');
      let count = 0;
      for (const id of ids) {
        if (this._unlinkClip(id)) count++;
      }
      this._updateProjectDuration();
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return count;
    }

    // Links all currently selected clips (≥2) into ONE unit so they move, trim,
    // split and delete together — like companion audio, but for ANY selection
    // (video, text, group, audio mixed freely). If a selected clip is already
    // part of a link unit, the whole unit is merged into the new link. Grouped
    // visual children are skipped. No-op when everything selected already
    // belongs to the same single unit. Returns the number of linked clips, or
    // null when there was nothing to do.
    linkSelectedClips() {
      const members = new Set();
      for (const id of this.selectedClipIds) {
        const c = this.clips.get(id);
        if (!c || c.groupParentId) continue;
        for (const m of this._getLinkedGroup(id)) {
          if (!m.groupParentId) members.add(m.id);
        }
      }
      const arr = [...members].map((id) => this.clips.get(id)).filter(Boolean);
      if (arr.length < 2) return null;

      const firstUnit = this._getLinkedGroup(arr[0].id);
      const allSameUnit = arr.every((c) => firstUnit.some((m) => m.id === c.id));
      if (allSameUnit) return null;

      this.saveHistoryState('Link Clips');

      const head = arr[0];
      const others = arr.filter((c) => c !== head);
      head.linkedClipIds = others.map((c) => c.id);
      head.linkedClipId = others[0].id;
      for (const c of others) {
        c.linkedClipId = head.id;
        c.linkedClipIds = null;
      }
      this.dispatchEvent(new CustomEvent('projectchanged'));
      return arr.length;
    }

    // Finds the clip that ends exactly where `clip` starts on the same track —
    // the "predecessor" half of a cross transition pair. Null if none, if the
    // pair involves a group-parented visual child (those render via their group
    // and can't cross), or if the successor itself is grouped.
    getCrossPredecessor(clip) {
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return null;
      if (clip.groupParentId && clip.type !== TRACK_TYPES.AUDIO) return null;
      const eps = 0.02;
      let best = null;
      for (const c of this.clips.values()) {
        if (c.id === clip.id) continue;
        if (c.trackId !== clip.trackId) continue;
        if (c.type === TRACK_TYPES.AUDIO) continue;
        if (c.groupParentId && c.type !== TRACK_TYPES.AUDIO) continue;
        if (Math.abs((c.startTime + c.duration) - clip.startTime) <= eps) {
          if (!best || c.startTime > best.startTime) best = c;
        }
      }
      return best;
    }

    getCrossSuccessor(clip) {
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return null;
      if (clip.groupParentId && clip.type !== TRACK_TYPES.AUDIO) return null;
      const eps = 0.02;
      let best = null;
      for (const c of this.clips.values()) {
        if (c.id === clip.id) continue;
        if (c.trackId !== clip.trackId) continue;
        if (c.type === TRACK_TYPES.AUDIO) continue;
        if (c.groupParentId && c.type !== TRACK_TYPES.AUDIO) continue;
        if (Math.abs((clip.startTime + clip.duration) - c.startTime) <= eps) {
          if (!best || c.startTime < best.startTime) best = c;
        }
      }
      return best;
    }

    getSnapTime(targetTime, ignoreClipId = null) {
      if (!this.isSnappingEnabled) return targetTime;
      const snapThreshSec = TIMELINE_CONFIG.SNAP_THRESHOLD_PX / this.zoom;
      const candidates = [0, this.currentTime];
      if (this.loopIn !== null) candidates.push(this.loopIn);
      if (this.loopOut !== null) candidates.push(this.loopOut);

      for (const clip of this.clips.values()) {
        if (clip.id === ignoreClipId) continue;
        candidates.push(clip.startTime);
        candidates.push(clip.startTime + clip.duration);
      }

      let closestDist = Infinity;
      let closestTime = targetTime;
      for (const cand of candidates) {
        const dist = Math.abs(cand - targetTime);
        if (dist < snapThreshSec && dist < closestDist) {
          closestDist = dist;
          closestTime = cand;
        }
      }
      return closestTime;
    }
  }

  // ==========================================
  // CHROMA KEY (COLOR EFFECT) HELPERS
  // ==========================================

  function hexToRgb(hex) {
    let h = String(hex || '#00ff00').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return { r: 0, g: 255, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  // Advanced chroma key: removes a chosen solid background color (green/blue
  // screen, or ANY color picked from the frame). Works in YCbCr space so
  // uneven lighting / shadows on the screen are keyed out cleanly (the luma
  // component is ignored — only the chroma distance matters). similarity =
  // how much gets removed (0-100), smoothness = edge softness (0-100),
  // spill = how strongly key-colored fringes on the subject get neutralized
  // (0-100). Mutates the ImageData alpha channel in place.
  function applyChromaKey(data, ck) {
    const key = hexToRgb(ck.color);
    const kCb = 128 - 0.168736 * key.r - 0.331264 * key.g + 0.5 * key.b;
    const kCr = 128 + 0.5 * key.r - 0.418688 * key.g - 0.081312 * key.b;
    const thr = (ck.similarity ?? 40) * 1.2;
    const ramp = Math.max(0.001, (ck.smoothness ?? 15) * 1.5 + 1);
    const spill = (ck.spill ?? 40) / 100;
    const chan = key.r >= key.g && key.r >= key.b ? 0 : key.g >= key.b ? 1 : 2;
    const lim = thr + ramp * 1.8;
    const d = data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const dc = cb - kCb;
      const dr = cr - kCr;
      const dist = Math.sqrt(dc * dc + dr * dr);
      let a = (dist - thr) / ramp;
      if (a < 0) a = 0; else if (a > 1) a = 1;
      d[i + 3] = (d[i + 3] * a) | 0;
      if (spill > 0 && dist < lim) {
        const t = (1 - dist / lim) * spill;
        if (chan === 0) d[i] = (r * (1 - t) + ((g + b) / 2) * t) | 0;
        else if (chan === 1) d[i + 1] = (g * (1 - t) + ((r + b) / 2) * t) | 0;
        else d[i + 2] = (b * (1 - t) + ((r + g) / 2) * t) | 0;
      }
    }
  }

  // ==========================================
  // 5. VIDEO & TEXT COMPOSITOR (WITH 8-POINT + ROTATION GIZMO & EXTENDED TRANSITIONS)
  // ==========================================

  class VideoCompositor {
    constructor(canvas, projectState) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.project = projectState;
      this.mediaElements = new Map();
      this.backgroundColor = '#0b0f19';
      this.showGrid = false;
      this.showGizmo = true;
      this.viewZoom = this._defaultViewZoom();
      this.viewOffsetX = 0;
      this.viewOffsetY = 0;
      this.viewEnabled = true;
      this.isExportActive = false;
      this.viewPanState = null;
      this.snapEnabled = true;
      this.snapGridStep = 50;
      this.snapDistPx = 6;
      this.frameSnapDistPx = 16;

      this.gizmoState = null;
      this.lastHoverHandle = null;

      this.initGizmoEvents();

      this.project.addEventListener('projectsettingschanged', () => this.resizeCanvas());
      this.project.addEventListener('clipupdated', () => this.renderFrame(this.project.currentTime, true));
      // Auto switch gizmo immediately when a new clip is selected
      this.project.addEventListener('selectionchange', () => this.renderFrame(this.project.currentTime, true));

      this.resizeCanvas();
    }

    resizeCanvas() {
      this.canvas.width = this.project.width;
      this.canvas.height = this.project.height;
      this.renderFrame(this.project.currentTime, true);
    }

    getMediaElement(asset) {
      if (!asset || !asset.url) return null;
      if (this.mediaElements.has(asset.id)) return this.mediaElements.get(asset.id);

      if (asset.type === 'image') {
        const img = new Image();
        if (!asset.url.startsWith('blob:') && !asset.url.startsWith('data:')) img.crossOrigin = 'anonymous';
        img.src = asset.url;
        this.mediaElements.set(asset.id, img);
        return img;
      }

      if (asset.type === 'video') {
        const video = document.createElement('video');
        if (!asset.url.startsWith('blob:') && !asset.url.startsWith('data:')) video.crossOrigin = 'anonymous';
        video.playsInline = true;
        video.muted = true;
        video.preload = 'auto';
        video.src = asset.url;
        video.addEventListener('error', () => { try { asset.loadError = true; } catch (e) {} });
        this.mediaElements.set(asset.id, video);
        return video;
      }
      return null;
    }

    syncVideoElements(activeVideoClips, currentTime, isPlaying) {
      const activeIds = new Set(activeVideoClips.map(c => c.assetId));
      for (const [id, el] of this.mediaElements) {
        if (!activeIds.has(id) && el instanceof HTMLVideoElement && !el.paused) el.pause();
      }

      for (const clip of activeVideoClips) {
        if (clip.type === TRACK_TYPES.TEXT) continue;
        const asset = this.project.getAsset(clip.assetId);
        if (!asset) continue;
        const el = this.getMediaElement(asset);
        if (!(el instanceof HTMLVideoElement)) continue;

        const mediaTime = clip.trimStart + (currentTime - clip.startTime);
        const clamped = Math.max(0, Math.min(mediaTime, asset.duration || 9999));

        if (isPlaying) {
          if (Math.abs(el.currentTime - clamped) > 0.25) el.currentTime = clamped;
          if (el.paused && clamped < (asset.duration || 9999)) el.play().catch(() => {});
        } else {
          if (!el.paused) el.pause();
          if (Math.abs(el.currentTime - clamped) > 0.04) el.currentTime = clamped;
        }
      }
    }

    // Seeks every video element that would be drawn at `time` to its target
    // position and waits until it has actually decoded a frame (readyState >= 2).
    // A freshly-sought video is almost never ready at the instant the seek is
    // issued, so the frame-by-frame render loops must await this before drawing —
    // otherwise _drawMediaClip paints the colored name placeholder instead of the
    // real frame (the "flashing" preview the user saw while rendering).
    async awaitVideoReady(time) {
      const { videoClips } = this.project.getActiveClips(time);
      const all = this._syncVideoClips(videoClips);
      const tasks = [];
      for (const clip of all) {
        if (clip.type === TRACK_TYPES.TEXT || clip.type === TRACK_TYPES.GROUP) continue;
        const asset = this.project.getAsset(clip.assetId);
        if (!asset || asset.type !== 'video') continue;
        const el = this.getMediaElement(asset);
        if (!(el instanceof HTMLVideoElement)) continue;
        const mediaTime = clip.trimStart + (time - clip.startTime);
        const clamped = Math.max(0, Math.min(mediaTime, asset.duration || 9999));
        if (Math.abs(el.currentTime - clamped) > 0.001) el.currentTime = clamped;
        if (el.readyState >= 2) continue;
        tasks.push(this._waitVideoFrame(el));
      }
      await Promise.all(tasks);
    }

    _waitVideoFrame(el) {
      return new Promise((resolve) => {
        const deadline = performance.now() + 1000;
        const poll = () => {
          if (el.readyState >= 2 || el.error || performance.now() > deadline) return resolve();
          setTimeout(poll, 4);
        };
        poll();
      });
    }

    getClipBounds(clip, width = this.project.width, height = this.project.height, time = this.project.currentTime) {
      let baseW = width;
      let baseH = height;

      if (clip.type === TRACK_TYPES.TEXT) {
        const textLines = (clip.text || 'TITLE').split('\n');
        const fontSize = clip.fontSize || 56;
        const fontFamily = clip.fontFamily || 'Inter, sans-serif';
        const fontWeight = clip.fontWeight || 'bold';
        this.ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;

        let maxW = 0;
        textLines.forEach(l => {
          const w = this.ctx.measureText(l).width;
          if (w > maxW) maxW = w;
        });
        baseW = Math.max(120, maxW + 48);
        baseH = Math.max(60, textLines.length * (fontSize * 1.25) + 32);
      } else {
        const asset = this.project.getAsset(clip.assetId);
        // Match _drawMediaClip: prefer the loaded image's TRUE size so the
        // bounding box (and gizmo) always matches what's actually rendered.
        const mediaEl = this.getMediaElement(asset);
        const naturalW = mediaEl instanceof HTMLImageElement ? mediaEl.naturalWidth : 0;
        const naturalH = mediaEl instanceof HTMLImageElement ? mediaEl.naturalHeight : 0;
        const assetW = naturalW > 0 ? naturalW : (asset?.width || width);
        const assetH = naturalH > 0 ? naturalH : (asset?.height || height);
        const scaleAspect = Math.min(width / assetW, height / assetH);
        baseW = assetW * scaleAspect;
        baseH = assetH * scaleAspect;
      }

      const av = this.getAnimatedValues(clip, time);
      const scale = av.scale;
      const scaledW = baseW * scale;
      const scaledH = baseH * scale;

      const centerX = width / 2 + av.positionX;
      const centerY = height / 2 + av.positionY;

      const x1 = centerX - scaledW / 2;
      const x2 = centerX + scaledW / 2;
      const y1 = centerY - scaledH / 2;
      const y2 = centerY + scaledH / 2;

      const rotRad = (av.rotation * Math.PI) / 180;
      const rotDist = scaledH / 2 + 38 * this._gizmoScale();
      // Keep handles grabbable at any pan/zoom: clamp each handle's CANVAS-PIXEL
      // position inside the viewport rather than inside the frame. When zoomed
      // out there is a visible dimmed pasteboard around the frame, so handles
      // follow the clip past the render border instead of sticking to it.
      const gs = this._gizmoScale();
      const padPx = 16 * gs * this.viewZoom;
      const rotPadPx = 50 * gs * this.viewZoom;

      const tl = this._clampHandleToViewport(x1, y1, padPx);
      const tc = this._clampHandleToViewport(centerX, y1, padPx);
      const tr = this._clampHandleToViewport(x2, y1, padPx);
      const cr = this._clampHandleToViewport(x2, centerY, padPx);
      const br = this._clampHandleToViewport(x2, y2, padPx);
      const bc = this._clampHandleToViewport(centerX, y2, padPx);
      const bl = this._clampHandleToViewport(x1, y2, padPx);
      const cl = this._clampHandleToViewport(x1, centerY, padPx);
      const rotP = this._clampHandleToViewport(centerX + Math.sin(rotRad) * rotDist, centerY - Math.cos(rotRad) * rotDist, rotPadPx);

      return {
        centerX, centerY, baseW, baseH, scaledW, scaledH, x1, y1, x2, y2,
        rotHandleX: rotP.x, rotHandleY: rotP.y,
        handles: {
          'tl': { x: tl.x, y: tl.y, cursor: 'nwse-resize' },
          'tc': { x: tc.x, y: tc.y, cursor: 'ns-resize' },
          'tr': { x: tr.x, y: tr.y, cursor: 'nesw-resize' },
          'cr': { x: cr.x, y: cr.y, cursor: 'ew-resize' },
          'br': { x: br.x, y: br.y, cursor: 'nwse-resize' },
          'bc': { x: bc.x, y: bc.y, cursor: 'ns-resize' },
          'bl': { x: bl.x, y: bl.y, cursor: 'nesw-resize' },
          'cl': { x: cl.x, y: cl.y, cursor: 'ew-resize' },
          // 9th Handle: Rotation Handle follows the clip's current rotation angle
          'rot': { x: rotP.x, y: rotP.y, cursor: 'grab' },
        }
      };
    }

    _gizmoScale() {
      const d = this._displayRect();
      const compPerScreen = this.canvas.width / Math.max(1, d.width);
      return compPerScreen / this.viewZoom;
    }

    _defaultViewZoom() {
      // Fit-with-margin: leave a visible dimmed pasteboard around the render
      // frame so clips and gizmo handles can extend past the render border.
      return 0.8;
    }

    // Clamp a handle so its CANVAS-PIXEL position stays inside the viewport
    // (not the frame). When zoomed out, the viewport is larger than the frame,
    // so handles are allowed to visibly leave the render border; they only get
    // pulled back in once they'd be unreachable on screen.
    _clampHandleToViewport(hx, hy, padPx) {
      const W = this.canvas.width;
      const H = this.canvas.height;
      const z = this.viewZoom;
      const ox = this.viewOffsetX;
      const oy = this.viewOffsetY;
      const px = clamp((hx - W / 2) * z + W / 2 + ox, padPx, W - padPx);
      const py = clamp((hy - H / 2) * z + H / 2 + oy, padPx, H - padPx);
      return {
        x: (px - W / 2 - ox) / z + W / 2,
        y: (py - H / 2 - oy) / z + H / 2,
      };
    }

    getKeyframes(clip, prop) {
      if (!clip.keyframes) clip.keyframes = {};
      const kfs = clip.keyframes[prop];
      return kfs && kfs.length ? kfs : [];
    }

    getAnimatedValue(clip, prop, time) {
      const kfs = this.getKeyframes(clip, prop);
      if (kfs.length === 0) return clip[prop];
      const local = time - clip.startTime;
      const first = kfs[0];
      if (local <= first.t) return first.v;
      const last = kfs[kfs.length - 1];
      if (local >= last.t) return last.v;
      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i], b = kfs[i + 1];
        if (local >= a.t && local <= b.t) {
          const span = b.t - a.t;
          if (span <= 0) return b.v;
          let p = (local - a.t) / span;
          const ease = EASING_FUNCTIONS[a.easing || 'linear'] || EASING_FUNCTIONS.linear;
          p = ease(p);
          if (prop === 'rotation') {
            let delta = b.v - a.v;
            if (delta > 180) delta -= 360;
            else if (delta < -180) delta += 360;
            return a.v + delta * p;
          }
          return a.v + (b.v - a.v) * p;
        }
      }
      return last.v;
    }

    getAnimatedValues(clip, time) {
      return {
        positionX: this.getAnimatedValue(clip, 'positionX', time),
        positionY: this.getAnimatedValue(clip, 'positionY', time),
        scale: this.getAnimatedValue(clip, 'scale', time),
        rotation: this.getAnimatedValue(clip, 'rotation', time),
      };
    }

    setAnimatedValue(clip, prop, value, time) {
      if (!clip.keyframes) clip.keyframes = {};
      this.project._lazyCapture && this.project._lazyCapture();
      const anyKf = Object.values(clip.keyframes).some(arr => arr && arr.length > 0);
      if (!anyKf) {
        clip[prop] = value;
        return;
      }
      if (!clip.keyframes[prop]) clip.keyframes[prop] = [];
      const kfs = clip.keyframes[prop];
      const local = Math.round((time - clip.startTime) * 1000) / 1000;
      for (const kf of kfs) {
        if (Math.abs(kf.t - local) < 0.0005) {
          kf.v = value;
          return;
        }
      }
      kfs.push({ t: local, v: value, easing: 'linear' });
      kfs.sort((a, b) => a.t - b.t);
    }

    _displayRect() {
      const rect = this.canvas.getBoundingClientRect();
      const bw = this.canvas.width || 1;
      const bh = this.canvas.height || 1;
      const scale = Math.min(rect.width / bw, rect.height / bh);
      const dw = bw * scale;
      const dh = bh * scale;
      return { x: rect.left + (rect.width - dw) / 2, y: rect.top + (rect.height - dh) / 2, width: dw, height: dh, scale };
    }

    _clientToCanvasCoords(clientX, clientY) {
      const d = this._displayRect();
      return {
        x: (clientX - d.x) * (this.canvas.width / d.width),
        y: (clientY - d.y) * (this.canvas.height / d.height),
      };
    }

    _clientToCompositionCoords(clientX, clientY) {
      const c = this._clientToCanvasCoords(clientX, clientY);
      if (this.viewZoom === 1 && this.viewOffsetX === 0 && this.viewOffsetY === 0) return c;
      return {
        x: (c.x - this.canvas.width / 2 - this.viewOffsetX) / this.viewZoom + this.canvas.width / 2,
        y: (c.y - this.canvas.height / 2 - this.viewOffsetY) / this.viewZoom + this.canvas.height / 2,
      };
    }

    initGizmoEvents() {
      this.canvas.addEventListener('mousemove', (e) => this._onCanvasMouseMove(e));
      this.canvas.addEventListener('mousedown', (e) => this._onCanvasMouseDown(e));
      window.addEventListener('mousemove', (e) => this._onWindowMouseMove(e));
      window.addEventListener('mouseup', () => this._onWindowMouseUp());
      this.initViewEvents();
    }

    initViewEvents() {
      // Mouse wheel zooms the preview canvas view, anchored at the cursor position
      this.canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const d = this._displayRect();
        const px = (e.clientX - d.x) * (this.canvas.width / d.width);
        const py = (e.clientY - d.y) * (this.canvas.height / d.height);
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        const newZoom = clamp(this.viewZoom * factor, 0.1, 8);
        if (newZoom === this.viewZoom) return;
        const compX = (px - this.canvas.width / 2 - this.viewOffsetX) / this.viewZoom + this.canvas.width / 2;
        const compY = (py - this.canvas.height / 2 - this.viewOffsetY) / this.viewZoom + this.canvas.height / 2;
        this.viewZoom = newZoom;
        this.viewOffsetX = px - (compX - this.canvas.width / 2) * newZoom - this.canvas.width / 2;
        this.viewOffsetY = py - (compY - this.canvas.height / 2) * newZoom - this.canvas.height / 2;
        this._updateViewUI();
        this.renderFrame(this.project.currentTime, true);
      }, { passive: false });

      // Middle-mouse drag pans the preview canvas view
      this.canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        this.viewPanState = { startX: e.clientX, startY: e.clientY, offX: this.viewOffsetX, offY: this.viewOffsetY };
      });
      window.addEventListener('mousemove', (e) => {
        if (!this.viewPanState) return;
        const d = this._displayRect();
        const sx = this.canvas.width / d.width;
        const sy = this.canvas.height / d.height;
        this.viewOffsetX = this.viewPanState.offX + (e.clientX - this.viewPanState.startX) * sx;
        this.viewOffsetY = this.viewPanState.offY + (e.clientY - this.viewPanState.startY) * sy;
        this._updateViewUI();
        this.renderFrame(this.project.currentTime, true);
      });
      window.addEventListener('mouseup', () => { this.viewPanState = null; });

      // Double-click on empty canvas resets the view
      this.canvas.addEventListener('dblclick', (e) => {
        const { x, y } = this._clientToCompositionCoords(e.clientX, e.clientY);
        const sel = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
        if (sel && sel.type !== TRACK_TYPES.AUDIO) {
          const b = this.getClipBounds(sel);
          if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) return;
        }
        this.resetView();
      });

      document.getElementById('btn-reset-view')?.addEventListener('click', () => this.resetView());

      const btnCanvasSnap = document.getElementById('btn-toggle-canvas-snap');
      btnCanvasSnap?.addEventListener('click', () => {
        this.snapEnabled = !this.snapEnabled;
        btnCanvasSnap.classList.toggle('active', this.snapEnabled);
      });
      if (btnCanvasSnap) btnCanvasSnap.classList.toggle('active', this.snapEnabled);
      this._updateViewUI();
    }

    resetView() {
      this.viewZoom = this._defaultViewZoom();
      this.viewOffsetX = 0;
      this.viewOffsetY = 0;
      this._updateViewUI();
      this.renderFrame(this.project.currentTime, true);
    }

    _updateViewUI() {
      const label = document.getElementById('preview-zoom-label');
      if (label) label.textContent = `${Math.round(this.viewZoom * 100)}%`;
    }

    _snapPosition(clip, posX, posY) {
      const width = this.project.width;
      const height = this.project.height;
      const bounds = this.getClipBounds(clip, width, height);
      const av = this.getAnimatedValues(clip);
      const rotRad = (av.rotation * Math.PI) / 180;
      const hw = (Math.abs(Math.cos(rotRad)) * bounds.scaledW + Math.abs(Math.sin(rotRad)) * bounds.scaledH) / 2;
      const hh = (Math.abs(Math.sin(rotRad)) * bounds.scaledW + Math.abs(Math.cos(rotRad)) * bounds.scaledH) / 2;
      const cx = width / 2 + posX;
      const cy = height / 2 + posY;
      const gs = this._gizmoScale();
      // The render-frame edges/center are STRONG snap points (bigger radius than
      // the internal grid) so dragging a clip to the border locks on firmly.
      const frameDist = this.frameSnapDistPx * gs;
      const gridDist = this.snapDistPx * gs;
      const step = this.snapGridStep;

      const frameLinesX = [0, width / 2, width];
      const frameLinesY = [0, height / 2, height];
      const gridLinesX = [];
      for (let l = step; l < width; l += step) gridLinesX.push(l);
      const gridLinesY = [];
      for (let l = step; l < height; l += step) gridLinesY.push(l);

      const snapAxis = (value, halfExt, center, frameLines, gridLines) => {
        const edges = [center - halfExt, center + halfExt, center];
        let frameBest = value;
        let frameBestDist = frameDist;
        for (const line of frameLines) {
          for (const c of edges) {
            const d = Math.abs(c - line);
            if (d < frameBestDist) { frameBestDist = d; frameBest = value + (line - c); }
          }
        }
        if (frameBestDist < frameDist) return frameBest; // frame snap wins
        let gridBest = value;
        let gridBestDist = gridDist;
        for (const line of gridLines) {
          for (const c of edges) {
            const d = Math.abs(c - line);
            if (d < gridBestDist) { gridBestDist = d; gridBest = value + (line - c); }
          }
        }
        return gridBest;
      };

      return { x: snapAxis(posX, hw, cx, frameLinesX, gridLinesX), y: snapAxis(posY, hh, cy, frameLinesY, gridLinesY) };
    }

    // Snap a RESIZE drag so the dragged edge/corner locks onto the render-frame
    // edges/center (strong radius). Corners are uniform-scale, so on each axis
    // we compute the scale that would align the controlled edge to each target
    // line and pick the candidate that's closest to the current edge position.
    _snapScale(handle, scale, baseW, baseH, centerX, centerY) {
      if (!this.snapEnabled) return scale;
      const width = this.project.width;
      const height = this.project.height;
      const gs = this._gizmoScale();
      const frameDist = this.frameSnapDistPx * gs;

      const scaledW = baseW * scale;
      const scaledH = baseH * scale;
      const x1 = centerX - scaledW / 2;
      const x2 = centerX + scaledW / 2;
      const y1 = centerY - scaledH / 2;
      const y2 = centerY + scaledH / 2;

      const isL = handle.includes('l');
      const isR = handle.includes('r');
      const isT = handle.includes('t');
      const isB = handle.includes('b');

      let bestScale = scale;
      let bestDist = frameDist;
      const consider = (s, edge, target) => {
        const d = Math.abs(edge - target);
        if (s > 0 && d < bestDist) { bestDist = d; bestScale = s; }
      };

      if (isL || isR) {
        const edge = isL ? x1 : x2;
        for (const t of [0, width / 2, width]) {
          if (isL) consider((2 * (centerX - t)) / baseW, edge, t);
          else consider((2 * (t - centerX)) / baseW, edge, t);
        }
      }
      if (isT || isB) {
        const edge = isT ? y1 : y2;
        for (const t of [0, height / 2, height]) {
          if (isT) consider((2 * (centerY - t)) / baseH, edge, t);
          else consider((2 * (t - centerY)) / baseH, edge, t);
        }
      }
      return bestScale;
    }

    _onCanvasMouseMove(e) {
      if (this.gizmoState || this.project.isPlaying || !this.showGizmo) return;

      const selectedClip = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
      if (!selectedClip || selectedClip.type === TRACK_TYPES.AUDIO) {
        this.canvas.style.cursor = 'default';
        return;
      }

      const { x, y } = this._clientToCompositionCoords(e.clientX, e.clientY);
      const bounds = this.getClipBounds(selectedClip);
      // Hit radius hugs the white handle squares (drawn at 7*gs) instead of a
      // huge invisible zone, and is capped by the box's smaller side so a small
      // box keeps a usable "move" body instead of being all resize handles.
      const hitRadius = Math.min(14 * this._gizmoScale(), 0.3 * Math.min(bounds.scaledW, bounds.scaledH));

      let foundHandle = null;
      // The rotation handle is checked FIRST: when a clip sits near the top of
      // the frame the clamp pulls the rot circle down close to the top-center
      // resize handle, and the distinct rot circle should win that overlap.
      for (const key of ['rot', ...Object.keys(bounds.handles).filter(k => k !== 'rot')]) {
        const h = bounds.handles[key];
        const dist = Math.hypot(x - h.x, y - h.y);
        if (dist <= hitRadius) {
          foundHandle = { key, cursor: h.cursor };
          break;
        }
      }

      if (foundHandle) {
        this.canvas.style.cursor = foundHandle.cursor;
        this.lastHoverHandle = foundHandle.key;
      } else if (x >= bounds.x1 && x <= bounds.x2 && y >= bounds.y1 && y <= bounds.y2) {
        this.canvas.style.cursor = 'move';
        this.lastHoverHandle = 'body';
      } else {
        this.canvas.style.cursor = 'default';
        this.lastHoverHandle = null;
      }
    }

    _onCanvasMouseDown(e) {
      if (e.button !== 0) return;
      if (this.project.isPlaying || !this.showGizmo) return;

      const { x, y } = this._clientToCompositionCoords(e.clientX, e.clientY);
      let selectedClip = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;

      // 1. Check if clicking on active selected clip's handles or body
      if (selectedClip && selectedClip.type !== TRACK_TYPES.AUDIO) {
        const bounds = this.getClipBounds(selectedClip);
        const hitRadius = Math.min(14 * this._gizmoScale(), 0.3 * Math.min(bounds.scaledW, bounds.scaledH));
        let handle = null;
        // Rot-first ordering (same rationale as hover): the rot circle is the
        // outermost grab target and must not lose to a clamped resize handle.
        for (const key of ['rot', ...Object.keys(bounds.handles).filter(k => k !== 'rot')]) {
          const h = bounds.handles[key];
          if (Math.hypot(x - h.x, y - h.y) <= hitRadius) {
            handle = key;
            break;
          }
        }

        if (!handle && x >= bounds.x1 && x <= bounds.x2 && y >= bounds.y1 && y <= bounds.y2) {
          handle = 'body';
        }

        if (handle) {
          e.preventDefault();
          this.gizmoState = {
            handle,
            clipId: selectedClip.id,
            startProjX: x,
            startProjY: y,
            // Drag start = the clip's ANIMATED values at the playhead, so when
            // keyframes exist the delta applies relative to where the clip is
            // actually drawn on screen (not the stale static value), and the
            // resulting keyframe lands where the user dropped it.
            startPosX: this.getAnimatedValue(selectedClip, 'positionX', this.project.currentTime) || 0,
            startPosY: this.getAnimatedValue(selectedClip, 'positionY', this.project.currentTime) || 0,
            startScale: this.getAnimatedValue(selectedClip, 'scale', this.project.currentTime) || 1.0,
            startRotation: this.getAnimatedValue(selectedClip, 'rotation', this.project.currentTime) || 0,
            baseW: bounds.baseW,
            baseH: bounds.baseH,
            centerX: bounds.centerX,
            centerY: bounds.centerY,
          };
          return;
        }
      }

      // 2. If not clicking on current clip, test if clicking on any OTHER visible clip to auto-select and switch!
      const { videoClips } = this.project.getActiveClips(this.project.currentTime);
      for (let i = videoClips.length - 1; i >= 0; i--) {
        const clip = videoClips[i];
        const b = this.getClipBounds(clip);
        if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) {
          e.preventDefault();
          this.project.selectClip(clip.id);
          this.gizmoState = {
            handle: 'body',
            clipId: clip.id,
            startProjX: x,
            startProjY: y,
            startPosX: this.getAnimatedValue(clip, 'positionX', this.project.currentTime) || 0,
            startPosY: this.getAnimatedValue(clip, 'positionY', this.project.currentTime) || 0,
            startScale: this.getAnimatedValue(clip, 'scale', this.project.currentTime) || 1.0,
            startRotation: this.getAnimatedValue(clip, 'rotation', this.project.currentTime) || 0,
            baseW: b.baseW,
            baseH: b.baseH,
            centerX: b.centerX,
            centerY: b.centerY,
          };
          this.renderFrame(this.project.currentTime, true);
          return;
        }
      }
    }

    _onWindowMouseMove(e) {
      if (!this.gizmoState) return;

      const { handle, clipId, startProjX, startProjY, startPosX, startPosY, startScale, startRotation, baseW, baseH, centerX, centerY } = this.gizmoState;
      const clip = this.project.clips.get(clipId);
      if (!clip) return;

      const { x, y } = this._clientToCompositionCoords(e.clientX, e.clientY);
      const dx = x - startProjX;
      const dy = y - startProjY;
      const dragTime = this.project.currentTime;

      if (handle === 'body') {
        let px = startPosX + dx;
        let py = startPosY + dy;
        if (this.snapEnabled) {
          const snapped = this._snapPosition(clip, px, py);
          px = snapped.x;
          py = snapped.y;
        }
        this.setAnimatedValue(clip, 'positionX', Math.round(px), dragTime);
        this.setAnimatedValue(clip, 'positionY', Math.round(py), dragTime);
      } else if (handle === 'rot') {
        // Rotation Drag
        const rad = Math.atan2(y - centerY, x - centerX);
        let deg = Math.round((rad * 180) / Math.PI + 90);
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;

        // Snap to cardinal angles if close
        if (Math.abs(deg) <= 3) deg = 0;
        else if (Math.abs(deg - 90) <= 3) deg = 90;
        else if (Math.abs(deg + 90) <= 3) deg = -90;
        else if (Math.abs(Math.abs(deg) - 180) <= 3) deg = 180;

        this.setAnimatedValue(clip, 'rotation', deg, dragTime);
      } else {
        // Scaling Handles
        const origDist = Math.hypot(startProjX - centerX, startProjY - centerY);
        const newDist = Math.hypot(x - centerX, y - centerY);

        if (origDist > 10) {
          let scaleMultiplier = newDist / origDist;
          if (handle === 'tc' || handle === 'bc') {
            scaleMultiplier = Math.abs(y - centerY) / (baseH * startScale * 0.5);
          } else if (handle === 'cl' || handle === 'cr') {
            scaleMultiplier = Math.abs(x - centerX) / (baseW * startScale * 0.5);
          }
          const rawScale = startScale * scaleMultiplier;
          const snapped = this._snapScale(handle, rawScale, baseW, baseH, centerX, centerY);
          this.setAnimatedValue(clip, 'scale', clamp(parseFloat(snapped.toFixed(3)), 0.1, 4.0), dragTime);
        }
      }

      const av = this.getAnimatedValues(clip, dragTime);
      this.project.updateClipProperties(clipId, { positionX: av.positionX, positionY: av.positionY, scale: av.scale, rotation: av.rotation });
      this.renderFrame(dragTime, true);
    }

    _onWindowMouseUp() {
      if (this.gizmoState) {
        this.project.saveHistoryState('Transform Canvas');
        this.gizmoState = null;
        this.canvas.style.cursor = 'default';
        // Gizmo drags wrote values/keyframes via updateClipProperties (only a
        // 'clipupdated' event); a 'projectchanged' here lets the timeline clip
        // keyframe dots and the inspector settle to the post-drag state.
        this.project.dispatchEvent(new CustomEvent('projectchanged'));
      }
    }

    // --- cross ("connect") transitions ------------------------------------
    // Both halves of a cross pair: { clip, cross:{p, outgoing, type, duration, easing} }.
    // Returns the pair when `time` falls inside the cross window; null otherwise.
    _getCrossPair(clip, time) {
      const pred = this.project.getCrossPredecessor(clip);
      if (!pred) return null;
      const xt = clip.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out' };
      if (!xt.type || xt.type === 'none') return null;
      const d = Math.max(0.05, Math.min(xt.duration || 0.5, pred.duration, clip.duration));
      const boundary = clip.startTime;
      const winStart = boundary - d / 2;
      const winEnd = boundary + d / 2;
      if (time < winStart || time > winEnd) return null;
      const rawP = clamp((time - winStart) / (winEnd - winStart), 0, 1);
      const easeFn = EASING_FUNCTIONS[xt.easing || 'ease-in-out'] || EASING_FUNCTIONS['ease-in-out'];
      const p = easeFn(rawP);
      const cross = { p, outgoing: false, type: xt.type, duration: d, easing: xt.easing || 'ease-in-out' };
      return [{ clip: pred, cross: { ...cross, outgoing: true } }, { clip, cross }];
    }

    // The active-clips list expanded into render order. Normal active clips are
    // rendered as-is; a clip whose cross transition window includes `time` is
    // rendered as a pair (outgoing predecessor UNDER the incoming successor) —
    // the incoming clip is added even before its own start time so the first
    // half of the window (before the boundary) blends correctly. Outgoing
    // draws before (beneath) incoming, and both draw in track order.
    _buildRenderList(videoClips, time) {
      const entries = new Map();
      const order = [];
      for (const clip of videoClips) {
        if (!entries.has(clip.id)) { entries.set(clip.id, { clip, cross: null }); order.push(clip.id); }
      }
      // Scan every visual clip for an active cross window; the predecessor is
      // always active inside its window, the incoming clip may not be yet.
      for (const clip of this.project.clips.values()) {
        if (clip.type === TRACK_TYPES.AUDIO) continue;
        if (clip.groupParentId && clip.type !== TRACK_TYPES.AUDIO) continue;
        const xt = clip.crossTransition;
        if (!xt || !xt.type || xt.type === 'none') continue;
        const pair = this._getCrossPair(clip, time);
        if (!pair) continue;
        for (const half of pair) {
          if (!entries.has(half.clip.id)) { entries.set(half.clip.id, { clip: half.clip, cross: null }); order.push(half.clip.id); }
          entries.get(half.clip.id).cross = half.cross;
        }
      }
      const renderList = order.map(id => entries.get(id));
      const trackIndexMap = new Map();
      [...this.project.videoTracks].reverse().forEach((t, i) => trackIndexMap.set(t.id, i));
      const priority = (entry) => entry.cross ? (entry.cross.outgoing ? 0 : 1) : 2;
      renderList.sort((a, b) => {
        const ta = trackIndexMap.get(a.clip.trackId) || 0;
        const tb = trackIndexMap.get(b.clip.trackId) || 0;
        if (ta !== tb) return ta - tb;
        return priority(a) - priority(b);
      });
      return renderList;
    }

    renderFrame(time = this.project.currentTime, force = false) {
      const { width, height } = this.canvas;
      const ctx = this.ctx;

      ctx.fillStyle = this.backgroundColor;
      ctx.fillRect(0, 0, width, height);

      // Editing view transform (pan/zoom). Disabled during export (viewEnabled = false).
      if (this.viewEnabled) {
        ctx.save();
        ctx.translate(width / 2 + this.viewOffsetX, height / 2 + this.viewOffsetY);
        ctx.scale(this.viewZoom, this.viewZoom);
        ctx.translate(-width / 2, -height / 2);
      }

      if (this.showGrid) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(width / 3, 0); ctx.lineTo(width / 3, height);
        ctx.moveTo((width * 2) / 3, 0); ctx.lineTo((width * 2) / 3, height);
        ctx.moveTo(0, height / 3); ctx.lineTo(width, height / 3);
        ctx.moveTo(0, (height * 2) / 3); ctx.lineTo(width, (height * 2) / 3);
        ctx.stroke();
        ctx.restore();
      }

      const { videoClips } = this.project.getActiveClips(time);
      const renderList = this._buildRenderList(videoClips, time);
      // Grouped children also need their video elements synced (they render via
      // their group, so they're not in `videoClips` themselves).
      this.syncVideoElements(this._syncVideoClips(renderList.map(r => r.clip)), time, this.project.isPlaying);

      for (const { clip, cross } of renderList) {
        const track = this.project.getTrack(clip.trackId);
        if (!track || !track.visible) continue;
        this._drawClip(ctx, clip, time, width, height, track.opacity, cross);
      }

      // Editing-only overlay: dim everything OUTSIDE the render frame with a
      // ~15% black veil so it's obvious which parts of a clip will be cut off
      // in the export. Evenodd path = whole canvas minus the frame rect.
      if (this.viewEnabled && !this.isExportActive) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = 'none';
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        const W = this.canvas.width;
        const H = this.canvas.height;
        const z = this.viewZoom;
        const fx = (0 - W / 2) * z + W / 2 + this.viewOffsetX;
        const fy = (0 - H / 2) * z + H / 2 + this.viewOffsetY;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.rect(fx, fy, width * z, height * z);
        ctx.fill('evenodd');
        ctx.restore();
      }

      // Render boundary — outline the render area so the user always sees where
      // the render window is while placing/moving clips (editing only).
      if (this.viewEnabled && !this.isExportActive) {
        const gs = this._gizmoScale();
        ctx.save();
        ctx.filter = 'none';
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 4 * gs;
        ctx.strokeRect(0, 0, width, height);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.95)';
        ctx.lineWidth = 2 * gs;
        ctx.strokeRect(0, 0, width, height);
        ctx.restore();
      }

      // Draw Interactive 8-point + Rotation Gizmo (ONLY when paused, gizmo toggle on, and not exporting)
      if (this.viewEnabled && !this.isExportActive && !this.project.isPlaying && this.showGizmo && this.project.selectedClipId) {
        const selClip = this.project.clips.get(this.project.selectedClipId);
        if (selClip && (selClip.type === TRACK_TYPES.VIDEO || selClip.type === 'image' || selClip.type === TRACK_TYPES.TEXT || selClip.type === TRACK_TYPES.GROUP)) {
          this._drawTransformGizmo(ctx, selClip, width, height, time);
        }
      }

      if (this.viewEnabled) {
        ctx.restore();
      }
    }

    // Draws one clip with all its transitions/keyframes/filters/transform. If
    // the clip is a GROUP, its children are composited into an offscreen canvas
    // first (each child keeping its own full settings) and the group's own
    // transform/fade is applied to the whole composite as a single unit.
    _drawClip(ctx, clip, time, width, height, trackOpacity = 1, cross = null) {
      ctx.save();

      const s = { alpha: 1, scale: 1, sx: 1, sy: 1, ox: 0, oy: 0, rot: 0, blur: 0, flash: 0, dip: 0, time, seed: clip.id, overlay: null };

      const clipElapsed = time - clip.startTime;
      const clipRemaining = (clip.startTime + clip.duration) - time;

      if (cross) {
        // Cross transition connecting two adjacent clips on the same track.
        if (cross.outgoing) {
          if (clip.transitionOut && clip.transitionOut !== 'none') {
            // The user set an explicit out transition on this clip — honor it
            // through the cross window (the outgoing half plays its own exit)
            // instead of silently replacing it with the cross's generic fade.
            const clipEnd = clip.startTime + clip.duration;
            const rawP = clamp((clipEnd - time) / (clip.transitionOutDuration || 0.5), 0, 1);
            const easeFn = EASING_FUNCTIONS[clip.transitionOutEasing || 'ease-in-out'] || EASING_FUNCTIONS['ease-in-out'];
            applyTransition(clip.transitionOut, easeFn(rawP), true, s, ctx, width, height, 'out');
          } else if (cross.type && cross.type.indexOf('push-') === 0) {
            // Push types: the outgoing clip slides away in the push direction.
            const dir = cross.type.slice(5);
            s.alpha *= (1 - cross.p);
            if (dir === 'left') s.ox -= width * (1 - cross.p);
            else if (dir === 'right') s.ox += width * (1 - cross.p);
            else if (dir === 'up') s.oy -= height * (1 - cross.p);
            else if (dir === 'down') s.oy += height * (1 - cross.p);
          } else if (CROSS_COVER_TYPES.has(cross.type)) {
            // Cover-style reveal (wipes, iris, box, diamond, star, curtain,
            // wheel, grid): the incoming clip's clip-path grows over this clip,
            // so the outgoing simply stays FULLY visible underneath — it gets
            // covered naturally, with no clip/fade of its own. Mirroring the
            // clip-path onto the outgoing opened a background gap that swept
            // across mid-window.
          } else if (CROSS_OVERLAY_TYPES.has(cross.type)) {
            // FX overlay cross (glitch / lightning / fire / flash): both halves
            // fade like a dissolve while the overlay paints the boundary.
            s.alpha *= (1 - cross.p);
          } else {
            // Mirror the cross effect onto the outgoing clip too, so BOTH ends
            // of the transition animate — the outgoing exits while the incoming
            // enters (slide-in pairs with slide-out, shape reveals with closes).
            // For zooms the outgoing runs the OPPOSITE ramp for a clean
            // push-through: zoom-in cross = outgoing zooms out, and vice-versa.
            const outType = { 'zoom-in': 'zoom-out', 'zoom-out': 'zoom-in', 'dissolve': 'fade' }[cross.type] || cross.type;
            applyTransition(outType, 1 - cross.p, true, s, ctx, width, height, null);
          }
        } else {
          // Incoming clip appears over the outgoing one.
          if (cross.type && cross.type.indexOf('push-') === 0) {
            const dir = cross.type.slice(5);
            if (dir === 'left') s.ox += width * (1 - cross.p);
            else if (dir === 'right') s.ox -= width * (1 - cross.p);
            else if (dir === 'up') s.oy += height * (1 - cross.p);
            else if (dir === 'down') s.oy -= height * (1 - cross.p);
          } else if (CROSS_OVERLAY_TYPES.has(cross.type)) {
            // FX overlay cross: the incoming fades up while the overlay peaks
            // in the middle of the window (sin envelope = 0 at both ends).
            s.alpha *= cross.p;
            s.overlay = { type: cross.type, amount: Math.sin(Math.PI * cross.p), side: 'cross' };
          } else if (cross.type === 'fade' || cross.type === 'dissolve') {
            s.alpha *= cross.p;
          } else if (cross.type === 'dip-black') {
            s.alpha *= cross.p;
            s.dip = 1 - Math.abs(cross.p - 0.5) * 2;
          } else {
            // The cross picker's bare reveal names map onto the clip-path
            // transitions (which applyTransition implements as the -in forms).
            const inType = { iris: 'iris-in', box: 'box-in', diamond: 'diamond-in', star: 'star-in' }[cross.type] || cross.type;
            applyTransition(inType, cross.p, false, s, ctx, width, height, null);
          }
        }
      } else {
        // --- Transition IN (with Spline Easing) ---
        if (clip.transitionIn && clip.transitionIn !== 'none' && clipElapsed < (clip.transitionInDuration || 0.5)) {
          const rawP = clamp(clipElapsed / (clip.transitionInDuration || 0.5), 0, 1);
          const easeFn = EASING_FUNCTIONS[clip.transitionInEasing || 'ease-in-out'] || EASING_FUNCTIONS['ease-in-out'];
          applyTransition(clip.transitionIn, easeFn(rawP), false, s, ctx, width, height, 'in');
        }
        // --- Transition OUT (with Spline Easing) ---
        if (clip.transitionOut && clip.transitionOut !== 'none' && clipRemaining < (clip.transitionOutDuration || 0.5)) {
          const rawP = clamp(clipRemaining / (clip.transitionOutDuration || 0.5), 0, 1);
          const easeFn = EASING_FUNCTIONS[clip.transitionOutEasing || 'ease-in-out'] || EASING_FUNCTIONS['ease-in-out'];
          applyTransition(clip.transitionOut, easeFn(rawP), true, s, ctx, width, height, 'out');
        }
      }

        // Resolve the FX overlay's accent color + timing now that the clip (and
        // which side of the transition is active) is in scope. Every flash
        // (white or colored) paints the full-frame color wash overlay;
        // lightning/fire/glitch always paint overlays too.
        if (s.overlay) {
          const o = s.overlay;
          const userColor = o.side === 'in' ? clip.transitionInColor
            : o.side === 'out' ? clip.transitionOutColor
            : (clip.crossTransition && clip.crossTransition.color);
          o.color = /^#[0-9a-fA-F]{6}$/.test(userColor || '') ? userColor : defaultTransColor(o.type);
          o.time = time;
          o.seed = clip.id;
          // Every flash (white default included) is a full-frame color wash —
          // one consistent strobe path for any chosen color. The overlay does
          // all the work; the brightness filter stays out of it.
          if (o.type === 'flash') s.flash = 0;
        }

        // Early-exit: if clip is fully transparent (and nothing needs painting
        // on top of it), skip rendering.
        const hasPostFx = s.dip > 0.001 || !!s.overlay;
        if (s.alpha <= 0.005 && !hasPostFx) {
          ctx.restore();
          return;
        }

        ctx.globalAlpha = clamp((clip.opacity ?? 1) * trackOpacity * s.alpha, 0, 1);
        const blendOp = clip.blendMode === 'add' ? 'lighter' : clip.blendMode;
        ctx.globalCompositeOperation = blendOp || 'source-over';

        const filters = [];
        const effBrightness = (clip.brightness ?? 100) + s.flash * 100;
        if (effBrightness !== 100) filters.push(`brightness(${effBrightness}%)`);
        if (clip.contrast !== undefined && clip.contrast !== 100) filters.push(`contrast(${clip.contrast}%)`);
        if (clip.saturation !== undefined && clip.saturation !== 100) filters.push(`saturate(${clip.saturation}%)`);
        const effBlur = (clip.blur ?? 0) + s.blur;
        if (effBlur > 0) filters.push(`blur(${effBlur.toFixed(1)}px)`);
        if (clip.sepia && clip.sepia > 0) filters.push(`sepia(${clip.sepia}%)`);
        if (clip.grayscale && clip.grayscale > 0) filters.push(`grayscale(${clip.grayscale}%)`);
        if (clip.hueRotate && clip.hueRotate !== 0) filters.push(`hue-rotate(${clip.hueRotate}deg)`);
        if (clip.invert !== undefined && clip.invert !== 0) filters.push(`invert(${clip.invert}%)`);
        const glow = clip.glow ?? 0;
        if (glow > 0) {
          const glowColor = clip.glowColor || '#ffffff';
          filters.push(`drop-shadow(0 0 ${glow}px ${glowColor}) drop-shadow(0 0 ${Math.max(1, glow * 0.45)}px ${glowColor})`);
        }
        ctx.filter = filters.length > 0 ? filters.join(' ') : 'none';

        // Full-frame backdrop for "effect" text clips (premade effect videos).
        // Painted BEFORE the clip's own transform, so the gradient + vignette
        // stay glued to the frame edges while the text zooms/slides above them.
        if (clip.type === TRACK_TYPES.TEXT && clip.isEffect) {
          this._drawEffectBackdrop(ctx, clip, width, height);
        }

        const av = this.getAnimatedValues(clip, time);
        let shakeX = 0, shakeY = 0;
        const shakeAmp = clip.shakeAmp ?? 0;
        if (shakeAmp > 0) {
          const sh = (clip.shakeSpeed ?? 4) * 2.3;
          const t = time - clip.startTime;
          const ph = clip.startTime * 13.7;
          shakeX = (Math.sin(t * sh * 1.31 + ph) + Math.sin(t * sh * 2.37 + ph * 2.1) * 0.6) * shakeAmp * 0.5;
          shakeY = (Math.sin(t * sh * 1.73 + ph * 1.4) + Math.sin(t * sh * 2.91 + ph * 3.3) * 0.6) * shakeAmp * 0.5;
        }
        const cx = width / 2 + av.positionX + s.ox + shakeX;
        const cy = height / 2 + av.positionY + s.oy + shakeY;
        ctx.translate(cx, cy);

        const totalRot = av.rotation + s.rot;
        if (totalRot) ctx.rotate((totalRot * Math.PI) / 180);
        const scale = av.scale * s.scale;
        ctx.scale(scale * s.sx, scale * s.sy);

        if (clip.type === TRACK_TYPES.GROUP) {
          this._drawGroupClip(ctx, clip, time, width, height);
        } else if (clip.type === TRACK_TYPES.TEXT) {
          this._drawTextClip(ctx, clip);
        } else {
          this._drawMediaClip(ctx, clip, width, height, time);
        }

        // Dip-to-black overlay (drawn in screen space so it covers the frame)
        if (s.dip > 0) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = clamp(s.dip, 0, 1);
          ctx.globalCompositeOperation = 'source-over';
          ctx.filter = 'none';
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }

        // Full-frame FX overlay (glitch / lightning / fire / colored flash) —
        // painted above the clip body + dip, in screen space.
        if (s.overlay) paintTransitionOverlay(ctx, width, height, s.overlay);

        ctx.restore();
    }

    // Gathers video clips that need their media elements synced — the active
    // video clips plus every video child of every active group (recursively).
    _syncVideoClips(clips) {
      const out = [...clips];
      const walk = (g) => {
        for (const id of g.childIds || []) {
          const c = this.project.clips.get(id);
          if (!c) continue;
          if (c.type === TRACK_TYPES.GROUP) walk(c);
          else if (c.type === TRACK_TYPES.VIDEO || c.type === 'image') out.push(c);
        }
      };
      for (const c of clips) if (c.type === TRACK_TYPES.GROUP) walk(c);
      return out;
    }

    // Lazily-created full-frame offscreen canvas per group clip (one per group,
    // so nested groups each composite into their own buffer).
    _getGroupCanvas(clip, width, height) {
      if (!this.groupCanvasCache) this.groupCanvasCache = new Map();
      let entry = this.groupCanvasCache.get(clip.id);
      if (!entry || entry.canvas.width !== width || entry.canvas.height !== height) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        entry = { canvas, ctx: canvas.getContext('2d') };
        this.groupCanvasCache.set(clip.id, entry);
      }
      return entry;
    }

    _drawGroupClip(ctx, clip, time, width, height) {
      const off = this._getGroupCanvas(clip, width, height);
      const octx = off.ctx;
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.globalAlpha = 1;
      octx.globalCompositeOperation = 'source-over';
      octx.filter = 'none';
      octx.clearRect(0, 0, off.canvas.width, off.canvas.height);

      // Children render in their original track z-order (frontmost last), each
      // keeping its own transitions/keyframes/filters/transform/opacity.
      const trackOrder = new Map();
      [...this.project.videoTracks].reverse().forEach((t, i) => trackOrder.set(t.id, i));
      const children = (clip.childIds || [])
        .map(id => this.project.clips.get(id))
        .filter(Boolean)
        .sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0));

      for (const child of children) {
        if (child.type === TRACK_TYPES.AUDIO) continue;
        const childTrack = this.project.getTrack(child.trackId);
        this._drawClip(octx, child, time, off.canvas.width, off.canvas.height, childTrack ? childTrack.opacity : 1);
      }

      // The caller already applied the group's own scale/rotation/position and
      // alpha; just stamp the pre-composited children onto the stage.
      ctx.drawImage(off.canvas, -width / 2, -height / 2);
    }

    // Full-frame backdrop of an "effect" text clip: a linear gradient across
    // its bgGradient stops (like a Background clip's), plus an optional soft
    // radial vignette. Drawn in frame-corner coordinates (0,0)-(w,h) because
    // it runs before the clip's translate-to-center transform.
    _drawEffectBackdrop(ctx, clip, width, height) {
      const stops = normalizeBgStops(clip.bgGradient || [
        { offset: 0, color: '#0f172a' },
        { offset: 1, color: '#1e3a8a' },
      ]);
      const isSolid = clip.bgStyle === 'solid' || stops.length <= 1;
      // Clipped to the frame: with a glow filter set on the clip, the backdrop's
      // drop-shadow must not bleed past the video frame edges in the editor view.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      if (isSolid) {
        ctx.fillStyle = stops[0].color;
        ctx.fillRect(0, 0, width, height);
      } else {
        const rad = ((clip.bgAngle ?? 135) * Math.PI) / 180;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        const halfLen = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
        const g = ctx.createLinearGradient(width / 2 - dx * halfLen, height / 2 - dy * halfLen, width / 2 + dx * halfLen, height / 2 + dy * halfLen);
        for (const s of stops) g.addColorStop(clamp(s.offset, 0, 1), s.color);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      if (clip.effectVignette) {
        const vg = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.32, width / 2, height / 2, Math.hypot(width, height) * 0.58);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.55)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }

    _drawTextClip(ctx, clip) {
      const textLines = (clip.text || 'TITLE').split('\n');
      const fontSize = clip.fontSize || 56;
      const fontFamily = clip.fontFamily || 'Inter, sans-serif';
      const fontWeight = clip.fontWeight || 'bold';

      ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
      ctx.textAlign = clip.textAlign || 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) {
        ctx.letterSpacing = clip.letterSpacing ? `${Number(clip.letterSpacing) || 0}px` : '0px';
      }

      let maxLineWidth = 0;
      textLines.forEach(l => {
        const m = ctx.measureText(l).width;
        if (m > maxLineWidth) maxLineWidth = m;
      });
      const lineHeight = fontSize * 1.25;
      const totalTextH = textLines.length * lineHeight;

      if (clip.bgColor && clip.bgColor !== 'transparent' && clip.bgColor !== '') {
        ctx.fillStyle = clip.bgColor;
        const padX = 24, padY = 16;
        ctx.fillRect(-maxLineWidth / 2 - padX, -totalTextH / 2 - padY, maxLineWidth + padX * 2, totalTextH + padY * 2);
      }

      const startY = -(totalTextH / 2) + (lineHeight / 2);
      const depth = Math.max(0, Math.round(clip.textDepth || 0));
      const hasShadow = clip.shadowColor && clip.shadowBlur > 0;
      const faceColor = clip.textColor || '#ffffff';

      if (depth === 0) {
        // Legacy flat rendering (shadow + optional outline + fill per line).
        if (hasShadow) {
          ctx.shadowColor = clip.shadowColor;
          ctx.shadowBlur = clip.shadowBlur;
          ctx.shadowOffsetX = 2;
          ctx.shadowOffsetY = 2;
        }
        textLines.forEach((line, i) => {
          const lineY = startY + i * lineHeight;
          if (clip.strokeWidth && clip.strokeWidth > 0) {
            ctx.strokeStyle = clip.strokeColor || '#000000';
            ctx.lineWidth = clip.strokeWidth;
            ctx.strokeText(line, 0, lineY);
          }
          ctx.fillStyle = faceColor;
          ctx.fillText(line, 0, lineY);
        });
        return;
      }

      // --- 3D extruded text ---
      // Side faces: solid depthColor copies pushed (depth, depth) toward the
      // lower-right, painted deepest-first. The clip's glow/shadow (if any) is
      // painted once on the DEEPEST copy so the halo wraps the whole block.
      const depthColor = (clip.textDepthColor && clip.textDepthColor !== 'transparent')
        ? clip.textDepthColor
        : _mixColor(faceColor, '#000000', 0.58);
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      for (let i = depth; i >= 1; i--) {
        ctx.save();
        if (i === depth && hasShadow) {
          ctx.shadowColor = clip.shadowColor;
          ctx.shadowBlur = clip.shadowBlur;
        }
        ctx.translate(i, i);
        // Side walls read lighter right where they meet the face and fall off
        // toward the dark outer silhouette — one fill per depth layer, painted
        // deepest-first, gives that beveled falloff for free.
        ctx.fillStyle = _mixColor(depthColor, faceColor, (1 - i / depth) * 0.5);
        for (let li = 0; li < textLines.length; li++) ctx.fillText(textLines[li], 0, startY + li * lineHeight);
        ctx.restore();
      }
      // Face: per-line top-lit sheen (slightly brighter above, slightly darker
      // below) so each line reads as a lit 3D surface, then optional outline.
      for (let li = 0; li < textLines.length; li++) {
        const lineY = startY + li * lineHeight;
        if (clip.strokeWidth && clip.strokeWidth > 0) {
          ctx.strokeStyle = clip.strokeColor || '#000000';
          ctx.lineWidth = clip.strokeWidth;
          ctx.strokeText(textLines[li], 0, lineY);
        }
        const sheen = ctx.createLinearGradient(0, lineY - lineHeight * 0.5, 0, lineY + lineHeight * 0.55);
        sheen.addColorStop(0, _mixColor(faceColor, '#ffffff', 0.4));
        sheen.addColorStop(0.55, faceColor);
        sheen.addColorStop(1, _mixColor(faceColor, '#000000', 0.18));
        ctx.fillStyle = sheen;
        ctx.fillText(textLines[li], 0, lineY);
      }
      ctx.restore();
    }

    // Draws a live animated background. Default 'radial' style: two color
    // sources ("pulse points") at fixed (deterministically random) positions
    // that swell and recede on integer harmonics of BG_LOOP_SECONDS, so the
    // whole scene loops seamlessly with no left/right sweep. 'linear' keeps a
    // calm fixed-angle gradient with a gentle periodic color drift.
    // Static background: a solid color, or a linear gradient across any number
    // of color stops (clip.bgGradient). Purely static — no pulsing/animation.
    // Legacy clips that only carry bgColorA/B fall back to a two-stop gradient
    // so saved projects keep rendering.
    _drawBackground(ctx, asset, clip, width, height, time) {
      const stops = bgStopsFor(clip, asset);
      const isSolid = clip.bgStyle === 'solid' || stops.length <= 1;

      ctx.save();
      if (isSolid) {
        ctx.fillStyle = stops[0].color;
        ctx.fillRect(-width / 2, -height / 2, width, height);
      } else {
        const rad = ((clip.bgAngle ?? (asset && asset.gradientAngle) ?? 135) * Math.PI) / 180;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        // Span the gradient exactly across the frame along its axis, so the
        // first/last stops sit at the frame edges on any angle (like CSS
        // linear-gradient on a rect) instead of overshooting past them.
        const halfLen = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
        const g = ctx.createLinearGradient(-dx * halfLen, -dy * halfLen, dx * halfLen, dy * halfLen);
        for (const s of stops) g.addColorStop(clamp(s.offset, 0, 1), s.color);
        ctx.fillStyle = g;
        ctx.fillRect(-width / 2, -height / 2, width, height);
      }
      ctx.restore();
    }

    _drawMediaClip(ctx, clip, width, height, time = this.project.currentTime) {
      const asset = this.project.getAsset(clip.assetId);
      if (!asset) return;

      // Procedurally-rendered animated backgrounds (live gradients + moving light).
      if (asset.type === 'background') {
        this._drawBackground(ctx, asset, clip, width, height, time);
        return;
      }

      const el = this.getMediaElement(asset);
      if (!el) return;

      const isReady = (el instanceof HTMLVideoElement && el.readyState >= 2) ||
                      (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0);

      // Use the loaded element's TRUE dimensions when we have them (an image's
      // stored width/height can be stale/wrong, e.g. imported under older code
      // that defaulted everything to 1920x1080) — this keeps the aspect ratio
      // exact. Videos fall back to their recorded metadata.
      const assetW = (el instanceof HTMLImageElement && el.naturalWidth > 0)
        ? el.naturalWidth
        : (asset.width || width);
      const assetH = (el instanceof HTMLImageElement && el.naturalHeight > 0)
        ? el.naturalHeight
        : (asset.height || height);
      const scaleAspect = Math.min(width / assetW, height / assetH);
      const drawW = assetW * scaleAspect;
      const drawH = assetH * scaleAspect;

      if (isReady) {
        const ck = clip.chromaKey && clip.chromaKey.enabled ? clip.chromaKey : null;
        if (ck) {
          const entry = this._getChromaCanvas(clip, ck, asset.id, el, drawW, drawH);
          ctx.drawImage(entry.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
        } else {
          ctx.drawImage(el, -drawW / 2, -drawH / 2, drawW, drawH);
        }
      } else if (el instanceof HTMLVideoElement && !el.error && el.readyState >= 1) {
        // Mid-seek / still buffering (metadata present, frame not decoded yet):
        // the decoder retains the last good frame, so drawing it keeps the
        // preview on a REAL video frame while scrubbing the playhead across a
        // clip. Skipping entirely here is what made the stage show black between
        // seeks (the old colored-name placeholder flashed, so it was removed —
        // but a retained frame is neither a placeholder nor a flash). The render
        // loops still call awaitVideoReady() to swap in the exact frame.
        ctx.drawImage(el, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        const failed = asset.loadError || (el instanceof HTMLVideoElement && el.error);
        ctx.fillStyle = failed ? '#7f1d1d' : (clip.color || '#3b82f6');
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 36px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (failed) {
          ctx.font = 'bold 28px Inter, sans-serif';
          ctx.fillText('⚠ Cannot play this video', 0, -20);
          ctx.font = '20px Inter, sans-serif';
          ctx.fillText('Convert to MP4 (H.264) and re-import', 0, 20);
        } else {
          ctx.fillText(clip.name, 0, 0);
        }
      }
    }

    // Lazily-created per-clip offscreen buffer for chroma keying. The keyed
    // result is cached by (asset, size, params, media time) so a paused /
    // scrubbed preview doesn't re-run the pixel loop needlessly — it only
    // reprocesses when the frame or the effect settings actually changed.
    _getChromaCanvas(clip, ck, assetId, el, w, h) {
      if (!this.chromaCache) this.chromaCache = new Map();
      let e = this.chromaCache.get(clip.id);
      const cw = Math.max(1, Math.round(w));
      const ch = Math.max(1, Math.round(h));
      const mediaTime = (el instanceof HTMLVideoElement ? el.currentTime : 0).toFixed(3);
      const sig = `${assetId}|${cw}x${ch}|${ck.color}|${ck.similarity}|${ck.smoothness}|${ck.spill}|${mediaTime}`;
      if (!e || e.w !== cw || e.h !== ch) {
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        e = { canvas, ctx: canvas.getContext('2d'), w: cw, h: ch, sig: '' };
        this.chromaCache.set(clip.id, e);
      }
      if (e.sig !== sig) {
        const octx = e.ctx;
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.globalAlpha = 1;
        octx.globalCompositeOperation = 'source-over';
        octx.filter = 'none';
        octx.clearRect(0, 0, cw, ch);
        octx.drawImage(el, 0, 0, cw, ch);
        e.sig = sig;
        try {
          const img = octx.getImageData(0, 0, cw, ch);
          applyChromaKey(img.data, ck);
          octx.putImageData(img, 0, 0);
        } catch (err) {
          // Canvas is tainted (external media without CORS) — no pixel access,
          // so fall back to showing the un-keyed frame.
        }
      }
      return e;
    }

    _drawTransformGizmo(ctx, clip, width, height, time = this.project.currentTime) {
      const bounds = this.getClipBounds(clip, width, height, time);
      const gs = this._gizmoScale();
      const cs = getComputedStyle(document.documentElement);
      const accent = (cs.getPropertyValue('--accent-primary').trim() || '#3b82f6');
      const accentDeep = (cs.getPropertyValue('--accent-active').trim() || '#2563eb');

      ctx.save();
      ctx.filter = 'none';
      ctx.globalAlpha = 1.0;
      ctx.globalCompositeOperation = 'source-over';

      // 1. Draw bounding box rectangle
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5 * gs;
      ctx.strokeRect(bounds.x1, bounds.y1, bounds.scaledW, bounds.scaledH);

      // 2. Draw Rotation Stalk & Handle
      const rotH = bounds.handles.rot;
      const rotRad = ((clip.rotation || 0) * Math.PI) / 180;
      const topCX = bounds.centerX + Math.sin(rotRad) * (bounds.scaledH / 2);
      const topCY = bounds.centerY - Math.cos(rotRad) * (bounds.scaledH / 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5 * gs;
      ctx.beginPath();
      ctx.moveTo(topCX, topCY);
      ctx.lineTo(rotH.x, rotH.y);
      ctx.stroke();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 6 * gs;
      ctx.shadowOffsetY = 1 * gs;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accentDeep;
      ctx.lineWidth = 2 * gs;
      ctx.beginPath();
      ctx.arc(rotH.x, rotH.y, 3.5 * gs, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = accentDeep;
      ctx.beginPath();
      ctx.arc(rotH.x, rotH.y, 1.5 * gs, 0, Math.PI * 2);
      ctx.fill();

      // 3. Draw Center Crosshair
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 3 * gs;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5 * gs;
      ctx.beginPath();
      ctx.moveTo(bounds.centerX - 6 * gs, bounds.centerY); ctx.lineTo(bounds.centerX + 6 * gs, bounds.centerY);
      ctx.moveTo(bounds.centerX, bounds.centerY - 6 * gs); ctx.lineTo(bounds.centerX, bounds.centerY + 6 * gs);
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;

      // 4. Draw 8 Resize Handles
      const handleSize = 7 * gs;
      const handleR = 2 * gs;
      for (const [key, h] of Object.entries(bounds.handles)) {
        if (key === 'rot') continue;
        // Dark contrast outline so the handle pops on any background
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.beginPath();
        ctx.roundRect(h.x - handleSize / 2 - 0.75 * gs, h.y - handleSize / 2 - 0.75 * gs, handleSize + 1.5 * gs, handleSize + 1.5 * gs, handleR + 0.75 * gs);
        ctx.fill();
        // Handle face
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(h.x - handleSize / 2, h.y - handleSize / 2, handleSize, handleSize, handleR);
        ctx.fill();
        ctx.strokeStyle = accentDeep;
        ctx.lineWidth = 1.5 * gs;
        ctx.stroke();
      }

      // 5. Floating Info Tag (clamped to stay fully on-screen)
      const av = this.getAnimatedValues(clip, time);
      const tagText = `${Math.round(av.scale * 100)}% | (${Math.round(av.positionX)}, ${Math.round(av.positionY)}) | ${Math.round(av.rotation)}°`;
      ctx.font = `bold ${8 * gs}px Inter, sans-serif`;
      const tagW = ctx.measureText(tagText).width + 12 * gs;
      const tagH = 13 * gs;
      const gap = 6 * gs;
      const aboveY = bounds.y1 - gap - tagH;
      const belowY = bounds.y2 + gap;
      let tagY = aboveY >= 4 * gs ? aboveY
        : (belowY + tagH <= height - 4 * gs ? belowY
          : Math.min(Math.max(aboveY, 4 * gs), height - tagH - 4 * gs));
      const tagX = Math.min(Math.max(bounds.centerX - tagW / 2, 4 * gs), width - tagW - 4 * gs);

      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 2.5 * gs;
      ctx.shadowOffsetY = 1 * gs;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5 * gs;
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 4 * gs);
      ctx.fill();
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, tagX + tagW / 2, tagY + tagH / 2);

      ctx.restore();
    }
  }

  // ==========================================
  // 6. MULTI-CHANNEL AUDIO ENGINE
  // ==========================================

  class AudioEngine {
    constructor(projectState) {
      this.project = projectState;
      this.audioCtx = null;
      this.masterGain = null;
      this.analyser = null;
      this.audioElements = new Map();
      this.clipNodes = new Map();   // clipId -> { source, gain, chain[] }
      this.trackNodes = new Map();  // trackId -> { gain, panner, analyser }
      this.masterVolume = 1.0;
      this._impulse = null;
    }

    async ensureContext() {
      if (!this.audioCtx) {
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtxClass) return;
        this.audioCtx = new AudioCtxClass();
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.setValueAtTime(this.masterVolume, this.audioCtx.currentTime);

        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.audioCtx.destination);
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
    }

    getAudioElement(clip, asset) {
      if (!asset || !asset.url) return null;
      if (this.audioElements.has(clip.id)) return this.audioElements.get(clip.id);

      let audio;
      if (clip.audioStreamIndex != null && asset.type === 'video' && !clip.audioUrl) {
        // A video file with several audio streams and no extracted per-stream
        // file (e.g. extraction was skipped): use a hidden <video> per stream
        // and enable exactly that stream, so each audio clip plays its own
        // soundtrack instead of every clip defaulting to stream 1.
        // This browser can't isolate extra audio streams (no audioTracks API),
        // so a non-first stream clip would just double-play stream 1. Keep it
        // silent (it still exists on its audio track for editing/mixing); in
        // browsers with the API it plays its own stream instead.
        if (clip.audioStreamIndex > 0 && !('audioTracks' in document.createElement('video'))) return null;
        const v = document.createElement('video');
        v.playsInline = true;
        v.preload = 'auto';
        const selectStream = () => {
          try {
            const list = v.audioTracks;
            if (list && list.length) {
              const idx = Math.min(clip.audioStreamIndex, list.length - 1);
              for (let k = 0; k < list.length; k++) list[k].enabled = k === idx;
            }
          } catch (_) {}
        };
        v.addEventListener('loadedmetadata', selectStream);
        v.addEventListener('loadeddata', selectStream);
        audio = v;
      } else {
        // Plain audio file: the clip's own extracted stream (if any), else the
        // asset's audio url, else the media url.
        audio = new Audio();
      }

      const src = clip.audioUrl || ((asset.audioUrl && clip.type === TRACK_TYPES.AUDIO) ? asset.audioUrl : asset.url);
      if (!src.startsWith('blob:') && !src.startsWith('data:')) audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.src = src;

      this.audioElements.set(clip.id, audio);
      return audio;
    }

    // ---- WebAudio routing graph ----
    // Every audio clip is routed: Audio element -> per-clip FX chain -> per-clip
    // gain -> per-track gain/pan -> masterGain -> analyser -> destination.
    // This is what makes the mixer faders and the audio effects REAL DSP rather
    // than cosmetic sliders (and it feeds the export's audio track too).

    _ensureTrackNodes(trackId) {
      if (this.trackNodes.has(trackId)) return this.trackNodes.get(trackId);
      const gain = this.audioCtx.createGain();
      gain.gain.value = 1;
      const panner = this.audioCtx.createStereoPanner();
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      gain.connect(panner);
      panner.connect(analyser);
      analyser.connect(this.masterGain);
      const entry = { gain, panner, analyser };
      this.trackNodes.set(trackId, entry);
      return entry;
    }

    _ensureClipNodes(clip, asset) {
      if (this.clipNodes.has(clip.id)) return this.clipNodes.get(clip.id);
      const audioEl = this.getAudioElement(clip, asset);
      if (!audioEl) return null;
      audioEl.volume = 1;
      const source = this.audioCtx.createMediaElementSource(audioEl);
      const gain = this.audioCtx.createGain();
      gain.gain.value = 1;
      const entry = { source, gain, chain: [] };
      this.clipNodes.set(clip.id, entry);
      return entry;
    }

    _reverbImpulse() {
      if (this._impulse) return this._impulse;
      const ctx = this.audioCtx;
      const rate = ctx.sampleRate;
      const len = Math.floor(rate * 1.7);
      const buf = ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      this._impulse = buf;
      return buf;
    }

    _rebuildClipChain(clip) {
      if (!this.audioCtx) return;
      const entry = this.clipNodes.get(clip.id);
      if (!entry) return;
      for (const n of entry.chain) { try { n.disconnect(); } catch (_) {} }
      entry.chain = [];
      const ctx = this.audioCtx;
      const fx = clip.effects || {};
      let node = entry.source;
      const push = (n) => { entry.chain.push(n); return n; };

      const eqOn = Math.abs(fx.eqLow || 0) > 0.05 || Math.abs(fx.eqMid || 0) > 0.05 || Math.abs(fx.eqHigh || 0) > 0.05;
      if (eqOn) {
        const low = push(ctx.createBiquadFilter()); low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = clamp(fx.eqLow || 0, -18, 18);
        const mid = push(ctx.createBiquadFilter()); mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = 1; mid.gain.value = clamp(fx.eqMid || 0, -18, 18);
        const high = push(ctx.createBiquadFilter()); high.type = 'highshelf'; high.frequency.value = 4200; high.gain.value = clamp(fx.eqHigh || 0, -18, 18);
        node.connect(low); low.connect(mid); mid.connect(high); node = high;
      }

      const echoMix = clamp(fx.echoMix || 0, 0, 1);
      if (echoMix > 0.02) {
        const dry = push(ctx.createGain()); dry.gain.value = 1 - echoMix;
        const wet = push(ctx.createGain()); wet.gain.value = echoMix;
        const inGain = push(ctx.createGain()); inGain.gain.value = 1;
        const delay = push(ctx.createDelay(1.5)); delay.delayTime.value = clamp(fx.echoTime || 0.35, 0.01, 1.5);
        const fb = push(ctx.createGain()); fb.gain.value = clamp(fx.echoFeedback || 0.3, 0, 0.85);
        const wetOut = push(ctx.createGain()); wetOut.gain.value = 1;
        node.connect(dry); node.connect(inGain);
        inGain.connect(delay); delay.connect(fb); fb.connect(delay);
        delay.connect(wet); wet.connect(wetOut); dry.connect(wetOut);
        node = wetOut;
      }

      const revMix = clamp(fx.reverbMix || 0, 0, 1);
      if (revMix > 0.02) {
        const dry = push(ctx.createGain()); dry.gain.value = 1 - revMix;
        const wet = push(ctx.createGain()); wet.gain.value = revMix;
        const inGain = push(ctx.createGain()); inGain.gain.value = 1;
        const conv = push(ctx.createConvolver()); conv.buffer = this._reverbImpulse();
        const wetOut = push(ctx.createGain()); wetOut.gain.value = 1;
        node.connect(dry); node.connect(inGain);
        inGain.connect(conv); conv.connect(wet); wet.connect(wetOut); dry.connect(wetOut);
        node = wetOut;
      }

      if (fx.compressor) {
        const comp = push(ctx.createDynamicsCompressor());
        node.connect(comp); node = comp;
      }

      node.connect(entry.gain);
    }

    applyTrack(track) {
      if (!this.audioCtx) return;
      const entry = this.trackNodes.get(track.id);
      if (!entry) return;
      entry.gain.gain.setValueAtTime(clamp(track.volume ?? 1, 0, 2), this.audioCtx.currentTime);
      entry.panner.pan.setValueAtTime(clamp(track.pan ?? 0, -1, 1), this.audioCtx.currentTime);
    }

    updateClipEffects(clip) {
      if (!this.audioCtx) return;
      if (!this.clipNodes.has(clip.id)) return;
      this._rebuildClipChain(clip);
    }

    _teardownClip(clipId) {
      const entry = this.clipNodes.get(clipId);
      if (!entry) return;
      for (const n of entry.chain) { try { n.disconnect(); } catch (_) {} }
      try { entry.source.disconnect(); } catch (_) {}
      try { entry.gain.disconnect(); } catch (_) {}
      this.clipNodes.delete(clipId);
    }

    syncAudio(currentTime = this.project.currentTime, isPlaying = this.project.isPlaying) {
      const { audioClips } = this.project.getActiveClips(currentTime);
      const activeIds = new Set(audioClips.map(c => c.id));

      for (const [clipId, audioEl] of this.audioElements) {
        if (!activeIds.has(clipId) && !audioEl.paused) audioEl.pause();
      }

      const hasSolo = this.project.audioTracks.some(t => t.solo);

      for (const clip of audioClips) {
        const asset = this.project.getAsset(clip.assetId);
        if (!asset || !asset.url) continue;
        const track = this.project.getTrack(clip.trackId);
        if (!track) continue;

        const isAudible = hasSolo ? track.solo : !track.muted;
        if (!isAudible) {
          if (this.audioElements.has(clip.id)) {
            const el = this.audioElements.get(clip.id);
            if (!el.paused) el.pause();
          }
          continue;
        }

        const audioEl = this.getAudioElement(clip, asset);
        if (!audioEl) continue;

        let effectiveVol = Math.max(0, Math.min(1, (clip.volume ?? 1)));

        if (clip.transitionIn === 'fade') {
          const d = clip.transitionInDuration || 0;
          if (d > 0) effectiveVol *= Math.max(0, Math.min(1, (currentTime - clip.startTime) / d));
        }
        if (clip.transitionOut === 'fade') {
          const d = clip.transitionOutDuration || 0;
          if (d > 0) effectiveVol *= Math.max(0, Math.min(1, ((clip.startTime + clip.duration) - currentTime) / d));
        }

        if (this.audioCtx) {
          try {
            let entry = this.clipNodes.get(clip.id);
            if (!entry) {
              entry = this._ensureClipNodes(clip, asset);
              if (entry) {
                const tn = this._ensureTrackNodes(track.id);
                this.applyTrack(track);
                entry.gain.connect(tn.gain);
                this._rebuildClipChain(clip);
              }
            }
            if (entry) {
              entry.gain.gain.setValueAtTime(effectiveVol, this.audioCtx.currentTime);
            }
          } catch (e) {
            console.warn('WebAudio graph routing failed, falling back to element volume:', e);
          }
          audioEl.volume = 1;
        } else {
          audioEl.volume = Math.max(0, Math.min(1, effectiveVol * (track.volume ?? 1) * this.masterVolume));
        }

        const mediaTime = clip.trimStart + (currentTime - clip.startTime);
        const clamped = Math.max(0, Math.min(mediaTime, asset.duration || 9999));

        if (isPlaying) {
          if (Math.abs(audioEl.currentTime - clamped) > 0.2) audioEl.currentTime = clamped;
          if (audioEl.paused && clamped < (asset.duration || 9999)) audioEl.play().catch(() => {});
        } else {
          if (!audioEl.paused) audioEl.pause();
          if (Math.abs(audioEl.currentTime - clamped) > 0.05) audioEl.currentTime = clamped;
        }
      }
    }

    pauseAll() {
      for (const el of this.audioElements.values()) {
        if (!el.paused) el.pause();
      }
    }

    // Full project replacement (import): drop every cached audio element, node
    // graph and track strip so restored assets/clips rebuild fresh on next sync.
    resetForProject() {
      for (const el of this.audioElements.values()) {
        try { el.pause(); el.src = ''; el.load(); } catch (_) {}
      }
      for (const entry of this.clipNodes.values()) {
        for (const n of entry.chain) { try { n.disconnect(); } catch (_) {} }
        try { entry.source.disconnect(); } catch (_) {}
        try { entry.gain.disconnect(); } catch (_) {}
      }
      for (const entry of this.trackNodes.values()) {
        try { entry.gain.disconnect(); } catch (_) {}
        try { entry.panner.disconnect(); } catch (_) {}
        try { entry.analyser.disconnect(); } catch (_) {}
      }
      this.audioElements.clear();
      this.clipNodes.clear();
      this.trackNodes.clear();
    }

    setMasterVolume(vol) {
      this.masterVolume = clamp(vol, 0, 1);
      if (this.masterGain && this.audioCtx) {
        this.masterGain.gain.setValueAtTime(this.masterVolume, this.audioCtx.currentTime);
      }
      this.syncAudio();
    }

    cleanupOrphaned() {
      for (const clipId of this.audioElements.keys()) {
        if (!this.project.clips.has(clipId)) {
          const el = this.audioElements.get(clipId);
          el.pause();
          el.src = '';
          this.audioElements.delete(clipId);
          this._teardownClip(clipId);
        }
      }
      for (const trackId of this.trackNodes.keys()) {
        if (!this.project.getTrack(trackId)) {
          const entry = this.trackNodes.get(trackId);
          try { entry.gain.disconnect(); } catch (_) {}
          try { entry.panner.disconnect(); } catch (_) {}
          try { entry.analyser.disconnect(); } catch (_) {}
          this.trackNodes.delete(trackId);
        }
      }
    }

    getPeakLevel() {
      if (!this.analyser || !this.project.isPlaying) return 0;
      const buffer = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteTimeDomainData(buffer);
      let sum = 0;
      for (let i = 0; i < buffer.length; i++) {
        const v = (buffer[i] - 128) / 128;
        sum += v * v;
      }
      return Math.min(1.0, Math.sqrt(sum / buffer.length) * 3.5);
    }

    getTrackLevel(trackId) {
      const entry = this.trackNodes.get(trackId);
      if (!entry || !this.project.isPlaying) return 0;
      const buffer = new Uint8Array(entry.analyser.frequencyBinCount);
      entry.analyser.getByteTimeDomainData(buffer);
      let sum = 0;
      for (let i = 0; i < buffer.length; i++) {
        const v = (buffer[i] - 128) / 128;
        sum += v * v;
      }
      return Math.min(1.0, Math.sqrt(sum / buffer.length) * 3.5);
    }
  }

  // ==========================================
  // 7. PLAYER CLOCK & TRANSPORT (WITH IN/OUT LOOP LOGIC)
  // ==========================================

  class PlayerEngine {
    constructor(projectState, compositor, audioEngine) {
      this.project = projectState;
      this.compositor = compositor;
      this.audio = audioEngine;
      this.rafId = null;
      this.lastTimestamp = null;
      this.isLooping = false;

      this.project.addEventListener('projectchanged', () => {
        this.audio.cleanupOrphaned();
        this.compositor.renderFrame(this.project.currentTime, true);
        this.audio.syncAudio(this.project.currentTime, this.project.isPlaying);
      });

      this.project.addEventListener('timeupdate', (e) => {
        this.compositor.renderFrame(e.detail.time);
        this.audio.syncAudio(e.detail.time, this.project.isPlaying);
      });
    }

    async play() {
      if (this.project.isPlaying) return;
      await this.audio.ensureContext();

      // Playback always shows the whole board so you never lose the frame context
      this.compositor.resetView();

      const loopEnd = this.project.loopOut !== null ? this.project.loopOut : this._contentEnd();
      const loopStart = this.project.loopIn !== null ? this.project.loopIn : 0;

      if (this.project.currentTime >= loopEnd - 0.05) {
        this.project.currentTime = loopStart;
      }

      this.project.isPlaying = true;
      this.lastTimestamp = performance.now();
      this.project.dispatchEvent(new CustomEvent('playbackchange', { detail: { isPlaying: true } }));
      this._tick(performance.now());
    }

    pause() {
      if (!this.project.isPlaying) return;
      this.project.isPlaying = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.audio.pauseAll();
      this.compositor.renderFrame(this.project.currentTime);
      this.project.dispatchEvent(new CustomEvent('playbackchange', { detail: { isPlaying: false } }));
    }

    togglePlay() {
      if (this.project.isPlaying) this.pause();
      else this.play();
    }

    seek(time) {
      const t = clamp(time, 0, this.project.duration);
      this.project.currentTime = t;
      this.compositor.renderFrame(t);
      this.audio.syncAudio(t, this.project.isPlaying);
      this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: t } }));
      // Video seeks are async: once the video element has decoded the frame at
      // `t`, re-render so the preview shows the real frame (and never leaves the
      // colored name placeholder visible after a scrub). Guarded so a later seek
      // doesn't get clobbered by this one's completion.
      this.compositor.awaitVideoReady(t).then(() => {
        if (this.project.currentTime === t) this.compositor.renderFrame(t);
      }).catch(() => {});
    }

    stepFrames(n = 1) {
      this.pause();
      this.seek(this.project.currentTime + n * (1 / this.project.fps));
    }

    stepSeconds(n = 1) {
      this.pause();
      this.seek(this.project.currentTime + n);
    }

    jumpTo(dest = 'start') {
      if (dest === 'start') {
        this.seek(this.project.loopIn !== null ? this.project.loopIn : 0);
      } else {
        this.seek(this.project.loopOut !== null ? this.project.loopOut : this.project.duration);
      }
    }

    toggleLoop() {
      this.isLooping = !this.isLooping;
      return this.isLooping;
    }

    // End of the actual timeline content — the latest point any clip ends.
    // Non-looping playback stops here instead of running out the project's
    // padded board length (which can be much longer than the content).
    _contentEnd() {
      let end = 0;
      for (const c of this.project.clips.values()) {
        const e = c.startTime + c.duration;
        if (e > end) end = e;
      }
      return end > 0 ? end : this.project.duration;
    }

    _tick(timestamp) {
      if (!this.project.isPlaying) return;

      const deltaMs = timestamp - (this.lastTimestamp || timestamp);
      this.lastTimestamp = timestamp;
      let nextTime = this.project.currentTime + (deltaMs / 1000);

      const hasMarks = this.project.loopIn !== null || this.project.loopOut !== null;
      const loopEnd = this.project.loopOut !== null
        ? this.project.loopOut
        : (this.isLooping || hasMarks ? this.project.duration : this._contentEnd());
      const loopStart = this.project.loopIn !== null ? this.project.loopIn : 0;

      if (nextTime >= loopEnd) {
        if (this.isLooping || hasMarks) {
          nextTime = loopStart;
        } else {
          nextTime = this._contentEnd();
          this.pause();
          this.seek(nextTime);
          return;
        }
      }

      this.project.currentTime = nextTime;
      this.compositor.renderFrame(nextTime);
      this.audio.syncAudio(nextTime, true);
      this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: nextTime } }));

      this.rafId = requestAnimationFrame((t) => this._tick(t));
    }
  }

  // ==========================================
  // 8. VIDEO EXPORTER
  // ==========================================

  class VideoExporter {
    constructor(projectState, compositor, audioEngine) {
      this.project = projectState;
      this.compositor = compositor;
      this.audio = audioEngine;
      this.isExporting = false;
      this.mediaRecorder = null;
      this.recordedChunks = [];
      this._cancelRequested = false;
      this._audioBufferCache = new Map();
    }

    getContentDuration() {
      let maxEnd = 0;
      for (const clip of this.project.clips.values()) {
        const end = clip.startTime + clip.duration;
        if (end > maxEnd) maxEnd = end;
      }
      return Math.max(1, maxEnd);
    }

    async exportVideo(options = {}, onProgress = () => {}) {
      if (this.isExporting) throw new Error('Export in progress');
      const format = options.format || 'webm';
      if (format !== 'mp4') {
        // WebM keeps the real-time MediaRecorder path (it has correct
        // duration metadata and this browser muxes WebM reliably).
        return this._exportRealtime({ ...options, format }, onProgress);
      }
      // MP4 renders OFFLINE with WebCodecs + a built-in ISO-BMFF muxer: fast,
      // deterministic frame-by-frame, correct duration metadata and a properly
      // mixed audio track (no real-time clock drift / choppy audio).
      try {
        return await this._exportOfflineMp4(options, onProgress);
      } catch (err) {
        if (String(err.message || err).indexOf('cancelled') !== -1) throw err;
        console.warn('Offline MP4 export failed — falling back to real-time capture:', err);
        return this._exportRealtime({ ...options, format }, onProgress);
      }
    }

    _sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

    async _probeVideoCodec(W, H, fps, bitrate) {
      const candidates = ['avc1.640028', 'avc1.4d0028', 'avc1.42E01E', 'avc1.42001f'];
      for (const codec of candidates) {
        try {
          const r = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: fps, avc: { format: 'avc' } });
          if (r && r.supported) return codec;
        } catch (_) { /* try next */ }
      }
      return null;
    }

    _buildESDS(sampleRate, channels, bitrate = 192000) {
      const table = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
      const sfi = table.indexOf(sampleRate);
      if (sfi < 0) sfi = 3;
      const asc = new Uint8Array(2);
      asc[0] = (2 << 3) | (sfi >> 1);
      asc[1] = ((sfi & 1) << 7) | ((channels || 2) << 3);
      const dsi = [0x05, 0x02, asc[0], asc[1]];
      const br = Math.max(0, Math.min(0xFFFFFFFF, bitrate | 0));
      const b = [(br >>> 24) & 255, (br >>> 16) & 255, (br >>> 8) & 255, br & 255];
      const decCfg = [0x04, 13 + dsi.length, 0x40, 0x15, 0, 0, 0].concat(b, b).concat(dsi);
      const slCfg = [0x06, 0x01, 0x02];
      const esdBody = [0, 0, 0].concat(decCfg).concat(slCfg);
      return new Uint8Array([0x03, esdBody.length].concat(esdBody));
    }

    async _getDecodedBuffer(clip, asset) {
      if (!asset) return null;
      const key = `${clip.assetId}|${clip.audioStreamIndex ?? 0}|${clip.audioUrl || ''}`;
      if (this._audioBufferCache.has(key)) return this._audioBufferCache.get(key);
      let url = null;
      if (clip.audioUrl) {
        url = clip.audioUrl;
      } else if (asset.audioUrl) {
        url = asset.audioUrl;
      } else if (asset.type === TRACK_TYPES.AUDIO && asset.url) {
        url = asset.url;
      } else {
        const streams = asset.audioStreams || [];
        const idx = clip.audioStreamIndex ?? 0;
        if (streams[idx] && streams[idx].url) url = streams[idx].url;
        else if (streams[0] && streams[0].url) url = streams[0].url;
        else if (asset.url) {
          // Decode the asset's own media URL directly (works for audio files
          // AND video files with a sound track — no blob/extraction needed).
          url = asset.url;
        } else if (asset.blob) {
          try {
            const ex = await extractPerStreamAudio(asset.blob);
            if (ex && ex.length) url = ex[0].url;
          } catch (_) { /* no extractable audio */ }
        }
      }
      if (!url) { this._audioBufferCache.set(key, null); return null; }
      try {
        const res = await fetch(url);
        const ab = await res.arrayBuffer();
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        const tmp = new AudioCtxClass();
        const buf = await tmp.decodeAudioData(ab);
        tmp.close().catch(() => {});
        this._audioBufferCache.set(key, buf);
        return buf;
      } catch (e) {
        console.warn('Audio decode failed for clip', clip.id, e);
        this._audioBufferCache.set(key, null);
        return null;
      }
    }

    _buildOfflineChain(ctx, clip, source) {
      const fx = clip.effects || {};
      let node = source;
      const eqOn = Math.abs(fx.eqLow || 0) > 0.05 || Math.abs(fx.eqMid || 0) > 0.05 || Math.abs(fx.eqHigh || 0) > 0.05;
      if (eqOn) {
        const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = clamp(fx.eqLow || 0, -18, 18);
        const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = 1; mid.gain.value = clamp(fx.eqMid || 0, -18, 18);
        const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 4200; high.gain.value = clamp(fx.eqHigh || 0, -18, 18);
        node.connect(low); low.connect(mid); mid.connect(high); node = high;
      }
      const echoMix = clamp(fx.echoMix || 0, 0, 1);
      if (echoMix > 0.02) {
        const dry = ctx.createGain(); dry.gain.value = 1 - echoMix;
        const wet = ctx.createGain(); wet.gain.value = echoMix;
        const inGain = ctx.createGain(); inGain.gain.value = 1;
        const delay = ctx.createDelay(1.5); delay.delayTime.value = clamp(fx.echoTime || 0.35, 0.01, 1.5);
        const fb = ctx.createGain(); fb.gain.value = clamp(fx.echoFeedback || 0.3, 0, 0.85);
        const wetOut = ctx.createGain(); wetOut.gain.value = 1;
        node.connect(dry); node.connect(inGain);
        inGain.connect(delay); delay.connect(fb); fb.connect(delay);
        delay.connect(wet); wet.connect(wetOut); dry.connect(wetOut);
        node = wetOut;
      }
      const revMix = clamp(fx.reverbMix || 0, 0, 1);
      if (revMix > 0.02) {
        const dry = ctx.createGain(); dry.gain.value = 1 - revMix;
        const wet = ctx.createGain(); wet.gain.value = revMix;
        const inGain = ctx.createGain(); inGain.gain.value = 1;
        const conv = ctx.createConvolver();
        const rate = ctx.sampleRate; const len = Math.floor(rate * 1.7);
        const ib = ctx.createBuffer(2, len, rate);
        for (let ch = 0; ch < 2; ch++) { const d = ib.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
        conv.buffer = ib;
        const wetOut = ctx.createGain(); wetOut.gain.value = 1;
        node.connect(dry); node.connect(inGain);
        inGain.connect(conv); conv.connect(wet); wet.connect(wetOut); dry.connect(wetOut);
        node = wetOut;
      }
      if (fx.compressor) {
        const comp = ctx.createDynamicsCompressor();
        node.connect(comp); node = comp;
      }
      return node;
    }

    async _renderOfflineAudio(totalDuration, sampleRate, totalSamples) {
      const AudioCtxClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!AudioCtxClass) return null;
      const ctx = new AudioCtxClass(2, totalSamples, sampleRate);
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.audio.masterVolume ?? 1;
      masterGain.connect(ctx.destination);
      const hasSolo = this.project.audioTracks.some((t) => t.solo);
      let count = 0;
      const decodeFailures = [];
      const renderClip = async (clip) => {
        const track = this.project.getTrack(clip.trackId);
        if (!track) return;
        const audible = hasSolo ? track.solo : !track.muted;
        if (!audible) return;
        const asset = this.project.getAsset(clip.assetId);
        if (!asset) return;
        const buffer = await this._getDecodedBuffer(clip, asset);
        if (!buffer) {
          if (asset.hasAudio) decodeFailures.push(clip.name);
          return;
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const node = this._buildOfflineChain(ctx, clip, src);
        const clipGain = ctx.createGain();
        const base = Math.max(0, Math.min(1, clip.volume ?? 1));
        const t0 = Math.max(0, clip.startTime);
        const tEnd = clip.startTime + clip.duration;
        const fIn = clip.transitionIn === 'fade' ? (clip.transitionInDuration || 0) : 0;
        const fOut = clip.transitionOut === 'fade' ? (clip.transitionOutDuration || 0) : 0;
        clipGain.gain.setValueAtTime(0, t0);
        if (fIn > 0) clipGain.gain.linearRampToValueAtTime(base, Math.min(tEnd, t0 + fIn));
        else clipGain.gain.setValueAtTime(base, Math.min(tEnd, t0 + 0.001));
        if (fOut > 0) clipGain.gain.setValueAtTime(base, Math.max(t0, tEnd - fOut));
        else clipGain.gain.setValueAtTime(base, Math.max(t0, tEnd - 0.001));
        clipGain.gain.linearRampToValueAtTime(0, tEnd);
        node.connect(clipGain);
        const trackGain = ctx.createGain(); trackGain.gain.value = clamp(track.volume ?? 1, 0, 2);
        const panner = ctx.createStereoPanner(); panner.pan.value = clamp(track.pan ?? 0, -1, 1);
        clipGain.connect(trackGain); trackGain.connect(panner); panner.connect(masterGain);
        const offset = Math.max(0, clip.trimStart || 0);
        src.start(t0, offset, Math.max(0.001, clip.duration));
        count++;
      };
      const handledAssetIds = new Set();
      for (const clip of this.project.clips.values()) {
        if (clip.type !== TRACK_TYPES.AUDIO) continue;
        handledAssetIds.add(clip.assetId);
        await renderClip(clip);
      }
      // A video clip whose audio asset has NO audio clip on the timeline (e.g.
      // the companion audio was deleted/unlinked) still renders its own sound,
      // so an MP4 export never silently loses audio that the timeline owns.
      for (const clip of this.project.clips.values()) {
        if (clip.type === TRACK_TYPES.AUDIO || handledAssetIds.has(clip.assetId)) continue;
        const asset = this.project.getAsset(clip.assetId);
        if (!asset || !asset.hasAudio) continue;
        await renderClip(clip);
      }
      this._offlineAudioFailures = decodeFailures;
      if (!count) return null;
      return ctx.startRendering();
    }

    async _exportOfflineMp4(options, onProgress) {
      this.isExporting = true;
      this._cancelRequested = false;
      const totalDuration = options.duration || this.getContentDuration();
      const fps = options.fps || this.project.fps || 30;
      const pw = this.project.width || 1920, ph = this.project.height || 1080;
      const W = Math.max(2, Math.round(options.width || pw));
      const H = Math.max(2, Math.round(options.height || ph));
      const qFactor = { low: 0.5, medium: 1, high: 1.6, ultra: 2.5 }[options.quality || 'medium'] || 1;
      const area = W * H;
      const baseBitrate = area >= 3840 * 2160 ? 22000000 : area >= 1920 * 1080 ? 8500000 : area >= 1280 * 720 ? 4500000 : area >= 640 * 360 ? 2600000 : 1600000;
      const videoBitrate = Math.round(baseBitrate * qFactor * (fps >= 50 ? 1.7 : fps >= 25 ? 1.25 : 1));
      const audioBitrate = [96000, 128000, 160000, 192000].includes(options.audioBitrate) ? options.audioBitrate : 192000;
      const sampleRate = 48000;
      const totalFrames = Math.max(1, Math.round(totalDuration * fps));
      const totalSamples = Math.ceil(totalDuration * sampleRate / 1024) * 1024;
      const audioFrames = totalSamples / 1024;

      const originalTime = this.project.currentTime;
      const wasPlaying = this.project.isPlaying;
      if (wasPlaying) {
        this.project.isPlaying = false;
        this.audio.pauseAll();
      }
      const savedView = { zoom: this.compositor.viewZoom, offX: this.compositor.viewOffsetX, offY: this.compositor.viewOffsetY, enabled: this.compositor.viewEnabled };
      const savedCanvas = { width: this.compositor.canvas.width, height: this.compositor.canvas.height };
      this.compositor.viewEnabled = false;
      this.compositor.isExportActive = true;
      this.compositor.viewZoom = 1;
      this.compositor.viewOffsetX = 0;
      this.compositor.viewOffsetY = 0;
      this.compositor.canvas.width = pw;
      this.compositor.canvas.height = ph;

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = W;
      exportCanvas.height = H;
      const ectx = exportCanvas.getContext('2d');
      let venc = null, aenc = null;

      try {
        // ---- VIDEO ----
        const videoCodec = await this._probeVideoCodec(W, H, fps, videoBitrate);
        if (!videoCodec) throw new Error('This browser has no supported H.264 encoder');
        let vDecCfg = null, vErr = null;
        const videoChunks = [];
        venc = new VideoEncoder({
          output: (chunk, meta) => {
            if (vErr) return;
            if (!vDecCfg && meta && meta.decoderConfig) vDecCfg = meta.decoderConfig;
            const a = new Uint8Array(chunk.byteLength);
            chunk.copyTo(a);
            videoChunks.push({ data: a, key: chunk.type === 'key', pts: chunk.timestamp || 0 });
          },
          error: (e) => { vErr = e; },
        });
        venc.configure({ codec: videoCodec, width: W, height: H, bitrate: videoBitrate, framerate: fps, avc: { format: 'avc' } });

        // Warm-up: encode frame 0 to obtain the encoder's AVCDecoderConfigurationRecord
        const keyInt = Math.max(1, Math.round(fps * 2));
        const renderFrame = async (i) => {
          const t = i / fps;
          // Videos decode asynchronously — wait until they've actually decoded
          // the frame at `t` so the export (and the on-screen preview) shows
          // real frames instead of the colored name placeholder.
          await this.compositor.awaitVideoReady(t);
          this.compositor.renderFrame(t, true);
          ectx.drawImage(this.compositor.canvas, 0, 0, W, H);
          const vf = new VideoFrame(exportCanvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps), alpha: 'discard' });
          venc.encode(vf, { keyFrame: i % keyInt === 0 });
          vf.close();
        };
        await renderFrame(0);
        await venc.flush();
        if (vErr) throw vErr;
        if (!vDecCfg || !vDecCfg.description) throw new Error('Encoder did not expose its H.264 configuration');

        for (let i = 1; i < totalFrames; i++) {
          if (this._cancelRequested) throw new Error('Export cancelled');
          await renderFrame(i);
          while (venc.encodeQueueSize > 6 && !this._cancelRequested) await this._sleep(10);
          if (i % 5 === 0 || i === totalFrames - 1) {
            onProgress({ progress: Math.min(1, i / totalFrames), currentTime: i / fps, totalDuration, percentage: Math.round((i / totalFrames) * 85), phase: 'video' });
          }
        }
        await venc.flush();
        if (vErr) throw vErr;
        if (this._cancelRequested) throw new Error('Export cancelled');

        // ---- AUDIO ----
        this._lastAudioInfo = { included: options.includeAudio !== false, mixed: false, failures: [] };
        const audioChunks = [];
        if (options.includeAudio !== false) {
          onProgress({ progress: 0.88, currentTime: 0, totalDuration, percentage: 88, phase: 'audio' });
          const rendered = await this._renderOfflineAudio(totalDuration, sampleRate, totalSamples);
          this._lastAudioInfo.failures = this._offlineAudioFailures || [];
          if (rendered) {
            this._lastAudioInfo.mixed = true;
            const inter = this._interleave(rendered, totalSamples);
            let aErr = null;
            aenc = new AudioEncoder({
              output: (chunk) => {
                const a = new Uint8Array(chunk.byteLength);
                chunk.copyTo(a);
                audioChunks.push({ data: a, pts: chunk.timestamp || 0 });
              },
              error: (e) => { aErr = e; },
            });
            aenc.configure({ codec: 'mp4a.40.2', sampleRate, numberOfChannels: 2, bitrate: audioBitrate });
            for (let f = 0; f < audioFrames; f++) {
              const chunkF = inter.slice(f * 2048, (f + 1) * 2048);
              const ad = new AudioData({ format: 'f32', sampleRate, numberOfFrames: 1024, numberOfChannels: 2, timestamp: Math.round(f * 1024 * 1e6 / sampleRate), data: chunkF });
              aenc.encode(ad);
              ad.close();
              if (f % 40 === 0 || f === audioFrames - 1) {
                onProgress({ progress: Math.min(1, 0.88 + 0.12 * ((f + 1) / audioFrames)), currentTime: 0, totalDuration, percentage: Math.min(100, Math.round(88 + 12 * ((f + 1) / audioFrames))), phase: 'audio' });
              }
            }
            await aenc.flush();
            if (aErr) throw aErr;
          }
        }

        if (this._cancelRequested) throw new Error('Export cancelled');
        const bytes = this._muxMp4({
          videoChunks, vDecCfg, audioChunks,
          width: W, height: H, fps, sampleRate, audioBitrate, totalSamples,
        });
        if (!bytes || !bytes.length) throw new Error('Muxer produced no output');
        return new Blob([bytes], { type: 'video/mp4' });
      } finally {
        this.isExporting = false;
        this._audioBufferCache.clear();
        if (venc && venc.state !== 'closed') { try { venc.close(); } catch (_) {} }
        if (aenc && aenc.state !== 'closed') { try { aenc.close(); } catch (_) {} }
        this.compositor.canvas.width = savedCanvas.width;
        this.compositor.canvas.height = savedCanvas.height;
        this.compositor.isExportActive = false;
        this.compositor.viewEnabled = savedView.enabled;
        this.compositor.viewZoom = savedView.zoom;
        this.compositor.viewOffsetX = savedView.offX;
        this.compositor.viewOffsetY = savedView.offY;
        this.project.isPlaying = wasPlaying;
        this.project.seek(originalTime);
      }
    }

    _interleave(buffer, totalSamples) {
      const L = buffer.getChannelData(0);
      const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
      const out = new Float32Array(totalSamples * 2);
      for (let i = 0; i < totalSamples; i++) {
        out[i * 2] = L[i];
        out[i * 2 + 1] = R[i];
      }
      return out;
    }

    // Writes a classic (non-fragmented) ISO-BMFF MP4 by hand: ftyp + moov + mdat,
    // with complete sample tables (stts/stss/stsc/stsz/stco) for both tracks, so
    // the file is playable by strict demuxers (VLC, Windows Media Player, browsers).
    _muxMp4({ videoChunks, vDecCfg, audioChunks, width, height, fps, sampleRate, audioBitrate, totalSamples }) {
      const u16 = (v) => [(v >>> 8) & 255, v & 255];
      const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
      const str4 = (s) => [s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)];
      const join = (arrs) => {
        let n = 0;
        for (const a of arrs) n += typeof a === 'number' ? 1 : a.length;
        const out = new Uint8Array(n);
        let o = 0;
        for (const a of arrs) {
          if (typeof a === 'number') { out[o++] = a; continue; }
          out.set(a, o); o += a.length;
        }
        return out;
      };
      const box = (type, ...bodies) => {
        const body = join(bodies);
        return join([u32(8 + body.length), str4(type), body]);
      };
      const fullbox = (type, flags, ...bodies) => box(type, u32(flags), ...bodies);
      const asU8 = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

      const video = [...videoChunks].sort((a, b) => (a.pts || 0) - (b.pts || 0));
      const audio = [...audioChunks].sort((a, b) => (a.pts || 0) - (b.pts || 0));
      const nV = video.length, nA = audio.length;
      if (!nV) throw new Error('No video frames were encoded');

      const seconds = nV / fps;
      const movieDur = Math.max(1, Math.round(seconds * 1000));
      const identity = join([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);
      const hdlrNames = { vide: 'VideoHandler', soun: 'SoundHandler' };

      const buildStbl = (stsdEntry, count, delta, sizes, offsets, keyNums) => {
        const stsd = fullbox('stsd', 0, u32(1), stsdEntry);
        const stts = fullbox('stts', 0, u32(1), u32(count), u32(delta));
        const stsc = fullbox('stsc', 0, u32(1), u32(1), u32(1), u32(1));
        const stsz = fullbox('stsz', 0, u32(0), u32(count), ...sizes.flatMap(u32));
        const stco = fullbox('stco', 0, u32(count), ...offsets.flatMap(u32));
        const boxes = [stsd, stts, stsc, stsz, stco];
        if (keyNums && keyNums.length) boxes.push(fullbox('stss', 0, u32(keyNums.length), ...keyNums.flatMap(u32)));
        return box('stbl', ...boxes);
      };

      const buildTrak = (o) => {
        const tkhd = fullbox('tkhd', 7,
          u32(0), u32(0), u32(o.trackId), u32(0), u32(movieDur),
          u32(0), u32(0),
          u16(o.layer || 0), u16(0), u16(o.volume), u16(0),
          identity,
          u32((o.width16 || 0) >>> 0), u32((o.height16 || 0) >>> 0));
        const mdhd = fullbox('mdhd', 0, u32(0), u32(0), u32(o.timescale), u32(o.duration), u16(0x55C4), u16(0));
        const hdlr = fullbox('hdlr', 0, u32(0), str4(o.handler), u32(0), u32(0), u32(0), [...(hdlrNames[o.handler] || 'Handler')].map((c) => c.charCodeAt(0)), [0]);
        const minf = box('minf', o.mediaHeader, box('dinf', fullbox('dref', 0, u32(1), fullbox('url ', 1))), o.stbl);
        return box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
      };

      const desc = asU8(vDecCfg.description);
      const avcC = box('avcC', desc);
      const avc1 = box('avc1',
        [0, 0, 0, 0, 0, 0], u16(1),
        u16(0), u16(0), u32(0), u32(0), u32(0),
        u16(width), u16(height),
        u32(0x00480000), u32(0x00480000),
        u32(0), u16(1),
        (() => { const c = new Uint8Array(32); for (let i = 0; i < 9; i++) c[i] = 'EditOnGo'.charCodeAt(i); return c; })(),
        u16(24), u16(0xFFFF),
        avcC);
      const esds = fullbox('esds', 0, asU8(this._buildESDS(sampleRate, 2, audioBitrate)));
      const mp4a = box('mp4a',
        [0, 0, 0, 0, 0, 0], u16(1),
        u16(0), u16(0), u32(0),
        u16(2), u16(16),
        u16(0), u16(0),
        u32((sampleRate << 16) >>> 0),
        esds);

      const buildMoov = (vOffs, aOffs) => {
        const keyNums = video.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
        const vStbl = buildStbl(avc1, nV, 1, video.map((s) => s.data.length), vOffs, keyNums);
        const vTrak = buildTrak({
          trackId: 1, handler: 'vide', timescale: fps, duration: nV,
          volume: 0, width16: width << 16, height16: height << 16,
          mediaHeader: fullbox('vmhd', 1, u16(0), [0, 0, 0, 0, 0, 0]),
          stbl: vStbl,
        });
        const parts = [mvhd, vTrak];
        if (nA) {
          const aStbl = buildStbl(mp4a, nA, 1024, audio.map((s) => s.data.length), aOffs, null);
          parts.push(buildTrak({
            trackId: 2, handler: 'soun', timescale: sampleRate, duration: totalSamples || nA * 1024,
            volume: 0x0100,
            mediaHeader: fullbox('smhd', 0, u16(0), u16(0)),
            stbl: aStbl,
          }));
        }
        return box('moov', ...parts);
      };

      const mvhd = fullbox('mvhd', 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), identity, u32(0), u32(0), u32(0), u32(0), u32(0), u32(0), u32(nA ? 3 : 2));

      // Pass 1: learn the moov size with placeholder offsets
      const moovSize = buildMoov(new Array(nV).fill(0), nA ? new Array(nA).fill(0) : []).length;

      // Interleave samples by track time and record real chunk offsets.
      // mdat holds RAW sample data (no length prefixes) and stco points
      // directly at each sample's first byte, as ISO-BMFF requires —
      // a length prefix here corrupts every sample for standard demuxers.
      const mdatStart = 32 + moovSize;
      let pos = mdatStart + 8;
      const vOff = [], aOff = [];
      const mdatParts = [];
      let vi = 0, ai = 0;
      while (vi < nV || ai < nA) {
        const takeV = ai >= nA || (vi < nV && (nA === 0 || ai >= nA || (vi / fps) <= (ai * 1024 / sampleRate)));
        if (takeV) {
          const s = video[vi++];
          vOff.push(pos);
          mdatParts.push(s.data);
          pos += s.data.length;
        } else {
          const s = audio[ai++];
          aOff.push(pos);
          mdatParts.push(s.data);
          pos += s.data.length;
        }
      }
      const mdatLen = pos - mdatStart - 8;

      // Pass 2: rebuild with real offsets (entry counts unchanged -> same size)
      const moov = buildMoov(vOff, aOff);
      if (moov.length !== moovSize) throw new Error('moov size instability during muxing');
      const ftyp = box('ftyp', str4('isom'), u32(0x200), str4('isom'), str4('iso2'), str4('avc1'), str4('mp41'));
      return join([ftyp, moov, join([u32(8 + mdatLen), str4('mdat'), ...mdatParts])]);
    }

    _exportRealtime(options = {}, onProgress = () => {}) {
      this.isExporting = true;
      this._cancelRequested = false;
      const totalDuration = options.duration || this.getContentDuration();
      const fps = options.fps || this.project.fps || 30;
      const originalTime = this.project.currentTime;

      if (this.project.isPlaying) {
        this.project.isPlaying = false;
        this.audio.pauseAll();
      }

      // Export must capture the composition at identity view (no editing pan/zoom)
      const savedView = { zoom: this.compositor.viewZoom, offX: this.compositor.viewOffsetX, offY: this.compositor.viewOffsetY, enabled: this.compositor.viewEnabled };
      this.compositor.viewEnabled = false;
      this.compositor.isExportActive = true;
      this.compositor.viewZoom = 1;
      this.compositor.viewOffsetX = 0;
      this.compositor.viewOffsetY = 0;
      this.compositor.renderFrame(this.project.currentTime, true);

      return (async () => {
        await this.audio.ensureContext();
        const canvas = this.compositor.canvas;
        const stream = canvas.captureStream(fps);

        let combinedStream = stream;
        let audioDest = null;
        this._lastAudioInfo = { included: options.includeAudio !== false, mixed: false, failures: [] };
        if (options.includeAudio !== false && this.audio.audioCtx && this.audio.masterGain) {
          try {
            audioDest = this.audio.audioCtx.createMediaStreamDestination();
            this.audio.masterGain.connect(audioDest);
            const audioTracks = audioDest.stream.getAudioTracks();
            if (audioTracks.length > 0) {
              combinedStream = new MediaStream([...stream.getVideoTracks(), audioTracks[0]]);
              this._lastAudioInfo.mixed = true;
            }
          } catch (e) {
            console.warn('Audio stream merge fallback:', e);
          }
        }

        // Format choice: 'webm' (VP9/VP8, most compatible) or 'mp4' (H.264,
        // universal playback). The container/codec is
        // picked by probing what this browser's MediaRecorder actually supports.
        const format = options.format || 'webm';
        let mimeTypes;
        if (format === 'mp4') {
          mimeTypes = [
            'video/mp4;codecs=avc1.42E01E,opus',
            'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
            'video/mp4;codecs=avc1',
            'video/mp4',
          ];
        } else {
          mimeTypes = [
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm',
          ];
        }
        let selectedMime = '';
        for (const mime of mimeTypes) {
          if (MediaRecorder.isTypeSupported(mime)) {
            selectedMime = mime;
            break;
          }
        }
        if (!selectedMime) {
          for (const mime of ['video/webm', 'video/mp4']) {
            if (MediaRecorder.isTypeSupported(mime)) { selectedMime = mime; break; }
          }
        }

        this.recordedChunks = [];
        const bitrate = options.videoBitrate || 6000000;
        const recOptions = selectedMime ? { mimeType: selectedMime, videoBitsPerSecond: bitrate } : {};
        this.mediaRecorder = new MediaRecorder(combinedStream, recOptions);

        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
        };

        await new Promise((resolve, reject) => {
          this.mediaRecorder.onstop = () => {
            const blob = new Blob(this.recordedChunks, { type: selectedMime || 'video/webm' });
            this.isExporting = false;
            if (audioDest && this.audio.masterGain) {
              try { this.audio.masterGain.disconnect(audioDest); } catch (_) {}
            }
            this.compositor.isExportActive = false;
            this.compositor.viewEnabled = savedView.enabled;
            this.compositor.viewZoom = savedView.zoom;
            this.compositor.viewOffsetX = savedView.offX;
            this.compositor.viewOffsetY = savedView.offY;
            this.project.seek(originalTime);
            resolve(blob);
          };

          this.mediaRecorder.onerror = (e) => {
            this.isExporting = false;
            this.compositor.isExportActive = false;
            this.compositor.viewEnabled = savedView.enabled;
            reject(e);
          };

          this.mediaRecorder.start(100);
          let curTime = 0;
          const stepTime = 1 / fps;

          const renderStep = async () => {
            if (!this.isExporting) return;
            if (curTime > totalDuration) {
              setTimeout(() => {
                if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') this.mediaRecorder.stop();
              }, 300);
              return;
            }

            // Await video frame decoding so the recorded (and previewed) frames
            // show the real video rather than the colored name placeholder.
            await this.compositor.awaitVideoReady(curTime);
            this.compositor.renderFrame(curTime, true);
            this.audio.syncAudio(curTime, true);

            const progress = Math.min(1.0, curTime / totalDuration);
            onProgress({ progress, currentTime: curTime, totalDuration, percentage: Math.round(progress * 100) });

            curTime += stepTime;
            setTimeout(renderStep, 1000 / fps);
          };

          renderStep();
        });
        return new Blob(this.recordedChunks, { type: selectedMime || 'video/webm' });
      })();
    }

    downloadBlob(blob, name = 'EditOnGo_Video_Export') {
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const filename = `${name}.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    cancelExport() {
      this._cancelRequested = true;
      if (this.mediaRecorder) {
        this.isExporting = false;
        this.compositor.isExportActive = false;
        if (this.mediaRecorder.state !== 'inactive') this.mediaRecorder.stop();
      }
    }
  }

  // ==========================================
  // 9. TIMELINE COMPONENTS (PLAYHEAD-ANCHORED ZOOM & LOOP REGIONS)
  // ==========================================

  class TimelineRuler {
    constructor(canvas, projectState, onSeek) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.project = projectState;
      this.onSeek = onSeek;
      this.isScrubbing = false;

      this.canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        this.isScrubbing = true;
        this._seek(e);
        const onMove = (ev) => { if (this.isScrubbing) this._seek(ev); };
        const onUp = () => {
          this.isScrubbing = false;
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    }

    _seek(e) {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const time = clamp(x / this.project.zoom, 0, this.project.duration);
      if (this.onSeek) this.onSeek(time);
    }

    render(width) {
      const dpr = window.devicePixelRatio || 1;
      const height = 30;
      const w = Math.max(width, 1200);

      this.canvas.width = w * dpr;
      this.canvas.height = height * dpr;
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${height}px`;

      const ctx = this.ctx;
      ctx.scale(dpr, dpr);

      const cssVars = getComputedStyle(document.documentElement);
      const v = (n, fb) => (cssVars.getPropertyValue(n).trim() || fb);

      ctx.fillStyle = v('--bg-timeline-ruler', '#161b26');
      ctx.fillRect(0, 0, w, height);

      const zoom = this.project.zoom;

      // Draw Loop Range Overlay if In or Out mark is set
      if (this.project.loopIn !== null || this.project.loopOut !== null) {
        const inX = (this.project.loopIn !== null ? this.project.loopIn : 0) * zoom;
        const outX = (this.project.loopOut !== null ? this.project.loopOut : this.project.duration) * zoom;
        ctx.fillStyle = v('--accent-glow', 'rgba(59, 130, 246, 0.18)');
        ctx.fillRect(inX, 0, Math.max(2, outX - inX), height);

        // Draw In bracket [
        if (this.project.loopIn !== null) {
          ctx.strokeStyle = v('--accent-primary', '#3b82f6');
          ctx.fillStyle = v('--accent-primary', '#3b82f6');
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(inX + 6, 4); ctx.lineTo(inX + 1, 4); ctx.lineTo(inX + 1, height - 4); ctx.lineTo(inX + 6, height - 4);
          ctx.stroke();
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillText('IN', inX + 4, 13);
        }

        // Draw Out bracket ]
        if (this.project.loopOut !== null) {
          ctx.strokeStyle = v('--accent-primary', '#3b82f6');
          ctx.fillStyle = v('--accent-primary', '#3b82f6');
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(outX - 6, 4); ctx.lineTo(outX - 1, 4); ctx.lineTo(outX - 1, height - 4); ctx.lineTo(outX - 6, height - 4);
          ctx.stroke();
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillText('OUT', outX - 22, 13);
        }
      }

      ctx.strokeStyle = v('--border-color', 'rgba(255, 255, 255, 0.1)');
      ctx.beginPath();
      ctx.moveTo(0, height - 0.5);
      ctx.lineTo(w, height - 0.5);
      ctx.stroke();

      let stepSec = 1;
      if (zoom < 20) stepSec = 10;
      else if (zoom < 40) stepSec = 5;
      else if (zoom < 80) stepSec = 2;
      else if (zoom < 160) stepSec = 1;
      else if (zoom < 300) stepSec = 0.5;
      else stepSec = 0.2;

      ctx.fillStyle = v('--ruler-tick-text', 'rgba(255, 255, 255, 0.5)');
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'left';

      for (let t = 0; t <= this.project.duration; t += stepSec) {
        const x = t * zoom;
        const isMajor = Math.floor(t) === t && (t % (stepSec >= 5 ? stepSec : 1) === 0);
        ctx.beginPath();
        if (isMajor) {
          ctx.strokeStyle = v('--ruler-tick-major', 'rgba(255, 255, 255, 0.4)');
          ctx.moveTo(x + 0.5, height - 12);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
          ctx.fillText(formatTimecode(t, this.project.fps, false), x + 4, 10);
        } else {
          ctx.strokeStyle = v('--ruler-tick-minor', 'rgba(255, 255, 255, 0.15)');
          ctx.moveTo(x + 0.5, height - 6);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
        }
      }
    }
  }

  class TimelinePlayhead {
    constructor(container, projectState, onSeek) {
      this.container = container;
      this.project = projectState;
      this.onSeek = onSeek;
      this.isDragging = false;

      this.playheadEl = document.createElement('div');
      this.playheadEl.className = 'timeline-playhead';
      this.playheadEl.innerHTML = `
        <div class="playhead-handle" title="Drag playhead">
          <svg viewBox="0 0 12 14" width="12" height="14">
            <path d="M0 0 H12 V8 L6 14 L0 8 Z" fill="#ef4444" />
          </svg>
        </div>
        <div class="playhead-line"></div>
      `;
      this.container.appendChild(this.playheadEl);

      const handle = this.playheadEl.querySelector('.playhead-handle');
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        this.isDragging = true;
        this._seekFromClientX(e.clientX);
        const onMove = (ev) => {
          if (!this.isDragging) return;
          this._seekFromClientX(ev.clientX);
          this.autoScrollDuringDrag();
        };
        const onUp = () => {
          this.isDragging = false;
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    }

    _seekFromClientX(clientX) {
      const tracksArea = document.querySelector('.timeline-tracks-area');
      if (!tracksArea) return;
      const rect = tracksArea.getBoundingClientRect();
      const x = clientX - rect.left;
      const t = clamp(x / this.project.zoom, 0, this.project.duration);
      if (this.onSeek) this.onSeek(t);
    }

    update(time = this.project.currentTime, autoScroll = false) {
      const x = time * this.project.zoom;
      this.playheadEl.style.transform = `translateX(${x}px)`;

      if (autoScroll && this.project.isPlaying) {
        const scrollParent = document.querySelector('.timeline-scroll-container');
        if (scrollParent) {
          const clientW = scrollParent.clientWidth;
          const scrollL = scrollParent.scrollLeft;
          if (x > scrollL + clientW - 80) scrollParent.scrollLeft = x - 100;
          else if (x < scrollL) scrollParent.scrollLeft = Math.max(0, x - 50);
        }
      }
    }

    autoScrollDuringDrag() {
      const scrollCtn = document.querySelector('.timeline-scroll-container');
      if (!scrollCtn) return;
      const x = this.project.currentTime * this.project.zoom;
      const clientW = scrollCtn.clientWidth;
      const scrollL = scrollCtn.scrollLeft;
      const margin = 80;
      if (x > scrollL + clientW - margin) {
        scrollCtn.scrollLeft = Math.min(scrollCtn.scrollWidth - clientW, x - (clientW - margin));
      } else if (x < scrollL + margin) {
        scrollCtn.scrollLeft = Math.max(0, x - margin);
      }
    }
  }

  class TrackRenderer {
    constructor(headersContainer, lanesContainer, projectState) {
      this.headersContainer = headersContainer;
      this.lanesContainer = lanesContainer;
      this.project = projectState;
      this.render();
    }

    render() {
      this.renderHeaders();
      this.renderLanes();
    }

    renderHeaders() {
      this.headersContainer.innerHTML = '';

      // --- VIDEO SECTION HEADER ---
      const vSection = document.createElement('div');
      vSection.className = 'track-section-divider video-section';
      vSection.innerHTML = `
        <div class="section-title">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
            <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>
          </svg>
          <span>VIDEO TRACKS</span>
        </div>
        <button class="btn-add-track" id="btn-add-vtrack">+ Track</button>
      `;
      this.headersContainer.appendChild(vSection);
      vSection.querySelector('#btn-add-vtrack').addEventListener('click', () => this.project.addVideoTrack());

      this.project.videoTracks.forEach((track, index) => {
        const header = document.createElement('div');
        header.className = `track-header video-track-header ${track.locked ? 'locked' : ''}`;
        header.dataset.trackId = track.id;
        const color = getTrackColor(track);
        header.style.setProperty('--track-color', color);
        header.style.setProperty('--track-height', `${trackRowHeight(track)}px`);
        header.innerHTML = `
          <div class="track-info">
            <span class="track-badge video-badge" style="background:${color}">V${this.project.videoTracks.length - index}</span>
            <span class="track-name" title="${track.name}">${track.name}</span>
          </div>
          <div class="track-controls">
            <button class="track-color-btn" style="background:${color}" title="Track color"></button>
            <button class="track-btn btn-lock ${track.locked ? 'active' : ''}" title="Lock track">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </button>
            ${this.project.videoTracks.length > 1 ? `
              <button class="track-btn btn-delete-track" title="Delete Track">✕</button>
            ` : ''}
          </div>
        `;

        header.querySelector('.track-color-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          showTrackColorPicker(e.currentTarget, track, (c) => {
            this.project.saveHistoryState('Track Color');
            track.color = c;
            this.render();
            this.project.dispatchEvent(new CustomEvent('trackschange'));
          });
        });

        const btnLock = header.querySelector('.btn-lock');
        btnLock.addEventListener('click', () => {
          track.locked = !track.locked;
          btnLock.classList.toggle('active', track.locked);
          const lane = this.lanesContainer.querySelector(`.track-lane[data-track-id="${track.id}"]`);
          if (lane) lane.classList.toggle('lane-locked', track.locked);
        });

        header.querySelector('.btn-delete-track')?.addEventListener('click', () => this.project.removeTrack(track.id));
        this._bindResizeHandle(header, track);
        this.headersContainer.appendChild(header);
      });

      // --- AUDIO SECTION HEADER ---
      const aSection = document.createElement('div');
      aSection.className = 'track-section-divider audio-section';
      aSection.innerHTML = `
        <div class="section-title">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
            <path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/>
          </svg>
          <span>AUDIO TRACKS</span>
        </div>
        <button class="btn-add-track" id="btn-add-atrack">+ Track</button>
      `;
      this.headersContainer.appendChild(aSection);
      aSection.querySelector('#btn-add-atrack').addEventListener('click', () => this.project.addAudioTrack());

      this.project.audioTracks.forEach((track, index) => {
        const header = document.createElement('div');
        header.className = `track-header audio-track-header ${track.locked ? 'locked' : ''}`;
        header.dataset.trackId = track.id;
        const color = getTrackColor(track);
        header.style.setProperty('--track-color', color);
        header.style.setProperty('--track-height', `${trackRowHeight(track)}px`);
        header.innerHTML = `
          <div class="track-info">
            <span class="track-badge audio-badge" style="background:${color}">A${index + 1}</span>
            <span class="track-name" title="${track.name}">${track.name}</span>
          </div>
          <div class="track-controls">
            <button class="track-color-btn" style="background:${color}" title="Track color"></button>
            <button class="track-btn btn-mute ${track.muted ? 'active-mute' : ''}" title="Mute">M</button>
            <button class="track-btn btn-solo ${track.solo ? 'active-solo' : ''}" title="Solo">S</button>
            <button class="track-btn btn-lock ${track.locked ? 'active' : ''}" title="Lock">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </button>
            ${this.project.audioTracks.length > 1 ? `
              <button class="track-btn btn-delete-track" title="Delete Track">✕</button>
            ` : ''}
          </div>
        `;

        const btnMute = header.querySelector('.btn-mute');
        btnMute.addEventListener('click', () => {
          track.muted = !track.muted;
          btnMute.classList.toggle('active-mute', track.muted);
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        });

        header.querySelector('.track-color-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          showTrackColorPicker(e.currentTarget, track, (c) => {
            this.project.saveHistoryState('Track Color');
            track.color = c;
            this.render();
            this.project.dispatchEvent(new CustomEvent('trackschange'));
          });
        });

        const btnSolo = header.querySelector('.btn-solo');
        btnSolo.addEventListener('click', () => {
          track.solo = !track.solo;
          btnSolo.classList.toggle('active-solo', track.solo);
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        });

        const btnLock = header.querySelector('.btn-lock');
        btnLock.addEventListener('click', () => {
          track.locked = !track.locked;
          btnLock.classList.toggle('active', track.locked);
          const lane = this.lanesContainer.querySelector(`.track-lane[data-track-id="${track.id}"]`);
          if (lane) lane.classList.toggle('lane-locked', track.locked);
        });

        header.querySelector('.btn-delete-track')?.addEventListener('click', () => this.project.removeTrack(track.id));
        this._bindResizeHandle(header, track);
        this.headersContainer.appendChild(header);
      });
    }

    // Bottom-edge drag handle that resizes ONE track (header + its lane),
    // independent of all other tracks. Kept in-sync live via inline
    // --track-height on both elements; clips inside the lane auto-scale via CSS.
    _bindResizeHandle(header, track) {
      const handle = document.createElement('div');
      handle.className = 'track-resize-handle';
      handle.title = 'Drag to resize this track';
      header.appendChild(handle);

      handle.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startY = e.clientY;
        const startH = trackRowHeight(track);
        handle.classList.add('active');
        document.body.classList.add('track-resizing');
        this.project.dispatchEvent(new CustomEvent('trackresizestart'));

        const onMove = (ev) => {
          const h = clamp(Math.round(startH + (ev.clientY - startY)), TIMELINE_CONFIG.MIN_ROW_HEIGHT, TIMELINE_CONFIG.MAX_ROW_HEIGHT);
          if (h === trackRowHeight(track)) return;
          track.height = h;
          header.style.setProperty('--track-height', `${h}px`);
          const lane = this.lanesContainer.querySelector(`.track-lane[data-track-id="${track.id}"]`);
          if (lane) lane.style.setProperty('--track-height', `${h}px`);
          this.project.dispatchEvent(new CustomEvent('tracksizechange', { detail: { dragging: true } }));
        };

        const onUp = () => {
          handle.classList.remove('active');
          document.body.classList.remove('track-resizing');
          this.project.dispatchEvent(new CustomEvent('tracksizechange', { detail: { dragging: false } }));
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    }

    renderLanes() {
      this.lanesContainer.innerHTML = '';
      const vDiv = document.createElement('div');
      vDiv.className = 'lane-section-divider video-lane-divider';
      this.lanesContainer.appendChild(vDiv);

      this.project.videoTracks.forEach(t => {
        const lane = document.createElement('div');
        lane.className = `track-lane video-lane ${t.locked ? 'lane-locked' : ''}`;
        lane.dataset.trackId = t.id;
        lane.dataset.trackType = TRACK_TYPES.VIDEO;
        lane.style.setProperty('--track-color', getTrackColor(t));
        lane.style.setProperty('--track-height', `${trackRowHeight(t)}px`);
        this.lanesContainer.appendChild(lane);
      });

      const aDiv = document.createElement('div');
      aDiv.className = 'lane-section-divider audio-lane-divider';
      this.lanesContainer.appendChild(aDiv);

      this.project.audioTracks.forEach(t => {
        const lane = document.createElement('div');
        lane.className = `track-lane audio-lane ${t.locked ? 'lane-locked' : ''}`;
        lane.dataset.trackId = t.id;
        lane.dataset.trackType = TRACK_TYPES.AUDIO;
        lane.style.setProperty('--track-color', getTrackColor(t));
        lane.style.setProperty('--track-height', `${trackRowHeight(t)}px`);
        this.lanesContainer.appendChild(lane);
      });
    }
  }

  class ClipRenderer {
    constructor(lanesContainer, projectState) {
      this.lanesContainer = lanesContainer;
      this.project = projectState;
      this.dragState = null;
      this.rubberBand = null;
      this.rubberBandEl = null;

      window.addEventListener('mousemove', (e) => this._onMouseMove(e));
      window.addEventListener('mouseup', (e) => this._onMouseUp(e));

      // Rubber-band selection starts on empty lane area mousedown
      this.lanesContainer.addEventListener('mousedown', (e) => this._onLaneMouseDown(e));
      // Right-click on empty timeline space → context menu (Group Selected etc.)
      this.lanesContainer.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.timeline-clip')) return;
        e.preventDefault();
        showTimelineContextMenu(e.clientX, e.clientY, this.project);
      });
    }

    render() {
      closeClipContextMenu();
      this.lanesContainer.querySelectorAll('.timeline-clip').forEach(el => el.remove());
      this.lanesContainer.querySelectorAll('.cross-trans-band, .cross-trans-badge').forEach(el => el.remove());
      const zoom = this.project.zoom;

      for (const clip of this.project.clips.values()) {
        const lane = this.lanesContainer.querySelector(`.track-lane[data-track-id="${clip.trackId}"]`);
        if (!lane) continue;
        // Visual children of a group are hidden (they render via the group);
        // grouped AUDIO stays visible on its track so it can't be lost.
        if (clip.groupParentId && clip.type !== TRACK_TYPES.AUDIO) continue;

        const el = document.createElement('div');
        const isSelected = this.project.selectedClipId === clip.id;
        const isMultiSelected = this.project.selectedClipIds.has(clip.id);
        el.className = `timeline-clip ${clip.type}-clip ${isSelected ? 'selected' : ''} ${isMultiSelected && !isSelected ? 'multi-selected' : ''} ${clip.groupParentId ? 'grouped-child' : ''}`;
        el.id = `clip-${clip.id}`;
        el.dataset.clipId = clip.id;

        const left = clip.startTime * zoom;
        const width = Math.max(8, clip.duration * zoom);
        el.style.left = `${left}px`;
        el.style.width = `${width}px`;
        if (clip.color) el.style.backgroundColor = clip.color;

        const isAudio = clip.type === TRACK_TYPES.AUDIO;
        const isText = clip.type === TRACK_TYPES.TEXT;
        const isGroup = clip.type === TRACK_TYPES.GROUP;
        const isGroupedChild = !!clip.groupParentId;

        const fadeInDur = clip.transitionIn === 'fade' ? (clip.transitionInDuration || 0) : 0;
        const fadeOutDur = clip.transitionOut === 'fade' ? (clip.transitionOutDuration || 0) : 0;
        const fadeInPx = Math.min(fadeInDur * zoom, width);
        const fadeOutPx = Math.min(fadeOutDur * zoom, width);

        let waveformHtml = '';
        let filmstripHtml = '';
        if (isAudio) {
          const rowH = trackRowHeight(this.project.getTrack(clip.trackId));
          const peaks = clip.audioPeaks || generateSyntheticPeaks(120);
          waveformHtml = createWaveformSVG(peaks, Math.max(160, Math.floor(width)), Math.max(10, Math.min(34, rowH - 22)), 'rgba(255, 255, 255, 0.5)');
        } else if (isGroup && (clip.childIds || []).some(id => this.project.clips.get(id)?.type === TRACK_TYPES.AUDIO)) {
          const childAudio = (clip.childIds || []).map(id => this.project.clips.get(id)).find(c => c && c.type === TRACK_TYPES.AUDIO && c.audioPeaks);
          const peaks = childAudio ? childAudio.audioPeaks : generateSyntheticPeaks(120);
          waveformHtml = createWaveformSVG(peaks, Math.max(160, Math.floor(width)), 11, 'rgba(255, 255, 255, 0.35)');
        } else if (clip.type === TRACK_TYPES.VIDEO) {
          // Video clips show a filmstrip of their actual frames (never audio
          // waves — those live on the separate audio clips only).
          filmstripHtml = this._filmstripHtml(clip, this.project.getAsset(clip.assetId), width);
        }

        const iconSvg = isText
          ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M5 4v3h5.5v12h3V7H19V4z"/></svg>'
          : (isAudio
              ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/></svg>'
              : (isGroup
                  ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M12 3 2 8l10 5 10-5-10-5zm0 11.5L3.5 10 2 10.8 12 16l10-5.2L20.5 10 12 14.5z"/></svg>'
                  : '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>'));

        el.innerHTML = `
          ${isGroup || isGroupedChild ? '' : '<div class="trim-handle trim-handle-start" title="Trim start"></div>'}
          <div class="clip-content">
            <div class="clip-header">
              <span class="clip-type-icon">${iconSvg}</span>
              <span class="clip-title">${clip.name}</span>
              <span class="clip-dur-badge">${formatDuration(clip.duration)}</span>
              ${isGroup ? `<span class="group-count" title="Clips inside this group">${clip.childIds ? clip.childIds.length : 0}</span>` : ''}
              ${isGroupedChild ? `<span class="group-linked-badge" title="Part of a clip group — click to select the group">linked</span>` : ''}
              ${!isGroupedChild && (clip.linkedClipId || (clip.linkedClipIds && clip.linkedClipIds.length)) ? `<span class="clip-link-badge" title="Linked — moves, trims, splits and deletes with its linked clips">link</span>` : ''}
            </div>
            ${waveformHtml}
            ${filmstripHtml}
          </div>
          ${this._transChips(clip)}
          ${isGroupedChild ? '' : (fadeInDur > 0 ? `<div class="clip-fade-overlay clip-fade-overlay-in" style="width:${Math.max(4, fadeInPx)}px"><span class="clip-fade-label">${fadeInDur.toFixed(1)}s</span></div>` : '')}
          ${isGroupedChild ? '' : (fadeOutDur > 0 ? `<div class="clip-fade-overlay clip-fade-overlay-out" style="width:${Math.max(4, fadeOutPx)}px"><span class="clip-fade-label">${fadeOutDur.toFixed(1)}s</span></div>` : '')}
          ${isGroupedChild ? '' : `<div class="fade-handle fade-handle-in" title="Drag right to fade in" style="${fadeInDur > 0 ? `left:${Math.min(fadeInPx, Math.max(0, width - 15)) + 3}px` : ''}"></div>`}
          ${isGroupedChild ? '' : `<div class="fade-handle fade-handle-out" title="Drag left to fade out" style="${fadeOutDur > 0 ? `right:${Math.min(fadeOutPx, Math.max(0, width - 15)) + 3}px` : ''}"></div>`}
          ${this._keyframeDots(clip)}
          ${isGroup || isGroupedChild ? '' : '<div class="trim-handle trim-handle-end" title="Trim end"></div>'}
        `;

        el.addEventListener('mousedown', (e) => this._onClipDown(e, clip));
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!this.project.selectedClipIds.has(clip.id)) {
            this.project.selectClip(clip.id);
            this.render();
          }
          showClipContextMenu(e.clientX, e.clientY, this.project.clips.get(clip.id) || clip, this.project);
        });
        el.querySelectorAll('.clip-kf-dot').forEach(dot => {
          dot.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            const t = clamp(clip.startTime + parseFloat(dot.dataset.t), 0, this.project.duration);
            this.project.currentTime = t;
            this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: t } }));
            if (this.project.selectedClipId !== clip.id) this.project.selectClip(clip.id);
          });
        });
        lane.appendChild(el);
        this._addCrossTransition(lane, clip, zoom);
      }
    }

    _transChips(clip) {
      const inLbl = shortTransLabel(clip.transitionIn);
      const outLbl = shortTransLabel(clip.transitionOut);
      if (!inLbl && !outLbl) return '';
      return `<div class="clip-trans-chips">
        ${inLbl ? `<span class="clip-trans-chip in" title="Transition in: ${TRANSITION_OPTIONS[clip.transitionIn] || clip.transitionIn}">${inLbl}</span>` : ''}
        ${outLbl ? `<span class="clip-trans-chip out" title="Transition out: ${TRANSITION_OPTIONS[clip.transitionOut] || clip.transitionOut}">${outLbl}</span>` : ''}
      </div>`;
    }

    _addCrossTransition(lane, clip, zoom) {
      const xt = clip.crossTransition;
      if (!xt || !xt.type || xt.type === 'none') return;
      const pred = this.project.getCrossPredecessor(clip);
      if (!pred) return;
      const d = Math.max(0.05, Math.min(xt.duration || 0.5, pred.duration, clip.duration));
      const boundary = clip.startTime;
      const band = document.createElement('div');
      band.className = 'cross-trans-band';
      band.style.left = `${(boundary - d / 2) * zoom}px`;
      band.style.width = `${Math.max(10, d * zoom)}px`;
      band.title = `Connect: ${CROSS_TRANSITION_OPTIONS[xt.type] || xt.type} · ${d.toFixed(2)}s`;
      lane.appendChild(band);

      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'cross-trans-badge';
      badge.style.left = `${boundary * zoom}px`;
      badge.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M4 12h12l-4-4h2.6L19.4 12l-4.8 4H12l4-4H4z"/></svg>';
      badge.title = `Connected: ${CROSS_TRANSITION_OPTIONS[xt.type] || xt.type} — click to change`;
      badge.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (this.project.selectedClipId !== clip.id) this.project.selectClip(clip.id);
        showCrossTransitionPicker(badge, clip, (next, save = true) => {
          this.project.updateClipProperties(clip.id, { crossTransition: next }, save);
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        });
      });
      lane.appendChild(badge);
    }

    _keyframeDots(clip) {
      if (!clip.keyframes) return '';
      const times = new Set();
      for (const prop of ['positionX', 'positionY', 'scale', 'rotation']) {
        const kfs = clip.keyframes[prop];
        if (kfs && kfs.length) for (const k of kfs) times.add(Math.round(k.t * 1000) / 1000);
      }
      if (times.size === 0) return '';
      const dur = Math.max(clip.duration, 0.001);
      return `<div class="clip-keyframes">${[...times].sort((a, b) => a - b).map(t => {
        const pct = clamp(t / dur * 100, 0, 100);
        return `<span class="clip-kf-dot" data-t="${t}" style="left:${pct}%" title="Keyframe @ ${t.toFixed(2)}s"></span>`;
      }).join('')}</div>`;
    }

    _onLaneMouseDown(e) {
      // Only start rubber-band on a left-click; middle button pans the timeline
      if (e.button !== 0) return;
      // Only start rubber-band if clicking directly on a lane (not a clip)
      const clickedClip = e.target.closest('.timeline-clip');
      if (clickedClip || this.project.activeTool === 'split') return;
      const clickedLane = e.target.closest('.track-lane');
      if (!clickedLane) return;

      e.preventDefault();
      const containerRect = this.lanesContainer.getBoundingClientRect();

      const startX = e.clientX - containerRect.left;
      const startY = e.clientY - containerRect.top;

      // Create rubber-band overlay (recreate if a previous one was detached —
      // e.g. tracks.render() wiped the lanes container via innerHTML after a
      // row-height change, leaving a stale detached reference).
      if (!this.rubberBandEl || !this.rubberBandEl.isConnected) {
        this.rubberBandEl = document.createElement('div');
        this.rubberBandEl.style.cssText = 'position:absolute;border:1.5px solid #3b82f6;background:rgba(59,130,246,0.12);pointer-events:none;z-index:50;';
        this.lanesContainer.appendChild(this.rubberBandEl);
      }
      this.rubberBandEl.style.display = 'block';

      this.rubberBand = { startX, startY, containerRect };
      this._lastRubberClientX = e.clientX;
      this._lastRubberClientY = e.clientY;
      if (this._rubberAutoRaf) { clearTimeout(this._rubberAutoRaf); this._rubberAutoRaf = null; }
      this._updateRubberBand(e);
    }

    _updateRubberBand(e) {
      if (!this.rubberBand) return;
      const { startX, startY } = this.rubberBand;
      const containerRect = this.lanesContainer.getBoundingClientRect();
      const curX = e.clientX - containerRect.left;
      const curY = e.clientY - containerRect.top;

      const left = Math.min(startX, curX);
      const top = Math.min(startY, curY);
      const w = Math.abs(curX - startX);
      const h = Math.abs(curY - startY);

      if (this.rubberBandEl) {
        this.rubberBandEl.style.left = `${left}px`;
        this.rubberBandEl.style.top = `${top}px`;
        this.rubberBandEl.style.width = `${w}px`;
        this.rubberBandEl.style.height = `${h}px`;
      }
      this.rubberBand.rect = { left, top, right: left + w, bottom: top + h };
    }

    // While a rubber-band drag is in progress, keep scrolling the timeline when
    // the pointer nears an edge of the scroll viewport, so the selection can be
    // extended to clips that are off-screen (both horizontally and vertically).
    // Uses a setTimeout poll (not requestAnimationFrame) since the preview can
    // wedge rAF while pointer-events keep working.
    _ensureRubberAutoScroll() {
      if (this._rubberAutoRaf) return;
      const step = () => {
        this._rubberAutoRaf = null;
        if (!this.rubberBand) return;
        const scrollCtn = document.querySelector('.timeline-scroll-container');
        if (!scrollCtn) return;
        const cRect = scrollCtn.getBoundingClientRect();
        const x = this._lastRubberClientX;
        const y = this._lastRubberClientY;
        if (x == null || y == null) return;
        const margin = 60;
        const speed = 26;
        const dx = (x >= cRect.left - margin && x <= cRect.left + margin) ? -speed
          : (x >= cRect.right - margin && x <= cRect.right + margin) ? speed : 0;
        const dy = (y >= cRect.top - margin && y <= cRect.top + margin) ? -speed
          : (y >= cRect.bottom - margin && y <= cRect.bottom + margin) ? speed : 0;
        if (!dx && !dy) return;
        const maxL = scrollCtn.scrollWidth - scrollCtn.clientWidth;
        const maxT = scrollCtn.scrollHeight - scrollCtn.clientHeight;
        scrollCtn.scrollLeft = Math.max(0, Math.min(maxL, scrollCtn.scrollLeft + dx));
        scrollCtn.scrollTop = Math.max(0, Math.min(maxT, scrollCtn.scrollTop + dy));
        this._updateRubberBand({ clientX: x, clientY: y });
        this._rubberAutoRaf = setTimeout(step, 16);
      };
      this._rubberAutoRaf = setTimeout(step, 16);
    }

    _finishRubberBand() {
      if (this._rubberAutoRaf) { clearTimeout(this._rubberAutoRaf); this._rubberAutoRaf = null; }
      if (!this.rubberBand || !this.rubberBand.rect) {
        if (this.rubberBandEl) this.rubberBandEl.style.display = 'none';
        this.rubberBand = null;
        return;
      }
      const { rect } = this.rubberBand;
      const zoom = this.project.zoom;

      // Find all clips overlapping the rubber-band rect
      const selected = [];
      const clipEls = this.lanesContainer.querySelectorAll('.timeline-clip');
      const containerRect = this.lanesContainer.getBoundingClientRect();

      clipEls.forEach(clipEl => {
        const cr = clipEl.getBoundingClientRect();
        const clipLeft = cr.left - containerRect.left;
        const clipRight = clipLeft + cr.width;
        const clipTop = cr.top - containerRect.top;
        const clipBottom = clipTop + cr.height;

        if (clipRight > rect.left && clipLeft < rect.right &&
            clipBottom > rect.top && clipTop < rect.bottom) {
          selected.push(clipEl.dataset.clipId);
        }
      });

      if (this.rubberBandEl) this.rubberBandEl.style.display = 'none';
      this.rubberBand = null;

      if (selected.length > 0) {
        this.project.selectClips(selected);
        this.render();
      } else {
        this.project.selectClip(null);
        this.render();
      }
    }

    _onClipDown(e, clip) {
      if (e.button !== 0) return;
      e.stopPropagation();
      // Grouped children belong to a group: clicking one selects the whole group
      // (they can't be moved/trimmed on their own).
      if (clip.groupParentId) {
        this.project.selectClip(clip.groupParentId);
        this.render();
        return;
      }
      if (this.project.activeTool === 'split') {
        const lane = e.currentTarget.parentElement;
        const rect = lane.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const splitTime = clickX / this.project.zoom;
        this.project.splitClip(clip.id, splitTime);
        return;
      }

      // Shift+click: add/remove from multi-selection
      if (e.shiftKey) {
        const newSet = new Set(this.project.selectedClipIds);
        if (newSet.has(clip.id)) newSet.delete(clip.id);
        else newSet.add(clip.id);
        this.project.selectClips([...newSet]);
        this.render();
        return;
      }

      // Keep an existing multi-selection when the clicked clip is already one of
      // its members (so rubber-band selections aren't collapsed by a click); only
      // a fresh click on an unselected clip replaces the selection.
      const alreadySelected = this.project.selectedClipIds.has(clip.id);
      if (!alreadySelected) {
        this.project.selectClip(clip.id);
      }
      const isStart = e.target.classList.contains('trim-handle-start');
      const isEnd = e.target.classList.contains('trim-handle-end');
      const isFadeIn = e.target.classList.contains('fade-handle-in');
      const isFadeOut = e.target.classList.contains('fade-handle-out');
      let dragType = 'move';
      if (isStart) dragType = 'trim-start';
      else if (isEnd) dragType = 'trim-end';
      else if (isFadeIn) dragType = 'fade-in';
      else if (isFadeOut) dragType = 'fade-out';

      this.dragState = {
        type: dragType,
        clipId: clip.id,
        startY: e.clientY,
        // Alt+drag duplicates the clip — the copy is materialized on the first
        // real pointer movement in _onMouseMove; the original stays in place.
        copyPending: dragType === 'move' && e.altKey && !e.shiftKey,
        // When dragging a clip that's part of a multi-selection, every selected
        // clip moves together; otherwise just this clip moves.
        moveIds: alreadySelected ? [...this.project.selectedClipIds] : [clip.id],
        startX: e.clientX,
        origStartTime: clip.startTime,
        origDuration: clip.duration,
        origFadeIn: clip.transitionIn === 'fade' ? (clip.transitionInDuration || 0) : 0,
        origFadeOut: clip.transitionOut === 'fade' ? (clip.transitionOutDuration || 0) : 0,
        trackType: (clip.type === TRACK_TYPES.TEXT || clip.type === TRACK_TYPES.GROUP) ? TRACK_TYPES.VIDEO : clip.type,
        // While the pointer is over a no-track strip (above the tracks) we show
        // a "new track" drop guide; on mouseup we create a fresh track and land
        // the clip there.
        newTrackDrop: null,
        targetStart: null,
      };
    }

    _pointerTime(e) {
      const rect = this.lanesContainer.getBoundingClientRect();
      return (e.clientX - rect.left) / this.project.zoom;
    }

    _onMouseMove(e) {
      if (this.rubberBand) {
        this._lastRubberClientX = e.clientX;
        this._lastRubberClientY = e.clientY;
        this._updateRubberBand(e);
        this._ensureRubberAutoScroll();
        return;
      }
      if (!this.dragState) return;

      // Alt+drag: once the pointer really moves (>=5px), duplicate the grabbed
      // clip's whole unit in place and drag the COPY — the original stays put.
      // No history is recorded here, so the drag's single undo step covers the
      // copy + the move together (the pre-duplicate state is lazily captured).
      if (this.dragState.type === 'move' && this.dragState.copyPending) {
        const d = this.dragState;
        if (Math.hypot(e.clientX - d.startX, e.clientY - (d.startY ?? d.startX)) >= 5) {
          const copy = this.project.duplicateClipUnit(d.clipId, { recordHistory: false, select: true });
          if (copy) {
            d.clipId = copy.id;
            d.moveIds = [copy.id];
            d.origStartTime = copy.startTime;
            d.origDuration = copy.duration;
          }
          d.copyPending = false;
          this.render();
        }
      }

      const { type, clipId, startX, origStartTime, origDuration, trackType } = this.dragState;
      const clip = this.project.clips.get(clipId);
      if (!clip) return;

      const deltaSec = (e.clientX - startX) / this.project.zoom;

      if (type === 'move') {
        let targetStart = Math.max(0, origStartTime + deltaSec);
        targetStart = this.project.getSnapTime(targetStart, clipId);

        // If the pointer is over a no-track strip (the empty dividers above the
        // video/audio lanes), preview dropping onto a brand-new track instead.
        const isVideoType = clip.type === TRACK_TYPES.VIDEO || clip.type === TRACK_TYPES.TEXT || clip.type === TRACK_TYPES.GROUP;
        const isAudioClip = clip.type === TRACK_TYPES.AUDIO;
        let newTrackDrop = null;
        for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
          const div = el.closest('.lane-section-divider');
          if (!div) continue;
          if (isVideoType && div.classList.contains('video-lane-divider')) newTrackDrop = { isAudio: false };
          else if (isAudioClip && div.classList.contains('audio-lane-divider')) newTrackDrop = { isAudio: true };
          if (newTrackDrop) break;
        }
        if (newTrackDrop) {
          this.dragState.newTrackDrop = newTrackDrop;
          this.dragState.targetStart = targetStart;
          this._updateNewTrackPreview(clip, targetStart);
          return;
        }
        this.dragState.newTrackDrop = null;
        this._hideNewTrackPreview();

        let targetTrackId = clip.trackId;
        const elements = document.elementsFromPoint(e.clientX, e.clientY);
        for (const el of elements) {
          const lane = el.closest('.track-lane');
          if (lane && lane.dataset.trackType === trackType) {
            targetTrackId = lane.dataset.trackId;
            break;
          }
        }
        this.project.updateClipPosition(clipId, targetStart, targetTrackId);
        // Move the rest of a multi-selection along with the primary clip by the
        // same (snapped) delta, preserving their relative offsets. Members that
        // shifted as part of another selected clip's linked unit are skipped so
        // nothing gets double-moved.
        const actualDelta = targetStart - origStartTime;
        const moved = new Set(this.project._getLinkedGroup(clipId).map((c) => c.id));
        for (const mid of this.dragState.moveIds || []) {
          if (mid === clipId || moved.has(mid)) continue;
          const other = this.project.clips.get(mid);
          if (!other) continue;
          for (const og of this.project._getLinkedGroup(mid)) moved.add(og.id);
          this.project.updateClipPosition(mid, Math.max(0, other.startTime + actualDelta), null);
        }
        this.render();
      } else if (type === 'trim-start') {
        let targetStart = this.project.getSnapTime(origStartTime + deltaSec, clipId);
        this.project.trimClip(clipId, 'start', targetStart);
        this.render();
      } else if (type === 'trim-end') {
        let targetEnd = this.project.getSnapTime(origStartTime + origDuration + deltaSec, clipId);
        this.project.trimClip(clipId, 'end', targetEnd);
        this.render();
      } else if (type === 'fade-out') {
        const pt = this._pointerTime(e);
        const end = origStartTime + origDuration;
        const dur = Math.round(Math.max(0, Math.min(end - pt, origDuration)) * 10) / 10;
        if (dur <= 0.05) {
          // Dragged back to the clip edge → remove the fade entirely.
          this.project.updateClipProperties(clipId, { transitionOut: 'none', transitionOutDuration: 0 });
        } else {
          this.project.updateClipProperties(clipId, { transitionOut: 'fade', transitionOutDuration: dur });
        }
        this.render();
      } else if (type === 'fade-in') {
        const pt = this._pointerTime(e);
        const dur = Math.round(Math.max(0, Math.min(pt - origStartTime, origDuration)) * 10) / 10;
        if (dur <= 0.05) {
          // Dragged back to the clip edge → remove the fade entirely.
          this.project.updateClipProperties(clipId, { transitionIn: 'none', transitionInDuration: 0 });
        } else {
          this.project.updateClipProperties(clipId, { transitionIn: 'fade', transitionInDuration: dur });
        }
        this.render();
      }
    }

    _onMouseUp(e) {
      if (this.rubberBand) {
        this._finishRubberBand();
        return;
      }
      if (this.dragState) {
        const { type, clipId, origFadeIn, origFadeOut } = this.dragState;
        if (type === 'move' && this.dragState.newTrackDrop) {
          // Released in a no-track strip → create a brand-new track (undo-stamped
          // together with the move) and place the clip there at the snapped time.
          const clip = this.project.clips.get(this.dragState.clipId);
          if (clip) {
            const isAudio = this.dragState.newTrackDrop.isAudio;
            const track = isAudio
              ? this.project.addAudioTrack(null, false, 'start')
              : this.project.addVideoTrack(null, false);
            const targetStart = this.dragState.targetStart ?? Math.max(0, this.dragState.origStartTime);
            this.project.updateClipPosition(clip.id, targetStart, track.id);
          }
        }
        if (type === 'fade-in' || type === 'fade-out') {
          const clip = this.project.clips.get(clipId);
          const now = type === 'fade-in'
            ? (clip?.transitionIn === 'fade' ? (clip.transitionInDuration || 0) : 0)
            : (clip?.transitionOut === 'fade' ? (clip.transitionOutDuration || 0) : 0);
          const before = type === 'fade-in' ? (origFadeIn || 0) : (origFadeOut || 0);
          if (clip && Math.abs(now - before) > 0.001) {
            this.project.saveHistoryState(type === 'fade-in' ? 'Fade In' : 'Fade Out');
          }
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        } else {
          this.project.saveHistoryState('Move/Trim Clip');
        }
        this.dragState = null;
        this._hideNewTrackPreview();
      }
    }

    // Dashed outline of a brand-new lane (where it will actually be inserted)
    // with a ghost of the dragged clip at its snapped drop position.
    _updateNewTrackPreview(clip, targetStart) {
      const isAudio = clip.type === TRACK_TYPES.AUDIO;
      const zoom = this.project.zoom;
      const trackH = TIMELINE_CONFIG.TRACK_HEIGHT;
      const dividerH = 26; // .lane-section-divider height
      // Sum of per-track heights (rows may differ after individual resizes).
      const sumTrackHeights = (tracks) => tracks.reduce((s, t) => s + trackRowHeight(t), 0);

      if (!this.newTrackGuide) {
        this.newTrackGuide = document.createElement('div');
        this.newTrackGuide.className = 'new-track-drop-guide';
        this.newTrackGuide.innerHTML = `
          <span class="new-track-guide-label">+ NEW TRACK</span>
          <div class="new-track-guide-clip"><span class="new-track-guide-clip-name"></span></div>`;
        this.lanesContainer.appendChild(this.newTrackGuide);
      }

      // New VIDEO tracks unshift to the top of the video section; new AUDIO
      // tracks unshift to the top of the audio section (right below the audio
      // divider), so the outline sits where the new lane will actually appear.
      const top = isAudio
        ? dividerH + sumTrackHeights(this.project.videoTracks)
        : dividerH;
      this.newTrackGuide.style.top = `${top}px`;
      this.newTrackGuide.style.height = `${trackH}px`;

      const ghost = this.newTrackGuide.querySelector('.new-track-guide-clip');
      // +4px so the ghost aligns with clips (lanes have a 4px left border).
      ghost.style.left = `${4 + targetStart * zoom}px`;
      ghost.style.width = `${Math.max(8, clip.duration * zoom)}px`;
      ghost.style.borderColor = isAudio ? '#34d399' : 'var(--accent-primary, #3b82f6)';
      this.newTrackGuide.querySelector('.new-track-guide-clip-name').textContent = clip.name;
    }

    _hideNewTrackPreview() {
      if (this.newTrackGuide) {
        this.newTrackGuide.remove();
        this.newTrackGuide = null;
      }
    }

    // --- Filmstrip (video frame preview) on video clips ---

    _filmstripHtml(clip, asset, width) {
      if (width < 42 || !asset) return '';
      const strip = this._ensureFilmstrip(asset);
      if (!strip || !strip.length) return '';
      const n = strip.length;
      const rowH = trackRowHeight(this.project.getTrack(clip.trackId));
      const availH = Math.max(10, rowH - 34);
      const dur = Math.max(clip.duration, 0.001);
      const srcDur = Math.max(asset.duration || dur, dur);
      const trimStart = clip.trimStart || 0;
      // The number of visible tiles adapts to the clip width; each tile shows
      // the extracted frame nearest to its source time (trim-aware), so the
      // strip reads like a filmstrip of the clip's actual content.
      const tileCount = Math.max(n, Math.min(90, Math.floor(width / 52)));
      let tiles = '';
      for (let t = 0; t < tileCount; t++) {
        const mid = (t + 0.5) / tileCount * dur + trimStart;
        const idx = clamp(Math.round(mid / srcDur * (n - 1)), 0, n - 1);
        tiles += `<span class="clip-filmstrip-frame" style="background-image:url('${strip[idx]}')"></span>`;
      }
      return `<div class="clip-filmstrip" style="height:${availH}px">${tiles}</div>`;
    }

    _ensureFilmstrip(asset) {
      if (!asset) return null;
      if (asset.filmstrip && asset.filmstrip.length) return asset.filmstrip;
      // Images (and videos whose frame extraction failed) tile the poster image.
      if (asset.thumbnailUrl && !(asset.type === 'video' && !asset._filmstripTried)) {
        return this._buildImageFilmstrip(asset);
      }
      if (asset.type === 'video' && asset.url) {
        this._extractFilmstripAsync(asset);
      }
      return null;
    }

    async _extractFilmstripAsync(asset) {
      if (asset._filmstripLoading || asset._filmstripTried) return;
      asset._filmstripLoading = true;
      try {
        const strip = await extractVideoFilmstrip(asset.url, asset.duration || 10, 12);
        if (strip && strip.length) asset.filmstrip = strip;
      } catch (_) {}
      asset._filmstripLoading = false;
      asset._filmstripTried = true;
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
    }

    _buildImageFilmstrip(asset) {
      const url = asset.thumbnailUrl || asset.url;
      if (!url) return null;
      const img = new Image();
      img.src = url;
      if (!img.complete && !img.naturalWidth) {
        img.onload = () => {
          asset.filmstrip = this._buildImageFilmstrip(asset);
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        };
        return null;
      }
      const n = 12, w = 96, h = 54;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const strip = [];
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = '#0b0f19';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        strip.push(canvas.toDataURL('image/jpeg', 0.72));
      }
      asset.filmstrip = strip;
      return strip;
    }
  }

  class Timeline {
    constructor(container, projectState, playerEngine) {
      this.container = container;
      this.project = projectState;
      this.player = playerEngine;

      this.rulerCanvas = container.querySelector('#timeline-ruler-canvas');
      this.headersContainer = container.querySelector('#track-headers');
      this.lanesContainer = container.querySelector('#track-lanes');
      this.scrollContainer = container.querySelector('.timeline-scroll-container');
      this.playheadContainer = container.querySelector('.timeline-playhead-layer');

      this.ruler = new TimelineRuler(this.rulerCanvas, this.project, (t) => this.player.seek(t));
      this.playhead = new TimelinePlayhead(this.playheadContainer, this.project, (t) => this.player.seek(t));
      this.tracks = new TrackRenderer(this.headersContainer, this.lanesContainer, this.project);
      this.clips = new ClipRenderer(this.lanesContainer, this.project);

      // Restore persisted track row height
      try {
        const saved = parseFloat(localStorage.getItem('editongo-track-height') || '');
        if (saved) TIMELINE_CONFIG.TRACK_HEIGHT = clamp(Math.round(saved), TIMELINE_CONFIG.MIN_ROW_HEIGHT, TIMELINE_CONFIG.MAX_ROW_HEIGHT);
      } catch (_) {}
      this.container.style.setProperty('--track-height', `${TIMELINE_CONFIG.TRACK_HEIGHT}px`);

      this.initEvents();
      this.updateLayout();
    }

    setTrackHeight(h) {
      const wasInView = this._selectionInView();
      const target = clamp(Math.round(h), TIMELINE_CONFIG.MIN_ROW_HEIGHT, TIMELINE_CONFIG.MAX_ROW_HEIGHT);
      TIMELINE_CONFIG.TRACK_HEIGHT = target;
      for (const t of [...this.project.videoTracks, ...this.project.audioTracks]) t.height = target;
      this.container.style.setProperty('--track-height', `${target}px`);
      try { localStorage.setItem('editongo-track-height', String(target)); } catch (_) {}
      this.tracks.render();
      this.clips.render();
      this.updateLayout();
      if (wasInView) this._ensureSelectionVisible();
    }

    setZoomAtAnchor(newZoom, anchorClientX = null) {
      const oldZoom = this.project.zoom;
      if (oldZoom === newZoom) return;

      const containerRect = this.scrollContainer.getBoundingClientRect();
      let anchorTime = this.project.currentTime;
      let offsetPx = this.scrollContainer.clientWidth / 2;

      if (anchorClientX !== null && anchorClientX >= containerRect.left && anchorClientX <= containerRect.right) {
        offsetPx = anchorClientX - containerRect.left;
        anchorTime = (this.scrollContainer.scrollLeft + offsetPx) / oldZoom;
      } else {
        // Anchor at red playhead
        const playheadScreenX = (this.project.currentTime * oldZoom) - this.scrollContainer.scrollLeft;
        if (playheadScreenX >= 0 && playheadScreenX <= this.scrollContainer.clientWidth) {
          offsetPx = playheadScreenX;
        }
      }

      this.project.setZoom(newZoom);
      this.updateLayout();
      this.clips.render();

      const newScrollLeft = Math.max(0, anchorTime * newZoom - offsetPx);
      this.scrollContainer.scrollLeft = newScrollLeft;
    }

    // True if at least one pixel of every selected clip is inside the vertical
    // viewport of the scroll container.
    _selectionInView() {
      if (!this.project.selectedClipIds || this.project.selectedClipIds.size === 0) return false;
      const scrollCtn = this.scrollContainer;
      const vTop = scrollCtn.getBoundingClientRect().top;
      const vBottom = vTop + scrollCtn.clientHeight;
      let any = false;
      for (const id of this.project.selectedClipIds) {
        const el = this.lanesContainer.querySelector(`.timeline-clip[data-clip-id="${id}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom < vTop || r.top > vBottom) return false;
        any = true;
      }
      return any;
    }

    // After row heights change, a selected clip on a lower track can get pushed
    // out of the visible viewport (scrollTop is preserved, rows below grow).
    // Minimally adjust scrollTop so the selection stays in view. Only called
    // when the selection was on-screen before the change (see setTrackHeight /
    // tracksizechange), so the user's scroll position is never yanked around.
    _ensureSelectionVisible() {
      if (!this.project.selectedClipIds || this.project.selectedClipIds.size === 0) return;
      const scrollCtn = this.scrollContainer;
      const vTop = scrollCtn.getBoundingClientRect().top;
      const vBottom = vTop + scrollCtn.clientHeight;
      let deltaY = 0;
      for (const id of this.project.selectedClipIds) {
        const el = this.lanesContainer.querySelector(`.timeline-clip[data-clip-id="${id}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top < vTop) deltaY = Math.min(deltaY, r.top - vTop);
        if (r.bottom > vBottom) deltaY = Math.max(deltaY, r.bottom - vBottom);
      }
      if (deltaY !== 0) {
        const maxScroll = scrollCtn.scrollHeight - scrollCtn.clientHeight;
        scrollCtn.scrollTop = Math.max(0, Math.min(maxScroll, scrollCtn.scrollTop + deltaY));
      }
    }

    initEvents() {
      // Middle-mouse drag pans the timeline (scroll left/right + up/down)
      this.container.addEventListener('mousedown', (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        this.panState = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: this.scrollContainer.scrollLeft,
          scrollTop: this.scrollContainer.scrollTop
        };
        this.container.classList.add('timeline-panning');
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      });
      window.addEventListener('mousemove', (e) => {
        if (!this.panState) return;
        e.preventDefault();
        this.scrollContainer.scrollLeft = this.panState.scrollLeft - (e.clientX - this.panState.startX);
        this.scrollContainer.scrollTop = this.panState.scrollTop - (e.clientY - this.panState.startY);
      });
      window.addEventListener('mouseup', () => {
        if (!this.panState) return;
        this.panState = null;
        this.container.classList.remove('timeline-panning');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      });

      // Ctrl + Mousewheel on timeline zooms in / out anchored at mouse position or playhead
      this.container.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) {
          e.preventDefault();
          const zoomFactor = e.deltaY < 0 ? 1.18 : 0.85;
          const targetZoom = clamp(this.project.zoom * zoomFactor, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
          this.setZoomAtAnchor(targetZoom, e.clientX);
          const zoomSlider = document.getElementById('timeline-zoom-slider');
          if (zoomSlider) zoomSlider.value = targetZoom;
        }
      }, { passive: false });

      this.project.addEventListener('projectchanged', () => {
        this.updateLayout();
        this.clips.render();
      });

      this.project.addEventListener('trackschange', () => {
        this.tracks.render();
        this.clips.render();
        this.updateLayout();
      });

      // One track's row height changed (per-track drag) — re-render clips so
      // audio waveforms adapt to the new row height.
      this.project.addEventListener('trackresizestart', () => {
        this._resizeDragging = true;
        this._resizeDragWasInView = this._selectionInView();
      });

      this.project.addEventListener('tracksizechange', (e) => {
        const dragging = !!(e.detail && e.detail.dragging);
        if (!dragging) this._resizeDragging = false;
        this.clips.render();
        if (this._resizeDragging && this._resizeDragWasInView) this._ensureSelectionVisible();
      });

      this.project.addEventListener('timeupdate', (e) => {
        this.playhead.update(e.detail.time, true);
      });

      this.project.addEventListener('loopmarkschange', () => {
        this.ruler.render(parseFloat(this.lanesContainer.style.width) || 1200);
      });

      this.project.addEventListener('selectionchange', () => this.clips.render());

      this.project.addEventListener('zoomchange', () => {
        this.updateLayout();
        this.clips.render();
        this.playhead.update(this.project.currentTime, false);
      });

      this.project.addEventListener('durationchange', () => this.updateLayout());

      // Keep the left track-headers column vertically in sync with the lanes
      // (each column scrolls independently otherwise, so the track names drift
      // out of alignment with their lanes when the stack is taller than the
      // viewport). Two-way sync, guarded against re-entrancy.
      const headersColEl = this.container.querySelector('.timeline-headers-col');
      let syncingVScroll = false;
      const syncVScroll = (from) => {
        if (syncingVScroll || !headersColEl) return;
        syncingVScroll = true;
        if (from === 'lanes' && headersColEl.scrollTop !== this.scrollContainer.scrollTop) {
          headersColEl.scrollTop = this.scrollContainer.scrollTop;
        } else if (from === 'headers' && this.scrollContainer.scrollTop !== headersColEl.scrollTop) {
          this.scrollContainer.scrollTop = headersColEl.scrollTop;
        }
        syncingVScroll = false;
      };
      this.scrollContainer.addEventListener('scroll', () => syncVScroll('lanes'));
      headersColEl?.addEventListener('scroll', () => syncVScroll('headers'));

      this.lanesContainer.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });

      this.lanesContainer.addEventListener('drop', (e) => {
        e.preventDefault();
        const rect = this.lanesContainer.getBoundingClientRect();
        const scrollLeft = this.scrollContainer.scrollLeft;
        const dropX = e.clientX - rect.left + scrollLeft;
        const dropTime = Math.max(0, dropX / this.project.zoom);

        const lane = e.target.closest('.track-lane');
        const targetTrackId = lane ? lane.dataset.trackId : this.project.videoTracks[0]?.id;

        const assetJson = e.dataTransfer.getData('application/json');
        if (assetJson) {
          try {
            const payload = JSON.parse(assetJson);
            if (payload && (payload.kind === 'textTemplate' || payload.kind === 'sampleEffect')) {
              const onAudioLane = targetTrackId && this.project.audioTracks.some((a) => a.id === targetTrackId);
              const textTrackId = onAudioLane ? this.project.videoTracks[0]?.id : (targetTrackId || this.project.videoTracks[0]?.id);
              const clip = payload.kind === 'sampleEffect'
                ? effectClipFromDict(payload, textTrackId, this.project.getSnapTime(dropTime))
                : textTemplateClip(payload, textTrackId, this.project.getSnapTime(dropTime));
              this.project.addClip(clip, true);
              return;
            }
            const asset = payload;
            const isVid = asset.type === 'video' || asset.type === 'image' || asset.type === 'text';
            const trackId = targetTrackId || (isVid ? this.project.videoTracks[0]?.id : this.project.audioTracks[0]?.id);
            this.project.addClip({
              assetId: asset.id,
              name: asset.name,
              type: asset.type === 'audio' ? TRACK_TYPES.AUDIO : (asset.type === 'text' ? TRACK_TYPES.TEXT : TRACK_TYPES.VIDEO),
              trackId: trackId,
              startTime: this.project.getSnapTime(dropTime),
              duration: asset.duration || 5,
            }, true);
            return;
          } catch (_) {}
        }

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          this.project.dispatchEvent(new CustomEvent('externalfilesdropped', {
            detail: { files: Array.from(e.dataTransfer.files), dropTime, targetTrackId }
          }));
        }
      });
    }

    updateLayout() {
      const totalWidth = Math.max(this.project.duration * this.project.zoom + 200, this.scrollContainer.clientWidth || 1200);
      this.lanesContainer.style.width = `${totalWidth}px`;
      this.playheadContainer.style.width = `${totalWidth}px`;
      this.ruler.render(totalWidth);
      this.playhead.update(this.project.currentTime);
    }
  }

  // ==========================================
  // 10. MEDIA LIBRARY & SAMPLE PACK
  // ==========================================

  function textTemplateClip(t, trackId, startTime, duration = 5) {
    return {
      name: t.name,
      type: TRACK_TYPES.TEXT,
      text: t.text,
      trackId: trackId,
      startTime: startTime,
      duration: duration,
      fontSize: t.fontSize || 60,
      fontFamily: t.fontFamily || 'Inter, sans-serif',
      fontWeight: t.fontWeight || 'bold',
      textColor: t.textColor || '#ffffff',
      bgColor: t.bgColor || 'transparent',
      strokeColor: t.strokeColor || '#000000',
      strokeWidth: t.strokeWidth || 0,
      shadowColor: t.shadowColor || 'rgba(0,0,0,0.85)',
      shadowBlur: t.shadowBlur || 8,
      textAlign: t.textAlign || 'center',
      textDepth: t.textDepth || 0,
      textDepthColor: t.textDepthColor || '',
      letterSpacing: t.letterSpacing || 0,
      glow: t.glow ?? 0,
      glowColor: t.glowColor || '#ffffff',
      scale: 1,
      positionX: t.positionX ?? 0,
      positionY: t.positionY ?? 0,
      transitionIn: t.transitionIn || 'fade',
      transitionInDuration: 0.5,
    };
  }

  // Builds a clip-ready object from a Sample-tab "effect video" template def.
  // Effect clips are TEXT clips flagged isEffect:true — the compositor paints
  // a full-frame gradient backdrop (+ optional vignette) behind the text and
  // animates the whole card in and out via the clip's own transitions.
  function effectClipFromDict(t, trackId, startTime, duration = t.duration || 6) {
    const clip = {
      name: t.name,
      type: TRACK_TYPES.TEXT,
      text: t.text,
      trackId: trackId,
      startTime: startTime,
      duration: duration,
      fontSize: t.fontSize || 90,
      fontFamily: t.fontFamily || 'Inter, sans-serif',
      fontWeight: t.fontWeight || 'bold',
      textColor: t.textColor || '#ffffff',
      letterSpacing: t.letterSpacing || 0,
      textDepth: t.textDepth || 0,
      textDepthColor: t.textDepthColor || '',
      bgColor: 'transparent',
      strokeColor: t.strokeColor || '#000000',
      strokeWidth: t.strokeWidth || 0,
      shadowColor: t.shadowColor || 'rgba(0,0,0,0.85)',
      shadowBlur: t.shadowBlur || 18,
      glow: t.glow ?? 0,
      glowColor: t.glowColor || '#ffffff',
      textAlign: 'center',
      scale: 1,
      opacity: 1,
      positionX: t.positionX ?? 0,
      positionY: t.positionY ?? 0,
      isEffect: true,
      bgStyle: t.bgStyle || 'gradient',
      bgAngle: t.bgAngle ?? 135,
      bgGradient: (t.bgGradient && t.bgGradient.length
        ? t.bgGradient.map((s) => ({ offset: clamp(parseFloat(s.offset) || 0, 0, 1), color: toHexColor(s.color) }))
        : [{ offset: 0, color: '#0f172a' }, { offset: 1, color: '#1e3a8a' }]),
      effectVignette: t.effectVignette !== false,
      transitionIn: t.transitionIn || 'zoom-in',
      transitionInDuration: t.transitionInDuration ?? 0.7,
      transitionInEasing: t.transitionInEasing || 'ease-out',
      transitionOut: t.transitionOut || 'fade',
      transitionOutDuration: t.transitionOutDuration ?? 0.5,
      transitionOutEasing: t.transitionOutEasing || 'ease-in-out',
    };
    return clip;
  }

  class MediaLibrary {
    constructor(container, projectState) {
      this.container = container;
      this.project = projectState;
      this.activeTab = 'background';

      this.dropzone = container.querySelector('#media-dropzone');
      this.fileInput = container.querySelector('#file-input');
      this.assetList = container.querySelector('#asset-list');
      this.btnImport = container.querySelector('#btn-import-media');
      this.tabs = container.querySelectorAll('.media-tab');

      this.addBackgrounds();
      this.initEvents();
      this.setTab(this.activeTab);
    }

    // ===== Built-in background presets (part of the generator code) =====
    // 20 solid-color / 2-color linear-gradient backgrounds, created at boot so
    // the Background tab always has content — no imports or session state
    // needed. A placed background's style/colors are edited in the Inspector's
    // "Background" section (solid OR linear gradient with any number of stops).

    _bgPresets() {
      return [
        ['Solid Black', '#000000', '#000000'],
        ['Solid White', '#ffffff', '#ffffff'],
        ['Solid Blue', '#2563eb', '#2563eb'],
        ['Solid Crimson', '#dc2626', '#dc2626'],
        ['Solid Forest', '#059669', '#059669'],
        ['Solid Midnight', '#0f172a', '#0f172a'],
        ['Blue Gradient', '#3b82f6', '#8b5cf6'],
        ['Sunset Gradient', '#f97316', '#ec4899'],
        ['Dawn Gradient', '#fbbf24', '#f472b6'],
        ['Forest Gradient', '#10b981', '#065f46'],
        ['Ocean Gradient', '#06b6d4', '#1e3a8a'],
        ['Violet Gradient', '#8b5cf6', '#6366f1'],
        ['Aurora Gradient', '#34d399', '#3b82f6'],
        ['Ember Gradient', '#f43f5e', '#f59e0b'],
        ['Berry Gradient', '#ec4899', '#8b5cf6'],
        ['Slate Gradient', '#475569', '#0f172a'],
        ['Tropic Gradient', '#2dd4bf', '#0ea5e9'],
        ['Royal Gradient', '#6366f1', '#7c3aed'],
        ['Peach Gradient', '#fda4af', '#fde68a'],
        ['Neon Lime Gradient', '#a3e635', '#22d3ee'],
      ];
    }

    _makeBgAsset(name, colorA, colorB, angle = 135, animSpeed = 1) {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, colorA);
      grad.addColorStop(1, colorB);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const thumb = canvas.toDataURL('image/jpeg', 0.85);
      return {
        name, type: 'background', url: thumb, thumbnailUrl: thumb,
        duration: 10, width: 1280, height: 720, hasAudio: false, fileSize: 20000,
        gradientA: colorA, gradientB: colorB, gradientAngle: angle,
        animate: false, animSpeed,
      };
    }

    addBackgrounds() {
      let added = 0;
      for (const def of this._bgPresets()) {
        const name = def[0];
        if (![...this.project.assets.values()].some((a) => a.name === name)) {
          this.project.addAsset(this._makeBgAsset(name, def[1], def[2], def[3] || 135, def[4] || 1));
          added++;
        }
      }
      return added;
    }

    setTab(tab) {
      if (!['background', 'sample', 'text', 'import'].includes(tab)) return;
      this.activeTab = tab;
      for (const t of this.tabs) t.classList.toggle('active', t.dataset.mediaTab === tab);
      this._updateToolbar();
      if (this.dropzone) this.dropzone.hidden = tab !== 'import';
      this.render();
      const scrollEl = this.container.querySelector('.media-scroll');
      if (scrollEl) scrollEl.scrollTop = 0;
    }

    _updateToolbar() {
      // Only the toolbar controls relevant to the active tab are shown.
      // Background has NO toolbar buttons — the 20 presets are always present and a placed
      // background is recolored via the Inspector's Animated Background section.
      const groups = {
        background: [],
        sample: [],
        text: [],
        import: ['btn-import-media'],
      };
      for (const id of ['btn-import-media']) {
        const el = document.getElementById(id);
        if (el) el.style.display = (groups[this.activeTab] || []).includes(id) ? '' : 'none';
      }
      const toolbar = this.container.querySelector('.media-toolbar');
      if (toolbar) toolbar.style.display = (groups[this.activeTab] || []).length ? '' : 'none';
    }

    initEvents() {
      this.tabs?.forEach((t) => t.addEventListener('click', () => this.setTab(t.dataset.mediaTab)));
      this.btnImport?.addEventListener('click', () => { this.setTab('import'); this.fileInput.click(); });
      this.dropzone?.addEventListener('click', () => this.fileInput.click());

      this.fileInput?.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
          this.handleFiles(Array.from(e.target.files));
          this.fileInput.value = '';
        }
      });

      document.getElementById('btn-add-text-timeline')?.addEventListener('click', () => this.addTextClip());

      this.dropzone?.addEventListener('dragover', (e) => {
        e.preventDefault();
        this.dropzone.classList.add('dragover');
      });

      this.dropzone?.addEventListener('dragleave', (e) => {
        if (!this.dropzone.contains(e.relatedTarget)) this.dropzone.classList.remove('dragover');
      });

      this.dropzone?.addEventListener('drop', (e) => {
        e.preventDefault();
        this.dropzone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          this.handleFiles(Array.from(e.dataTransfer.files));
        }
      });

      this.project.addEventListener('externalfilesdropped', async (e) => {
        const { files, dropTime, targetTrackId } = e.detail;
        const imported = await this.handleFiles(files);
        if (imported.length > 0) {
          const asset = imported[0];
          const isVid = asset.type === 'video' || asset.type === 'image';
          const trackId = targetTrackId || (isVid ? this.project.videoTracks[0]?.id : this.project.audioTracks[0]?.id);
          this.project.addClip({
            assetId: asset.id,
            name: asset.name,
            type: isVid ? TRACK_TYPES.VIDEO : TRACK_TYPES.AUDIO,
            trackId: trackId,
            startTime: dropTime,
            duration: asset.duration || 5,
          }, true);
        }
      });

      this.project.addEventListener('assetschange', () => this.render());
    }

    addTextClip(titleText = 'TITLE OVERLAY') {
      const topVideoTrack = this.project.videoTracks[0]?.id;
      this.project.addClip({
        name: 'Title Text',
        type: TRACK_TYPES.TEXT,
        text: titleText,
        trackId: topVideoTrack,
        startTime: this.project.currentTime,
        duration: 5,
        fontSize: 64,
        textColor: '#ffffff',
        bgColor: 'transparent',
        strokeColor: '#000000',
        strokeWidth: 2,
        shadowColor: 'rgba(0,0,0,0.85)',
        shadowBlur: 12,
        textAlign: 'center',
        scale: 1,
        positionX: 0,
        positionY: 0,
      }, false);
    }

    async handleFiles(files) {
      const imported = [];
      for (const file of files) {
        try {
          let isVideo = file.type.startsWith('video/');
          let isAudio = file.type.startsWith('audio/');
          let isImage = file.type.startsWith('image/');
          if (!isVideo && !isAudio && !isImage) {
            // Some OS/browsers report an empty file.type for .mov/.mkv — fall back to extension.
            const ext = String((file && file.name) || '').split('.').pop().toLowerCase();
            if (['mp4', 'm4v', 'mov', 'qt', 'mkv', 'webm', 'ogv', 'avi', 'wmv', 'flv', 'm2ts', 'mts', 'ts', 'vob', 'mpg', 'mpeg', '3gp', '3g2', 'dav'].includes(ext)) isVideo = true;
            else if (['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'].includes(ext)) isAudio = true;
            else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) isImage = true;
          }
          if (!isVideo && !isAudio && !isImage) continue;

          let fileForAsset = file;
          if (isVideo) {
            // Normalize malformed MP4s (mdat length running past the moov atom
            // table) so the browser can actually demux them for playback,
            // thumbnails and filmstrip.
            const repaired = await repairMp4File(file);
            if (repaired) fileForAsset = repaired;
          }
          const url = URL.createObjectURL(fileForAsset);
          let duration = 5;
          let width = 1920;
          let height = 1080;
          let thumbnailUrl = null;
          let audioPeaks = null;
          let filmstrip = null;
          let audioTrackCount = 1;
          let audioStreams = null;

          if (isVideo) {
            const meta = await this._extractVideoMeta(url);
            duration = meta.duration;
            width = meta.width;
            height = meta.height;
            thumbnailUrl = meta.thumbnailUrl;
            // Prefer the audioTracks API when it exists; otherwise count audio
            // streams by parsing the container (MP4/WebM/MKV) directly, so a
            // video with e.g. 2 audio tracks gets a matching number of audio
            // clips even in browsers without the audioTracks API.
            if (meta.audioTrackCount !== undefined) {
              audioTrackCount = meta.audioTrackCount;
            } else {
              const parsed = await countAudioStreamsInFile(file);
              if (parsed != null) audioTrackCount = parsed;
            }
            // Multi-stream video: demux each audio stream into its OWN small
            // .m4a + its own waveform peaks, so every stream's clip actually
            // plays (no audioTracks API required) and has a distinct waveform.
            if (audioTrackCount > 1) {
              const streams = await extractPerStreamAudio(fileForAsset);
              if (streams && streams.length) {
                audioStreams = streams;
                audioPeaks = streams[0].peaks || null;
              }
            }
            if (!audioPeaks) audioPeaks = await getWaveformData(file);
            filmstrip = await extractVideoFilmstrip(url, duration, 12);
          } else if (isAudio) {
            const meta = await this._extractAudioMeta(url);
            duration = meta.duration;
            audioPeaks = await getWaveformData(file);
          } else if (isImage) {
            thumbnailUrl = url;
            duration = 5;
            const meta = await this._extractImageMeta(url);
            width = meta.width;
            height = meta.height;
          }

          const asset = this.project.addAsset({
            name: file.name,
            type: isVideo ? 'video' : (isAudio ? 'audio' : 'image'),
            url: url,
            blob: fileForAsset,
            duration: duration,
            width: width,
            height: height,
            thumbnailUrl: thumbnailUrl,
            hasAudio: isAudio || (isVideo ? audioTrackCount > 0 : false),
            audioStreamCount: isVideo ? audioTrackCount : 1,
            audioPeaks: audioPeaks,
            audioStreams: audioStreams,
            filmstrip: filmstrip,
            fileSize: file.size,
          });
          imported.push(asset);
        } catch (err) {
          console.warn('Error importing file:', file.name, err);
        }
      }
      return imported;
    }

    _extractVideoMeta(url) {
      return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.src = url;

        const timeout = setTimeout(() => {
          resolve({ duration: 10, width: 1920, height: 1080, thumbnailUrl: null });
        }, 3000);

        video.onloadedmetadata = () => {
          video.currentTime = Math.min(0.5, (video.duration || 2) / 2);
        };

        video.onseeked = () => {
          clearTimeout(timeout);
          try {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 90;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            resolve({
              duration: isFinite(video.duration) && video.duration > 0 ? video.duration : 10,
              width: video.videoWidth || 1920,
              height: video.videoHeight || 1080,
              thumbnailUrl: canvas.toDataURL('image/jpeg', 0.8),
              // undefined => the audioTracks API isn't available, so the caller
              // falls back to container-level parsing (countAudioStreamsInFile).
              audioTrackCount: video.audioTracks ? video.audioTracks.length : undefined,
            });
          } catch (e) {
            resolve({ duration: video.duration || 10, width: 1920, height: 1080, thumbnailUrl: null });
          }
        };

        video.onerror = () => {
          clearTimeout(timeout);
          resolve({ duration: 10, width: 1920, height: 1080, thumbnailUrl: null });
        };
      });
    }

    _extractAudioMeta(url) {
      return new Promise((resolve) => {
        const audio = new Audio();
        audio.src = url;
        audio.onloadedmetadata = () => resolve({ duration: isFinite(audio.duration) ? audio.duration : 10 });
        audio.onerror = () => resolve({ duration: 10 });
      });
    }

    _extractImageMeta(url) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 1920, height: img.naturalHeight || 1080 });
        img.onerror = () => resolve({ width: 1920, height: 1080 });
        img.src = url;
      });
    }

    async loadSamplePack() {
      const audioBlob1 = createPlayableWavBlob(8, 'synth');
      const audioUrl1 = URL.createObjectURL(audioBlob1);
      const audioPeaks1 = await getWaveformData(audioBlob1);

      const audioBlob2 = createPlayableWavBlob(6, 'beat');
      const audioUrl2 = URL.createObjectURL(audioBlob2);
      const audioPeaks2 = await getWaveformData(audioBlob2);

      const sample1 = this._createProceduralVisualAsset('Neon Intro (Demo)', '#3b82f6', '#8b5cf6', 8, audioUrl1, audioPeaks1);
      const sample2 = this._createProceduralVisualAsset('Cyber Motion (Demo)', '#10b981', '#06b6d4', 6, audioUrl2, audioPeaks2);

      this.project.addAsset(sample1);
      this.project.addAsset(sample2);

      // Add sample 1 on V1
      this.project.addClip({
        assetId: sample1.id,
        name: sample1.name,
        type: TRACK_TYPES.VIDEO,
        trackId: this.project.videoTracks[1]?.id || this.project.videoTracks[0]?.id,
        startTime: 0,
        duration: sample1.duration,
        transitionIn: 'fade',
        transitionInDuration: 0.8,
      }, true);

      // Add sample 2 on V2 overlapping at 3.5s
      this.project.addClip({
        assetId: sample2.id,
        name: sample2.name,
        type: TRACK_TYPES.VIDEO,
        trackId: this.project.videoTracks[0]?.id,
        startTime: 3.5,
        duration: sample2.duration,
        scale: 0.55,
        positionX: 340,
        positionY: -180,
        transitionIn: 'zoom-in',
        transitionInDuration: 0.6,
        // Demo "connect" transition spanning the boundary with "Main Title" (which ends at 3.5s)
        crossTransition: { type: 'fade', duration: 1.2, easing: 'ease-in-out' },
      }, true);

      // Add a custom Text Title Clip on V2 (with transparent background)
      this.project.addClip({
        name: 'Main Title',
        type: TRACK_TYPES.TEXT,
        text: 'EDIT ON GO\nSTUDIO',
        trackId: this.project.videoTracks[0]?.id,
        startTime: 0.5,
        duration: 3.0,
        fontSize: 72,
        fontFamily: 'Inter, sans-serif',
        fontWeight: 'bold',
        textColor: '#ffffff',
        bgColor: 'transparent',
        strokeColor: '#3b82f6',
        strokeWidth: 2,
        shadowColor: 'rgba(59, 130, 246, 0.9)',
        shadowBlur: 16,
        textAlign: 'center',
        scale: 1,
        positionX: 0,
        positionY: 0,
        transitionIn: 'slide-down',
        transitionInDuration: 0.5,
      }, false);
    }

    _createProceduralVisualAsset(name, colorA, colorB, durationSec = 8, audioUrl = '', audioPeaks = null) {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');

      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, colorA);
      grad.addColorStop(1, colorB);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 52px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, canvas.width / 2, canvas.height / 2);

      const thumb = canvas.toDataURL('image/jpeg', 0.85);

      return {
        id: generateId('sample_vid'),
        name: name,
        type: 'image',
        url: thumb,
        thumbnailUrl: thumb,
        audioUrl: audioUrl || '',
        duration: durationSec,
        width: 1280,
        height: 720,
        hasAudio: true,
        audioPeaks: audioPeaks,
        fileSize: 45000,
        library: 'sample',
      };
    }

    _assetTab(asset) {
      if (asset.type === 'background') return 'background';
      if (asset.library === 'sample') return 'sample';
      return 'import';
    }

    _emptyStateFor(tab) {
      const icon = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;
      const copy = {
        background: ['No backgrounds yet', 'Backgrounds are added here automatically'],
        sample: ['No sample clips yet', 'Load the demo pack below to try EditOnGo'],
        import: ['No media imported yet', 'Drag & drop files or press Import Media'],
      }[tab];
      const actionBtn = tab === 'sample'
        ? '<button class="btn-primary" id="btn-sample-empty" style="margin-top:6px;padding:8px 16px;font-size:12px;font-weight:700;">Load Demo Pack</button>'
        : '';
      return `
        <div class="empty-media-msg">
          ${icon}
          <p>${copy ? copy[0] : ''}</p>
          <span>${copy ? copy[1] : ''}</span>
          ${actionBtn}
        </div>
      `;
    }

    _textTemplates() {
      return [
        { name: 'Big Title', text: 'EDIT ON GO\nSTUDIO', fontSize: 76, textColor: '#ffffff', strokeColor: '#3b82f6', strokeWidth: 2, shadowColor: 'rgba(59,130,246,0.9)', shadowBlur: 18, transitionIn: 'zoom-in' },
        { name: 'Lower Third', text: 'FEATURED IN THIS VIDEO', fontSize: 38, positionX: 0, positionY: 380, textColor: '#ffffff', bgColor: 'rgba(15,23,42,0.7)', strokeColor: '#2563eb', strokeWidth: 2, shadowBlur: 8, fontWeight: '600', transitionIn: 'slide-up' },
        { name: 'Subtitle', text: 'Subtitles appear here', fontSize: 44, positionY: 420, textColor: '#ffffff', strokeColor: '#000000', strokeWidth: 2, shadowColor: 'rgba(0,0,0,0.85)', shadowBlur: 10, fontWeight: '600', transitionIn: 'fade' },
        { name: 'End Card', text: 'THANKS FOR\nWATCHING', fontSize: 68, textColor: '#ffffff', bgColor: 'rgba(0,0,0,0.55)', strokeColor: '#8b5cf6', strokeWidth: 2, shadowBlur: 16, transitionIn: 'slide-down' },
        { name: 'Intro Callout', text: 'TOP 10\nMOMENTS', fontSize: 64, textColor: '#fbbf24', strokeColor: '#000000', strokeWidth: 3, shadowColor: 'rgba(0,0,0,0.9)', shadowBlur: 20, transitionIn: 'scale-fade' },
        { name: '3D Title', text: 'YOUR TITLE', fontSize: 92, fontWeight: '800', letterSpacing: 4, textDepth: 34, textDepthColor: '#1e3a8a', glow: 0, glowColor: '#60a5fa', shadowColor: 'rgba(59,130,246,0.6)', shadowBlur: 26, transitionIn: 'zoom-in' },
        { name: '3D Feature Word', text: 'KEYFRAMES', fontSize: 120, fontWeight: '800', letterSpacing: 6, textDepth: 32, textDepthColor: '#1e3a8a', glow: 0, glowColor: '#60a5fa', shadowColor: 'rgba(96,165,250,0.6)', shadowBlur: 34, transitionIn: 'zoom-in' },
        { name: '3D Neon Word', text: 'NEON', fontSize: 100, fontWeight: '800', letterSpacing: 8, textDepth: 26, textDepthColor: '#155e75', glow: 0, glowColor: '#22d3ee', shadowColor: 'rgba(34,211,238,0.8)', shadowBlur: 30, transitionIn: 'blur-in' },
      ];
    }

    _renderTextTemplates() {
      for (const t of this._textTemplates()) {
        const card = document.createElement('div');
        card.className = 'asset-card';
        card.draggable = true;
        card.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/json', JSON.stringify(Object.assign({ kind: 'textTemplate' }, t)));
          e.dataTransfer.effectAllowed = 'copy';
        });
        card.innerHTML = `
          <div class="text-template-preview" style="background:${t.bgColor || 'linear-gradient(135deg,#1e293b,#0f172a)'}">
            <span style="font-size:${Math.max(8, Math.round((t.fontSize || 60) / 3.2))}px;font-weight:700;color:${t.textColor || '#ffffff'}">${t.text.replace(/\n/g, '<br>')}</span>
          </div>
          <div class="asset-info">
            <div class="asset-name" title="${t.name}">${t.name}</div>
            <div class="asset-meta">TEXT TEMPLATE</div>
          </div>
          <div class="asset-actions">
            <button class="btn-asset-add" title="Add to timeline">+</button>
          </div>
        `;
        card.querySelector('.btn-asset-add').addEventListener('click', () => this._addTextTemplate(t));
        this.assetList.appendChild(card);
      }
    }

    _addTextTemplate(t) {
      this.project.addClip(textTemplateClip(t, this.project.videoTracks[0]?.id, this.project.currentTime), false);
    }

    // ===== Sample tab: premade "effect video" templates =====
    // Each def is a full text-clip recipe: styled text over a designed gradient
    // background, with entrance & exit transitions so it plays like a finished
    // animated title card. Dropped/added like any clip, then fully editable.

    _sampleEffects() {
      return [
        {
          name: 'Epic Intro', text: 'EPIC\nINTRO', duration: 6.5,
          fontFamily: 'Anton, sans-serif', fontWeight: '400', fontSize: 175,
          textColor: '#ffffff', bgAngle: 135, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#0b1030' }, { offset: 0.55, color: '#312e81' }, { offset: 1, color: '#7c3aed' },
          ],
          shadowColor: 'rgba(139,92,246,0.75)', shadowBlur: 46,
          transitionIn: 'zoom-in', transitionInDuration: 0.85, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.55, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Neon Nights', text: 'NEON NIGHTS', duration: 6,
          fontFamily: 'Orbitron, sans-serif', fontWeight: '700', fontSize: 112, letterSpacing: 8,
          textColor: '#a5f3fc', bgAngle: 135, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#020617' }, { offset: 0.55, color: '#0b3a57' }, { offset: 1, color: '#0e7490' },
          ],
          shadowColor: 'rgba(34,211,238,0.9)', shadowBlur: 30, glow: 22, glowColor: '#22d3ee',
          transitionIn: 'blur-in', transitionInDuration: 0.9, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.5, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Bold Callout', text: "DON'T\nMISS THIS", duration: 5.5,
          fontFamily: 'Anton, sans-serif', fontWeight: '400', fontSize: 160,
          textColor: '#ffffff', bgAngle: 135, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#7f1d1d' }, { offset: 0.5, color: '#dc2626' }, { offset: 1, color: '#f59e0b' },
          ],
          shadowColor: 'rgba(0,0,0,0.8)', shadowBlur: 24, strokeColor: '#450a0a', strokeWidth: 2,
          transitionIn: 'drop-in', transitionInDuration: 0.85, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.5, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Retro Sunset', text: 'SUMMER\nNIGHTS', duration: 6,
          fontFamily: 'Bebas Neue, sans-serif', fontWeight: '400', fontSize: 170,
          textColor: '#ffedd5', bgAngle: 90, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#1a0533' }, { offset: 0.62, color: '#9d174d' }, { offset: 1, color: '#f97316' },
          ],
          shadowColor: 'rgba(76,5,25,0.9)', shadowBlur: 22,
          transitionIn: 'slide-up', transitionInDuration: 0.75, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.55, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Minimal Quote', text: 'LESS IS\nMORE', duration: 6,
          fontFamily: 'Playfair Display, serif', fontWeight: '700', fontSize: 105, letterSpacing: 3,
          textColor: '#0f172a', bgAngle: 135, effectVignette: false,
          bgGradient: [
            { offset: 0, color: '#ffffff' }, { offset: 1, color: '#e2e8f0' },
          ],
          shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0,
          transitionIn: 'fade', transitionInDuration: 0.9, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.5, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Thanks For Watching', text: 'THANKS FOR\nWATCHING', duration: 6.5,
          fontFamily: 'Poppins, sans-serif', fontWeight: '800', fontSize: 118, letterSpacing: 2,
          textColor: '#ffffff', bgAngle: 135, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#042f2e' }, { offset: 0.5, color: '#134e4a' }, { offset: 1, color: '#0f172a' },
          ],
          shadowColor: 'rgba(0,0,0,0.85)', shadowBlur: 22,
          transitionIn: 'scale-fade', transitionInDuration: 0.85, transitionInEasing: 'ease-out',
          transitionOut: 'zoom-out', transitionOutDuration: 0.6, transitionOutEasing: 'ease-in-out',
        },
        {
          name: '3D Title Card', text: 'EDIT ON GO', duration: 4,
          fontFamily: 'Inter, sans-serif', fontWeight: '800', fontSize: 150, letterSpacing: 6,
          textColor: '#ffffff', bgAngle: 155, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#020617' }, { offset: 0.55, color: '#1e3a8a' }, { offset: 1, color: '#312e81' },
          ],
          shadowColor: 'rgba(59,130,246,0.6)', shadowBlur: 46, glow: 0, glowColor: '#60a5fa', textDepth: 38, textDepthColor: '#1e3a8a',
          transitionIn: 'zoom-in', transitionInDuration: 0.8, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.45, transitionOutEasing: 'ease-in-out',
        },
        {
          name: '3D Feature Card', text: 'KEYFRAMES', duration: 3.5,
          fontFamily: 'Inter, sans-serif', fontWeight: '800', fontSize: 148, letterSpacing: 6,
          textColor: '#ffffff', bgAngle: 150, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#020617' }, { offset: 0.55, color: '#1e3a8a' }, { offset: 1, color: '#0284c7' },
          ],
          shadowColor: 'rgba(96,165,250,0.6)', shadowBlur: 44, glow: 0, glowColor: '#60a5fa', textDepth: 34, textDepthColor: '#1e3a8a',
          transitionIn: 'zoom-in', transitionInDuration: 0.7, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.4, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Gold 3D Card', text: '3D TITLES', duration: 3.5,
          fontFamily: 'Inter, sans-serif', fontWeight: '800', fontSize: 148, letterSpacing: 6,
          textColor: '#fef3c7', bgAngle: 160, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#0c0a09' }, { offset: 0.6, color: '#78350f' }, { offset: 1, color: '#d97706' },
          ],
          shadowColor: 'rgba(251,191,36,0.55)', shadowBlur: 0, glow: 0, glowColor: '#fbbf24', textDepth: 34, textDepthColor: '#150a02',
          transitionIn: 'zoom-in', transitionInDuration: 0.7, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.4, transitionOutEasing: 'ease-in-out',
        },
        {
          name: 'Neon 3D Word', text: 'EXPORT', duration: 3.2,
          fontFamily: 'Orbitron, sans-serif', fontWeight: '700', fontSize: 120, letterSpacing: 10,
          textColor: '#67e8f9', bgAngle: 150, effectVignette: true,
          bgGradient: [
            { offset: 0, color: '#020617' }, { offset: 0.55, color: '#0b3a57' }, { offset: 1, color: '#0e7490' },
          ],
          shadowColor: 'rgba(34,211,238,0.8)', shadowBlur: 40, glow: 0, glowColor: '#22d3ee', textDepth: 26, textDepthColor: '#155e75',
          transitionIn: 'blur-in', transitionInDuration: 0.8, transitionInEasing: 'ease-out',
          transitionOut: 'fade', transitionOutDuration: 0.4, transitionOutEasing: 'ease-in-out',
        },
      ];
    }

    // CSS gradient (matched to the compositor's canvas gradient for the same
    // angle + stops) plus a soft vignette, used for card thumbnails.
    _effectCardBg(def) {
      const stops = [...(def.bgGradient || [{ offset: 0, color: '#0f172a' }, { offset: 1, color: '#1e3a8a' }])]
        .map((s) => ({ offset: clamp(parseFloat(s.offset) || 0, 0, 1), color: s.color }))
        .sort((a, b) => a.offset - b.offset);
      const rad = ((def.bgAngle ?? 135) * Math.PI) / 180;
      const cssDeg = ((Math.atan2(Math.cos(rad), -Math.sin(rad)) * 180) / Math.PI + 360) % 360;
      const parts = stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`);
      const grad = `linear-gradient(${cssDeg.toFixed(1)}deg, ${parts.join(', ')})`;
      return def.effectVignette === false
        ? grad
        : `radial-gradient(120% 130% at 50% 42%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.55) 100%), ${grad}`;
    }

    _renderSampleEffects() {
      const hint = document.createElement('div');
      hint.className = 'asset-meta';
      hint.style.cssText = 'padding:0 2px 2px;line-height:1.4;font-size:11px;';
      hint.textContent = 'Premade animated title cards (custom in/out motion over a designed background). Drag one onto a video track — or press + to add it at the playhead.';
      this.assetList.appendChild(hint);
      for (const d of this._sampleEffects()) {
        const card = document.createElement('div');
        card.className = 'asset-card';
        card.draggable = true;
        card.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/json', JSON.stringify(Object.assign({ kind: 'sampleEffect' }, d)));
          e.dataTransfer.effectAllowed = 'copy';
        });
        const fs = Math.max(6.5, Math.min(10, (d.fontSize || 90) / 13));
        const ls = d.letterSpacing ? Math.max(0, Math.round(d.letterSpacing / 12)) : 0;
        const meta = `${d.duration || 6}s · ${shortTransLabel(d.transitionIn)} in → ${shortTransLabel(d.transitionOut)} out`;
        card.innerHTML = `
          <div class="text-template-preview" style="background:${this._effectCardBg(d)}">
            <span style="display:block;font-size:${fs}px;line-height:1.08;font-weight:${d.fontWeight || 'bold'};font-family:${d.fontFamily || 'Inter, sans-serif'};color:${d.textColor || '#ffffff'};letter-spacing:${ls}px;text-shadow:0 1px 2px rgba(0,0,0,0.55)">${String(d.text || '').replace(/\n/g, '<br>')}</span>
          </div>
          <div class="asset-info">
            <div class="asset-name" title="${d.name}">${d.name}</div>
            <div class="asset-meta">${meta}</div>
          </div>
          <div class="asset-actions">
            <button class="btn-asset-add" title="Add to timeline">+</button>
          </div>
        `;
        card.querySelector('.btn-asset-add').addEventListener('click', () => this._addSampleEffect(d));
        this.assetList.appendChild(card);
      }
    }

    _addSampleEffect(d) {
      this.project.addClip(effectClipFromDict(d, this.project.videoTracks[0]?.id, this.project.currentTime), false);
    }

    render() {
      this.assetList.innerHTML = '';

      if (this.activeTab === 'text') {
        this._renderTextTemplates();
        return;
      }

      if (this.activeTab === 'sample') {
        this._renderSampleEffects();
        return;
      }

      const filtered = [];
      for (const asset of this.project.assets.values()) {
        if (this._assetTab(asset) === this.activeTab) filtered.push(asset);
      }

      if (filtered.length === 0) {
        this.assetList.innerHTML = this._emptyStateFor(this.activeTab);
        const emptySampleBtn = this.assetList.querySelector('#btn-sample-empty');
        if (emptySampleBtn) emptySampleBtn.addEventListener('click', () => this.loadSamplePack());
        return;
      }

      for (const asset of filtered) {
        const card = document.createElement('div');
        card.className = 'asset-card';
        card.draggable = true;
        card.dataset.assetId = asset.id;

        const isVid = asset.type === 'video' || asset.type === 'image' || asset.type === 'background';
        const isRemovable = this._assetTab(asset) === 'import';

        card.innerHTML = `
          <div class="asset-thumb-wrapper">
            ${asset.thumbnailUrl
              ? `<img src="${asset.thumbnailUrl}" class="asset-thumb-img" alt="${asset.name}"/>`
              : `<div class="asset-thumb-placeholder ${asset.type}">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                    <path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/>
                  </svg>
                 </div>`
            }
            <span class="asset-dur-badge">${formatDuration(asset.duration)}</span>
          </div>
          <div class="asset-info">
            <div class="asset-name" title="${asset.name}">${asset.name}</div>
            <div class="asset-meta">${asset.type.toUpperCase()} • ${formatFileSize(asset.fileSize || 0)}</div>
          </div>
          <div class="asset-actions">
            <button class="btn-asset-add" title="Add to timeline">+</button>
            ${isRemovable ? '<button class="btn-asset-delete" title="Remove">✕</button>' : ''}
          </div>
        `;

        card.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/json', JSON.stringify({
            id: asset.id,
            name: asset.name,
            type: asset.type === 'audio' ? 'audio' : 'video',
            duration: asset.duration,
          }));
          e.dataTransfer.effectAllowed = 'copy';
        });

        card.querySelector('.btn-asset-add').addEventListener('click', () => {
          const targetTrack = isVid ? this.project.videoTracks[0]?.id : this.project.audioTracks[0]?.id;
          this.project.addClip({
            assetId: asset.id,
            name: asset.name,
            type: isVid ? TRACK_TYPES.VIDEO : TRACK_TYPES.AUDIO,
            trackId: targetTrack,
            startTime: this.project.currentTime,
            duration: asset.duration,
          }, true);
        });

        const delBtn = card.querySelector('.btn-asset-delete');
        if (delBtn) delBtn.addEventListener('click', () => this.project.removeAsset(asset.id));
        this.assetList.appendChild(card);
      }
    }
  }

  // ==========================================
  // 11. INSPECTOR PANEL (WITH TRANSITION SPEED SPLINES & ROTATION)
  // ==========================================

  class Inspector {
    constructor(container, projectState, compositor) {
      this.container = container;
      this.project = projectState;
      this.compositor = compositor;
      this.activeTab = 'transform';
      this.currentClipId = null;
      this.collapsedSections = new Set(['transition', 'filter', 'visual']);

      this.project.addEventListener('selectionchange', () => {
        const sel = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
        if (sel && sel.type === TRACK_TYPES.TEXT && this.activeTab !== 'text') {
          this.activeTab = 'text';
        }
        this.render();
      });

      this.project.addEventListener('projectchanged', () => {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (activeTag !== 'input' && activeTag !== 'textarea' && activeTag !== 'select') {
          this.render();
        }
      });

      // Live-scrub: update value readouts and ◆ toggle states without rebuilding
      this.project.addEventListener('timeupdate', () => this._updateScrubDisplays());

      // Gizmo/slider edits write values via updateClipProperties, which only
      // dispatches 'clipupdated' — without this the ◆ states and value readouts
      // stay stale (the keyframes ARE written; the UI just never reflected them).
      // Refresh lightweight (never a full rebuild — that would destroy a slider
      // mid-drag). Keyframe editing itself now lives in the KeyframeTimeline panel.
      this.project.addEventListener('clipupdated', () => {
        const clip = this._currentClip();
        if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
        this._updateScrubDisplays();
      });

      this.render();
    }

    _updateScrubDisplays() {
      if (!this.currentClipId) return;
      const clip = this.project.clips.get(this.currentClipId);
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
      const t = this.project.currentTime;
      const av = this.compositor.getAnimatedValues(clip, t);
      const setVal = (id, txt) => {
        const el = this.container.querySelector(id);
        if (el) el.textContent = txt;
      };
      setVal('#val-scale', `${Math.round(av.scale * 100)}%`);
      setVal('#val-posx', `${Math.round(av.positionX)}px`);
      setVal('#val-posy', `${Math.round(av.positionY)}px`);
      setVal('#val-rotation', `${Math.round(av.rotation)}°`);
      this.container.querySelectorAll('.btn-kf').forEach(btn => {
        btn.classList.toggle('active', this._isAtKeyframe(clip, btn.dataset.kfProp));
      });
    }

    _isAtKeyframe(clip, prop) {
      const kfs = this.compositor.getKeyframes(clip, prop);
      if (!kfs.length) return false;
      const local = Math.round((this.project.currentTime - clip.startTime) * 1000) / 1000;
      return kfs.some(k => Math.abs(k.t - local) < 0.0005);
    }

    _toggleKeyframe(clip, prop, silent = false) {
      const t = this.project.currentTime;
      const local = Math.round((t - clip.startTime) * 1000) / 1000;
      if (!clip.keyframes) clip.keyframes = {};
      this.project._lazyCapture();
      const kfs = clip.keyframes[prop];
      let changed = true;
      if (!kfs || kfs.length === 0) {
        clip.keyframes[prop] = [{ t: local, v: this.compositor.getAnimatedValue(clip, prop, t), easing: 'linear' }];
      } else {
        const idx = kfs.findIndex(k => Math.abs(k.t - local) < 0.0005);
        if (idx >= 0) {
          kfs.splice(idx, 1);
          if (kfs.length === 0) delete clip.keyframes[prop];
          changed = true;
        } else {
          kfs.push({ t: local, v: this.compositor.getAnimatedValue(clip, prop, t), easing: 'linear' });
          kfs.sort((a, b) => a.t - b.t);
        }
      }
      if (silent) return changed;
      this.project.saveHistoryState(`Toggle ${prop} keyframe`);
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.renderClipProperties(this.project.clips.get(clip.id));
      return changed;
    }

    toggleAllKeyframes(clip) {
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return false;
      let changed = false;
      for (const prop of ['positionX', 'positionY', 'scale', 'rotation']) {
        if (this._toggleKeyframe(clip, prop, true)) changed = true;
      }
      if (changed) {
        this.project.saveHistoryState('Toggle keyframes');
        this.project.dispatchEvent(new CustomEvent('projectchanged'));
        this.renderClipProperties(this.project.clips.get(clip.id));
      }
      return changed;
    }

    _applyAnimatedEdit(clip, prop, value) {
      this.compositor.setAnimatedValue(clip, prop, value, this.project.currentTime);
      const av = this.compositor.getAnimatedValues(clip, this.project.currentTime);
      this.project.updateClipProperties(clip.id, { positionX: av.positionX, positionY: av.positionY, scale: av.scale, rotation: av.rotation });
      this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: this.project.currentTime } }));
    }

    _kfBtn(prop) {
      const has = this.compositor.getKeyframes(this._currentClip(), prop).length > 0;
      const at = this._isAtKeyframe(this._currentClip(), prop);
      const title = has
        ? (at ? 'Remove keyframe at playhead' : 'Add/update keyframe at playhead')
        : 'Add keyframe at playhead';
      return `<button class="btn-kf ${has ? 'has-kf' : ''} ${at ? 'active' : ''}" data-kf-prop="${prop}" title="${title}" aria-label="${title}">
        <svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor"><path d="M12 1.5l2.7 7.8 7.8 2.7-7.8 2.7L12 22.5l-2.7-7.8-7.8-2.7 7.8-2.7z"/></svg>
      </button>`;
    }

    _resetBtn(prop) {
      const labels = { positionX: 'Pos X', positionY: 'Pos Y', scale: 'Scale', rotation: 'Rotation', opacity: 'Opacity' };
      const label = labels[prop] || prop;
      const def = prop === 'scale' || prop === 'opacity' ? 1 : 0;
      return `<button class="btn-reset-prop" data-reset="${prop}" title="Reset ${label} to default (${def})" aria-label="Reset ${label}">
        <svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
      </button>`;
    }

    _currentClip() {
      return this.currentClipId ? this.project.clips.get(this.currentClipId) : null;
    }

    render() {
      const selectedClip = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
      this.currentClipId = selectedClip ? selectedClip.id : null;
      if (!selectedClip) {
        this.renderProjectSettings();
        return;
      }
      this.renderClipProperties(selectedClip);
    }

    renderProjectSettings() {
      const durationLabel = formatTimecode(this.project.duration, this.project.fps, false);
      this.container.innerHTML = `
        <div class="inspector-panel">
          <div class="inspector-header">
            <div class="inspector-title">Project Info</div>
          </div>
          <div class="inspector-content">
            <div class="inspector-stats-box">
              <div class="stat-item"><span class="stat-num">${this.project.clips.size}</span><span class="stat-lbl">Clips</span></div>
              <div class="stat-item"><span class="stat-num">${this.project.videoTracks.length}</span><span class="stat-lbl">Video</span></div>
              <div class="stat-item"><span class="stat-num">${this.project.audioTracks.length}</span><span class="stat-lbl">Audio</span></div>
            </div>
            <div class="prop-group">
              <label class="prop-label">Length</label>
              <div class="prop-static-val">${durationLabel}</div>
            </div>
            <div class="inspector-hint">⚙ Aspect ratio, resolution & frame rate are in Project Settings — click the gear icon in the top bar.</div>
          </div>
        </div>
      `;
    }

    renderClipProperties(clip) {
      const isText = clip.type === TRACK_TYPES.TEXT;
      const isAudio = clip.type === TRACK_TYPES.AUDIO;
      const isGroup = clip.type === TRACK_TYPES.GROUP;
      const bgAsset = !isGroup && !isText && !isAudio ? this.project.getAsset(clip.assetId) : null;
      const isBg = !!bgAsset && bgAsset.type === 'background';
      const isChromaCapable = !isAudio && !isText && !isGroup && !isBg;
      const ck = clip.chromaKey || { enabled: false, color: '#00ff00', similarity: 40, smoothness: 15, spill: 40 };
      const bgStyle = isBg ? ((clip.bgStyle === 'radial' ? 'linear' : clip.bgStyle) || 'linear') : null;
      const bgStops = isBg ? bgStopsFor(clip, bgAsset) : [];
      const bgSelIdx = isBg ? clamp(this._bgSelIdx || 0, 0, Math.max(0, bgStops.length - 1)) : 0;
      const bgSel = bgStops[bgSelIdx] || bgStops[0] || { offset: 0, color: '#3b82f6' };
      const bgAngle = isBg ? (clip.bgAngle ?? bgAsset.gradientAngle ?? 135) : 0;
      const av = this.compositor.getAnimatedValues(clip, this.project.currentTime);

      const collOpen = (k) => !this.collapsedSections.has(k);
      const transLabels = { none: 'Cut', ...Object.fromEntries(Object.entries(TRANSITION_OPTIONS).filter(([k]) => k !== 'none').map(([k, v]) => [k, v.replace(/ \(.*\)$/, '')])) };
      const blendLabels = { 'source-over':'Normal', screen:'Screen (Glow)', multiply:'Multiply (Darken)', overlay:'Overlay', lighten:'Lighten', darken:'Darken', add:'Add (Screen-Like)', 'color-dodge':'Color Dodge', 'color-burn':'Color Burn', difference:'Difference', exclusion:'Exclusion', 'hard-light':'Hard Light', 'soft-light':'Soft Light', hue:'Hue', color:'Color' };
      const transInLbl = transLabels[clip.transitionIn] || 'Cut';
      const transOutLbl = transLabels[clip.transitionOut] || 'Cut';
      const transOptsHtml = (cur) => Object.entries(TRANSITION_OPTIONS).map(([k, lbl]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${lbl}</option>`).join('');
      // Cross ("connect") transition — stored on the LATER clip of a pair.
      const crossPred = !isAudio && !isGroup ? this.project.getCrossPredecessor(clip) : null;
      const crossSucc = !isAudio && !isGroup ? this.project.getCrossSuccessor(clip) : null;
      const crossPartner = crossPred || crossSucc;
      const crossTargetClip = crossSucc || clip;
      const crossTargetId = crossTargetClip.id;
      const xt = crossTargetClip.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out' };
      const transSummary = `${transInLbl} → ${transOutLbl}${crossPartner && xt.type !== 'none' ? ` · ${CROSS_TRANSITION_OPTIONS[xt.type] || xt.type}` : ''}`;
      const crossOptsHtml = Object.entries(CROSS_TRANSITION_OPTIONS).map(([k, lbl]) => `<option value="${k}" ${xt.type === k ? 'selected' : ''}>${lbl}</option>`).join('');
      const colorableIn = COLORABLE_TRANSITIONS.has(clip.transitionIn);
      const colorableOut = COLORABLE_TRANSITIONS.has(clip.transitionOut);
      const colorableCross = !!crossPartner && xt.type !== 'none' && COLORABLE_TRANSITIONS.has(xt.type);
      const strokeHex = /^#[0-9a-fA-F]{6}$/.test(clip.strokeColor || '') ? clip.strokeColor : '#000000';
      const filterDefaults = { brightness: 100, contrast: 100, saturation: 100, blur: 0, sepia: 0, grayscale: 0, hueRotate: 0, invert: 0, glow: 0, shakeAmp: 0 };
      const filterActiveCount = Object.keys(filterDefaults).filter(p => (clip[p] ?? filterDefaults[p]) !== filterDefaults[p]).length;
      const filterSummary = filterActiveCount > 0 ? `${filterActiveCount} active` : 'All default';
      const visualSummary = blendLabels[clip.blendMode] || 'Normal';
      const FILTER_PRESETS = {
        normal: { label: 'Normal', values: { brightness: 100, contrast: 100, saturation: 100, blur: 0, sepia: 0, grayscale: 0, hueRotate: 0, invert: 0 } },
        warm: { label: 'Warm', values: { brightness: 106, contrast: 102, saturation: 122, blur: 0, sepia: 16, grayscale: 0, hueRotate: -10, invert: 0 } },
        cool: { label: 'Cool', values: { brightness: 102, contrast: 105, saturation: 112, blur: 0, sepia: 0, grayscale: 0, hueRotate: 14, invert: 0 } },
        noir: { label: 'Noir / B&W', values: { brightness: 92, contrast: 128, saturation: 0, blur: 0, sepia: 0, grayscale: 96, hueRotate: 0, invert: 0 } },
        vintage: { label: 'Vintage / Faded', values: { brightness: 108, contrast: 90, saturation: 82, blur: 0, sepia: 32, grayscale: 0, hueRotate: -8, invert: 0 } },
        cyberpunk: { label: 'Cyberpunk / Neon', values: { brightness: 106, contrast: 122, saturation: 142, blur: 0, sepia: 0, grayscale: 0, hueRotate: 32, invert: 0 } },
        dreamy: { label: 'Dreamy / Soft', values: { brightness: 110, contrast: 92, saturation: 110, blur: 1.6, sepia: 8, grayscale: 0, hueRotate: 0, invert: 0 } },
        pop: { label: 'Crisp / Pop', values: { brightness: 105, contrast: 115, saturation: 130, blur: 0, sepia: 0, grayscale: 0, hueRotate: 0, invert: 0 } },
        vhs: { label: 'VHS / Retro', values: { brightness: 102, contrast: 110, saturation: 92, blur: 0.4, sepia: 26, grayscale: 0, hueRotate: -16, invert: 0 } },
        custom: { label: 'Custom (Manual)', values: null },
      };

      if (isAudio) this.activeTab = 'audio';
      else if (isText && this.activeTab !== 'text' && this.activeTab !== 'transform' && this.activeTab !== 'effects') {
        this.activeTab = 'text';
      }

      this.container.innerHTML = `
        <div class="inspector-panel">
          <div class="inspector-header">
            <div class="inspector-title">
              <span class="clip-dot" style="background: ${clip.color}"></span>
              <input type="text" class="clip-rename-input" id="clip-name-input" value="${clip.name}"/>
            </div>
            <span class="clip-type-pill ${clip.type}">${clip.type.toUpperCase()}</span>
          </div>

          <!-- SUB-TABS NAVIGATION -->
          <div class="inspector-subtabs">
            ${!isAudio ? `
              <button class="inspector-subtab ${this.activeTab === 'transform' ? 'active' : ''}" data-tab="transform">Transform</button>
            ` : ''}
            ${isText ? `
              <button class="inspector-subtab ${this.activeTab === 'text' ? 'active' : ''}" data-tab="text">Text / Font</button>
            ` : ''}
            ${!isAudio ? `
              <button class="inspector-subtab ${this.activeTab === 'effects' ? 'active' : ''}" data-tab="effects">Effects</button>
            ` : ''}
            ${isChromaCapable ? `
              <button class="inspector-subtab ${this.activeTab === 'color' ? 'active' : ''}" data-tab="color">Color</button>
            ` : ''}
            ${!isText && !isGroup ? `
            <button class="inspector-subtab ${this.activeTab === 'audio' ? 'active' : ''}" data-tab="audio">Audio</button>
            ` : ''}
          </div>

          <div class="inspector-content">
            <!-- TAB 1: TRANSFORM -->
            <div id="subtab-transform" style="display: ${this.activeTab === 'transform' ? 'flex' : 'none'}; flex-direction: column; gap: 12px;">
              <div class="inspector-section-label">Timing</div>
              <div class="prop-group-grid">
                <div class="prop-group">
                  <label class="prop-label">Start Time</label>
                  <div class="prop-static-val">${formatTimecode(clip.startTime, this.project.fps, false)}</div>
                </div>
                <div class="prop-group">
                  <label class="prop-label">Duration</label>
                  <div class="prop-static-val">${formatDuration(clip.duration)}</div>
                </div>
              </div>

              ${isGroup ? `
              <div class="inspector-group-note">🧩 Composite group of <strong>${clip.childIds ? clip.childIds.length : 0} clips</strong>. Every child keeps its own transitions, keyframes, transforms and effects — the settings below apply to the whole group as one layer.</div>
              ` : ''}

              <div class="inspector-section-label">Position</div>
              <div class="prop-group-grid">
                <div class="prop-group">
                  <div class="prop-label-row"><label class="prop-label">Pos X</label><span class="prop-val-group"><span class="prop-val-display" id="val-posx">${Math.round(av.positionX)}px</span>${this._kfBtn('positionX')}${this._resetBtn('positionX')}</span></div>
                  <input type="range" class="prop-slider" id="slider-posx" min="-960" max="960" step="5" value="${av.positionX}"/>
                </div>
                <div class="prop-group">
                  <div class="prop-label-row"><label class="prop-label">Pos Y</label><span class="prop-val-group"><span class="prop-val-display" id="val-posy">${Math.round(av.positionY)}px</span>${this._kfBtn('positionY')}${this._resetBtn('positionY')}</span></div>
                  <input type="range" class="prop-slider" id="slider-posy" min="-540" max="540" step="5" value="${av.positionY}"/>
                </div>
              </div>

              <div class="prop-group">
                <label class="prop-label">PiP / Corner Presets</label>
                <div class="pip-presets-grid">
                  <button class="btn-pip" data-pos="top-left">Top-L</button>
                  <button class="btn-pip" data-pos="top-right">Top-R</button>
                  <button class="btn-pip" data-pos="center">Center</button>
                  <button class="btn-pip" data-pos="bottom-left">Bot-L</button>
                  <button class="btn-pip" data-pos="bottom-right">Bot-R</button>
                </div>
              </div>

              <div class="inspector-section-label">Size &amp; Rotation</div>
              <div class="prop-group-grid">
                <div class="prop-group">
                  <div class="prop-label-row"><label class="prop-label">Scale</label><span class="prop-val-group"><span class="prop-val-display" id="val-scale">${Math.round(av.scale * 100)}%</span>${this._kfBtn('scale')}${this._resetBtn('scale')}</span></div>
                  <input type="range" class="prop-slider" id="slider-scale" min="0.1" max="3.0" step="0.05" value="${av.scale}"/>
                </div>
                <div class="prop-group">
                  <div class="prop-label-row"><label class="prop-label">Rotation</label><span class="prop-val-group"><span class="prop-val-display" id="val-rotation">${Math.round(av.rotation)}°</span>${this._kfBtn('rotation')}${this._resetBtn('rotation')}</span></div>
                  <input type="range" class="prop-slider" id="slider-rotation" min="-180" max="180" step="1" value="${av.rotation}"/>
                </div>
              </div>

              <div class="inspector-section-label">Opacity</div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Opacity</label><span class="prop-val-group"><span class="prop-val-display" id="val-opacity">${Math.round((clip.opacity ?? 1) * 100)}%</span>${this._resetBtn('opacity')}</span></div>
                <input type="range" class="prop-slider" id="slider-opacity" min="0" max="1" step="0.02" value="${clip.opacity ?? 1}"/>
              </div>

              <div class="inspector-hint">◆ Keyframes are edited in the <b>Keyframe Timeline</b> — click the ◆ button in the timeline toolbar to open it above the clip.</div>

              ${isBg ? `
              <div class="inspector-section-label">Background</div>
              <div class="prop-group">
                <label class="prop-label">Style</label>
                <select class="prop-select" id="select-bg-style">
                  <option value="solid" ${bgStyle === 'solid' ? 'selected' : ''}>Solid Color</option>
                  <option value="linear" ${bgStyle === 'linear' ? 'selected' : ''}>Linear Gradient</option>
                </select>
              </div>
              ${bgStyle === 'solid' ? `
              <div class="prop-group">
                <label class="prop-label">Color</label>
                <input type="color" class="prop-color-input" id="input-bg-color-a" value="${bgStops[0].color}"/>
              </div>
              ` : `
              <div class="prop-group">
                <label class="prop-label">Gradient Colors</label>
                <div class="bg-gradient-bar" id="bg-gradient-bar"></div>
                <div class="bg-gradient-toolbar">
                  <div class="bg-stop-swatches" id="bg-stop-swatches"></div>
                  <div class="bg-gradient-actions">
                    <button type="button" class="btn-bg-action" id="btn-bg-add-stop" title="Add a color stop">+ Color</button>
                    <button type="button" class="btn-bg-action danger" id="btn-bg-remove-stop" title="Remove selected stop">−</button>
                  </div>
                </div>
                <div class="prop-group-grid">
                  <div class="prop-group">
                    <label class="prop-label">Selected Color</label>
                    <input type="color" class="prop-color-input" id="input-bg-stop-color" value="${bgSel.color}"/>
                  </div>
                  <div class="prop-group">
                    <div class="prop-label-row"><label class="prop-label">Position</label><span class="prop-val-display" id="val-bg-stop-offset">${Math.round(bgSel.offset * 100)}%</span></div>
                    <input type="range" class="prop-slider" id="slider-bg-stop-offset" min="0" max="100" step="1" value="${Math.round(bgSel.offset * 100)}"/>
                  </div>
                </div>
              </div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Angle</label><span class="prop-val-display" id="val-bg-angle">${Math.round(bgAngle)}°</span></div>
                <input type="range" class="prop-slider" id="slider-bg-angle" min="0" max="360" step="1" value="${Math.round(bgAngle)}"/>
              </div>
              `}
              ` : ''}
            </div>

            <!-- TAB 2: TEXT & TYPOGRAPHY -->
            ${isText ? `
              <div id="subtab-text" style="display: ${this.activeTab === 'text' ? 'flex' : 'none'}; flex-direction: column; gap: 8px;">
                <div class="inspector-section-label">Text</div>
                <div class="prop-group">
                  <textarea class="prop-textarea" id="input-text-content" placeholder="Enter text here...">${clip.text || ''}</textarea>
                </div>

                <div class="inspector-section-label">Font</div>
                <div class="prop-group">
                  <label class="prop-label">Font Family</label>
                  <select class="prop-select" id="select-font-family">
                    ${FONTS.map(f => `<option value="${f}" style="font-family:${f}" ${clip.fontFamily === f ? 'selected' : ''}>${f.split(',')[0]}</option>`).join('')}
                  </select>
                </div>

                <div class="prop-group-grid">
                  <div class="prop-group">
                    <div class="prop-label-row"><label class="prop-label">Font Size</label><span class="prop-val-display" id="val-font-size">${clip.fontSize || 56}px</span></div>
                    <input type="range" class="prop-slider" id="slider-font-size" min="16" max="160" step="2" value="${clip.fontSize || 56}"/>
                  </div>
                  <div class="prop-group">
                    <label class="prop-label">Font Weight</label>
                    <select class="prop-select" id="select-font-weight">
                      <option value="bold" ${clip.fontWeight === 'bold' ? 'selected' : ''}>Bold</option>
                      <option value="800" ${clip.fontWeight === '800' ? 'selected' : ''}>Extra Bold</option>
                      <option value="normal" ${clip.fontWeight === 'normal' ? 'selected' : ''}>Normal</option>
                    </select>
                  </div>
                </div>

                <div class="inspector-section-label">Style</div>
                <div class="prop-group-grid">
                  <div class="prop-group">
                    <label class="prop-label">Text Color</label>
                    <input type="color" class="prop-color-picker" id="input-text-color" value="${clip.textColor || '#ffffff'}"/>
                  </div>
                  <div class="prop-group">
                    <label class="prop-label">Outline Color</label>
                    <input type="color" class="prop-color-picker" id="input-stroke-color" value="${strokeHex}"/>
                  </div>
                </div>

                <div class="prop-group-grid">
                  <div class="prop-group">
                    <div class="prop-label-row"><label class="prop-label">Stroke</label><span class="prop-val-display" id="val-stroke">${clip.strokeWidth || 0}px</span></div>
                    <input type="range" class="prop-slider" id="slider-stroke" min="0" max="10" step="1" value="${clip.strokeWidth || 0}"/>
                  </div>
                  <div class="prop-group">
                    <div class="prop-label-row"><label class="prop-label">Glow</label><span class="prop-val-display" id="val-shadow">${clip.shadowBlur || 0}px</span></div>
                    <input type="range" class="prop-slider" id="slider-shadow" min="0" max="30" step="1" value="${clip.shadowBlur || 0}"/>
                  </div>
                </div>

                <div class="inspector-section-label">3D Extrude</div>
                <div class="prop-group-grid">
                  <div class="prop-group">
                    <div class="prop-label-row"><label class="prop-label">Depth</label><span class="prop-val-display" id="val-text-depth">${clip.textDepth || 0}px</span></div>
                    <input type="range" class="prop-slider" id="slider-text-depth" min="0" max="60" step="2" value="${clip.textDepth || 0}"/>
                  </div>
                  <div class="prop-group">
                    <label class="prop-label">Depth Color</label>
                    <input type="color" class="prop-color-picker" id="input-text-depth-color" value="${toHexColor(clip.textDepthColor || '#1e293b')}"/>
                  </div>
                </div>
                <span class="prop-hint">Extrudes the text with a 3D side wall (0 = flat). Pick a depth color, or leave the picker on the dark default — the face is auto top-lit.</span>

                <div class="prop-group-grid">
                  <div class="prop-group">
                    <label class="prop-label">Alignment</label>
                    <div class="align-buttons-row">
                      <button class="btn-align ${clip.textAlign === 'left' ? 'active' : ''}" data-align="left">Left</button>
                      <button class="btn-align ${(clip.textAlign || 'center') === 'center' ? 'active' : ''}" data-align="center">Center</button>
                      <button class="btn-align ${clip.textAlign === 'right' ? 'active' : ''}" data-align="right">Right</button>
                    </div>
                  </div>
                  <div class="prop-group">
                    <label class="prop-label">Banner Box</label>
                    <select class="prop-select" id="select-bg-box">
                      <option value="transparent" ${clip.bgColor === 'transparent' ? 'selected' : ''}>Transparent (Default)</option>
                      <option value="rgba(0,0,0,0.5)" ${clip.bgColor === 'rgba(0,0,0,0.5)' ? 'selected' : ''}>Dark (50%)</option>
                      <option value="rgba(0,0,0,0.85)" ${clip.bgColor === 'rgba(0,0,0,0.85)' ? 'selected' : ''}>Black Box</option>
                      <option value="rgba(59,130,246,0.6)" ${clip.bgColor === 'rgba(59,130,246,0.6)' ? 'selected' : ''}>Blue Box</option>
                      <option value="rgba(239,68,68,0.6)" ${clip.bgColor === 'rgba(239,68,68,0.6)' ? 'selected' : ''}>Red Banner</option>
                    </select>
                  </div>
                </div>
              </div>
            ` : ''}

            <!-- TAB 3: EFFECTS & BLENDING & EXTENDED TRANSITIONS -->
            ${!isAudio ? `
              <div id="subtab-effects" style="display: ${this.activeTab === 'effects' ? 'flex' : 'none'}; flex-direction: column; gap: 12px;">

                <div class="inspector-collapse ${collOpen('transition') ? 'open' : ''}">
                  <button type="button" class="inspector-collapse-header" data-collapse="transition">
                    <svg class="collapse-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    <span class="collapse-title">Transition</span>
                    <span class="collapse-summary">${transSummary}</span>
                  </button>
                  <div class="inspector-collapse-body" ${collOpen('transition') ? '' : 'style="display: none;"'}>

                    <!-- Transition In -->
                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <label class="prop-label">Transition In</label>
                        <select class="prop-select" id="select-trans-in">
                          ${transOptsHtml(clip.transitionIn)}
                        </select>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">In Duration</label><span class="prop-val-display" id="val-transin-dur">${clip.transitionInDuration || 0.5}s</span></div>
                        <input type="range" class="prop-slider" id="slider-transin-dur" min="0.1" max="3.0" step="0.1" value="${clip.transitionInDuration || 0.5}"/>
                      </div>
                    </div>

                    <div class="prop-group">
                      <label class="prop-label">Transition In Speed Curve (Spline)</label>
                      <select class="prop-select" id="select-transin-easing">
                        <option value="ease-in-out" ${(clip.transitionInEasing || 'ease-in-out') === 'ease-in-out' ? 'selected' : ''}>Smooth Spline (Ease In-Out)</option>
                        <option value="ease-out" ${clip.transitionInEasing === 'ease-out' ? 'selected' : ''}>Ease Out (Smooth Decel)</option>
                        <option value="ease-in" ${clip.transitionInEasing === 'ease-in' ? 'selected' : ''}>Ease In (Smooth Accel)</option>
                        <option value="smoothstep" ${clip.transitionInEasing === 'smoothstep' ? 'selected' : ''}>Smoothstep Bezier</option>
                        <option value="bounce" ${clip.transitionInEasing === 'bounce' ? 'selected' : ''}>Bounce Spline</option>
                        <option value="elastic" ${clip.transitionInEasing === 'elastic' ? 'selected' : ''}>Elastic Overshoot</option>
                        <option value="linear" ${clip.transitionInEasing === 'linear' ? 'selected' : ''}>Linear (Constant)</option>
                      </select>
                    </div>

                    ${colorableIn ? `
                    <div class="prop-group">
                      <div class="prop-label-row"><label class="prop-label">FX Color — <span style="font-weight: 400">${transLabels[clip.transitionIn] || clip.transitionIn} (in)</span></label></div>
                      <input type="color" class="prop-color-input" id="input-transin-color" value="${transColorHex(clip.transitionInColor, clip.transitionIn)}"/>
                      <span class="prop-hint">Accent color for this transition (used by Flash, Lightning, Fire &amp; Glitch).</span>
                    </div>
                    ` : ''}

                    <!-- Transition Out -->
                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <label class="prop-label">Transition Out</label>
                        <select class="prop-select" id="select-trans-out">
                          ${transOptsHtml(clip.transitionOut)}
                        </select>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Out Duration</label><span class="prop-val-display" id="val-transout-dur">${clip.transitionOutDuration || 0.5}s</span></div>
                        <input type="range" class="prop-slider" id="slider-transout-dur" min="0.1" max="3.0" step="0.1" value="${clip.transitionOutDuration || 0.5}"/>
                      </div>
                    </div>

                    <div class="prop-group">
                      <label class="prop-label">Transition Out Speed Curve (Spline)</label>
                      <select class="prop-select" id="select-transout-easing">
                        <option value="ease-in-out" ${(clip.transitionOutEasing || 'ease-in-out') === 'ease-in-out' ? 'selected' : ''}>Smooth Spline (Ease In-Out)</option>
                        <option value="ease-out" ${clip.transitionOutEasing === 'ease-out' ? 'selected' : ''}>Ease Out (Smooth Decel)</option>
                        <option value="ease-in" ${clip.transitionOutEasing === 'ease-in' ? 'selected' : ''}>Ease In (Smooth Accel)</option>
                        <option value="smoothstep" ${clip.transitionOutEasing === 'smoothstep' ? 'selected' : ''}>Smoothstep Bezier</option>
                        <option value="bounce" ${clip.transitionOutEasing === 'bounce' ? 'selected' : ''}>Bounce Spline</option>
                        <option value="elastic" ${clip.transitionOutEasing === 'elastic' ? 'selected' : ''}>Elastic Overshoot</option>
                        <option value="linear" ${clip.transitionOutEasing === 'linear' ? 'selected' : ''}>Linear (Constant)</option>
                      </select>
                    </div>

                    ${colorableOut ? `
                    <div class="prop-group">
                      <div class="prop-label-row"><label class="prop-label">FX Color — <span style="font-weight: 400">${transLabels[clip.transitionOut] || clip.transitionOut} (out)</span></label></div>
                      <input type="color" class="prop-color-input" id="input-transout-color" value="${transColorHex(clip.transitionOutColor, clip.transitionOut)}"/>
                      <span class="prop-hint">Accent color for this transition (used by Flash, Lightning, Fire &amp; Glitch).</span>
                    </div>
                    ` : ''}

                    ${crossPartner ? `
                    <div class="cross-inspector">
                      <div class="cross-inspector-title">Connect to ${crossPred ? 'previous' : 'next'} clip</div>
                      <div class="prop-group">
                        <label class="prop-label">Cross transition with “${crossPartner.name}”</label>
                        <select class="prop-select" id="select-cross-type">
                          <option value="none" ${xt.type === 'none' ? 'selected' : ''}>✕ None (Hard Cut)</option>
                          ${crossOptsHtml}
                        </select>
                        <span class="prop-hint">Spans the boundary between “${crossPartner.name}” and “${clip.name}” — both play together through it.</span>
                      </div>
                      <div class="prop-group-grid">
                        <div class="prop-group">
                          <div class="prop-label-row"><label class="prop-label">Cross Duration</label><span class="prop-val-display" id="val-cross-dur">${(xt.duration || 0.5).toFixed(1)}s</span></div>
                          <input type="range" class="prop-slider" id="slider-cross-dur" min="0.1" max="3.0" step="0.1" value="${xt.duration || 0.5}"/>
                        </div>
                        <div class="prop-group">
                          <label class="prop-label">Speed Curve</label>
                          <select class="prop-select" id="select-cross-easing">
                            <option value="ease-in-out" ${(xt.easing || 'ease-in-out') === 'ease-in-out' ? 'selected' : ''}>Smooth (Ease In-Out)</option>
                            <option value="ease-out" ${xt.easing === 'ease-out' ? 'selected' : ''}>Ease Out</option>
                            <option value="ease-in" ${xt.easing === 'ease-in' ? 'selected' : ''}>Ease In</option>
                            <option value="smoothstep" ${xt.easing === 'smoothstep' ? 'selected' : ''}>Smoothstep</option>
                            <option value="bounce" ${xt.easing === 'bounce' ? 'selected' : ''}>Bounce</option>
                            <option value="elastic" ${xt.easing === 'elastic' ? 'selected' : ''}>Elastic</option>
                            <option value="linear" ${xt.easing === 'linear' ? 'selected' : ''}>Linear</option>
                          </select>
                        </div>
                      </div>
                      ${colorableCross ? `
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">FX Color — <span style="font-weight: 400">${CROSS_TRANSITION_OPTIONS[xt.type] || xt.type} (cross)</span></label></div>
                        <input type="color" class="prop-color-input" id="input-cross-color" value="${transColorHex(xt.color, xt.type)}"/>
                        <span class="prop-hint">Accent color for this cross-transition (Flash / Lightning / Fire / Glitch).</span>
                      </div>
                      ` : ''}
                    </div>
                    ` : `
                    <div class="prop-hint cross-inspector-hint">💡 <strong>Connect transitions:</strong> place two clips flush together on this track, then come back here — or click the <strong>◆ badge on the timeline</strong> between them — to blend the boundary (dissolve, push, wipe, iris…).</div>
                    `}

                  </div>
                </div>

                <div class="inspector-collapse ${collOpen('filter') ? 'open' : ''}">
                  <button type="button" class="inspector-collapse-header" data-collapse="filter">
                    <svg class="collapse-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    <span class="collapse-title">Filter / Effect</span>
                    <span class="collapse-summary">${filterSummary}</span>
                  </button>
                  <div class="inspector-collapse-body" ${collOpen('filter') ? '' : 'style="display: none;"'}>

                    <div class="prop-group">
                      <label class="prop-label">Quick Style Preset</label>
                      <select class="prop-select" id="select-preset">
                        ${Object.entries(FILTER_PRESETS).map(([k, p]) => `<option value="${k}" ${(clip.filterPreset || 'normal') === k ? 'selected' : ''}>${p.label}</option>`).join('')}
                      </select>
                      <span class="prop-hint">Pick a look, then fine-tune it with the sliders below.</span>
                    </div>

                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Brightness</label><span class="prop-val-display" id="val-brightness">${clip.brightness ?? 100}%</span></div>
                        <input type="range" class="prop-slider" id="slider-brightness" min="50" max="200" step="5" value="${clip.brightness ?? 100}"/>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Contrast</label><span class="prop-val-display" id="val-contrast">${clip.contrast ?? 100}%</span></div>
                        <input type="range" class="prop-slider" id="slider-contrast" min="50" max="200" step="5" value="${clip.contrast ?? 100}"/>
                      </div>
                    </div>

                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Saturation</label><span class="prop-val-display" id="val-sat">${clip.saturation ?? 100}%</span></div>
                        <input type="range" class="prop-slider" id="slider-sat" min="0" max="200" step="5" value="${clip.saturation ?? 100}"/>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Blur</label><span class="prop-val-display" id="val-blur">${clip.blur ?? 0}px</span></div>
                        <input type="range" class="prop-slider" id="slider-blur" min="0" max="20" step="1" value="${clip.blur ?? 0}"/>
                      </div>
                    </div>

                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Sepia</label><span class="prop-val-display" id="val-sepia">${clip.sepia ?? 0}%</span></div>
                        <input type="range" class="prop-slider" id="slider-sepia" min="0" max="100" step="5" value="${clip.sepia ?? 0}"/>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Grayscale</label><span class="prop-val-display" id="val-gray">${clip.grayscale ?? 0}%</span></div>
                        <input type="range" class="prop-slider" id="slider-gray" min="0" max="100" step="5" value="${clip.grayscale ?? 0}"/>
                      </div>
                    </div>

                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Hue Shift</label><span class="prop-val-display" id="val-hue">${clip.hueRotate ?? 0}°</span></div>
                        <input type="range" class="prop-slider" id="slider-hue" min="0" max="360" step="5" value="${clip.hueRotate ?? 0}"/>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Invert</label><span class="prop-val-display" id="val-invert">${clip.invert ?? 0}%</span></div>
                        <input type="range" class="prop-slider" id="slider-invert" min="0" max="100" step="5" value="${clip.invert ?? 0}"/>
                      </div>
                    </div>

                    <div class="inspector-section-label">Glow</div>
                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Glow Strength</label><span class="prop-val-display" id="val-glow">${clip.glow ?? 0}px</span></div>
                        <input type="range" class="prop-slider" id="slider-glow" min="0" max="60" step="1" value="${clip.glow ?? 0}"/>
                      </div>
                      <div class="prop-group">
                        <label class="prop-label">Glow Color</label>
                        <input type="color" class="prop-color-input" id="input-glow-color" value="${clip.glowColor || '#ffffff'}"/>
                      </div>
                    </div>

                    <div class="inspector-section-label">Shake</div>
                    <div class="prop-group-grid">
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Shake Amount</label><span class="prop-val-display" id="val-shake">${clip.shakeAmp ?? 0}px</span></div>
                        <input type="range" class="prop-slider" id="slider-shake" min="0" max="50" step="1" value="${clip.shakeAmp ?? 0}"/>
                      </div>
                      <div class="prop-group">
                        <div class="prop-label-row"><label class="prop-label">Shake Speed</label><span class="prop-val-display" id="val-shake-speed">${clip.shakeSpeed ?? 4}×</span></div>
                        <input type="range" class="prop-slider" id="slider-shake-speed" min="1" max="12" step="0.5" value="${clip.shakeSpeed ?? 4}"/>
                      </div>
                    </div>

                  </div>
                </div>

                <div class="inspector-collapse ${collOpen('visual') ? 'open' : ''}">
                  <button type="button" class="inspector-collapse-header" data-collapse="visual">
                    <svg class="collapse-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    <span class="collapse-title">Visual Effect</span>
                    <span class="collapse-summary">${visualSummary}</span>
                  </button>
                  <div class="inspector-collapse-body" ${collOpen('visual') ? '' : 'style="display: none;"'}>

                    <div class="prop-group">
                      <label class="prop-label">Blend Mode</label>
                      <select class="prop-select" id="select-blend">
                        <option value="source-over" ${clip.blendMode === 'source-over' ? 'selected' : ''}>Normal</option>
                        <option value="screen" ${clip.blendMode === 'screen' ? 'selected' : ''}>Screen (Glow Overlay)</option>
                        <option value="multiply" ${clip.blendMode === 'multiply' ? 'selected' : ''}>Multiply (Darken)</option>
                        <option value="overlay" ${clip.blendMode === 'overlay' ? 'selected' : ''}>Overlay</option>
                        <option value="lighten" ${clip.blendMode === 'lighten' ? 'selected' : ''}>Lighten</option>
                        <option value="darken" ${clip.blendMode === 'darken' ? 'selected' : ''}>Darken</option>
                        <option value="add" ${clip.blendMode === 'add' ? 'selected' : ''}>Add (Screen-Like Boost)</option>
                        <option value="color-dodge" ${clip.blendMode === 'color-dodge' ? 'selected' : ''}>Color Dodge</option>
                        <option value="color-burn" ${clip.blendMode === 'color-burn' ? 'selected' : ''}>Color Burn</option>
                        <option value="difference" ${clip.blendMode === 'difference' ? 'selected' : ''}>Difference</option>
                        <option value="exclusion" ${clip.blendMode === 'exclusion' ? 'selected' : ''}>Exclusion</option>
                        <option value="hard-light" ${clip.blendMode === 'hard-light' ? 'selected' : ''}>Hard Light</option>
                        <option value="soft-light" ${clip.blendMode === 'soft-light' ? 'selected' : ''}>Soft Light</option>
                        <option value="hue" ${clip.blendMode === 'hue' ? 'selected' : ''}>Hue</option>
                        <option value="color" ${clip.blendMode === 'color' ? 'selected' : ''}>Color</option>
                      </select>
                    </div>

                  </div>
                </div>

              </div>
            ` : ''}

            ${isChromaCapable ? `
            <div id="subtab-color" style="display: ${this.activeTab === 'color' ? 'flex' : 'none'}; flex-direction: column; gap: 12px;">
              <div class="inspector-section-label">Color Key (Chroma)</div>
              <div class="prop-group">
                <label class="prop-label">Remove a solid background color</label>
                <div class="prop-label-row">
                  <label class="form-check"><input type="checkbox" id="chroma-enabled" ${ck.enabled ? 'checked' : ''} /> <span>Enable color key</span></label>
                  <button type="button" class="btn-secondary" id="btn-pick-chroma">Pick from frame</button>
                </div>
                <span class="prop-hint">Use the "Pick from frame" eyedropper to grab the exact background color from the video — or type it below.</span>
              </div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Key color</label><span class="prop-val-display" id="chroma-color-label">${ck.color || '#00ff00'}</span></div>
                <input type="color" class="prop-color-input" id="input-chroma-color" value="${ck.color || '#00ff00'}"/>
              </div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Similarity</label><span class="prop-val-display" id="val-chroma-sim">${ck.similarity ?? 40}</span></div>
                <input type="range" class="prop-slider" id="slider-chroma-sim" min="0" max="100" step="1" value="${ck.similarity ?? 40}"/>
                <span class="prop-hint">How much of the color to remove — raise it to scrub away even tiny patches of a slightly-off background.</span>
              </div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Smoothness</label><span class="prop-val-display" id="val-chroma-smooth">${ck.smoothness ?? 15}</span></div>
                <input type="range" class="prop-slider" id="slider-chroma-smooth" min="0" max="100" step="1" value="${ck.smoothness ?? 15}"/>
                <span class="prop-hint">Softens the cut edge so the subject's outline isn't harsh. Raise for hair/fur fringes.</span>
              </div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Spill reduction</label><span class="prop-val-display" id="val-chroma-spill">${ck.spill ?? 40}</span></div>
                <input type="range" class="prop-slider" id="slider-chroma-spill" min="0" max="100" step="1" value="${ck.spill ?? 40}"/>
                <span class="prop-hint">Neutralizes key-colored fringes that bleed onto the subject (e.g. green edges around the person).</span>
              </div>
              <div class="prop-group">
                <button type="button" class="btn-fx-reset" id="btn-chroma-reset">Reset Color Key</button>
              </div>
            </div>
            ` : ''}

            <!-- TAB 4: AUDIO -->
            <div id="subtab-audio" style="display: ${this.activeTab === 'audio' ? 'flex' : 'none'}; flex-direction: column; gap: 12px;">
              <div class="inspector-section-label">Audio Level</div>
              <div class="prop-group">
                <div class="prop-label-row"><label class="prop-label">Volume</label><span class="prop-val-display" id="val-volume">${Math.round((clip.volume ?? 1) * 100)}%</span></div>
                <input type="range" class="prop-slider" id="slider-volume" min="0" max="2" step="0.05" value="${clip.volume ?? 1}"/>
              </div>
            </div>

            <!-- ACTIONS -->
            <div class="inspector-actions-row">
              ${isGroup
                ? `<button class="btn-inspector-action btn-ungroup" id="btn-inspector-ungroup">Ungroup</button>`
                : `<button class="btn-inspector-action btn-split" id="btn-inspector-split">Split at Playhead</button>`}
              <button class="btn-inspector-action btn-delete" id="btn-inspector-delete">Delete</button>
            </div>
          </div>
        </div>
      `;

      this.container.querySelectorAll('.inspector-subtab').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
          this.activeTab = tabBtn.dataset.tab;
          this.renderClipProperties(this.project.clips.get(clip.id));
        });
      });

      this.container.querySelectorAll('.inspector-collapse-header').forEach(header => {
        header.addEventListener('click', () => {
          const key = header.dataset.collapse;
          const ctn = header.closest('.inspector-collapse');
          const body = ctn ? ctn.querySelector('.inspector-collapse-body') : null;
          if (!body) return;
          const nowOpen = body.style.display !== 'none';
          if (nowOpen) {
            this.collapsedSections.add(key);
            body.style.display = 'none';
            if (ctn) ctn.classList.remove('open');
          } else {
            this.collapsedSections.delete(key);
            body.style.display = '';
            if (ctn) ctn.classList.add('open');
          }
        });
      });

      this.container.querySelector('#clip-name-input')?.addEventListener('input', (e) => {
        clip.name = e.target.value;
        this.project.dispatchEvent(new CustomEvent('projectchanged'));
      });

      const scaleSlider = this.container.querySelector('#slider-scale');
      scaleSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-scale').textContent = `${Math.round(val * 100)}%`;
        this._applyAnimatedEdit(clip, 'scale', val);
      });
      scaleSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Scale'));

      const posXSlider = this.container.querySelector('#slider-posx');
      posXSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-posx').textContent = `${Math.round(val)}px`;
        this._applyAnimatedEdit(clip, 'positionX', val);
      });
      posXSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Pos X'));

      const posYSlider = this.container.querySelector('#slider-posy');
      posYSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-posy').textContent = `${Math.round(val)}px`;
        this._applyAnimatedEdit(clip, 'positionY', val);
      });
      posYSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Pos Y'));

      const opacitySlider = this.container.querySelector('#slider-opacity');
      opacitySlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-opacity').textContent = `${Math.round(val * 100)}%`;
        this.project.updateClipProperties(clip.id, { opacity: val });
      });
      opacitySlider?.addEventListener('change', () => this.project.saveHistoryState('Change Opacity'));

      const rotSlider = this.container.querySelector('#slider-rotation');
      rotSlider?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        this.container.querySelector('#val-rotation').textContent = `${val}°`;
        this._applyAnimatedEdit(clip, 'rotation', val);
      });
      rotSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Rotation'));

      const textInput = this.container.querySelector('#input-text-content');
      textInput?.addEventListener('input', (e) => {
        clip.text = e.target.value;
        this.project.updateClipProperties(clip.id, { text: e.target.value });
      });
      textInput?.addEventListener('change', () => this.project.saveHistoryState('Edit Text'));

      this.container.querySelector('#select-font-family')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { fontFamily: e.target.value }, true);
      });
      this.container.querySelector('#select-font-weight')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { fontWeight: e.target.value }, true);
      });
      const fontSizeSlider = this.container.querySelector('#slider-font-size');
      fontSizeSlider?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        this.container.querySelector('#val-font-size').textContent = `${val}px`;
        this.project.updateClipProperties(clip.id, { fontSize: val });
      });
      fontSizeSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Font Size'));

      this.container.querySelectorAll('.btn-align').forEach(btn => {
        btn.addEventListener('click', (e) => {
          this.container.querySelectorAll('.btn-align').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.project.updateClipProperties(clip.id, { textAlign: btn.dataset.align }, true);
        });
      });

      this.container.querySelector('#input-text-color')?.addEventListener('input', (e) => {
        this.project.updateClipProperties(clip.id, { textColor: e.target.value });
      });
      this.container.querySelector('#input-text-color')?.addEventListener('change', () => this.project.saveHistoryState('Text Color'));

      this.container.querySelector('#select-bg-box')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { bgColor: e.target.value }, true);
      });

      const strokeSlider = this.container.querySelector('#slider-stroke');
      strokeSlider?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        this.container.querySelector('#val-stroke').textContent = `${val}px`;
        this.project.updateClipProperties(clip.id, { strokeWidth: val });
      });
      this.container.querySelector('#input-stroke-color')?.addEventListener('input', (e) => {
        this.project.updateClipProperties(clip.id, { strokeColor: e.target.value });
      });
      this.container.querySelector('#input-stroke-color')?.addEventListener('change', () => this.project.saveHistoryState('Stroke Color'));

      const shadowSlider = this.container.querySelector('#slider-shadow');
      shadowSlider?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        this.container.querySelector('#val-shadow').textContent = `${val}px`;
        this.project.updateClipProperties(clip.id, { shadowBlur: val });
      });

      const depthSlider = this.container.querySelector('#slider-text-depth');
      depthSlider?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        this.container.querySelector('#val-text-depth').textContent = `${val}px`;
        this.project.updateClipProperties(clip.id, { textDepth: val });
      });
      depthSlider?.addEventListener('change', () => this.project.saveHistoryState('3D Depth'));
      this.container.querySelector('#input-text-depth-color')?.addEventListener('input', (e) => {
        this.project.updateClipProperties(clip.id, { textDepthColor: e.target.value });
      });
      this.container.querySelector('#input-text-depth-color')?.addEventListener('change', () => this.project.saveHistoryState('Depth Color'));

      this.container.querySelector('#select-blend')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { blendMode: e.target.value }, true);
      });

      // Transitions & Easing Listeners
      this.container.querySelector('#select-trans-in')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { transitionIn: e.target.value }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });
      this.container.querySelector('#select-transin-easing')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { transitionInEasing: e.target.value }, true);
      });
      const transInDurSlider = this.container.querySelector('#slider-transin-dur');
      transInDurSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-transin-dur').textContent = `${val}s`;
        this.project.updateClipProperties(clip.id, { transitionInDuration: val });
      });
      transInDurSlider?.addEventListener('change', () => this.project.saveHistoryState('Transition In Duration'));

      this.container.querySelector('#select-trans-out')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { transitionOut: e.target.value }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });
      this.container.querySelector('#select-transout-easing')?.addEventListener('change', (e) => {
        this.project.updateClipProperties(clip.id, { transitionOutEasing: e.target.value }, true);
      });
      const transOutDurSlider = this.container.querySelector('#slider-transout-dur');
      transOutDurSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-transout-dur').textContent = `${val}s`;
        this.project.updateClipProperties(clip.id, { transitionOutDuration: val });
      });
      transOutDurSlider?.addEventListener('change', () => this.project.saveHistoryState('Transition Out Duration'));

      // Cross ("connect") transition listeners — stored on the LATER clip of the pair.
      this.container.querySelector('#select-cross-type')?.addEventListener('change', (e) => {
        const target = this.project.clips.get(crossTargetId);
        if (!target) return;
        const cur = target.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' };
        this.project.updateClipProperties(crossTargetId, { crossTransition: { type: e.target.value, duration: cur.duration, easing: cur.easing, color: cur.color } }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });
      this.container.querySelector('#select-cross-easing')?.addEventListener('change', (e) => {
        const target = this.project.clips.get(crossTargetId);
        if (!target) return;
        const cur = target.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' };
        this.project.updateClipProperties(crossTargetId, { crossTransition: { type: cur.type, duration: cur.duration, easing: e.target.value, color: cur.color } }, true);
      });
      const crossDurSlider = this.container.querySelector('#slider-cross-dur');
      crossDurSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-cross-dur').textContent = `${val.toFixed(1)}s`;
        const target = this.project.clips.get(crossTargetId);
        if (!target) return;
        const cur = target.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' };
        this.project.updateClipProperties(crossTargetId, { crossTransition: { type: cur.type, duration: val, easing: cur.easing, color: cur.color } });
      });
      crossDurSlider?.addEventListener('change', () => this.project.saveHistoryState('Cross Transition Duration'));

      // FX accent colors for Flash / Lightning / Fire / Glitch transitions.
      const bindFxColor = (inputId, side, targetId = clip.id) => {
        const input = this.container.querySelector(inputId);
        input?.addEventListener('input', () => {
          if (side === 'cross') {
            const target = this.project.clips.get(targetId);
            if (!target) return;
            const cur = target.crossTransition || { type: 'none', duration: 0.5, easing: 'ease-in-out', color: '' };
            this.project.updateClipProperties(targetId, { crossTransition: { type: cur.type, duration: cur.duration, easing: cur.easing, color: input.value } });
          } else {
            const patch = {};
            patch[side === 'in' ? 'transitionInColor' : 'transitionOutColor'] = input.value;
            this.project.updateClipProperties(targetId, patch);
          }
        });
        input?.addEventListener('change', () => this.project.saveHistoryState(side === 'cross' ? 'Cross FX Color' : 'Transition FX Color'));
      };
      bindFxColor('#input-transin-color', 'in');
      bindFxColor('#input-transout-color', 'out');
      bindFxColor('#input-cross-color', 'cross', crossTargetId);

      const bindFilter = (sliderId, labelId, prop, unit = '%', markCustom = true) => {
        const s = this.container.querySelector(sliderId);
        s?.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value);
          const label = this.container.querySelector(labelId);
          if (label) label.textContent = `${val}${unit}`;
          const patch = {};
          patch[prop] = val;
          this.project.updateClipProperties(clip.id, patch);
          if (markCustom && clip.filterPreset && clip.filterPreset !== 'custom') {
            clip.filterPreset = 'custom';
            const sel = this.container.querySelector('#select-preset');
            if (sel) sel.value = 'custom';
          }
        });
      };
      bindFilter('#slider-brightness', '#val-brightness', 'brightness', '%');
      bindFilter('#slider-contrast', '#val-contrast', 'contrast', '%');
      bindFilter('#slider-sat', '#val-sat', 'saturation', '%');
      bindFilter('#slider-blur', '#val-blur', 'blur', 'px');
      bindFilter('#slider-sepia', '#val-sepia', 'sepia', '%');
      bindFilter('#slider-gray', '#val-gray', 'grayscale', '%');
      bindFilter('#slider-hue', '#val-hue', 'hueRotate', '°');
      bindFilter('#slider-invert', '#val-invert', 'invert', '%');

      // Quick style presets — set the 8 core filters at once (then fine-tune manually)
      this.container.querySelector('#select-preset')?.addEventListener('change', (e) => {
        const key = e.target.value;
        const preset = FILTER_PRESETS[key];
        if (key === 'custom' || !preset || !preset.values) {
          this.project.updateClipProperties(clip.id, { filterPreset: 'custom' }, true);
          return;
        }
        this.project.updateClipProperties(clip.id, { ...preset.values, filterPreset: key }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });

      bindFilter('#slider-glow', '#val-glow', 'glow', 'px', false);
      bindFilter('#slider-shake', '#val-shake', 'shakeAmp', 'px', false);
      bindFilter('#slider-shake-speed', '#val-shake-speed', 'shakeSpeed', '×', false);
      ['#slider-glow', '#slider-shake', '#slider-shake-speed'].forEach(id => {
        this.container.querySelector(id)?.addEventListener('change', () => this.project.saveHistoryState('Change Effect'));
      });
      this.container.querySelector('#input-glow-color')?.addEventListener('input', (e) => {
        this.project.updateClipProperties(clip.id, { glowColor: e.target.value });
      });
      this.container.querySelector('#input-glow-color')?.addEventListener('change', () => this.project.saveHistoryState('Glow Color'));

      const volSlider = this.container.querySelector('#slider-volume');
      volSlider?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.container.querySelector('#val-volume').textContent = `${Math.round(val * 100)}%`;
        this.project.updateClipProperties(clip.id, { volume: val });
      });
      volSlider?.addEventListener('change', () => this.project.saveHistoryState('Change Volume'));

      // --- Color key (chroma) ---
      const chromaWrite = (patch, withHistory) => {
        const cur = this.project.clips.get(clip.id);
        if (!cur) return;
        const merged = Object.assign(
          { enabled: false, color: '#00ff00', similarity: 40, smoothness: 15, spill: 40 },
          cur.chromaKey || {},
          patch
        );
        this.project.updateClipProperties(clip.id, { chromaKey: merged });
        if (withHistory) this.project.saveHistoryState('Color Key');
      };
      this.container.querySelector('#chroma-enabled')?.addEventListener('change', (e) => {
        chromaWrite({ enabled: e.target.checked }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });
      this.container.querySelector('#input-chroma-color')?.addEventListener('input', (e) => {
        chromaWrite({ color: e.target.value });
        const lbl = this.container.querySelector('#chroma-color-label');
        if (lbl) lbl.textContent = e.target.value;
      });
      this.container.querySelector('#input-chroma-color')?.addEventListener('change', () => this.project.saveHistoryState('Color Key'));
      this.container.querySelector('#btn-pick-chroma')?.addEventListener('click', () => this._openChromaPicker(clip));
      const bindChromaSlider = (sliderId, valId, prop) => {
        const sl = this.container.querySelector(sliderId);
        sl?.addEventListener('input', (e) => {
          const v = parseFloat(e.target.value);
          const valEl = this.container.querySelector(valId);
          if (valEl) valEl.textContent = String(v);
          chromaWrite({ [prop]: v });
        });
        sl?.addEventListener('change', () => this.project.saveHistoryState('Color Key'));
      };
      bindChromaSlider('#slider-chroma-sim', '#val-chroma-sim', 'similarity');
      bindChromaSlider('#slider-chroma-smooth', '#val-chroma-smooth', 'smoothness');
      bindChromaSlider('#slider-chroma-spill', '#val-chroma-spill', 'spill');
      this.container.querySelector('#btn-chroma-reset')?.addEventListener('click', () => {
        chromaWrite({ enabled: false, color: '#00ff00', similarity: 40, smoothness: 15, spill: 40 }, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });

      // --- Background: solid color or static gradient ---
      this.container.querySelector('#input-bg-color-a')?.addEventListener('input', (e) => {
        const stops = bgStopsFor(clip, bgAsset);
        stops[0].color = e.target.value;
        this.project.updateClipProperties(clip.id, { bgGradient: normalizeBgStops(stops) });
      });
      this.container.querySelector('#input-bg-color-a')?.addEventListener('change', () => this.project.saveHistoryState('Background Color'));
      this.container.querySelector('#select-bg-style')?.addEventListener('change', (e) => {
        const style = e.target.value;
        const props = { bgStyle: style };
        if (!clip.bgGradient || !clip.bgGradient.length) props.bgGradient = bgStopsFor(clip, bgAsset);
        this.project.updateClipProperties(clip.id, props, true);
        this.renderClipProperties(this.project.clips.get(clip.id));
      });

      // --- Gradient stop editor (bar + swatches + color/position/angle) ---
      const bgBar = this.container.querySelector('#bg-gradient-bar');
      const bgSwatches = this.container.querySelector('#bg-stop-swatches');
      if (bgBar && bgSwatches) {
        let selIdx = bgSelIdx;
        this._bgSelIdx = selIdx;
        const stops = () => normalizeBgStops(this.project.clips.get(clip.id)?.bgGradient || bgStops);
        const write = (arr, withHistory) => this.project.updateClipProperties(clip.id, { bgGradient: normalizeBgStops(arr) }, withHistory);
        const renderBar = () => {
          const s = stops();
          bgBar.style.background = `linear-gradient(90deg, ${s.map(x => `${x.color} ${Math.round(x.offset * 100)}%`).join(', ')})`;
          bgBar.innerHTML = s.map((x, i) =>
            `<div class="bg-gradient-marker ${i === selIdx ? 'active' : ''}" data-idx="${i}" style="left:${Math.round(x.offset * 100)}%; background:${x.color}"></div>`
          ).join('');
        };
        const renderSwatches = () => {
          const s = stops();
          bgSwatches.innerHTML = s.map((x, i) =>
            `<button type="button" class="bg-stop-swatch ${i === selIdx ? 'active' : ''}" data-idx="${i}" style="background:${x.color}" title="${x.color}"></button>`
          ).join('');
        };
        const syncControls = () => {
          const s = stops();
          const cur = s[Math.min(selIdx, s.length - 1)] || s[0];
          const colorIn = this.container.querySelector('#input-bg-stop-color');
          if (colorIn) colorIn.value = cur.color;
          const offSlider = this.container.querySelector('#slider-bg-stop-offset');
          if (offSlider) offSlider.value = Math.round(cur.offset * 100);
          const offVal = this.container.querySelector('#val-bg-stop-offset');
          if (offVal) offVal.textContent = `${Math.round(cur.offset * 100)}%`;
          const rmBtn = this.container.querySelector('#btn-bg-remove-stop');
          if (rmBtn) rmBtn.disabled = s.length <= 1;
          bgSwatches.querySelectorAll('.bg-stop-swatch').forEach(sw => sw.classList.toggle('active', parseInt(sw.dataset.idx, 10) === selIdx));
        };
        const refresh = () => { renderBar(); renderSwatches(); syncControls(); };
        const offsetFromEvent = (e) => {
          const r = bgBar.getBoundingClientRect();
          return clamp((e.clientX - r.left) / r.width, 0, 1);
        };
        let dragId = -1;
        let dragSaved = true;
        const onMove = (e) => {
          if (dragId < 0) return;
          const arr = stops();
          const tgt = arr.find(x => x._id === dragId);
          if (!tgt) return;
          tgt.offset = offsetFromEvent(e);
          const next = normalizeBgStops(arr);
          this.project.updateClipProperties(clip.id, { bgGradient: next });
          selIdx = next.findIndex(x => x._id === dragId);
          if (selIdx < 0) selIdx = next.length - 1;
          this._bgSelIdx = selIdx;
          renderBar(); renderSwatches(); syncControls();
          dragSaved = false;
        };
        const onUp = () => {
          if (dragId < 0) return;
          dragId = -1;
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          if (!dragSaved) { this.project.saveHistoryState('Background Position'); dragSaved = true; }
        };
        bgBar.addEventListener('pointerdown', (e) => {
          const m = e.target.closest('.bg-gradient-marker');
          if (m) {
            selIdx = parseInt(m.dataset.idx, 10);
            this._bgSelIdx = selIdx;
            dragId = stops()[selIdx]._id;
            renderBar(); renderSwatches(); syncControls();
          } else {
            const off = offsetFromEvent(e);
            const arr = stops();
            if (arr.some(x => Math.abs(x.offset - off) < 0.02)) return;
            const fresh = { _id: bgStopSeq++, offset: off, color: bgColorAtOffset(arr, off) };
            const next = normalizeBgStops([...arr, fresh]);
            this.project.updateClipProperties(clip.id, { bgGradient: next });
            selIdx = next.findIndex(x => x._id === fresh._id);
            dragId = fresh._id;
            this._bgSelIdx = selIdx;
            dragSaved = false;
            renderBar(); renderSwatches(); syncControls();
          }
          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp);
        });
        bgSwatches.addEventListener('click', (e) => {
          const sw = e.target.closest('.bg-stop-swatch');
          if (!sw) return;
          selIdx = parseInt(sw.dataset.idx, 10);
          this._bgSelIdx = selIdx;
          renderBar(); renderSwatches(); syncControls();
        });
        this.container.querySelector('#btn-bg-add-stop')?.addEventListener('click', () => {
          const arr = stops();
          let off = 0.5;
          if (arr.length >= 2) {
            let best = 0, bestGap = -1;
            for (let i = 0; i < arr.length - 1; i++) {
              const gap = arr[i + 1].offset - arr[i].offset;
              if (gap > bestGap) { bestGap = gap; best = i; }
            }
            off = arr[best].offset + bestGap / 2;
          } else if (arr.length === 1) {
            off = arr[0].offset > 0.5 ? 0 : 1;
          }
          const fresh = { _id: bgStopSeq++, offset: off, color: bgColorAtOffset(arr, off) };
          const next = normalizeBgStops([...arr, fresh]);
          this.project.updateClipProperties(clip.id, { bgGradient: next }, true);
          selIdx = next.findIndex(x => x._id === fresh._id);
          this._bgSelIdx = selIdx;
          renderBar(); renderSwatches(); syncControls();
        });
        this.container.querySelector('#btn-bg-remove-stop')?.addEventListener('click', () => {
          const arr = stops();
          if (arr.length <= 1) return;
          const tgt = arr[Math.min(selIdx, arr.length - 1)];
          const next = normalizeBgStops(arr.filter(x => x._id !== tgt._id));
          this.project.updateClipProperties(clip.id, { bgGradient: next }, true);
          selIdx = clamp(selIdx, 0, next.length - 1);
          this._bgSelIdx = selIdx;
          renderBar(); renderSwatches(); syncControls();
        });
        this.container.querySelector('#input-bg-stop-color')?.addEventListener('input', (e) => {
          const arr = stops();
          const cur = arr[Math.min(selIdx, arr.length - 1)];
          cur.color = e.target.value;
          this.project.updateClipProperties(clip.id, { bgGradient: normalizeBgStops(arr) });
          renderBar(); renderSwatches();
        });
        this.container.querySelector('#input-bg-stop-color')?.addEventListener('change', () => this.project.saveHistoryState('Background Color'));
        this.container.querySelector('#slider-bg-stop-offset')?.addEventListener('input', (e) => {
          const arr = stops();
          const cur = arr[Math.min(selIdx, arr.length - 1)];
          cur.offset = parseFloat(e.target.value) / 100;
          const next = normalizeBgStops(arr);
          this.project.updateClipProperties(clip.id, { bgGradient: next });
          selIdx = next.findIndex(x => x._id === cur._id);
          if (selIdx < 0) selIdx = next.length - 1;
          this._bgSelIdx = selIdx;
          renderBar(); renderSwatches(); syncControls();
        });
        this.container.querySelector('#slider-bg-stop-offset')?.addEventListener('change', () => this.project.saveHistoryState('Background Position'));
        refresh();
      }

      this.container.querySelector('#slider-bg-angle')?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        const valEl = this.container.querySelector('#val-bg-angle');
        if (valEl) valEl.textContent = `${Math.round(val)}°`;
        this.project.updateClipProperties(clip.id, { bgAngle: val });
      });
      this.container.querySelector('#slider-bg-angle')?.addEventListener('change', () => this.project.saveHistoryState('Background Angle'));

      this.container.querySelectorAll('.btn-pip').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const pos = e.target.dataset.pos;
          let scale = 0.5, posX = 0, posY = 0;
          if (pos === 'top-left') { posX = -420; posY = -230; }
          else if (pos === 'top-right') { posX = 420; posY = -230; }
          else if (pos === 'bottom-left') { posX = -420; posY = 230; }
          else if (pos === 'bottom-right') { posX = 420; posY = 230; }
          else if (pos === 'center') { scale = 1.0; posX = 0; posY = 0; }

          this.compositor.setAnimatedValue(clip, 'scale', scale, this.project.currentTime);
          this.compositor.setAnimatedValue(clip, 'positionX', posX, this.project.currentTime);
          this.compositor.setAnimatedValue(clip, 'positionY', posY, this.project.currentTime);
          this.project.updateClipProperties(clip.id, { scale, positionX: posX, positionY: posY }, true);
          this.renderClipProperties(this.project.clips.get(clip.id));
        });
      });

      // --- Keyframe UI bindings ---
      this.container.querySelectorAll('.btn-kf').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._toggleKeyframe(clip, btn.dataset.kfProp);
        });
      });

      this.container.querySelectorAll('.btn-reset-prop').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const prop = btn.dataset.reset;
          const defaults = { positionX: 0, positionY: 0, rotation: 0, scale: 1, opacity: 1 };
          if (defaults[prop] === undefined) return;
          this.project.saveHistoryState(`Reset ${prop}`);
          if (prop === 'opacity') {
            this.project.updateClipProperties(clip.id, { opacity: 1 });
            const ov = this.container.querySelector('#val-opacity');
            if (ov) ov.textContent = '100%';
          } else {
            this._applyAnimatedEdit(clip, prop, defaults[prop]);
          }
        });
      });

      this.container.querySelector('#btn-inspector-ungroup')?.addEventListener('click', () => {
        this.project.ungroupClip(clip.id);
      });

      this.container.querySelector('#btn-inspector-split')?.addEventListener('click', () => {
        this.project.splitClip(clip.id, this.project.currentTime);
      });

      this.container.querySelector('#btn-inspector-delete')?.addEventListener('click', () => {
        this.project.deleteClip(clip.id);
      });
    }

    // Opens a modal showing the current composed frame so the user can click
    // the exact background color they want to remove from the video.
    async _openChromaPicker(clip) {
      const modal = document.getElementById('color-pick-modal');
      const canvas = document.getElementById('color-pick-canvas');
      if (!modal || !canvas) return;
      this._pickerClipId = clip.id;
      if (!this._pickerWired) {
        this._pickerWired = true;
        canvas.addEventListener('click', (e) => {
          if (!modal.classList.contains('open')) return;
          const rect = canvas.getBoundingClientRect();
          const x = Math.round((e.clientX - rect.left) * (canvas.width / rect.width));
          const y = Math.round((e.clientY - rect.top) * (canvas.height / rect.height));
          let px;
          try {
            px = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
          } catch (_) { return; }
          const hex = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join('');
          const cur = this.project.clips.get(this._pickerClipId);
          if (cur) {
            const merged = Object.assign(
              { enabled: false, color: '#00ff00', similarity: 40, smoothness: 15, spill: 40 },
              cur.chromaKey || {},
              { color: hex, enabled: true }
            );
            this.project.updateClipProperties(cur.id, { chromaKey: merged });
            this.project.saveHistoryState('Color Key');
            this.renderClipProperties(cur);
          }
          modal.classList.remove('open');
        });
        const close = () => modal.classList.remove('open');
        document.getElementById('btn-close-color-pick')?.addEventListener('click', close);
        document.getElementById('btn-cancel-color-pick')?.addEventListener('click', close);
        modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && modal.classList.contains('open')) close();
        });
      }
      await this.compositor.awaitVideoReady(this.project.currentTime);
      this.compositor.renderFrame(this.project.currentTime, true);
      const src = this.compositor.canvas;
      canvas.width = src.width;
      canvas.height = src.height;
      canvas.getContext('2d').drawImage(src, 0, 0);
      modal.classList.add('open');
    }
  }

  // ==========================================
  // 11b. KEYFRAME TIMELINE PANEL
  // (select / add / edit / remove keyframes in one place, above the clip lanes)
  // ==========================================

  class KeyframeTimeline {
    constructor(projectState, compositor) {
      this.project = projectState;
      this.compositor = compositor;
      this.propDefs = [
        { prop: 'positionX', label: 'Pos X', color: '#60a5fa' },
        { prop: 'positionY', label: 'Pos Y', color: '#34d399' },
        { prop: 'scale', label: 'Scale', color: '#eab308' },
        { prop: 'rotation', label: 'Rot', color: '#c084fc' },
      ];
      this.open = false;
      this._selKf = null;
      this._hoverKf = null;
      this._drag = null;
      this._editorKey = null;

      this.btnToggle = document.getElementById('btn-toggle-keyframes');
      this.panelEl = document.getElementById('keyframe-timeline');
      this.editorEl = document.getElementById('kfh-editor');
      this.valInput = document.getElementById('kfh-val-input');
      this.timeInput = document.getElementById('kfh-time-input');
      this.addBtn = document.getElementById('kfh-add');
      this.clearBtn = document.getElementById('kfh-clear');
      this.removeBtn = document.getElementById('kfh-remove');
      this.nameEl = document.getElementById('kf-tl-name');
      this.countEl = document.getElementById('kf-tl-count');
      this.playheadEl = document.getElementById('kf-tl-playhead');
      this.lanesEl = document.getElementById('kf-tl-lanes');
      this.scrollEl = document.querySelector('.kf-tl-scroll');

      this._init();
      this.render();
    }

    _init() {
      this.btnToggle?.addEventListener('click', () => this.toggle());
      document.getElementById('kfh-close')?.addEventListener('click', () => this.close());
      this.addBtn?.addEventListener('click', () => this._addAtPlayhead());
      this.clearBtn?.addEventListener('click', () => this._clearAll());
      this.removeBtn?.addEventListener('click', () => this._removeSelected());
      this.valInput?.addEventListener('change', () => this._commitValue());
      this.timeInput?.addEventListener('change', () => this._commitTime());
      for (const inp of [this.valInput, this.timeInput]) {
        inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
      }

      this.panelEl?.addEventListener('mousedown', (e) => this._onPanelDown(e));
      this.panelEl?.addEventListener('dblclick', (e) => this._onPanelDblClick(e));

      document.addEventListener('mousemove', (e) => this._onDragMove(e));
      document.addEventListener('mouseup', () => this._onDragEnd());

      // Delete/Backspace removes the selected keyframe (beats App's deleteClip).
      document.addEventListener('keydown', (e) => {
        if ((e.code === 'Delete' || e.code === 'Backspace') && this._selKf && this.open) {
          const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
          if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
          e.preventDefault();
          e.stopPropagation();
          this._removeSelected();
        }
      });

      // X (while NOT typing) deletes the keyframe under the pointer.
      document.addEventListener('keydown', (e) => {
        if (e.code !== 'KeyX' || !this.open || !this._hoverKf) return;
        const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        e.preventDefault();
        e.stopPropagation();
        const { prop, idx } = this._hoverKf;
        this._hoverKf = null;
        this._removeKeyframeAt(prop, idx);
      });

      this.project.addEventListener('selectionchange', () => this.render());
      this.project.addEventListener('projectchanged', () => this.render());
      this.project.addEventListener('clipupdated', () => this.render());
      this.project.addEventListener('timeupdate', () => this._updatePlayhead());
      this.project.addEventListener('zoomchange', () => this.render());
      this.project.addEventListener('durationchange', () => this.render());
      this.project.addEventListener('trackschange', () => this.render());
    }

    clip() {
      return this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
    }

    _kfsFor(clip, prop) {
      if (!clip || !clip.keyframes) return [];
      const a = clip.keyframes[prop];
      return a && a.length ? a : [];
    }

    toggle() { this.open = !this.open; this._applyOpen(); }
    close() { this.open = false; this._applyOpen(); }

    _applyOpen() {
      if (this.panelEl) this.panelEl.hidden = !this.open;
      this.btnToggle?.classList.toggle('active', this.open);
      if (!this.open) {
        this._selKf = null;
      } else {
        this._syncWidth();
        this.render();
        this._updatePlayhead();
      }
    }

    _syncWidth() {
      if (!this.lanesEl) return;
      const clip = this.clip();
      if (clip) {
        // Fit the keyframe lane exactly to the selected clip's span on the main timeline
        // (clip duration × zoom), so it never extends past the clip's end.
        this.lanesEl.style.width = `${clip.duration * this.project.zoom}px`;
        return;
      }
      const totalWidth = Math.max(this.project.duration * this.project.zoom, this.scrollEl ? this.scrollEl.clientWidth : 1200);
      this.lanesEl.style.width = `${totalWidth}px`;
    }

    render() {
      if (!this.open) return;
      const clip = this.clip();
      this._syncWidth();
      if (this.nameEl) this.nameEl.textContent = clip ? clip.name : 'Select a clip';

      const isAudio = !!clip && clip.type === TRACK_TYPES.AUDIO;
      let total = 0;

      if (this.panelEl) {
        this.panelEl.querySelectorAll('.kf-tl-lane').forEach(lane => {
          const prop = lane.dataset.prop;
          const def = this.propDefs.find(d => d.prop === prop);
          lane.querySelectorAll('.kf-tl-dot').forEach(d => d.remove());
          lane.querySelectorAll('.kf-tl-chip').forEach(c => c.remove());
          if (!clip || isAudio) return;
          const chip = document.createElement('span');
          chip.className = 'kf-tl-chip';
          chip.textContent = def.label;
          chip.style.setProperty('--chip-color', def.color);
          lane.appendChild(chip);
          const kfs = this._kfsFor(clip, prop);
          total += kfs.length;
          kfs.forEach((k, idx) => {
            const dot = document.createElement('span');
            dot.className = 'kf-tl-dot';
            if (this._selKf && this._selKf.prop === prop && this._selKf.idx === idx) dot.classList.add('selected');
            dot.style.left = `${k.t * this.project.zoom}px`;
            dot.style.setProperty('--dot-color', def.color);
            dot.dataset.prop = prop;
            dot.dataset.idx = String(idx);
            dot.title = `${def.label} @ ${k.t.toFixed(2)}s`;
            dot.addEventListener('mouseenter', () => {
              this._hoverKf = { prop, idx };
              dot.classList.add('hover');
            });
            dot.addEventListener('mouseleave', () => {
              this._hoverKf = null;
              dot.classList.remove('hover');
            });
            lane.appendChild(dot);
          });
        });
      }

      if (this.countEl) this.countEl.textContent = total ? `${total} keyframe${total > 1 ? 's' : ''}` : '';

      // Selection editor
      const sel = this._selKf;
      const kf = sel ? this._kfsFor(clip, sel.prop)[sel.idx] : null;
      if (sel && !kf) this._selKf = null;
      const def = sel ? this.propDefs.find(d => d.prop === sel.prop) : null;
      const hasEditor = !!kf && !!def;
      if (this.removeBtn) this.removeBtn.disabled = !hasEditor;
      const newKey = hasEditor ? `${sel.prop}#${sel.idx}` : null;
      if (this.editorEl) {
        if (!hasEditor) {
          this._editorKey = null;
          this.valInput = null;
          this.timeInput = null;
          this.editorEl.hidden = false;
          this.editorEl.innerHTML = clip
            ? '<span class="kfh-hint">Move playhead → ＋ Add · click a keyframe to select</span>'
            : '<span class="kfh-hint">Select a clip to edit its keyframes</span>';
        } else if (this._editorKey === newKey && this.valInput && this.timeInput && this.valInput.isConnected) {
          const active = document.activeElement;
          if (active !== this.valInput) this.valInput.value = String(Math.round(kf.v * 10000) / 10000);
          if (active !== this.timeInput) this.timeInput.value = String(Math.round(kf.t * 1000) / 1000);
        } else {
          this._editorKey = newKey;
          this.editorEl.hidden = false;
          this.editorEl.innerHTML = '';
          const chip = document.createElement('span');
          chip.className = 'kfh-chip';
          chip.textContent = def.label;
          chip.style.setProperty('--chip-color', def.color);
          const valInput = document.createElement('input');
          valInput.type = 'number';
          valInput.step = 'any';
          valInput.className = 'kfh-input';
          valInput.title = 'Keyframe value';
          valInput.value = String(Math.round(kf.v * 10000) / 10000);
          const lbl = document.createElement('span');
          lbl.className = 'kfh-lbl';
          lbl.textContent = 'Time';
          const timeInput = document.createElement('input');
          timeInput.type = 'number';
          timeInput.step = '0.1';
          timeInput.min = '0';
          timeInput.className = 'kfh-input';
          timeInput.title = 'Keyframe time (seconds, from clip start)';
          timeInput.value = String(Math.round(kf.t * 1000) / 1000);
          this.editorEl.append(chip, valInput, lbl, timeInput);
          this.valInput = valInput;
          this.timeInput = timeInput;
          valInput.addEventListener('change', () => this._commitValue());
          timeInput.addEventListener('change', () => this._commitTime());
          for (const inp of [valInput, timeInput]) {
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
          }
        }
      }
    }

    _updatePlayhead() {
      if (!this.open || !this.playheadEl) return;
      const clip = this.clip();
      if (!clip) { this.playheadEl.style.display = 'none'; return; }
      const w = clip.duration * this.project.zoom;
      const rel = (this.project.currentTime - clip.startTime) * this.project.zoom;
      if (rel < 0 || rel > w) { this.playheadEl.style.display = 'none'; return; }
      this.playheadEl.style.display = '';
      this.playheadEl.style.left = `${rel}px`;
    }

    _panelX(e) {
      const scroll = this.scrollEl;
      const rect = (scroll || this.panelEl).getBoundingClientRect();
      return (scroll ? scroll.scrollLeft : 0) + (e.clientX - rect.left);
    }

    _onPanelDown(e) {
      if (!this.open || e.button !== 0) return;
      const dot = e.target.closest ? e.target.closest('.kf-tl-dot') : null;
      if (dot) {
        e.stopPropagation();
        e.preventDefault();
        const clip = this.clip();
        if (!clip) return;
        const prop = dot.dataset.prop;
        const idx = parseInt(dot.dataset.idx, 10);
        const kfs = this._kfsFor(clip, prop);
        const kf = kfs[idx];
        if (!kf) return;
        this._selKf = { prop, idx };
        this._seek(clip.startTime + kf.t);
        this.render();
        this.project._lazyCapture();
        this._drag = { clip, kfs, kf };
        document.body.classList.add('kf-dragging');
        return;
      }
      const lane = e.target.closest ? e.target.closest('.kf-tl-lane') : null;
      if (lane) {
        e.stopPropagation();
        const clip = this.clip();
        if (!clip) return;
        const local = Math.max(0, this._panelX(e) / this.project.zoom);
        this._seek(clip.startTime + local);
      }
    }

    _onPanelDblClick(e) {
      if (!this.open) return;
      if (e.target.closest('.kf-tl-dot')) return;
      if (!e.target.closest('.kf-tl-lane')) return;
      const clip = this.clip();
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
      const local = Math.round((this._panelX(e) / this.project.zoom) * 1000) / 1000;
      if (local < 0 || local > clip.duration) return;
      this._addAtTime(clip, local);
    }

    _seek(time) {
      const t = clamp(time, 0, this.project.duration);
      this.project.currentTime = t;
      this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: t } }));
      this._revealPlayhead();
    }

    _revealPlayhead() {
      if (!this.open || !this.scrollEl || !this.playheadEl) return;
      const clip = this.clip();
      if (!clip) return;
      const x = (this.project.currentTime - clip.startTime) * this.project.zoom;
      if (x < 0 || x > clip.duration * this.project.zoom) return;
      const sc = this.scrollEl;
      const margin = 80;
      if (x < sc.scrollLeft + margin) sc.scrollLeft = Math.max(0, x - margin);
      else if (x > sc.scrollLeft + sc.clientWidth - margin) sc.scrollLeft = x - sc.clientWidth + margin;
    }

    _addAtTime(clip, local) {
      if (!clip.keyframes) clip.keyframes = {};
      this.project._lazyCapture();
      for (const { prop } of this.propDefs) {
        const kfs = clip.keyframes[prop];
        const idx = kfs ? kfs.findIndex(k => Math.abs(k.t - local) < 0.0005) : -1;
        if (idx >= 0) continue;
        const v = this.compositor.getAnimatedValue(clip, prop, clip.startTime + local);
        if (!kfs) clip.keyframes[prop] = [];
        clip.keyframes[prop].push({ t: local, v, easing: 'linear' });
        clip.keyframes[prop].sort((a, b) => a.t - b.t);
      }
      this.project.saveHistoryState('Add keyframes');
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.render();
    }

    _addAtPlayhead() {
      const clip = this.clip();
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
      const local = Math.round((this.project.currentTime - clip.startTime) * 1000) / 1000;
      if (local < 0 || local > clip.duration) return;
      this._addAtTime(clip, local);
    }

    _clearAll() {
      const clip = this.clip();
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
      if (!clip.keyframes || Object.keys(clip.keyframes).length === 0) return;
      this.project._lazyCapture();
      clip.keyframes = {};
      this._selKf = null;
      this.project.saveHistoryState('Clear all keyframes');
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.render();
    }

    _removeKeyframeAt(prop, idx) {
      const clip = this.clip();
      if (!clip || clip.type === TRACK_TYPES.AUDIO) return;
      const kfs = this._kfsFor(clip, prop);
      if (!kfs[idx]) return;
      this.project._lazyCapture();
      kfs.splice(idx, 1);
      if (kfs.length === 0) delete clip.keyframes[prop];
      if (Object.keys(clip.keyframes).length === 0) delete clip.keyframes;
      if (this._selKf && this._selKf.prop === prop) this._selKf = null;
      this.project.saveHistoryState('Delete keyframe');
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.render();
    }

    _removeSelected() {
      if (!this._selKf) return;
      this._removeKeyframeAt(this._selKf.prop, this._selKf.idx);
    }

    _commitValue() {
      const clip = this.clip();
      if (!clip || !this._selKf) return;
      const kfs = this._kfsFor(clip, this._selKf.prop);
      const kf = kfs[this._selKf.idx];
      if (!kf || !this.valInput) return;
      const v = parseFloat(this.valInput.value);
      if (Number.isNaN(v)) { this.valInput.value = String(Math.round(kf.v * 10000) / 10000); return; }
      if (v === kf.v) return;
      this.project._lazyCapture();
      kf.v = v;
      this.project.saveHistoryState('Edit keyframe value');
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.render();
    }

    _commitTime() {
      const clip = this.clip();
      if (!clip || !this._selKf) return;
      const kfs = this._kfsFor(clip, this._selKf.prop);
      const kf = kfs[this._selKf.idx];
      if (!kf || !this.timeInput) return;
      let v = parseFloat(this.timeInput.value);
      if (Number.isNaN(v)) { this.timeInput.value = String(Math.round(kf.t * 1000) / 1000); return; }
      v = Math.round(clamp(v, 0, clip.duration) * 1000) / 1000;
      if (Math.abs(v - kf.t) < 0.0005) return;
      this.project._lazyCapture();
      kf.t = v;
      kfs.sort((a, b) => a.t - b.t);
      this._selKf.idx = kfs.indexOf(kf);
      this.project.saveHistoryState('Edit keyframe time');
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.render();
    }

    _onDragMove(e) {
      if (!this._drag || !this.panelEl) return;
      const { clip, kf } = this._drag;
      const local = Math.round((this._panelX(e) / this.project.zoom) * 1000) / 1000;
      kf.t = clamp(local, 0, clip.duration);
      this.panelEl.querySelectorAll('.kf-tl-dot').forEach(dot => {
        const kfs = this._kfsFor(clip, dot.dataset.prop);
        const kf2 = kfs[parseInt(dot.dataset.idx, 10)];
        if (kf2) dot.style.left = `${kf2.t * this.project.zoom}px`;
      });
    }

    _onDragEnd() {
      if (!this._drag) return;
      const { clip, kfs, kf } = this._drag;
      this._drag = null;
      document.body.classList.remove('kf-dragging');
      kfs.sort((a, b) => a.t - b.t);
      if (this._selKf) this._selKf.idx = kfs.indexOf(kf);
      this.project.saveHistoryState('Move keyframe');
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
      this.project.dispatchEvent(new CustomEvent('clipupdated'));
      this.render();
    }
  }

  // ==========================================
  // 12. AUDIO MIXER & AUDIO EFFECTS PANELS
  // ==========================================

  const FX_DEFAULTS = { eqLow: 0, eqMid: 0, eqHigh: 0, echoMix: 0, echoTime: 0.35, echoFeedback: 0.3, reverbMix: 0, compressor: false };

  function fxFor(clip) {
    if (!clip.effects) clip.effects = { ...FX_DEFAULTS };
    return clip.effects;
  }

  class AudioMixer {
    constructor(container, project, audio) {
      this.container = container;
      this.project = project;
      this.audio = audio;
      this._dragTarget = null;
      this.container.innerHTML = `
        <div class="mixer-toolbar">
          <span class="mixer-title">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v3M12 9v12M5 3v8M5 15v6M19 3v4M19 11v10"/><rect x="2" y="11" width="6" height="4" rx="1"/><rect x="16" y="7" width="6" height="4" rx="1"/><rect x="9" y="9" width="6" height="4" rx="1"/></svg>
            Audio Mixer
          </span>
          <button class="btn-icon" id="btn-mixer-reset" title="Reset all faders, pan, mute & solo to defaults">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          </button>
        </div>
        <div class="mixer-strips-scroll" id="mixer-strips"></div>
      `;
      this.stripsEl = this.container.querySelector('#mixer-strips');
      this.project.addEventListener('trackschange', () => this.render());
      this.render();
      this._timer = setInterval(() => this._tick(), 50);
    }

    render() {
      if (!this.stripsEl) return;
      let html = '';
      this.project.audioTracks.forEach((track, i) => { html += this._stripHtml(track, i); });
      html += this._masterHtml();
      this.stripsEl.innerHTML = html;
      this._bind();
    }

    _stripHtml(track, index) {
      const vol = clamp(track.volume ?? 1, 0, 1);
      return `
        <div class="mixer-strip" style="--track-color:${track.color || ''}" data-track-id="${track.id}">
          <div class="mixer-strip-head">
            <div class="mixer-strip-top">
              <span class="mixer-badge">A${index + 1}</span>
              <span class="mixer-track-name" title="${track.name}">${track.name}</span>
            </div>
            <div class="mixer-ms">
              <button class="mixer-ms-btn mute ${track.muted ? 'active' : ''}" title="Mute track">M</button>
              <button class="mixer-ms-btn solo ${track.solo ? 'active' : ''}" title="Solo track">S</button>
            </div>
          </div>
          <div class="mixer-fader-wrap">
            <div class="mixer-fader" data-fader>
              <div class="mixer-fader-fill"></div>
              <div class="mixer-fader-thumb"></div>
            </div>
            <span class="mixer-fader-val" data-fader-val>${Math.round(vol * 100)}%</span>
          </div>
          <div class="mixer-pan">
            <span class="mixer-pan-label">Pan</span>
            <input type="range" data-pan min="-1" max="1" step="0.05" value="${clamp(track.pan ?? 0, -1, 1)}" />
            <span class="mixer-pan-val" data-pan-val>${this._panLabel(track.pan ?? 0)}</span>
          </div>
          <div class="mixer-meter">
            <div class="mixer-meter-scale"></div>
            <div class="mixer-meter-fill"></div>
          </div>
        </div>
      `;
    }

    _masterHtml() {
      const vol = this.audio.masterVolume;
      return `
        <div class="mixer-strip master" data-master>
          <div class="mixer-strip-head">
            <div class="mixer-strip-top">
              <span class="mixer-badge">M</span>
              <span class="mixer-track-name">Master</span>
            </div>
            <div class="mixer-ms">
              <button class="mixer-ms-btn" data-master-reset title="Reset master volume to 100%">R</button>
            </div>
          </div>
          <div class="mixer-fader-wrap">
            <div class="mixer-fader" data-fader>
              <div class="mixer-fader-fill"></div>
              <div class="mixer-fader-thumb"></div>
            </div>
            <span class="mixer-fader-val" data-fader-val>${Math.round(vol * 100)}%</span>
          </div>
          <div class="mixer-meter">
            <div class="mixer-meter-scale"></div>
            <div class="mixer-meter-fill"></div>
          </div>
        </div>
      `;
    }

    _panLabel(p) {
      if (Math.abs(p) < 0.03) return 'C';
      return `${Math.round(Math.abs(p) * 100)}${p < 0 ? 'L' : 'R'}`;
    }

    _bind() {
      const container = this.stripsEl;
      container.querySelectorAll('.mixer-strip[data-track-id]').forEach((strip) => {
        const track = this.project.getTrack(strip.dataset.trackId);
        if (!track) return;
        const btnMute = strip.querySelector('.mixer-ms-btn.mute');
        const btnSolo = strip.querySelector('.mixer-ms-btn.solo');
        btnMute?.addEventListener('click', () => {
          track.muted = !track.muted;
          this.project.dispatchEvent(new CustomEvent('trackschange'));
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        });
        btnSolo?.addEventListener('click', () => {
          track.solo = !track.solo;
          this.project.dispatchEvent(new CustomEvent('trackschange'));
          this.project.dispatchEvent(new CustomEvent('projectchanged'));
        });
        const fader = strip.querySelector('[data-fader]');
        this._bindFader(fader, () => track.volume ?? 1, (v) => {
          track.volume = v;
          this.audio.applyTrack(track);
          this.audio.syncAudio();
        });
        const pan = strip.querySelector('[data-pan]');
        pan?.addEventListener('input', (e) => {
          track.pan = parseFloat(e.target.value);
          this.audio.applyTrack(track);
          this.audio.syncAudio();
        });
      });

      const master = container.querySelector('.mixer-strip.master');
      if (master) {
        const fader = master.querySelector('[data-fader]');
        this._bindFader(fader, () => this.audio.masterVolume, (v) => this.audio.setMasterVolume(clamp(v, 0, 1)));
        master.querySelector('[data-master-reset]')?.addEventListener('click', () => {
          this.audio.setMasterVolume(1);
          const slider = document.getElementById('master-volume-slider');
          if (slider) slider.value = 1;
        });
      }

      const btnReset = document.getElementById('btn-mixer-reset');
      btnReset?.addEventListener('click', () => {
        for (const track of this.project.audioTracks) {
          track.volume = 1;
          track.pan = 0;
          track.muted = false;
          track.solo = false;
          this.audio.applyTrack(track);
        }
        this.audio.setMasterVolume(1);
        const slider = document.getElementById('master-volume-slider');
        if (slider) slider.value = 1;
        this.project.dispatchEvent(new CustomEvent('trackschange'));
        this.project.dispatchEvent(new CustomEvent('projectchanged'));
      });
    }

    _bindFader(faderEl, getVal, setVal) {
      if (!faderEl) return;
      const fill = faderEl.querySelector('.mixer-fader-fill');
      const thumb = faderEl.querySelector('.mixer-fader-thumb');
      const valEl = faderEl.closest('.mixer-fader-wrap')?.querySelector('[data-fader-val]');
      const apply = (v) => {
        const pct = clamp(v, 0, 1) * 100;
        if (fill) fill.style.height = `${pct}%`;
        if (thumb) thumb.style.bottom = `${pct}%`;
        if (valEl) valEl.textContent = `${Math.round(pct)}%`;
      };
      apply(clamp(getVal(), 0, 1));
      const updateFromY = (clientY) => {
        const rect = faderEl.getBoundingClientRect();
        const ratio = 1 - (clientY - rect.top) / rect.height;
        const v = clamp(ratio, 0, 1);
        apply(v);
        setVal(v);
      };
      faderEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._dragTarget = faderEl;
        faderEl.classList.add('dragging');
        try { faderEl.setPointerCapture(e.pointerId); } catch (_) {}
        updateFromY(e.clientY);
        const onMove = (ev) => updateFromY(ev.clientY);
        const onUp = () => {
          faderEl.removeEventListener('pointermove', onMove);
          faderEl.removeEventListener('pointerup', onUp);
          faderEl.removeEventListener('pointercancel', onUp);
          faderEl.classList.remove('dragging');
          this._dragTarget = null;
        };
        faderEl.addEventListener('pointermove', onMove);
        faderEl.addEventListener('pointerup', onUp);
        faderEl.addEventListener('pointercancel', onUp);
      });
    }

    _tick() {
      if (this.stripsEl) {
        if (!this._dragTarget) {
          for (const track of this.project.audioTracks) {
            const strip = this.stripsEl.querySelector(`.mixer-strip[data-track-id="${track.id}"]`);
            if (strip) this._syncStrip(track, strip);
          }
        }
        const master = this.stripsEl.querySelector('.mixer-strip.master');
        if (master) this._syncMaster(master);
      }
    }

    _syncStrip(track, strip) {
      const btnMute = strip.querySelector('.mixer-ms-btn.mute');
      const btnSolo = strip.querySelector('.mixer-ms-btn.solo');
      if (btnMute) btnMute.classList.toggle('active', !!track.muted);
      if (btnSolo) btnSolo.classList.toggle('active', !!track.solo);
      const fader = strip.querySelector('[data-fader]');
      const fill = fader?.querySelector('.mixer-fader-fill');
      const thumb = fader?.querySelector('.mixer-fader-thumb');
      const valEl = strip.querySelector('[data-fader-val]');
      const vol = clamp(track.volume ?? 1, 0, 1);
      if (fill) fill.style.height = `${vol * 100}%`;
      if (thumb) thumb.style.bottom = `${vol * 100}%`;
      if (valEl) valEl.textContent = `${Math.round(vol * 100)}%`;
      const pan = strip.querySelector('[data-pan]');
      if (pan && Math.abs(parseFloat(pan.value) - (track.pan ?? 0)) > 0.01) pan.value = track.pan ?? 0;
      const panVal = strip.querySelector('[data-pan-val]');
      if (panVal) panVal.textContent = this._panLabel(track.pan ?? 0);
      const meter = strip.querySelector('.mixer-meter-fill');
      if (meter) meter.style.height = `${this.audio.getTrackLevel(track.id) * 100}%`;
    }

    _syncMaster(master) {
      const vol = this.audio.masterVolume;
      const meter = master.querySelector('.mixer-meter-fill');
      if (meter) meter.style.height = `${this.audio.getPeakLevel() * 100}%`;
      if (!this._dragTarget) {
        const fader = master.querySelector('[data-fader]');
        const fill = fader?.querySelector('.mixer-fader-fill');
        const thumb = fader?.querySelector('.mixer-fader-thumb');
        const valEl = master.querySelector('[data-fader-val]');
        const pct = vol * 100;
        if (fill) fill.style.height = `${pct}%`;
        if (thumb) thumb.style.bottom = `${pct}%`;
        if (valEl) valEl.textContent = `${Math.round(pct)}%`;
      }
    }
  }

  class AudioEffects {
    constructor(container, project, audio) {
      this.container = container;
      this.project = project;
      this.audio = audio;
      this.targetClipId = null;
      this.container.innerHTML = `<div class="fx-body" id="fx-body"></div>`;
      this.body = this.container.querySelector('#fx-body');
      this.project.addEventListener('selectionchange', (e) => {
        this.setTarget(e.detail.clipId || null);
      });
      this.project.addEventListener('trackschange', () => this.render());
      this.project.addEventListener('projectchanged', () => {
        if (this.targetClipId && !this.project.clips.has(this.targetClipId)) this.setTarget(null);
      });
      this.render();
    }

    setTarget(clipId) {
      const clip = clipId ? this.project.clips.get(clipId) : null;
      this.targetClipId = clip && clip.type === TRACK_TYPES.AUDIO ? clipId : null;
      this.render();
    }

    _clipOptionsHtml() {
      const audioClips = [...this.project.clips.values()].filter(c => c.type === TRACK_TYPES.AUDIO);
      audioClips.sort((a, b) =>
        (this.project.audioTracks.findIndex(t => t.id === a.trackId) - this.project.audioTracks.findIndex(t => t.id === b.trackId)) ||
        (a.startTime - b.startTime));
      let html = `<select class="fx-select" id="fx-clip-select">`;
      html += `<option value="">— Selected audio clip —</option>`;
      for (const c of audioClips) {
        const track = this.project.getTrack(c.trackId);
        html += `<option value="${c.id}" ${c.id === this.targetClipId ? 'selected' : ''}>${c.name} · ${track ? track.name : '?'} · ${c.startTime.toFixed(1)}s</option>`;
      }
      html += `</select>`;
      return html;
    }

    render() {
      if (!this.body) return;
      const clip = this.targetClipId ? this.project.clips.get(this.targetClipId) : null;
      if (!clip) {
        this.body.innerHTML = `
          <div class="fx-target-row">
            <span class="fx-label">Target Clip</span>
            ${this._clipOptionsHtml()}
          </div>
          <div class="mixer-empty">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 3v3M12 9v12M5 3v8M5 15v6M19 3v4M19 11v10"/><rect x="2" y="11" width="6" height="4" rx="1"/><rect x="16" y="7" width="6" height="4" rx="1"/><rect x="9" y="9" width="6" height="4" rx="1"/></svg>
            <div class="empty-title">Select an audio clip</div>
            <div class="empty-sub">Pick a clip above (or select an audio clip on the timeline) to apply per-clip effects — EQ, echo, reverb &amp; compression.</div>
          </div>
        `;
      } else {
        const fx = fxFor(clip);
        const eqOn = Math.abs(fx.eqLow) > 0.05 || Math.abs(fx.eqMid) > 0.05 || Math.abs(fx.eqHigh) > 0.05;
        const volPct = Math.round((clip.volume ?? 1) * 100);
        this.body.innerHTML = `
          <div class="fx-target-row">
            <span class="fx-label">Target Clip</span>
            ${this._clipOptionsHtml()}
          </div>
          <div class="fx-card">
            <div class="fx-card-header">
              <span class="fx-card-title">Level</span>
              <span class="fx-card-status ${(clip.volume ?? 1) !== 1 ? 'on' : ''}">${(clip.volume ?? 1) !== 1 ? 'adjusted' : 'default'}</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Volume</span>
              <input type="range" data-fx="volume" min="0" max="2" step="0.05" value="${clip.volume ?? 1}" />
              <span class="fx-row-val" data-fxval="volume">${volPct}%</span>
            </div>
          </div>
          <div class="fx-card">
            <div class="fx-card-header">
              <span class="fx-card-title">Equalizer</span>
              <span class="fx-card-status ${eqOn ? 'on' : ''}">${eqOn ? 'on' : 'off'}</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Low</span>
              <input type="range" data-fx="eqLow" min="-18" max="18" step="0.5" value="${fx.eqLow}" />
              <span class="fx-row-val" data-fxval="eqLow">${fx.eqLow > 0 ? '+' : ''}${fx.eqLow} dB</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Mid</span>
              <input type="range" data-fx="eqMid" min="-18" max="18" step="0.5" value="${fx.eqMid}" />
              <span class="fx-row-val" data-fxval="eqMid">${fx.eqMid > 0 ? '+' : ''}${fx.eqMid} dB</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">High</span>
              <input type="range" data-fx="eqHigh" min="-18" max="18" step="0.5" value="${fx.eqHigh}" />
              <span class="fx-row-val" data-fxval="eqHigh">${fx.eqHigh > 0 ? '+' : ''}${fx.eqHigh} dB</span>
            </div>
          </div>
          <div class="fx-card">
            <div class="fx-card-header">
              <span class="fx-card-title">Echo / Delay</span>
              <span class="fx-card-status ${fx.echoMix > 0.02 ? 'on' : ''}">${fx.echoMix > 0.02 ? 'on' : 'off'}</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Mix</span>
              <input type="range" data-fx="echoMix" min="0" max="1" step="0.01" value="${fx.echoMix}" />
              <span class="fx-row-val" data-fxval="echoMix">${Math.round(fx.echoMix * 100)}%</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Time</span>
              <input type="range" data-fx="echoTime" min="0.02" max="1.5" step="0.01" value="${fx.echoTime}" />
              <span class="fx-row-val" data-fxval="echoTime">${fx.echoTime.toFixed(2)}s</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Feedback</span>
              <input type="range" data-fx="echoFeedback" min="0" max="0.85" step="0.01" value="${fx.echoFeedback}" />
              <span class="fx-row-val" data-fxval="echoFeedback">${Math.round(fx.echoFeedback * 100)}%</span>
            </div>
          </div>
          <div class="fx-card">
            <div class="fx-card-header">
              <span class="fx-card-title">Reverb</span>
              <span class="fx-card-status ${fx.reverbMix > 0.02 ? 'on' : ''}">${fx.reverbMix > 0.02 ? 'on' : 'off'}</span>
            </div>
            <div class="fx-row">
              <span class="fx-row-label">Mix</span>
              <input type="range" data-fx="reverbMix" min="0" max="1" step="0.01" value="${fx.reverbMix}" />
              <span class="fx-row-val" data-fxval="reverbMix">${Math.round(fx.reverbMix * 100)}%</span>
            </div>
          </div>
          <div class="fx-card">
            <div class="fx-card-header">
              <span class="fx-card-title">Compressor</span>
              <span class="fx-card-status ${fx.compressor ? 'on' : ''}">${fx.compressor ? 'on' : 'off'}</span>
            </div>
            <div class="fx-toggle-row">
              <span class="fx-row-label">Enable</span>
              <label class="fx-toggle">
                <input type="checkbox" data-fx="compressor" ${fx.compressor ? 'checked' : ''} />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div class="fx-actions">
            <button class="btn-fx-reset" id="fx-reset">Reset All Effects</button>
          </div>
        `;
      }
      this._bind();
    }

    _bind() {
      const select = this.body.querySelector('#fx-clip-select');
      select?.addEventListener('change', (e) => this.setTarget(e.target.value || null));
      const clip = this.targetClipId ? this.project.clips.get(this.targetClipId) : null;
      if (!clip) return;
      this.body.querySelectorAll('[data-fx]').forEach((input) => {
        const key = input.dataset.fx;
        input.addEventListener('input', (e) => {
          let v = key === 'compressor' ? e.target.checked : parseFloat(e.target.value);
          if (key === 'volume') clip.volume = v;
          else fxFor(clip)[key] = v;
          const valEl = this.body.querySelector(`[data-fxval="${key}"]`);
          if (valEl) valEl.textContent = this._fmtVal(key, v);
          this.audio.updateClipEffects(clip);
        });
      });
      this.body.querySelector('#fx-reset')?.addEventListener('click', () => {
        clip.volume = 1;
        clip.effects = { ...FX_DEFAULTS };
        this.audio.updateClipEffects(clip);
        this.render();
      });
    }

    _fmtVal(key, v) {
      switch (key) {
        case 'volume': return `${Math.round(v * 100)}%`;
        case 'eqLow': case 'eqMid': case 'eqHigh': return `${v > 0 ? '+' : ''}${v} dB`;
        case 'echoTime': return `${v.toFixed(2)}s`;
        case 'echoMix': case 'echoFeedback': case 'reverbMix': return `${Math.round(v * 100)}%`;
        default: return String(v);
      }
    }
  }

  // ==========================================
  // 13. SHORTCUTS & APP BOOTSTRAP
  // ==========================================

  class App {
    constructor() {
      this.project = new ProjectState();
      this.previewCanvas = document.getElementById('player-canvas');
      this.compositor = new VideoCompositor(this.previewCanvas, this.project);
      this.audio = new AudioEngine(this.project);
      this.player = new PlayerEngine(this.project, this.compositor, this.audio);
      this.exporter = new VideoExporter(this.project, this.compositor, this.audio);

      this.mediaLibrary = new MediaLibrary(document.getElementById('panel-media-library'), this.project);
      this.inspector = new Inspector(document.getElementById('panel-inspector'), this.project, this.compositor);
      this.timeline = new Timeline(document.getElementById('timeline-container'), this.project, this.player);
      this.keyframeTimeline = new KeyframeTimeline(this.project, this.compositor);
      this.mixer = new AudioMixer(document.getElementById('panel-mixer'), this.project, this.audio);
      this.effects = new AudioEffects(document.getElementById('panel-effects'), this.project, this.audio);

      this.initUI();
      this.initShortcuts();
      this.initExportModal();
      this.initProjectSettingsModal();
      this.initProjectFileIO();
      this.initRecordModal();
      this.startVUMeter();

      const nameEl0 = document.getElementById('header-project-name');
      if (nameEl0) nameEl0.value = this.project.name;

      setTimeout(() => this._loadDefaultSample(), 100);
    }

    // Boots the editor with the standard sample project (the timeline the user
    // set up) instead of the empty default. Prefers the sample embedded in
    // index.html (window.EDITONGO_DEFAULT_SAMPLE) so it also works when the
    // generator is downloaded/opened as a single HTML file; falls back to the
    // src/data/default-sample.json fetch (Perchance layout), then to
    // data/default-sample.json (standalone/GitHub Pages layout where the
    // contents of src/ are served from the site root), then to the legacy demo pack.
    async _loadDefaultSample() {
      try {
        if (this.project.clips.size > 0) return;
        let data = null;
        if (window.EDITONGO_DEFAULT_SAMPLE && window.EDITONGO_DEFAULT_SAMPLE.format === 'editongo-project') {
          data = window.EDITONGO_DEFAULT_SAMPLE;
        } else {
          let res = null;
          try {
            res = await fetch('src/data/default-sample.json');
          } catch (_) { res = null; }
          if (!res || !res.ok) res = await fetch('data/default-sample.json');
          if (!res.ok) throw new Error('HTTP ' + res.status);
          data = await res.json();
        }
        if (data && data.format === 'editongo-project') {
          await this.importProject(data);
          return;
        }
        throw new Error('unexpected payload');
      } catch (e) {
        console.warn('Default sample project unavailable, loading the legacy demo pack:', e);
        this.mediaLibrary.loadSamplePack();
      }
    }

    initUI() {
      const curTimeEl = document.getElementById('timecode-current');
      const durTimeEl = document.getElementById('timecode-duration');
      const updateTC = () => {
        if (curTimeEl) curTimeEl.textContent = formatTimecode(this.project.currentTime, this.project.fps);
        if (durTimeEl) durTimeEl.textContent = formatTimecode(this.project.duration, this.project.fps);
      };
      this.project.addEventListener('timeupdate', updateTC);
      this.project.addEventListener('durationchange', updateTC);
      updateTC();

      const totalDurValEl = document.getElementById('timeline-total-duration-val');
      const updateTotalDuration = () => {
        if (!totalDurValEl) return;
        let maxEnd = 0;
        for (const clip of this.project.clips.values()) {
          const end = clip.startTime + clip.duration;
          if (end > maxEnd) maxEnd = end;
        }
        totalDurValEl.textContent = formatTimecode(maxEnd, this.project.fps);
        const pill = totalDurValEl.parentElement;
        if (pill) pill.classList.toggle('timeline-duration-empty', maxEnd <= 0);
      };
      this.project.addEventListener('projectchanged', updateTotalDuration);
      this.project.addEventListener('durationchange', updateTotalDuration);
      this.project.addEventListener('projectsettingschanged', updateTotalDuration);
      updateTotalDuration();

      const btnPlay = document.getElementById('btn-play');
      const iconPlay = document.getElementById('icon-play');
      const iconPause = document.getElementById('icon-pause');

      this.project.addEventListener('playbackchange', (e) => {
        const isPlaying = e.detail.isPlaying;
        if (iconPlay && iconPause) {
          iconPlay.style.display = isPlaying ? 'none' : 'block';
          iconPause.style.display = isPlaying ? 'block' : 'none';
        }
      });

      btnPlay?.addEventListener('click', () => this.player.togglePlay());
      document.getElementById('btn-step-back')?.addEventListener('click', () => this.player.stepFrames(-1));
      document.getElementById('btn-step-fwd')?.addEventListener('click', () => this.player.stepFrames(1));
      document.getElementById('btn-jump-start')?.addEventListener('click', () => this.player.jumpTo('start'));
      document.getElementById('btn-jump-end')?.addEventListener('click', () => this.player.jumpTo('end'));

      // Loop & Mark In / Out buttons
      const btnLoop = document.getElementById('btn-loop');
      btnLoop?.addEventListener('click', () => {
        const looping = this.player.toggleLoop();
        btnLoop.classList.toggle('active', looping);
      });

      const btnMarkIn = document.getElementById('btn-mark-in');
      const btnMarkOut = document.getElementById('btn-mark-out');
      const btnClearMarks = document.getElementById('btn-clear-marks');

      btnMarkIn?.addEventListener('click', () => {
        this.project.setMarkIn();
        btnMarkIn.classList.add('active');
        if (btnClearMarks) btnClearMarks.style.display = 'inline-flex';
      });

      btnMarkOut?.addEventListener('click', () => {
        this.project.setMarkOut();
        btnMarkOut.classList.add('active');
        if (btnClearMarks) btnClearMarks.style.display = 'inline-flex';
      });

      btnClearMarks?.addEventListener('click', () => {
        this.project.clearMarks();
        btnMarkIn?.classList.remove('active');
        btnMarkOut?.classList.remove('active');
        btnClearMarks.style.display = 'none';
      });

      this.project.addEventListener('loopmarkschange', (e) => {
        const hasMarks = e.detail.loopIn !== null || e.detail.loopOut !== null;
        if (btnClearMarks) btnClearMarks.style.display = hasMarks ? 'inline-flex' : 'none';
        btnMarkIn?.classList.toggle('active', e.detail.loopIn !== null);
        btnMarkOut?.classList.toggle('active', e.detail.loopOut !== null);
      });

      const btnUndo = document.getElementById('btn-undo');
      const btnRedo = document.getElementById('btn-redo');
      this.project.addEventListener('historychange', (e) => {
        if (btnUndo) btnUndo.disabled = !e.detail.canUndo;
        if (btnRedo) btnRedo.disabled = !e.detail.canRedo;
      });
      btnUndo?.addEventListener('click', () => this.project.undo());
      btnRedo?.addEventListener('click', () => this.project.redo());

      const btnToolSplit = document.getElementById('btn-tool-split');
      const btnToolSelect = document.getElementById('btn-tool-select');
      btnToolSplit?.addEventListener('click', () => this.project.setTool(this.project.activeTool === 'split' ? 'select' : 'split'));
      btnToolSelect?.addEventListener('click', () => this.project.setTool('select'));

      this.project.addEventListener('toolchange', (e) => {
        btnToolSplit?.classList.toggle('active', e.detail.tool === 'split');
        btnToolSelect?.classList.toggle('active', e.detail.tool === 'select');
        document.body.classList.toggle('razor-cursor', e.detail.tool === 'split');
      });

      document.getElementById('btn-split-playhead')?.addEventListener('click', () => {
        if (this.project.selectedClipId) {
          this.project.splitClip(this.project.selectedClipId, this.project.currentTime);
        } else {
          const { videoClips, audioClips } = this.project.getActiveClips(this.project.currentTime);
          const all = [...videoClips, ...audioClips];
          if (all.length > 0) this.project.splitClip(all[0].id, this.project.currentTime);
        }
      });

      const btnDelete = document.getElementById('btn-delete-clip');
      btnDelete?.addEventListener('click', () => {
        if (this.project.selectedClipId) this.project.deleteClip(this.project.selectedClipId);
      });
      this.project.addEventListener('selectionchange', (e) => {
        if (btnDelete) btnDelete.disabled = !e.detail.clipId;
      });

      const btnSnap = document.getElementById('btn-toggle-snap');
      btnSnap?.addEventListener('click', () => this.project.toggleSnapping());
      this.project.addEventListener('snapchange', (e) => btnSnap?.classList.toggle('active', e.detail.enabled));

      // Toggle the Audio Mixer & Effects panel (workspace-right-panel)
      const btnMixer = document.getElementById('btn-toggle-mixer');
      const mixerPanel = document.getElementById('workspace-right-panel');
      btnMixer?.addEventListener('click', () => {
        const nextHidden = mixerPanel ? !mixerPanel.hidden : true;
        if (mixerPanel) mixerPanel.hidden = nextHidden;
        btnMixer.classList.toggle('active', !nextHidden);
      });

      // Zoom Controls (Playhead anchored)
      const zoomSlider = document.getElementById('timeline-zoom-slider');
      zoomSlider?.addEventListener('input', (e) => {
        this.timeline.setZoomAtAnchor(parseFloat(e.target.value));
      });
      document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
        const newZ = clamp(this.project.zoom * 1.3, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
        this.timeline.setZoomAtAnchor(newZ);
        if (zoomSlider) zoomSlider.value = newZ;
      });
      document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
        const newZ = clamp(this.project.zoom / 1.3, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
        this.timeline.setZoomAtAnchor(newZ);
        if (zoomSlider) zoomSlider.value = newZ;
      });

      document.getElementById('master-volume-slider')?.addEventListener('input', (e) => {
        this.audio.setMasterVolume(parseFloat(e.target.value));
      });

      const btnGizmo = document.getElementById('btn-toggle-gizmo');
      btnGizmo?.addEventListener('click', () => {
        this.compositor.showGizmo = !this.compositor.showGizmo;
        btnGizmo.classList.toggle('active', this.compositor.showGizmo);
        this.compositor.renderFrame(this.project.currentTime, true);
      });

      document.getElementById('btn-toggle-grid')?.addEventListener('click', (e) => {
        this.compositor.showGrid = !this.compositor.showGrid;
        e.currentTarget.classList.toggle('active', this.compositor.showGrid);
        this.compositor.renderFrame(this.project.currentTime, true);
      });

      document.getElementById('btn-fullscreen-preview')?.addEventListener('click', () => {
        const container = document.querySelector('.player-preview-card');
        if (!document.fullscreenElement) container?.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
      });

      const tabMedia = document.getElementById('tab-media');
      const tabInspector = document.getElementById('tab-inspector');
      const panelMedia = document.getElementById('panel-media-library');
      const panelInspector = document.getElementById('panel-inspector');

      tabMedia?.addEventListener('click', () => {
        tabMedia.classList.add('active');
        tabInspector.classList.remove('active');
        panelMedia.style.display = 'flex';
        panelInspector.style.display = 'none';
      });

      tabInspector?.addEventListener('click', () => {
        tabInspector.classList.add('active');
        tabMedia.classList.remove('active');
        panelInspector.style.display = 'flex';
        panelMedia.style.display = 'none';
      });

      const tabMixer = document.getElementById('tab-mixer');
      const tabEffects = document.getElementById('tab-effects');
      const panelMixer = document.getElementById('panel-mixer');
      const panelEffects = document.getElementById('panel-effects');

      tabMixer?.addEventListener('click', () => {
        tabMixer.classList.add('active');
        tabEffects.classList.remove('active');
        panelMixer.style.display = 'flex';
        panelEffects.style.display = 'none';
      });

      tabEffects?.addEventListener('click', () => {
        tabEffects.classList.add('active');
        tabMixer.classList.remove('active');
        panelEffects.style.display = 'flex';
        panelMixer.style.display = 'none';
      });

      this.project.addEventListener('selectionchange', (e) => {
        if (e.detail.clipId && tabInspector && panelInspector) {
          tabInspector.classList.add('active');
          tabMedia?.classList.remove('active');
          panelInspector.style.display = 'flex';
          if (panelMedia) panelMedia.style.display = 'none';
        }
      });

      // Track row height slider
      const trackHeightSlider = document.getElementById('timeline-track-height-slider');
      if (trackHeightSlider) {
        trackHeightSlider.value = TIMELINE_CONFIG.TRACK_HEIGHT;
        trackHeightSlider.addEventListener('input', (e) => {
          this.timeline.setTrackHeight(parseFloat(e.target.value));
        });
      }

      this.initTimelineResize();
    }

    initTimelineResize() {
      const divider = document.getElementById('timeline-resize-divider');
      const appWs = document.querySelector('.app-workspace');
      const lower = document.querySelector('.workspace-lower-timeline');
      if (!divider || !appWs || !lower) return;

      const applySaved = () => {
        if (window.innerWidth <= 720) return;
        let saved = 0;
        try { saved = parseFloat(localStorage.getItem('editongo-timeline-height') || ''); } catch (_) {}
        if (!saved) return;
        const maxH = Math.max(160, appWs.clientHeight - 160);
        const h = clamp(saved, 160, maxH);
        lower.style.flex = '0 0 auto';
        lower.style.height = `${h}px`;
      };

      divider.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || window.innerWidth <= 720) return;
        e.preventDefault();
        divider.classList.add('dragging');
        document.body.classList.add('timeline-resizing');
        const onMove = (ev) => {
          const rect = appWs.getBoundingClientRect();
          const h = clamp((rect.bottom - 1) - ev.clientY, 160, Math.max(160, rect.height - 140));
          lower.style.flex = '0 0 auto';
          lower.style.height = `${h}px`;
          try { localStorage.setItem('editongo-timeline-height', String(Math.round(h))); } catch (_) {}
        };
        const onUp = () => {
          divider.classList.remove('dragging');
          document.body.classList.remove('timeline-resizing');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      divider.addEventListener('dblclick', () => {
        lower.style.height = '';
        lower.style.flex = '';
        try { localStorage.removeItem('editongo-timeline-height'); } catch (_) {}
      });

      window.addEventListener('resize', applySaved);
      applySaved();
    }

    initExportModal() {
      const modal = document.getElementById('export-modal');
      const btnOpen = document.getElementById('btn-export-video');
      const btnClose = document.getElementById('btn-close-export');
      const btnStart = document.getElementById('btn-start-export');
      const btnCancel = document.getElementById('btn-cancel-export');
      const progressBox = document.getElementById('export-progress-container');
      const progressBar = document.getElementById('export-progress-bar');
      const progressText = document.getElementById('export-progress-text');
      const settingsForm = document.getElementById('export-settings-form');
      const durationValueEl = document.getElementById('export-duration-value');
      const durationSubEl = document.getElementById('export-duration-sub');

      const updateExportDuration = () => {
        if (!durationValueEl) return;
        let maxEnd = 0;
        for (const clip of this.project.clips.values()) {
          const end = clip.startTime + clip.duration;
          if (end > maxEnd) maxEnd = end;
        }
        durationValueEl.textContent = formatTimecode(maxEnd, this.project.fps);
        if (durationSubEl) durationSubEl.textContent = maxEnd <= 0 ? 'no clips on timeline' : `${maxEnd.toFixed(2)} seconds · ${Math.max(1, Math.round(maxEnd * this.project.fps))} frames @ ${this.project.fps}fps — render is exactly this long (no speed-up)`;
      };
      this.project.addEventListener('projectchanged', updateExportDuration);
      this.project.addEventListener('durationchange', updateExportDuration);
      this.project.addEventListener('projectsettingschanged', updateExportDuration);
      updateExportDuration();

      btnOpen?.addEventListener('click', () => {
        modal.classList.add('open');
        progressBox.style.display = 'none';
        settingsForm.style.display = 'block';
        btnStart.style.display = 'inline-flex';
        updateExportDuration();
      });

      btnClose?.addEventListener('click', () => {
        modal.classList.remove('open');
        this.exporter.cancelExport();
      });

      btnCancel?.addEventListener('click', () => {
        modal.classList.remove('open');
        this.exporter.cancelExport();
      });

      btnStart?.addEventListener('click', async () => {
        settingsForm.style.display = 'none';
        progressBox.style.display = 'block';
        btnStart.style.display = 'none';

        try {
          const fps = parseInt(document.getElementById('export-fps-select')?.value || '30', 10);
          const format = document.getElementById('export-format-select')?.value || 'mp4';
          const quality = document.getElementById('export-quality-select')?.value || 'medium';
          const audioBitrate = parseInt(document.getElementById('export-audio-bitrate-select')?.value || '192000', 10);
          const includeAudio = document.getElementById('export-include-audio')?.checked !== false;
          const resChoice = document.getElementById('export-resolution-select')?.value || 'match';
          let width, height;
          if (resChoice !== 'match') {
            const aspect = this.project.aspectRatio || '16:9';
            const table = {
              '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:3': [1440, 1080], '21:9': [2560, 1080] },
              '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720], '4:3': [960, 720], '21:9': [1280, 540] },
              '480p': { '16:9': [854, 480], '9:16': [480, 854], '1:1': [480, 480], '4:3': [640, 480], '21:9': [854, 360] },
            }[resChoice];
            if (table && table[aspect]) {
              width = table[aspect][0];
              height = table[aspect][1];
            }
          }
          let filename = (document.getElementById('export-filename-input')?.value || '').trim();
          if (!filename) filename = this.project.name || 'EditOnGo';
          filename = filename.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');

          const blob = await this.exporter.exportVideo({ fps, format, width, height, quality, audioBitrate, includeAudio }, (p) => {
            if (progressBar) progressBar.style.width = `${p.percentage}%`;
            if (progressText) progressText.textContent = `Rendering: ${p.percentage}% (${formatTimecode(p.currentTime, fps, false)} / ${formatTimecode(p.totalDuration, fps, false)})`;
          });
          if (this.exporter._cancelRequested) {
            if (progressText) progressText.textContent = 'Export cancelled.';
            return;
          }
          if (progressText) progressText.textContent = 'Rendering complete! Downloading...';
          this.exporter.downloadBlob(blob, filename);
          setTimeout(() => {
            const info = this.exporter._lastAudioInfo;
            let msg = 'Download started';
            if (info && !info.included) msg = 'Download started — sound OFF (Include audio was unchecked)';
            else if (info && info.mixed) msg = `Download started — sound included (${info.failures.length ? `${info.failures.length} clip(s) skipped, ` : ''}audio mixed in)`;
            else if (info) msg = 'Download started — NO sound: no decodable audio on the timeline' + (info.failures.length ? ` (failed: ${info.failures.slice(0, 3).join(', ')})` : '');
            if (progressText) progressText.textContent = msg;
          }, 400);
          setTimeout(() => modal.classList.remove('open'), 2400);
        } catch (err) {
          if (progressText) progressText.textContent = `Export failed: ${err.message}`;
        }
      });

      // NVENC was removed per the user's request — a WebCodecs/MediaRecorder
      // web export can't use NVIDIA's hardware encoder, so the option is gone.
    }

    initProjectSettingsModal() {
      const modal = document.getElementById('project-settings-modal');
      const btnOpen = document.getElementById('btn-project-settings');
      const btnClose = document.getElementById('btn-close-project-settings');
      const btnDone = document.getElementById('btn-save-project-settings');
      const fpsSel = document.getElementById('settings-fps-select');
      const aspectSel = document.getElementById('settings-aspect-select');
      const resSel = document.getElementById('settings-resolution-select');

      if (!modal || !btnOpen) return;

      fpsSel.innerHTML = FPS_OPTIONS.map(f => {
        const lbl = f === 24 ? '24 FPS (Cinematic)' : f === 30 ? '30 FPS (Standard)' : f === 60 ? '60 FPS (Smooth)' : `${f} FPS`;
        return `<option value="${f}">${lbl}</option>`;
      }).join('');
      aspectSel.innerHTML = Object.entries(ASPECT_RATIOS).map(([key, item]) =>
        `<option value="${key}">${item.label}</option>`).join('');

      const renderResolutionOptions = () => {
        const presets = RESOLUTION_PRESETS[this.project.aspectRatio] || RESOLUTION_PRESETS['16:9'];
        resSel.innerHTML = presets.map(([w, h, label]) => {
          const sel = (w === this.project.width && h === this.project.height) ? ' selected' : '';
          return `<option value="${w}x${h}"${sel}>${label} (${w} × ${h})</option>`;
        }).join('');
      };

      const syncModal = () => {
        fpsSel.value = String(this.project.fps);
        aspectSel.value = this.project.aspectRatio;
        renderResolutionOptions();
      };

      btnOpen.addEventListener('click', () => {
        syncModal();
        modal.classList.add('open');
      });
      btnClose?.addEventListener('click', () => modal.classList.remove('open'));
      btnDone?.addEventListener('click', () => modal.classList.remove('open'));
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('open');
      });

      fpsSel?.addEventListener('change', (e) => this.project.setFps(e.target.value));
      aspectSel?.addEventListener('change', (e) => {
        this.project.setAspectRatio(e.target.value);
        renderResolutionOptions();
      });
      resSel?.addEventListener('change', (e) => {
        const [w, h] = e.target.value.split('x').map(Number);
        this.project.setResolution(w, h);
      });

      // Keep the Inspector's Project Settings panel + ruler timecodes fresh.
      this.project.addEventListener('projectsettingschanged', () => {
        if (!this.project.selectedClipId) this.inspector.render();
        this.timeline.ruler.render(parseFloat(this.timeline.lanesContainer.style.width) || 1200);
      });

      // An undo/redo can revert fps/resolution while the modal is open — re-sync.
      this.project.addEventListener('projectchanged', () => {
        if (modal.classList.contains('open')) syncModal();
      });
    }

    initProjectFileIO() {
      const saveBtn = document.getElementById('btn-save-project');
      const modal = document.getElementById('save-project-modal');
      const btnClose = document.getElementById('btn-close-save-project');
      const btnDownload = document.getElementById('btn-save-project-download');
      const btnCopy = document.getElementById('btn-save-project-copy');
      const nameEl = document.getElementById('save-project-filename');
      const textarea = document.getElementById('save-project-json');
      let latestJson = '';
      let latestName = '';

      saveBtn?.addEventListener('click', async () => {
        if (!modal || !textarea) {
          this.showLoading('Building project file…');
          this.saveProjectFile()
            .then((name) => { this.hideLoading(); this.showToast(`Project saved: ${name}`, 4000); })
            .catch((err) => { this.hideLoading(); this.showToast(`Save failed: ${err.message}`, 6000); console.error(err); });
          return;
        }
        this.showLoading('Building project file…');
        try {
          const data = await this._serializeProject();
          latestJson = JSON.stringify(data);
          latestName = `${sanitizeFilename(data.project.name)}.editongo.json`;
          if (nameEl) nameEl.textContent = latestName;
          textarea.value = latestJson;
          textarea.scrollTop = 0;
          this.hideLoading();
          modal.classList.add('open');
        } catch (err) {
          this.hideLoading();
          this.showToast(`Save failed: ${err.message}`, 6000);
          console.error(err);
        }
      });

      btnClose?.addEventListener('click', () => modal?.classList.remove('open'));
      modal?.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });

      btnDownload?.addEventListener('click', () => {
        if (!latestJson) return;
        try {
          this.downloadProjectFile(latestJson, latestName);
          this.showToast(`Downloading ${latestName}…`, 5000);
        } catch (err) {
          this.showToast('Your browser blocked the download — use Copy to clipboard instead.', 6000);
        }
      });

      btnCopy?.addEventListener('click', async () => {
        if (!latestJson) return;
        try {
          await navigator.clipboard.writeText(latestJson);
          this.showToast(`Copied to clipboard — paste it into a file named ${latestName}`, 5000);
        } catch (_) {
          try {
            textarea?.focus();
            textarea?.select();
            document.execCommand('copy');
            this.showToast('Copied to clipboard — paste it into a file named ' + latestName, 5000);
          } catch (__) {
            textarea?.focus();
            textarea?.select();
            this.showToast('Select all (Ctrl+A) and copy the text manually', 6000);
          }
        }
      });

      const importBtn = document.getElementById('btn-import-project');
      const input = document.getElementById('project-import-input');
      importBtn?.addEventListener('click', () => input?.click());
      input?.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        this.showLoading('Importing project…');
        try {
          const data = JSON.parse(await file.text());
          await this.importProject(data);
          this.hideLoading();
          this.showToast(`Project imported: ${data.project?.name || file.name}`, 4000);
        } catch (err) {
          this.hideLoading();
          this.showToast(`Import failed: ${err.message}`, 6000);
          console.error('Project import failed:', err);
        }
      });
    }

    initRecordModal() {
      const modal = document.getElementById('record-modal');
      const btnOpen = document.getElementById('btn-record-audio');
      const btnClose = document.getElementById('btn-close-record');
      const btnCancelSetup = document.getElementById('btn-record-cancel-setup');
      const footer = document.getElementById('record-modal-footer');
      const btnStart = document.getElementById('btn-record-start');
      const setupForm = document.getElementById('record-setup-form');
      const activeView = document.getElementById('record-active-view');
      const micSelect = document.getElementById('record-mic-select');
      const micHint = document.getElementById('record-mic-hint');
      const trackSelect = document.getElementById('record-track-select');
      const destRadios = document.querySelectorAll('input[name="record-dest"]');
      const placementHint = document.getElementById('record-placement-hint');
      const timerEl = document.getElementById('record-timer');
      const statusLabel = document.getElementById('record-status-label');
      const statusRow = document.querySelector('.record-status-row');
      const levelFill = document.getElementById('record-level-fill');
      const btnPause = document.getElementById('btn-record-pause');
      const btnCancelRec = document.getElementById('btn-record-cancel');
      const btnStop = document.getElementById('btn-record-stop');

      if (!modal || !btnOpen) return;

      let stream = null;
      let mediaRecorder = null;
      let chunks = [];
      let recTimer = null;
      let levelTimer = null;
      let startTs = 0;
      let pausedMs = 0;
      let lastPauseTs = 0;
      let paused = false;
      let analysing = null;
      let destroyRec = null;
      let playbackAutoStarted = false;
      let wasPlayingAtStart = false;
      const COUNTDOWN_SECONDS = 3;
      const RECORD_GAIN = 2.0;
      let countdownActive = false;
      let countdownTimer = null;
      let countdownResolve = null;
      let micChain = null;
      const countdownWrap = document.getElementById('record-countdown');
      const countdownNum = document.getElementById('record-countdown-num');

      const stopTimers = () => {
        if (recTimer) { clearInterval(recTimer); recTimer = null; }
        if (levelTimer) { clearInterval(levelTimer); levelTimer = null; }
      };

      const cancelCountdown = () => {
        countdownActive = false;
        if (countdownTimer) { clearTimeout(countdownTimer); countdownTimer = null; }
        if (countdownWrap) countdownWrap.hidden = true;
        if (statusRow) statusRow.classList.remove('counting');
        if (countdownResolve) { const r = countdownResolve; countdownResolve = null; r(false); }
      };

      const runCountdown = () => new Promise((resolve) => {
        countdownResolve = resolve;
        countdownActive = true;
        if (statusLabel) statusLabel.textContent = 'Get ready…';
        if (statusRow) statusRow.classList.add('counting');
        let n = COUNTDOWN_SECONDS;
        const showNum = () => {
          if (countdownNum) {
            countdownNum.textContent = String(n);
            countdownNum.classList.remove('pop');
            void countdownNum.offsetWidth;
            countdownNum.classList.add('pop');
          }
        };
        if (countdownWrap) countdownWrap.hidden = false;
        showNum();
        const tick = () => {
          if (!countdownActive) return;
          n -= 1;
          if (n <= 0) {
            countdownActive = false;
            countdownResolve = null;
            if (countdownWrap) countdownWrap.hidden = true;
            if (statusRow) statusRow.classList.remove('counting');
            resolve(true);
            return;
          }
          showNum();
          countdownTimer = setTimeout(tick, 1000);
        };
        countdownTimer = setTimeout(tick, 1000);
      });

      const cleanup = () => {
        stopTimers();
        cancelCountdown();
        if (playbackAutoStarted) {
          playbackAutoStarted = false;
          if (this.project.isPlaying && this.player) this.player.pause();
        }
        if (analysing) { try { analysing.src.disconnect(); } catch (_) {} analysing = null; }
        if (micChain) {
          try { for (const n of [micChain.src, micChain.gain, micChain.comp, micChain.dest]) if (n && n.disconnect) n.disconnect(); } catch (_) {}
          micChain = null;
        }
        if (mediaRecorder && mediaRecorder.state !== 'inactive') { try { mediaRecorder.stop(); } catch (_) {} }
        mediaRecorder = null;
        if (stream) { for (const t of stream.getTracks()) t.stop(); stream = null; }
        chunks = [];
      };

      const fmtTime = (ms) => {
        const total = Math.max(0, Math.floor(ms / 1000));
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        const pad = (n) => String(n).padStart(2, '0');
        return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
      };

      const elapsedMs = () => {
        const now = paused ? lastPauseTs : performance.now();
        return Math.max(0, now - startTs - pausedMs);
      };

      const updateTimer = () => {
        if (timerEl) timerEl.textContent = fmtTime(elapsedMs());
      };

      const updateLevel = () => {
        if (!analysing) { if (levelFill) levelFill.style.width = '0%'; return; }
        const buf = new Uint8Array(analysing.an.frequencyBinCount);
        analysing.an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        const rms = Math.sqrt(sum / buf.length);
        const pct = Math.min(100, Math.round(rms * 320));
        if (levelFill) levelFill.style.width = `${pct}%`;
      };

      const populateTracks = () => {
        const tracks = this.project.audioTracks;
        trackSelect.innerHTML = tracks.map((t) => `<option value="${t.id}">${t.name}</option>`).join('');
        trackSelect.disabled = tracks.length === 0;
      };

      const populateMics = async () => {
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) throw new Error('no api');
          const devices = await navigator.mediaDevices.enumerateDevices();
          const mics = devices.filter((d) => d.kind === 'audioinput');
          if (mics.length > 1) {
            micSelect.innerHTML = mics.map((d, i) => `<option value="${d.deviceId}">${d.label || `Microphone ${i + 1}`}</option>`).join('');
            micSelect.style.display = '';
            if (micHint) micHint.textContent = '';
          } else {
            micSelect.innerHTML = '';
            micSelect.style.display = 'none';
            if (micHint) micHint.textContent = mics.length === 0 ? 'No microphone detected — plug one in and allow mic access when prompted.' : '';
          }
        } catch (_) {
          micSelect.innerHTML = '';
          micSelect.style.display = 'none';
          if (micHint) micHint.textContent = '';
        }
      };

      const syncDestUi = () => {
        const existing = document.querySelector('input[name="record-dest"]:checked')?.value === 'existing';
        trackSelect.disabled = !existing;
      };

      const setRecUi = (recording) => {
        setupForm.hidden = recording;
        activeView.hidden = !recording;
        if (footer) footer.style.display = recording ? 'none' : '';
      };

      const resetUi = () => {
        setRecUi(false);
        if (countdownWrap) countdownWrap.hidden = true;
        if (statusLabel) statusLabel.textContent = 'Recording…';
        if (statusRow) statusRow.classList.remove('paused');
        if (statusRow) statusRow.classList.remove('counting');
        if (levelFill) levelFill.style.width = '0%';
        if (timerEl) timerEl.textContent = '00:00';
        if (btnPause) btnPause.textContent = 'Pause';
        this._recordState = null;
      };

      const closeModal = () => {
        cleanup();
        resetUi();
        modal.classList.remove('open');
      };

      const updatePlacementHint = () => {
        if (placementHint) {
          placementHint.textContent = `After a ${COUNTDOWN_SECONDS}-second countdown, playback will run from the playhead (${formatTimecode(this.project.currentTime, this.project.fps)}) so you know when to speak — the voice clip is placed at that starting position.`;
        }
      };

      btnOpen.addEventListener('click', async () => {
        populateTracks();
        syncDestUi();
        updatePlacementHint();
        await populateMics();
        modal.classList.add('open');
      });

      btnClose?.addEventListener('click', closeModal);
      btnCancelSetup?.addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
      destRadios.forEach((r) => r.addEventListener('change', syncDestUi));
      this.project.addEventListener('timeupdate', () => {
        if (modal.classList.contains('open')) updatePlacementHint();
      });

      btnStart?.addEventListener('click', async () => {
        try {
          const existing = document.querySelector('input[name="record-dest"]:checked')?.value === 'existing';
          this._recDest = { newTrack: !existing, trackId: existing ? trackSelect.value : null };

          const deviceId = micSelect && micSelect.style.display !== 'none' ? micSelect.value : undefined;
          const micOpts = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
          if (deviceId) micOpts.deviceId = { exact: deviceId };
          stream = await navigator.mediaDevices.getUserMedia({ audio: micOpts });

          const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/wav'];
          const mime = (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported)
            ? (candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '') : '';
          chunks = [];

          // Route the mic through a real-time gain boost (+6 dB) plus a
          // safety limiter so quiet voices still record clearly without
          // clipping on loud bursts. Falls back to the raw stream if the
          // AudioContext can't be created or WebAudio routing is unavailable.
          let recorderStream = stream;
          micChain = null;
          await this.audio.ensureContext();
          if (this.audio.audioCtx) {
            try {
              const src = this.audio.audioCtx.createMediaStreamSource(stream);
              const gain = this.audio.audioCtx.createGain();
              gain.gain.value = RECORD_GAIN;
              const comp = this.audio.audioCtx.createDynamicsCompressor();
              comp.threshold.value = -10;
              comp.knee.value = 6;
              comp.ratio.value = 12;
              comp.attack.value = 0.002;
              comp.release.value = 0.18;
              const an = this.audio.audioCtx.createAnalyser();
              an.fftSize = 512;
              src.connect(gain);
              gain.connect(comp);
              comp.connect(an);
              analysing = { src, an };
              if (typeof this.audio.audioCtx.createMediaStreamDestination === 'function') {
                const dest = this.audio.audioCtx.createMediaStreamDestination();
                comp.connect(dest);
                recorderStream = dest.stream;
                micChain = { src, gain, comp, dest };
              } else {
                micChain = { src, gain, comp };
              }
            } catch (_) {}
          }

          mediaRecorder = new MediaRecorder(recorderStream, mime ? { mimeType: mime } : undefined);
          mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          mediaRecorder.onstop = () => this._finishRecording(blobOf(), mediaRecorder ? mediaRecorder.mimeType : '');

          wasPlayingAtStart = this.project.isPlaying;
          playbackAutoStarted = !wasPlayingAtStart;
          if (wasPlayingAtStart && this.project.isPlaying && this.player) this.player.pause();

          setRecUi(true);
          if (timerEl) timerEl.textContent = '00:00';
          if (levelFill) levelFill.style.width = '0%';
          levelTimer = setInterval(updateLevel, 120);

          const countdownOk = await runCountdown();
          if (!countdownOk) {
            if (wasPlayingAtStart && this.player && !this.project.isPlaying) this.player.play();
            return;
          }

          if (!this.project.isPlaying && this.player) {
            await this.player.play();
          }
          if (!mediaRecorder) return;

          this._recDest.recStartTime = this.project.currentTime;

          mediaRecorder.start();
          startTs = performance.now();
          pausedMs = 0;
          paused = false;
          lastPauseTs = 0;
          this._recordState = 'recording';
          btnOpen.classList.add('recording');
          if (statusLabel) statusLabel.textContent = 'Recording…';
          updateTimer();
          recTimer = setInterval(updateTimer, 200);
        } catch (err) {
          cleanup();
          this.showToast(`Could not start recording: ${err.name || err.message || 'microphone unavailable'}`, 6000);
        }
      });

      const blobOf = () => new Blob(chunks, { type: (mediaRecorder && mediaRecorder.mimeType) || 'audio/webm' });

      btnPause?.addEventListener('click', () => {
        if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
        if (!paused) {
          mediaRecorder.pause();
          paused = true;
          lastPauseTs = performance.now();
          if (this.project.isPlaying) this.player.pause();
          if (btnPause) btnPause.textContent = 'Resume';
          if (statusLabel) statusLabel.textContent = 'Paused';
          if (statusRow) statusRow.classList.add('paused');
          if (btnOpen) btnOpen.classList.remove('recording');
        } else {
          mediaRecorder.resume();
          pausedMs += performance.now() - lastPauseTs;
          lastPauseTs = 0;
          paused = false;
          if (!this.project.isPlaying) this.player.play();
          if (btnPause) btnPause.textContent = 'Pause';
          if (statusLabel) statusLabel.textContent = 'Recording…';
          if (statusRow) statusRow.classList.remove('paused');
          if (btnOpen) btnOpen.classList.add('recording');
        }
        updateTimer();
      });

      btnCancelRec?.addEventListener('click', () => {
        chunks = [];
        cleanup();
        resetUi();
        modal.classList.remove('open');
      });

      btnStop?.addEventListener('click', () => {
        if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
        if (mediaRecorder.state === 'paused') {
          pausedMs += performance.now() - lastPauseTs;
          paused = false;
        }
        mediaRecorder.stop();
      });

      // onstop handler → add the recording to the project, close the modal.
      this._finishRecording = async (blob, mime) => {
        const durMs = elapsedMs();
        cleanup();
        if (btnOpen) btnOpen.classList.remove('recording');
        const duration = Math.max(0.05, durMs / 1000);
        if (duration < 0.2) {
          this.showToast('Recording was too short — nothing was added.', 4000);
          resetUi();
          modal.classList.remove('open');
          return;
        }
        if (blob.size === 0) {
          this.showToast('No audio was captured — nothing added.', 4000);
          resetUi();
          modal.classList.remove('open');
          return;
        }
        try {
          const { clip, track } = await this._addRecordingToProject(blob, duration, this._recDest || { newTrack: true });
          const trackName = track ? track.name : 'new audio track';
          this.showToast(`Added "${clip.name}" to ${trackName} at ${formatTimecode(clip.startTime, this.project.fps)}`, 4500);
        } catch (err) {
          console.error('Failed to add recording:', err);
          this.showToast('Recording finished but could not be added: ' + err.message, 6000);
        }
        resetUi();
        modal.classList.remove('open');
      };
    }

    // Turns a recorded audio blob into an asset + timeline clip on the chosen
    // destination (new audio track, or an existing track picked by the user).
    // Returns { asset, clip, track }.
    async _addRecordingToProject(blob, duration, dest = null) {
      const project = this.project;
      const url = URL.createObjectURL(blob);
      let peaks = null;
      try {
        await this.audio.ensureContext();
        const buf = await this.audio.audioCtx.decodeAudioData(await blob.arrayBuffer());
        if (buf && buf.duration > 0) duration = buf.duration;
        peaks = buildPeaksFromBuffer(buf);
      } catch (e) {
        console.warn('Could not decode recording for waveform:', e);
      }

      this._micRecCount = (this._micRecCount || 0) + 1;
      const type = blob.type || '';
      const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : type.includes('wav') ? 'wav' : 'webm';
      const name = `Mic Recording ${this._micRecCount}.${ext}`;

      const asset = project.addAsset({
        name,
        type: 'audio',
        url,
        blob,
        duration,
        hasAudio: true,
        audioStreamCount: 1,
        audioPeaks: peaks,
      });

      let trackId = dest && !dest.newTrack && dest.trackId ? dest.trackId : null;
      let track = trackId ? project.getTrack(trackId) : null;
      if (!track || track.type !== TRACK_TYPES.AUDIO) {
        track = project.addAudioTrack(`Audio ${project.audioTracks.length + 1}`);
        trackId = track.id;
      }

      const startTime = Math.max(0, (dest && typeof dest.recStartTime === 'number') ? dest.recStartTime : project.currentTime);
      const clip = project.addClip({
        assetId: asset.id,
        type: 'audio',
        trackId,
        startTime,
        duration,
        name,
      }, false);

      this.timeline?.updateLayout?.();
      return { asset, clip, track };
    }

    async saveProjectFile() {
      const data = await this._serializeProject();
      return this.downloadProjectFile(JSON.stringify(data), `${sanitizeFilename(data.project.name)}.editongo.json`);
    }

    // Trigger a browser download of the project JSON. Returns the file name.
    // Note: some browsers (in-app browsers, strict download policies) silently
    // block programmatic <a download> clicks — the Save modal also offers
    // copy-to-clipboard and a selectable textarea as fallbacks.
    downloadProjectFile(json, name) {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return name;
    }

    // Everything that matters, as plain JSON: the whole timeline/clip state
    // plus every media asset. Blob URLs don't survive a reload, so media files
    // are embedded (base64) and re-materialized on import. Procedural assets
    // (gradients/backgrounds/samples) keep their data-URL thumb + params and
    // their audio is embedded separately when present.
    async _serializeProject() {
      const p = this.project;
      const snapshot = p.captureState();
      const assets = [];
      for (const a of p.assets.values()) {
        const rec = {};
        for (const [k, v] of Object.entries(a)) {
          if (k === 'blob' || k === 'audioStreams') continue;
          if ((k === 'url' || k === 'audioUrl' || k === 'thumbnailUrl') && typeof v === 'string' && v.startsWith('blob:')) continue;
          rec[k] = v;
        }
        if (a.blob) {
          try {
            rec.mediaData = await blobToBase64(a.blob);
            rec.mediaName = a.blob.name || a.name;
            rec.mediaType = a.blob.type || '';
          } catch (_) {}
        } else if (a.audioUrl && String(a.audioUrl).startsWith('blob:')) {
          try {
            const b = await (await fetch(a.audioUrl)).blob();
            rec.audioData = await blobToBase64(b);
            rec.audioType = b.type || 'audio/wav';
          } catch (_) {}
        }
        assets.push(rec);
      }
      return {
        format: 'editongo-project',
        version: 1,
        savedAt: new Date().toISOString(),
        project: {
          name: p.name,
          currentTime: p.currentTime,
          zoom: p.zoom,
          scrollLeft: p.scrollLeft,
          isSnappingEnabled: p.isSnappingEnabled,
          activeTool: p.activeTool,
          trackGroups: p.trackGroups || [],
          ...snapshot,
        },
        assets,
      };
    }

    async importProject(data) {
      if (!data || data.format !== 'editongo-project') throw new Error('Not an EditOnGo project file');
      const p = this.project;
      const snap = data.project || {};

      // Halt playback and drop the entire cached audio graph.
      if (p.isPlaying) this.player.pause();
      this.audio.resetForProject();
      for (const a of p.assets.values()) {
        if (a.url && String(a.url).startsWith('blob:')) URL.revokeObjectURL(a.url);
      }

      // Rebuild the media pool — blob URLs point at the embedded original media.
      p.assets.clear();
      for (const rec of data.assets || []) {
        const asset = { ...rec };
        delete asset.mediaData; delete asset.mediaName; delete asset.mediaType;
        delete asset.audioData; delete asset.audioType;
        asset.blob = null;
        if (rec.mediaData) {
          try {
            const blob = await dataUrlToBlob(rec.mediaData);
            asset.blob = blob;
            asset.url = URL.createObjectURL(blob);
            if (asset.type === 'image' && !asset.thumbnailUrl) asset.thumbnailUrl = asset.url;
          } catch (e) {
            console.warn('Could not restore asset media:', rec.name, e);
          }
        }
        if (rec.audioData) {
          try {
            asset.audioUrl = URL.createObjectURL(await dataUrlToBlob(rec.audioData));
          } catch (_) {}
        }
        // Multi-stream video: re-demux each audio stream into its own clip file
        // so every stream's audio clip plays again after the reload.
        if (asset.type === 'video' && (asset.audioStreamCount || 1) > 1 && asset.blob) {
          try {
            const streams = await extractPerStreamAudio(asset.blob);
            if (streams && streams.length) {
              asset.audioStreams = streams;
              asset.audioPeaks = streams[0].peaks || asset.audioPeaks || null;
            }
          } catch (e) {
            console.warn('Could not re-extract audio streams:', rec.name, e);
          }
        }
        p.assets.set(asset.id, asset);
      }

      // Restore timeline / project settings state.
      p.videoTracks = JSON.parse(JSON.stringify(snap.videoTracks || []));
      p.audioTracks = JSON.parse(JSON.stringify(snap.audioTracks || []));
      p.ensureTrackColors();
      p.clips.clear();
      for (const c of snap.clips || []) p.clips.set(c.id, { ...c });
      p.duration = snap.duration ?? p.duration;
      p.aspectRatio = snap.aspectRatio ?? p.aspectRatio;
      p.width = snap.width ?? p.width;
      p.height = snap.height ?? p.height;
      p.fps = snap.fps ?? p.fps;
      p.loopIn = snap.loopIn ?? null;
      p.loopOut = snap.loopOut ?? null;
      p.trackGroups = Array.isArray(snap.trackGroups) ? snap.trackGroups : [];
      p.name = snap.name || p.name;
      p.currentTime = clamp(snap.currentTime ?? 0, 0, Math.max(0, p.duration - 0.01));
      p.zoom = clamp(snap.zoom ?? p.zoom, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
      p.scrollLeft = Math.max(0, snap.scrollLeft || 0);
      p.isSnappingEnabled = snap.isSnappingEnabled ?? true;
      p.activeTool = snap.activeTool || 'select';
      p.selectedClipId = null;
      p.selectedClipIds.clear();
      p.isPlaying = false;
      p.undoStack = [];
      p.redoStack = [];
      p._pendingCapture = null;

      const nameEl = document.getElementById('header-project-name');
      if (nameEl) nameEl.value = p.name;

      const zoomSlider = document.getElementById('timeline-zoom-slider');
      if (zoomSlider) zoomSlider.value = p.zoom;
      const btnSplit = document.getElementById('btn-tool-split');
      const btnSelect = document.getElementById('btn-tool-select');
      btnSplit?.classList.toggle('active', p.activeTool === 'split');
      btnSelect?.classList.toggle('active', p.activeTool !== 'split');
      document.body.classList.toggle('razor-cursor', p.activeTool === 'split');

      // Re-render every panel + let the listeners rebuild rulers/playhead/audio.
      this.mediaLibrary.render();
      this.inspector.render();
      p.dispatchEvent(new CustomEvent('assetschange', { detail: {} }));
      p.dispatchEvent(new CustomEvent('trackschange'));
      p.dispatchEvent(new CustomEvent('durationchange'));
      p.dispatchEvent(new CustomEvent('projectsettingschanged'));
      p.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId: null } }));
      p.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: false, canRedo: false } }));
      p.dispatchEvent(new CustomEvent('projectchanged'));
      p.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: p.currentTime } }));
    }

    showToast(message, ms = 3000) {
      const toast = document.getElementById('app-toast');
      if (!toast) return;
      toast.textContent = message;
      toast.hidden = false;
      toast.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        toast.classList.remove('show');
        toast.hidden = true;
      }, ms);
    }

    showLoading(text = 'Working…') {
      const label = document.getElementById('app-loading-text');
      if (label) label.textContent = text;
      const ov = document.getElementById('app-loading-overlay');
      if (ov) ov.hidden = false;
    }

    hideLoading() {
      const ov = document.getElementById('app-loading-overlay');
      if (ov) ov.hidden = true;
    }

    initShortcuts() {
      window.addEventListener('keydown', (e) => {
        const tag = document.activeElement?.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

        const isCtrl = e.ctrlKey || e.metaKey;

        if (e.code === 'Space') {
          e.preventDefault();
          this.player.togglePlay();
        } else if (isCtrl && !e.shiftKey && e.code === 'KeyZ') {
          e.preventDefault();
          this.project.undo();
        } else if ((isCtrl && e.code === 'KeyY') || (isCtrl && e.shiftKey && e.code === 'KeyZ')) {
          e.preventDefault();
          this.project.redo();
        } else if (isCtrl && e.code === 'KeyA') {
          e.preventDefault();
          this.project.selectClips([...this.project.clips.keys()]);
        } else if (isCtrl && e.code === 'KeyC') {
          // Copy selected clip(s)
          e.preventDefault();
          const n = this.project.copySelectionToClipboard();
          this.showToast(n > 0 ? `Copied ${n} clip${n > 1 ? 's' : ''}` : 'Nothing to copy');
        } else if (isCtrl && e.code === 'KeyV') {
          // Paste clipboard at the playhead
          e.preventDefault();
          const pasted = this.project.pasteClipboard();
          this.showToast(pasted.length ? `Pasted ${pasted.length} clip${pasted.length > 1 ? 's' : ''}` : 'Clipboard is empty');
        } else if (!isCtrl && (e.code === 'KeyS' || e.code === 'KeyC')) {
          e.preventDefault();
          if (this.project.selectedClipId) {
            this.project.splitClip(this.project.selectedClipId, this.project.currentTime);
          } else {
            const { videoClips, audioClips } = this.project.getActiveClips(this.project.currentTime);
            const all = [...videoClips, ...audioClips];
            if (all.length > 0) this.project.splitClip(all[0].id, this.project.currentTime);
          }
        } else if (e.code === 'Delete' || e.code === 'Backspace') {
          if (this.project.selectedClipIds.size > 0) {
            e.preventDefault();
            this.project.deleteSelectedClips();
          }
        } else if (e.code === 'KeyI') {
          // Set In Point
          e.preventDefault();
          this.project.setMarkIn();
        } else if (e.code === 'KeyO') {
          // Set Out Point
          e.preventDefault();
          this.project.setMarkOut();
        } else if ((e.code === 'KeyX' && e.altKey) || (e.code === 'KeyX' && !this.project.selectedClipId)) {
          // Clear In/Out marks
          e.preventDefault();
          this.project.clearMarks();
        } else if (e.code === 'KeyL') {
          // Toggle loop
          e.preventDefault();
          const looping = this.player.toggleLoop();
          document.getElementById('btn-loop')?.classList.toggle('active', looping);
        } else if (e.code === 'KeyT') {
          // Toggle Gizmo
          e.preventDefault();
          const btnGizmo = document.getElementById('btn-toggle-gizmo');
          this.compositor.showGizmo = !this.compositor.showGizmo;
          btnGizmo?.classList.toggle('active', this.compositor.showGizmo);
          this.compositor.renderFrame(this.project.currentTime, true);
        } else if (e.code === 'KeyK') {
          e.preventDefault();
          if (e.shiftKey) {
            // Toggle the Keyframe Timeline panel
            this.keyframeTimeline.toggle();
          } else {
            // Add/remove keyframes at playhead (all transform props)
            const clip = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;
            this.inspector.toggleAllKeyframes(clip);
          }
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          if (e.shiftKey) this.player.stepSeconds(-1);
          else this.player.stepFrames(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          if (e.shiftKey) this.player.stepSeconds(1);
          else this.player.stepFrames(1);
        } else if (e.code === 'Home') {
          e.preventDefault();
          this.player.jumpTo('start');
        } else if (e.code === 'End') {
          e.preventDefault();
          this.player.jumpTo('end');
        }
      });
    }

    startVUMeter() {
      const vu = document.getElementById('vu-meter-bar');
      if (!vu) return;
      const tick = () => {
        const p = Math.min(100, Math.round(this.audio.getPeakLevel() * 100));
        vu.style.height = `${p}%`;
        if (p > 85) vu.style.backgroundColor = '#ef4444';
        else if (p > 65) vu.style.backgroundColor = '#eab308';
        else vu.style.backgroundColor = '#10b981';
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  // Initialize once DOM is ready or immediately if already loaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { window.editOnGoApp = new App(); });
  } else {
    window.editOnGoApp = new App();
  }

})();
