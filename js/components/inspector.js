/**
 * EditOnGo - Clip Inspector & Properties Panel
 * Controls transformations (scale, position X/Y, opacity, rotation, blend mode), audio levels, and timing.
 */

import { TRACK_TYPES, ASPECT_RATIOS } from '../state/constants.js';
import { formatTimecode, formatDuration } from '../utils/formatters.js';

export class Inspector {
  constructor(container, projectState) {
    this.container = container;
    this.project = projectState;

    this.initEvents();
    this.render();
  }

  initEvents() {
    this.project.addEventListener('selectionchange', () => this.render());
    this.project.addEventListener('projectchanged', () => this.render());
    this.project.addEventListener('projectsettingschanged', () => this.render());
  }

  render() {
    const selectedClip = this.project.selectedClipId ? this.project.clips.get(this.project.selectedClipId) : null;

    if (!selectedClip) {
      this.renderProjectSettings();
      return;
    }

    this.renderClipProperties(selectedClip);
  }

  renderProjectSettings() {
    this.container.innerHTML = `
      <div class="inspector-panel">
        <div class="inspector-header">
          <div class="inspector-title">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
            </svg>
            <span>Project Settings</span>
          </div>
        </div>

        <div class="inspector-content">
          <div class="prop-group">
            <label class="prop-label">Aspect Ratio</label>
            <select class="prop-select" id="aspect-ratio-select">
              ${Object.entries(ASPECT_RATIOS).map(([key, item]) => `
                <option value="${key}" ${this.project.aspectRatio === key ? 'selected' : ''}>${item.label}</option>
              `).join('')}
            </select>
          </div>

          <div class="prop-group-grid">
            <div class="prop-group">
              <label class="prop-label">Resolution</label>
              <div class="prop-static-val">${this.project.width} × ${this.project.height}</div>
            </div>
            <div class="prop-group">
              <label class="prop-label">Frame Rate</label>
              <div class="prop-static-val">${this.project.fps} fps</div>
            </div>
          </div>

          <div class="prop-group">
            <label class="prop-label">Total Duration</label>
            <div class="prop-static-val">${formatDuration(this.project.duration)} (${formatTimecode(this.project.duration, this.project.fps)})</div>
          </div>

          <div class="inspector-stats-box">
            <div class="stat-item">
              <span class="stat-num">${this.project.videoTracks.length}</span>
              <span class="stat-lbl">Video Tracks</span>
            </div>
            <div class="stat-item">
              <span class="stat-num">${this.project.audioTracks.length}</span>
              <span class="stat-lbl">Audio Tracks</span>
            </div>
            <div class="stat-item">
              <span class="stat-num">${this.project.clips.size}</span>
              <span class="stat-lbl">Clips</span>
            </div>
          </div>

          <div class="inspector-hint">
            💡 Select any clip on the timeline to customize its transformations, volume, scale, and positioning.
          </div>
        </div>
      </div>
    `;

    this.container.querySelector('#aspect-ratio-select')?.addEventListener('change', (e) => {
      this.project.setAspectRatio(e.target.value);
    });
  }

  renderClipProperties(clip) {
    const isVideo = clip.type === TRACK_TYPES.VIDEO;

    this.container.innerHTML = `
      <div class="inspector-panel">
        <div class="inspector-header">
          <div class="inspector-title">
            <span class="clip-dot" style="background: ${clip.color}"></span>
            <input type="text" class="clip-rename-input" id="clip-name-input" value="${clip.name}" title="Click to rename clip"/>
          </div>
          <span class="clip-type-pill ${clip.type}">${clip.type.toUpperCase()}</span>
        </div>

        <div class="inspector-content">
          <!-- TIMING SECTION -->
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

          ${isVideo ? `
            <!-- VIDEO TRANSFORM SECTION -->
            <div class="inspector-section-label">Video Layer Transform</div>

            <div class="prop-group">
              <div class="prop-label-row">
                <label class="prop-label">Scale</label>
                <span class="prop-val-display" id="val-scale">${Math.round((clip.scale || 1) * 100)}%</span>
              </div>
              <input type="range" class="prop-slider" id="slider-scale" min="0.2" max="2.5" step="0.05" value="${clip.scale || 1}"/>
            </div>

            <div class="prop-group">
              <label class="prop-label">PiP / Alignment Presets</label>
              <div class="pip-presets-grid">
                <button class="btn-pip" data-pos="top-left" title="Top Left PiP">Top-L</button>
                <button class="btn-pip" data-pos="top-right" title="Top Right PiP">Top-R</button>
                <button class="btn-pip" data-pos="center" title="Center Alignment">Center</button>
                <button class="btn-pip" data-pos="bottom-left" title="Bottom Left PiP">Bot-L</button>
                <button class="btn-pip" data-pos="bottom-right" title="Bottom Right PiP">Bot-R</button>
              </div>
            </div>

            <div class="prop-group-grid">
              <div class="prop-group">
                <div class="prop-label-row">
                  <label class="prop-label">Position X</label>
                  <span class="prop-val-display" id="val-posx">${Math.round(clip.positionX || 0)}px</span>
                </div>
                <input type="range" class="prop-slider" id="slider-posx" min="-800" max="800" step="10" value="${clip.positionX || 0}"/>
              </div>
              <div class="prop-group">
                <div class="prop-label-row">
                  <label class="prop-label">Position Y</label>
                  <span class="prop-val-display" id="val-posy">${Math.round(clip.positionY || 0)}px</span>
                </div>
                <input type="range" class="prop-slider" id="slider-posy" min="-600" max="600" step="10" value="${clip.positionY || 0}"/>
              </div>
            </div>

            <div class="prop-group">
              <div class="prop-label-row">
                <label class="prop-label">Opacity</label>
                <span class="prop-val-display" id="val-opacity">${Math.round((clip.opacity ?? 1) * 100)}%</span>
              </div>
              <input type="range" class="prop-slider" id="slider-opacity" min="0" max="1" step="0.02" value="${clip.opacity ?? 1}"/>
            </div>

            <div class="prop-group">
              <div class="prop-label-row">
                <label class="prop-label">Rotation</label>
                <span class="prop-val-display" id="val-rotation">${clip.rotation || 0}°</span>
              </div>
              <input type="range" class="prop-slider" id="slider-rotation" min="-180" max="180" step="1" value="${clip.rotation || 0}"/>
            </div>

            <div class="prop-group">
              <label class="prop-label">Blend Mode</label>
              <select class="prop-select" id="select-blend">
                <option value="source-over" ${clip.blendMode === 'source-over' ? 'selected' : ''}>Normal</option>
                <option value="screen" ${clip.blendMode === 'screen' ? 'selected' : ''}>Screen (Overlay Glow)</option>
                <option value="multiply" ${clip.blendMode === 'multiply' ? 'selected' : ''}>Multiply (Darken)</option>
                <option value="overlay" ${clip.blendMode === 'overlay' ? 'selected' : ''}>Overlay</option>
                <option value="lighten" ${clip.blendMode === 'lighten' ? 'selected' : ''}>Lighten</option>
                <option value="difference" ${clip.blendMode === 'difference' ? 'selected' : ''}>Difference</option>
              </select>
            </div>
          ` : ''}

          <!-- AUDIO SECTION -->
          <div class="inspector-section-label">Audio Level</div>
          <div class="prop-group">
            <div class="prop-label-row">
              <label class="prop-label">Volume</label>
              <span class="prop-val-display" id="val-volume">${Math.round((clip.volume ?? 1) * 100)}%</span>
            </div>
            <input type="range" class="prop-slider" id="slider-volume" min="0" max="2" step="0.05" value="${clip.volume ?? 1}"/>
          </div>

          <!-- ACTIONS -->
          <div class="inspector-actions-row">
            <button class="btn-inspector-action btn-split" id="btn-inspector-split" title="Split clip at playhead position (S)">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>
              </svg>
              Split at Playhead
            </button>
            <button class="btn-inspector-action btn-delete" id="btn-inspector-delete" title="Delete clip (Del)">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
              </svg>
              Delete
            </button>
          </div>
        </div>
      </div>
    `;

    // Hook up inputs
    const nameInput = this.container.querySelector('#clip-name-input');
    nameInput?.addEventListener('input', (e) => {
      this.project.updateClipProperties(clip.id, { name: e.target.value });
    });

    // Scale
    const scaleSlider = this.container.querySelector('#slider-scale');
    scaleSlider?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.container.querySelector('#val-scale').textContent = `${Math.round(val * 100)}%`;
      this.project.updateClipProperties(clip.id, { scale: val });
    });

    // Position X
    const posXSlider = this.container.querySelector('#slider-posx');
    posXSlider?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.container.querySelector('#val-posx').textContent = `${Math.round(val)}px`;
      this.project.updateClipProperties(clip.id, { positionX: val });
    });

    // Position Y
    const posYSlider = this.container.querySelector('#slider-posy');
    posYSlider?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.container.querySelector('#val-posy').textContent = `${Math.round(val)}px`;
      this.project.updateClipProperties(clip.id, { positionY: val });
    });

    // Opacity
    const opacitySlider = this.container.querySelector('#slider-opacity');
    opacitySlider?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.container.querySelector('#val-opacity').textContent = `${Math.round(val * 100)}%`;
      this.project.updateClipProperties(clip.id, { opacity: val });
    });

    // Rotation
    const rotationSlider = this.container.querySelector('#slider-rotation');
    rotationSlider?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      this.container.querySelector('#val-rotation').textContent = `${val}°`;
      this.project.updateClipProperties(clip.id, { rotation: val });
    });

    // Blend mode
    const blendSelect = this.container.querySelector('#select-blend');
    blendSelect?.addEventListener('change', (e) => {
      this.project.updateClipProperties(clip.id, { blendMode: e.target.value });
    });

    // Volume
    const volSlider = this.container.querySelector('#slider-volume');
    volSlider?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.container.querySelector('#val-volume').textContent = `${Math.round(val * 100)}%`;
      this.project.updateClipProperties(clip.id, { volume: val });
    });

    // PiP Presets
    this.container.querySelectorAll('.btn-pip').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const pos = e.target.dataset.pos;
        let scale = 0.45;
        let posX = 0;
        let posY = 0;

        if (pos === 'top-left') {
          posX = -420;
          posY = -230;
        } else if (pos === 'top-right') {
          posX = 420;
          posY = -230;
        } else if (pos === 'bottom-left') {
          posX = -420;
          posY = 230;
        } else if (pos === 'bottom-right') {
          posX = 420;
          posY = 230;
        } else if (pos === 'center') {
          scale = 1.0;
          posX = 0;
          posY = 0;
        }

        this.project.updateClipProperties(clip.id, { scale, positionX: posX, positionY: posY });
        this.renderClipProperties(this.project.clips.get(clip.id));
      });
    });

    // Actions
    this.container.querySelector('#btn-inspector-split')?.addEventListener('click', () => {
      this.project.splitClip(clip.id, this.project.currentTime);
    });

    this.container.querySelector('#btn-inspector-delete')?.addEventListener('click', () => {
      this.project.deleteClip(clip.id);
    });
  }
}

