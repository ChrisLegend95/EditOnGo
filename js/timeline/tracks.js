/**
 * EditOnGo - Track Layout & Header Controls
 * Manages the horizontal split between Video tracks (top) and Audio tracks (bottom),
 * along with track-level controls (mute, solo, visibility, volume, lock).
 */

import { TRACK_TYPES } from '../state/constants.js';

export class TrackRenderer {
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
    const videoSectionBar = document.createElement('div');
    videoSectionBar.className = 'track-section-divider video-section';
    videoSectionBar.innerHTML = `
      <div class="section-title">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>
        </svg>
        <span>VIDEO TRACKS</span>
      </div>
      <button class="btn-add-track" id="btn-add-vtrack" title="Add Video Track">+ Add Track</button>
    `;
    this.headersContainer.appendChild(videoSectionBar);

    videoSectionBar.querySelector('#btn-add-vtrack').addEventListener('click', () => {
      this.project.addVideoTrack();
    });

    // Render Video Track Headers (V2, V1...)
    this.project.videoTracks.forEach((track, index) => {
      const header = this._createVideoTrackHeader(track, index);
      this.headersContainer.appendChild(header);
    });

    // --- AUDIO SECTION HEADER (HORIZONTAL SPLIT DIVIDER) ---
    const audioSectionBar = document.createElement('div');
    audioSectionBar.className = 'track-section-divider audio-section';
    audioSectionBar.innerHTML = `
      <div class="section-title">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/>
        </svg>
        <span>AUDIO TRACKS</span>
      </div>
      <button class="btn-add-track" id="btn-add-atrack" title="Add Audio Track">+ Add Track</button>
    `;
    this.headersContainer.appendChild(audioSectionBar);

    audioSectionBar.querySelector('#btn-add-atrack').addEventListener('click', () => {
      this.project.addAudioTrack();
    });

    // Render Audio Track Headers (A1, A2...)
    this.project.audioTracks.forEach((track, index) => {
      const header = this._createAudioTrackHeader(track, index);
      this.headersContainer.appendChild(header);
    });
  }

  _createVideoTrackHeader(track, index) {
    const el = document.createElement('div');
    el.className = `track-header video-track-header ${track.locked ? 'locked' : ''}`;
    el.dataset.trackId = track.id;

    el.innerHTML = `
      <div class="track-info">
        <span class="track-badge video-badge">V${this.project.videoTracks.length - index}</span>
        <span class="track-name" title="${track.name}">${track.name}</span>
      </div>
      <div class="track-controls">
        <button class="track-btn btn-vis ${track.visible ? 'active' : 'muted'}" title="${track.visible ? 'Hide track' : 'Show track'}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            ${track.visible
              ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
              : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'}
          </svg>
        </button>
        <button class="track-btn btn-lock ${track.locked ? 'active' : ''}" title="${track.locked ? 'Unlock track' : 'Lock track'}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            ${track.locked
              ? '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'
              : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>'}
          </svg>
        </button>
        ${this.project.videoTracks.length > 1 ? `
          <button class="track-btn btn-delete-track" title="Delete Track">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        ` : ''}
      </div>
    `;

    el.querySelector('.btn-vis').addEventListener('click', () => {
      track.visible = !track.visible;
      this.render();
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
    });

    el.querySelector('.btn-lock').addEventListener('click', () => {
      track.locked = !track.locked;
      this.render();
    });

    const deleteBtn = el.querySelector('.btn-delete-track');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        this.project.removeTrack(track.id);
      });
    }

    return el;
  }

  _createAudioTrackHeader(track, index) {
    const el = document.createElement('div');
    el.className = `track-header audio-track-header ${track.locked ? 'locked' : ''}`;
    el.dataset.trackId = track.id;

    el.innerHTML = `
      <div class="track-info">
        <span class="track-badge audio-badge">A${index + 1}</span>
        <span class="track-name" title="${track.name}">${track.name}</span>
      </div>
      <div class="track-controls">
        <button class="track-btn btn-mute ${track.muted ? 'active-mute' : ''}" title="Mute track">M</button>
        <button class="track-btn btn-solo ${track.solo ? 'active-solo' : ''}" title="Solo track">S</button>
        <button class="track-btn btn-lock ${track.locked ? 'active' : ''}" title="${track.locked ? 'Unlock track' : 'Lock track'}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            ${track.locked
              ? '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'
              : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>'}
          </svg>
        </button>
        ${this.project.audioTracks.length > 1 ? `
          <button class="track-btn btn-delete-track" title="Delete Track">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        ` : ''}
      </div>
    `;

    el.querySelector('.btn-mute').addEventListener('click', () => {
      track.muted = !track.muted;
      this.render();
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
    });

    el.querySelector('.btn-solo').addEventListener('click', () => {
      track.solo = !track.solo;
      this.render();
      this.project.dispatchEvent(new CustomEvent('projectchanged'));
    });

    el.querySelector('.btn-lock').addEventListener('click', () => {
      track.locked = !track.locked;
      this.render();
    });

    const deleteBtn = el.querySelector('.btn-delete-track');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        this.project.removeTrack(track.id);
      });
    }

    return el;
  }

  renderLanes() {
    this.lanesContainer.innerHTML = '';

    // Video Section Spacer / Lane Divider
    const vDivider = document.createElement('div');
    vDivider.className = 'lane-section-divider video-lane-divider';
    this.lanesContainer.appendChild(vDivider);

    // Video Track Lanes
    this.project.videoTracks.forEach((track) => {
      const lane = document.createElement('div');
      lane.className = `track-lane video-lane ${track.locked ? 'lane-locked' : ''}`;
      lane.dataset.trackId = track.id;
      lane.dataset.trackType = TRACK_TYPES.VIDEO;
      this.lanesContainer.appendChild(lane);
    });

    // Audio Section Lane Divider (Horizontal demarcation)
    const aDivider = document.createElement('div');
    aDivider.className = 'lane-section-divider audio-lane-divider';
    this.lanesContainer.appendChild(aDivider);

    // Audio Track Lanes
    this.project.audioTracks.forEach((track) => {
      const lane = document.createElement('div');
      lane.className = `track-lane audio-lane ${track.locked ? 'lane-locked' : ''}`;
      lane.dataset.trackId = track.id;
      lane.dataset.trackType = TRACK_TYPES.AUDIO;
      this.lanesContainer.appendChild(lane);
    });
  }
}

