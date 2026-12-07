/**
 * EditOnGo - Timeline Master Coordinator
 * Connects Ruler, Tracks, Clips, Playhead, Drag-and-Drop ingestion, and Zoom/Tool controls.
 */

import { TimelineRuler } from './ruler.js';
import { TimelinePlayhead } from './playhead.js';
import { TrackRenderer } from './tracks.js';
import { ClipRenderer } from './clips.js';
import { TRACK_TYPES, TIMELINE_CONFIG } from '../state/constants.js';

export class Timeline {
  constructor(container, projectState, playerEngine) {
    this.container = container;
    this.project = projectState;
    this.player = playerEngine;

    // DOM Elements
    this.rulerCanvas = container.querySelector('#timeline-ruler-canvas');
    this.headersContainer = container.querySelector('#track-headers');
    this.lanesContainer = container.querySelector('#track-lanes');
    this.scrollContainer = container.querySelector('.timeline-scroll-container');
    this.playheadContainer = container.querySelector('.timeline-playhead-layer');

    // Subcomponents
    this.ruler = new TimelineRuler(this.rulerCanvas, this.project, (time) => this.player.seek(time));
    this.playhead = new TimelinePlayhead(this.playheadContainer, this.project, (time) => this.player.seek(time));
    this.tracks = new TrackRenderer(this.headersContainer, this.lanesContainer, this.project);
    this.clips = new ClipRenderer(this.lanesContainer, this.project);

    this.initEvents();
    this.initDropZone();
    this.updateLayout();
  }

  initEvents() {
    // Project state events
    this.project.addEventListener('projectchanged', () => {
      this.updateLayout();
      this.clips.render();
    });

    this.project.addEventListener('trackschange', () => {
      this.tracks.render();
      this.clips.render();
      this.updateLayout();
    });

    this.project.addEventListener('timeupdate', (e) => {
      this.playhead.update(e.detail.time, true);
    });

    this.project.addEventListener('selectionchange', () => {
      this.clips.render();
    });

    this.project.addEventListener('zoomchange', () => {
      this.updateLayout();
      this.clips.render();
      this.playhead.update(this.project.currentTime, false);
    });

    this.project.addEventListener('durationchange', () => {
      this.updateLayout();
    });

    // Horizontal Scroll Sync between Ruler and Lanes
    this.scrollContainer.addEventListener('scroll', () => {
      this.project.scrollLeft = this.scrollContainer.scrollLeft;
    });

    // Window resize
    window.addEventListener('resize', () => {
      this.updateLayout();
    });
  }

  initDropZone() {
    // Handle dragging assets from media library or OS directly onto timeline lanes
    this.lanesContainer.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      this.lanesContainer.classList.add('drag-hover');
    });

    this.lanesContainer.addEventListener('dragleave', (e) => {
      if (!this.lanesContainer.contains(e.relatedTarget)) {
        this.lanesContainer.classList.remove('drag-hover');
      }
    });

    this.lanesContainer.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.lanesContainer.classList.remove('drag-hover');

      const rect = this.lanesContainer.getBoundingClientRect();
      const scrollLeft = this.scrollContainer.scrollLeft;
      const dropX = e.clientX - rect.left + scrollLeft;
      const dropTime = Math.max(0, dropX / this.project.zoom);

      // Find which lane was dropped onto
      const lane = e.target.closest('.track-lane');
      let targetTrackId = null;
      let targetTrackType = TRACK_TYPES.VIDEO;

      if (lane) {
        targetTrackId = lane.dataset.trackId;
        targetTrackType = lane.dataset.trackType;
      } else {
        // Fallback to top video track
        targetTrackId = this.project.videoTracks[0]?.id;
      }

      // Check if dropped item is an internal library asset
      const assetDataJson = e.dataTransfer.getData('application/json');
      if (assetDataJson) {
        try {
          const asset = JSON.parse(assetDataJson);
          this._addAssetToTimeline(asset, dropTime, targetTrackId);
          return;
        } catch (err) {
          console.warn('Drop parsing error:', err);
        }
      }

      // Check if dropped native OS files
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files);
        this.project.dispatchEvent(new CustomEvent('externalfilesdropped', {
          detail: { files, dropTime, targetTrackId }
        }));
      }
    });
  }

  _addAssetToTimeline(asset, dropTime, targetTrackId = null) {
    const isVideo = asset.type === 'video';
    let trackId = targetTrackId;

    if (!trackId) {
      if (isVideo) {
        trackId = this.project.videoTracks[0]?.id;
      } else {
        trackId = this.project.audioTracks[0]?.id;
      }
    }

    // Snapped time
    const snappedTime = this.project.getSnapTime(dropTime);

    this.project.addClip({
      assetId: asset.id,
      name: asset.name,
      type: isVideo ? TRACK_TYPES.VIDEO : TRACK_TYPES.AUDIO,
      trackId: trackId,
      startTime: snappedTime,
      duration: asset.duration || 5,
      sourceDuration: asset.duration || 5,
    }, true);
  }

  updateLayout() {
    const totalWidth = Math.max(
      this.project.duration * this.project.zoom + 200,
      this.scrollContainer.clientWidth || 1200
    );

    // Resize tracks area width
    this.lanesContainer.style.width = `${totalWidth}px`;
    this.playheadContainer.style.width = `${totalWidth}px`;

    // Render ruler
    this.ruler.render(totalWidth);
    this.playhead.update(this.project.currentTime);
  }
}

