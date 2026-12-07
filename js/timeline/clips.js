/**
 * EditOnGo - Clip Rendering & Drag/Trim/Split Interaction
 * Manages timeline clip elements, left/right trim handles, dragging across time/tracks, and waveform rendering.
 */

import { TRACK_TYPES, TIMELINE_CONFIG } from '../state/constants.js';
import { createWaveformSVG, generateSyntheticPeaks } from '../utils/waveforms.js';
import { formatDuration } from '../utils/formatters.js';

export class ClipRenderer {
  constructor(lanesContainer, projectState) {
    this.lanesContainer = lanesContainer;
    this.project = projectState;

    this.dragState = null; // { type: 'move'|'trim-start'|'trim-end', clipId, startX, startY, origStartTime, origDuration, origTrimStart, origTrackId }
    this.initEvents();
  }

  initEvents() {
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mouseup', this._onMouseUp);
  }

  render() {
    // Clear all existing clips from all lanes
    const existingClips = this.lanesContainer.querySelectorAll('.timeline-clip');
    existingClips.forEach(el => el.remove());

    const zoom = this.project.zoom;

    for (const clip of this.project.clips.values()) {
      const lane = this.lanesContainer.querySelector(`.track-lane[data-track-id="${clip.trackId}"]`);
      if (!lane) continue;

      const clipEl = this._createClipElement(clip, zoom);
      lane.appendChild(clipEl);
    }
  }

  _createClipElement(clip, zoom) {
    const el = document.createElement('div');
    el.className = `timeline-clip ${clip.type}-clip ${this.project.selectedClipId === clip.id ? 'selected' : ''}`;
    el.id = `clip-${clip.id}`;
    el.dataset.clipId = clip.id;

    const left = clip.startTime * zoom;
    const width = Math.max(8, clip.duration * zoom);

    el.style.left = `${left}px`;
    el.style.width = `${width}px`;
    el.style.backgroundColor = clip.color;

    const isVideo = clip.type === TRACK_TYPES.VIDEO;

    // Build SVG Waveform for audio clips
    let waveformHtml = '';
    if (!isVideo) {
      const peaks = clip.audioPeaks || generateSyntheticPeaks(150);
      waveformHtml = createWaveformSVG(peaks, Math.max(200, Math.floor(width)), 40, 'rgba(255, 255, 255, 0.45)');
    }

    el.innerHTML = `
      <div class="trim-handle trim-handle-start" title="Trim start"></div>
      <div class="clip-content">
        <div class="clip-header">
          <span class="clip-type-icon">
            ${isVideo
              ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>'
              : '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/></svg>'}
          </span>
          <span class="clip-title">${clip.name}</span>
          <span class="clip-dur-badge">${formatDuration(clip.duration)}</span>
        </div>
        ${waveformHtml}
      </div>
      <div class="trim-handle trim-handle-end" title="Trim end"></div>
    `;

    // Event handlers
    el.addEventListener('mousedown', (e) => this._onClipMouseDown(e, clip));

    return el;
  }

  _onClipMouseDown(e, clip) {
    e.stopPropagation();

    // Check if Razor/Split tool is active
    if (this.project.activeTool === 'split') {
      const lane = e.currentTarget.parentElement;
      const rect = lane.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const splitTime = clickX / this.project.zoom;
      this.project.splitClip(clip.id, splitTime);
      return;
    }

    this.project.selectClip(clip.id);

    const isStartHandle = e.target.classList.contains('trim-handle-start');
    const isEndHandle = e.target.classList.contains('trim-handle-end');

    let dragType = 'move';
    if (isStartHandle) dragType = 'trim-start';
    else if (isEndHandle) dragType = 'trim-end';

    this.dragState = {
      type: dragType,
      clipId: clip.id,
      startX: e.clientX,
      startY: e.clientY,
      origStartTime: clip.startTime,
      origDuration: clip.duration,
      origTrimStart: clip.trimStart,
      origTrackId: clip.trackId,
      trackType: clip.type,
    };
  }

  _onMouseMove = (e) => {
    if (!this.dragState) return;

    const { type, clipId, startX, origStartTime, origDuration, origTrimStart, trackType } = this.dragState;
    const clip = this.project.clips.get(clipId);
    if (!clip) return;

    const deltaPx = e.clientX - startX;
    const deltaSec = deltaPx / this.project.zoom;

    if (type === 'move') {
      let targetStart = Math.max(0, origStartTime + deltaSec);
      // Snap target
      targetStart = this.project.getSnapTime(targetStart, clipId);

      // Check track hovering (Y axis)
      let targetTrackId = clip.trackId;
      const elementsUnder = document.elementsFromPoint(e.clientX, e.clientY);
      for (const el of elementsUnder) {
        const lane = el.closest('.track-lane');
        if (lane && lane.dataset.trackType === trackType) {
          targetTrackId = lane.dataset.trackId;
          break;
        }
      }

      this.project.updateClipPosition(clipId, targetStart, targetTrackId);
      this.render();
    } else if (type === 'trim-start') {
      let targetStart = origStartTime + deltaSec;
      targetStart = this.project.getSnapTime(targetStart, clipId);
      this.project.trimClip(clipId, 'start', targetStart);
      this.render();
    } else if (type === 'trim-end') {
      let targetEnd = origStartTime + origDuration + deltaSec;
      targetEnd = this.project.getSnapTime(targetEnd, clipId);
      this.project.trimClip(clipId, 'end', targetEnd);
      this.render();
    }
  };

  _onMouseUp = () => {
    if (this.dragState) {
      this.dragState = null;
    }
  };
}

