/**
 * EditOnGo - Real-time Video Layering & Compositing Engine
 * Handles Canvas 2D frame rendering, stacking order, transformations, opacity, and aspect ratio framing.
 */

export class VideoCompositor {
  constructor(canvas, projectState) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.project = projectState;

    // Cache of HTML5 Video and Image media elements: assetId -> HTMLMediaElement
    this.mediaElements = new Map();
    this.lastRenderedTime = -1;

    // Background styling
    this.backgroundColor = '#0b0f19'; // sleek dark background
    this.showGrid = false;
    this.showSafeZones = false;

    // Listen to project setting changes
    this.project.addEventListener('projectsettingschanged', () => this.resizeCanvas());
    this.resizeCanvas();
  }

  resizeCanvas() {
    this.canvas.width = this.project.width;
    this.canvas.height = this.project.height;
    this.renderFrame(this.project.currentTime, true);
  }

  /**
   * Get or create cached HTML5 video/image element for an asset
   * @param {Object} asset 
   * @returns {HTMLVideoElement|HTMLImageElement|null}
   */
  getMediaElement(asset) {
    if (!asset || !asset.url) return null;

    if (this.mediaElements.has(asset.id)) {
      return this.mediaElements.get(asset.id);
    }

    // Assets that carry a static preview (e.g. procedurally generated sample
    // "videos" whose url is an audio blob) render their preview image instead.
    if (asset.previewUrl) {
      const img = new Image();
      img.src = asset.previewUrl;
      img.crossOrigin = 'anonymous';
      this.mediaElements.set(asset.id, img);
      return img;
    }

    if (asset.type === 'image') {
      const img = new Image();
      img.src = asset.url;
      img.crossOrigin = 'anonymous';
      this.mediaElements.set(asset.id, img);
      return img;
    }

    if (asset.type === 'video') {
      const video = document.createElement('video');
      video.src = asset.url;
      video.crossOrigin = 'anonymous';
      video.playsInline = true;
      video.muted = true; // Audio is handled separately by Web Audio API
      video.preload = 'auto';
      // Flag unplayable containers/codecs (e.g. .mov on Chrome reports
      // video/quicktime canPlayType "" and never reaches readyState 2).
      // The compositor placeholder then explains instead of silently stalling.
      video.addEventListener('error', () => { asset.loadError = true; });
      this.mediaElements.set(asset.id, video);
      return video;
    }

    return null;
  }

  /**
   * Synchronize video elements to current playhead time
   * @param {Array} activeVideoClips 
   * @param {number} currentTime 
   * @param {boolean} isPlaying 
   */
  syncVideoElements(activeVideoClips, currentTime, isPlaying) {
    const activeAssetIds = new Set(activeVideoClips.map(c => c.assetId));

    // Pause any media elements that are not currently active
    for (const [assetId, el] of this.mediaElements) {
      if (!activeAssetIds.has(assetId) && el instanceof HTMLVideoElement && !el.paused) {
        el.pause();
      }
    }

    for (const clip of activeVideoClips) {
      const asset = this.project.getAsset(clip.assetId);
      if (!asset) continue;
      const el = this.getMediaElement(asset);
      if (!(el instanceof HTMLVideoElement)) continue;

      const mediaTime = clip.trimStart + (currentTime - clip.startTime);
      const clampedMediaTime = Math.max(0, Math.min(mediaTime, asset.duration || 9999));

      // If playing, check sync tolerance
      if (isPlaying) {
        const drift = Math.abs(el.currentTime - clampedMediaTime);
        if (drift > 0.25) {
          el.currentTime = clampedMediaTime;
        }
        if (el.paused && clampedMediaTime < (asset.duration || 9999)) {
          el.play().catch(() => {});
        }
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - clampedMediaTime) > 0.03) {
          el.currentTime = clampedMediaTime;
        }
      }
    }
  }

  /**
   * Render composite frame at given time
   * @param {number} time 
   * @param {boolean} force 
   */
  renderFrame(time = this.project.currentTime, force = false) {
    const { width, height } = this.canvas;
    const ctx = this.ctx;

    // Clear canvas background
    ctx.fillStyle = this.backgroundColor;
    ctx.fillRect(0, 0, width, height);

    // Draw background guide if active
    if (this.showGrid) {
      this._drawGrid(ctx, width, height);
    }

    const { videoClips } = this.project.getActiveClips(time);

    // Synchronize media playback
    this.syncVideoElements(videoClips, time, this.project.isPlaying);

    // Draw active video clips in layer order (bottom to top)
    for (const clip of videoClips) {
      const track = this.project.getTrack(clip.trackId);
      if (!track || !track.visible) continue;

      const asset = this.project.getAsset(clip.assetId);
      if (!asset) continue;

      const el = this.getMediaElement(asset);
      if (!el) continue;

      // Ensure image or video is ready to be drawn
      const isReady = (el instanceof HTMLVideoElement && el.readyState >= 2) ||
                      (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0);

      ctx.save();

      // Combined opacity (clip * track)
      const trackOpacity = track.opacity !== undefined ? track.opacity : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, (clip.opacity ?? 1) * trackOpacity));
      ctx.globalCompositeOperation = clip.blendMode || 'source-over';

      // Clip transformations: scale, rotation, translation
      const centerX = width / 2 + (clip.positionX || 0);
      const centerY = height / 2 + (clip.positionY || 0);
      ctx.translate(centerX, centerY);

      if (clip.rotation) {
        ctx.rotate((clip.rotation * Math.PI) / 180);
      }

      const scale = clip.scale || 1.0;
      ctx.scale(scale, scale);

      // Determine dimensions: fit aspect ratio of source asset into canvas bounds by default
      const assetWidth = asset.width || width;
      const assetHeight = asset.height || height;

      // Fit asset to project aspect ratio
      let drawW = width;
      let drawH = height;
      const scaleAspect = Math.min(width / assetWidth, height / assetHeight);
      drawW = assetWidth * scaleAspect;
      drawH = assetHeight * scaleAspect;

      if (isReady) {
        ctx.drawImage(el, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        // Placeholder rectangle while loading frame. If the browser cannot
        // decode the file (e.g. .mov/ProRes on Chrome), explain instead of
        // silently showing a solid color with the file name.
        const failed = asset.loadError || (el instanceof HTMLVideoElement && el.error);
        ctx.fillStyle = failed ? '#7f1d1d' : (clip.color || '#3b82f6');
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
        ctx.fillStyle = '#ffffff';
        ctx.font = '20px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (failed) {
          ctx.fillText('⚠ Cannot play this video', 0, -14);
          ctx.font = '14px Inter, sans-serif';
          ctx.fillText('Convert to MP4 (H.264) and re-import', 0, 14);
        } else {
          ctx.fillText(clip.name, 0, 0);
        }
      }

      // Highlight selected clip with transform border if selected
      if (this.project.selectedClipId === clip.id) {
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 2.5 / scale;
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);

        // Corner handles
        const handleSize = 12 / scale;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 3 / scale;
        [-drawW / 2, drawW / 2].forEach(x => {
          [-drawH / 2, drawH / 2].forEach(y => {
            ctx.fillRect(x - handleSize / 2, y - handleSize / 2, handleSize, handleSize);
            ctx.strokeRect(x - handleSize / 2, y - handleSize / 2, handleSize, handleSize);
          });
        });
      }

      ctx.restore();
    }

    if (this.showSafeZones) {
      this._drawSafeZones(ctx, width, height);
    }

    this.lastRenderedTime = time;
  }

  _drawGrid(ctx, width, height) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Rule of thirds
    ctx.moveTo(width / 3, 0); ctx.lineTo(width / 3, height);
    ctx.moveTo((width * 2) / 3, 0); ctx.lineTo((width * 2) / 3, height);
    ctx.moveTo(0, height / 3); ctx.lineTo(width, height / 3);
    ctx.moveTo(0, (height * 2) / 3); ctx.lineTo(width, (height * 2) / 3);
    // Center crosshair
    ctx.moveTo(width / 2 - 15, height / 2); ctx.lineTo(width / 2 + 15, height / 2);
    ctx.moveTo(width / 2, height / 2 - 15); ctx.lineTo(width / 2, height / 2 + 15);
    ctx.stroke();
    ctx.restore();
  }

  _drawSafeZones(ctx, width, height) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)'; // Amber safe zone
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    // 90% Action safe
    ctx.strokeRect(width * 0.05, height * 0.05, width * 0.9, height * 0.9);
    // 80% Title safe
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.4)';
    ctx.strokeRect(width * 0.1, height * 0.1, width * 0.8, height * 0.8);
    ctx.restore();
  }
}

