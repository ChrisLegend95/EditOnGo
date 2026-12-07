/**
 * EditOnGo - Main Application Coordinator
 * Boots all engines, components, and user interface controls.
 */

import { ProjectState } from './state/project.js';
import { VideoCompositor } from './engine/compositor.js';
import { AudioEngine } from './engine/audio.js';
import { PlayerEngine } from './engine/player.js';
import { VideoExporter } from './engine/exporter.js';
import { Timeline } from './timeline/timeline.js';
import { MediaLibrary } from './components/media-library.js';
import { Inspector } from './components/inspector.js';
import { ShortcutsManager } from './components/shortcuts.js';
import { formatTimecode } from './utils/formatters.js';

class App {
  constructor() {
    this.project = new ProjectState();
    this.previewCanvas = document.getElementById('player-canvas');
    this.compositor = new VideoCompositor(this.previewCanvas, this.project);
    this.audio = new AudioEngine(this.project);
    this.player = new PlayerEngine(this.project, this.compositor, this.audio);
    this.exporter = new VideoExporter(this.project, this.compositor, this.audio);

    // UI Components
    this.mediaLibrary = new MediaLibrary(document.getElementById('panel-media-library'), this.project);
    this.inspector = new Inspector(document.getElementById('panel-inspector'), this.project);
    this.timeline = new Timeline(document.getElementById('timeline-container'), this.project, this.player);
    this.shortcuts = new ShortcutsManager(this.project, this.player);

    this.initUI();
    this.initExportModal();
    this.startVUMeterLoop();

    // Auto-load built-in sample project for instant out-of-the-box editing
    setTimeout(() => {
      this.mediaLibrary.loadSamplePack();
    }, 150);
  }

  initUI() {
    // Timecode displays
    const currentTimeDisplay = document.getElementById('timecode-current');
    const durationTimeDisplay = document.getElementById('timecode-duration');

    const updateTimecodes = () => {
      if (currentTimeDisplay) {
        currentTimeDisplay.textContent = formatTimecode(this.project.currentTime, this.project.fps);
      }
      if (durationTimeDisplay) {
        durationTimeDisplay.textContent = formatTimecode(this.project.duration, this.project.fps);
      }
    };

    this.project.addEventListener('timeupdate', updateTimecodes);
    this.project.addEventListener('durationchange', updateTimecodes);
    updateTimecodes();

    // Play / Pause Button
    const btnPlay = document.getElementById('btn-play');
    const iconPlay = document.getElementById('icon-play');
    const iconPause = document.getElementById('icon-pause');

    this.project.addEventListener('playbackchange', (e) => {
      const isPlaying = e.detail.isPlaying;
      if (iconPlay && iconPause) {
        iconPlay.style.display = isPlaying ? 'none' : 'block';
        iconPause.style.display = isPlaying ? 'block' : 'none';
      }
      btnPlay?.setAttribute('title', isPlaying ? 'Pause (Space)' : 'Play (Space)');
    });

    btnPlay?.addEventListener('click', () => this.player.togglePlay());

    // Step buttons
    document.getElementById('btn-step-back')?.addEventListener('click', () => this.player.stepFrames(-1));
    document.getElementById('btn-step-fwd')?.addEventListener('click', () => this.player.stepFrames(1));
    document.getElementById('btn-jump-start')?.addEventListener('click', () => this.player.jumpTo('start'));
    document.getElementById('btn-jump-end')?.addEventListener('click', () => this.player.jumpTo('end'));

    // Loop button
    const btnLoop = document.getElementById('btn-loop');
    btnLoop?.addEventListener('click', () => {
      const isLooping = this.player.toggleLoop();
      btnLoop.classList.toggle('active', isLooping);
    });

    // Undo / Redo Buttons
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');

    this.project.addEventListener('historychange', (e) => {
      if (btnUndo) btnUndo.disabled = !e.detail.canUndo;
      if (btnRedo) btnRedo.disabled = !e.detail.canRedo;
    });

    btnUndo?.addEventListener('click', () => this.project.undo());
    btnRedo?.addEventListener('click', () => this.project.redo());

    // Razor / Split Tool
    const btnToolSplit = document.getElementById('btn-tool-split');
    const btnToolSelect = document.getElementById('btn-tool-select');

    btnToolSplit?.addEventListener('click', () => {
      this.project.setTool(this.project.activeTool === 'split' ? 'select' : 'split');
    });

    btnToolSelect?.addEventListener('click', () => {
      this.project.setTool('select');
    });

    this.project.addEventListener('toolchange', (e) => {
      btnToolSplit?.classList.toggle('active', e.detail.tool === 'split');
      btnToolSelect?.classList.toggle('active', e.detail.tool === 'select');
      document.body.classList.toggle('razor-cursor', e.detail.tool === 'split');
    });

    // Split at Playhead button
    document.getElementById('btn-split-playhead')?.addEventListener('click', () => {
      if (this.project.selectedClipId) {
        this.project.splitClip(this.project.selectedClipId, this.project.currentTime);
      } else {
        const { videoClips, audioClips } = this.project.getActiveClips(this.project.currentTime);
        const all = [...videoClips, ...audioClips];
        if (all.length > 0) this.project.splitClip(all[0].id, this.project.currentTime);
      }
    });

    // Delete Clip Button
    const btnDeleteClip = document.getElementById('btn-delete-clip');
    btnDeleteClip?.addEventListener('click', () => {
      if (this.project.selectedClipId) {
        this.project.deleteClip(this.project.selectedClipId);
      }
    });

    this.project.addEventListener('selectionchange', (e) => {
      if (btnDeleteClip) {
        btnDeleteClip.disabled = !e.detail.clipId;
      }
    });

    // Snapping toggle
    const btnSnap = document.getElementById('btn-toggle-snap');
    btnSnap?.addEventListener('click', () => {
      this.project.toggleSnapping();
    });

    this.project.addEventListener('snapchange', (e) => {
      btnSnap?.classList.toggle('active', e.detail.enabled);
    });

    // Timeline Zoom Slider
    const zoomSlider = document.getElementById('timeline-zoom-slider');
    zoomSlider?.addEventListener('input', (e) => {
      this.project.setZoom(parseFloat(e.target.value));
    });

    document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
      this.project.setZoom(this.project.zoom * 1.3);
      if (zoomSlider) zoomSlider.value = this.project.zoom;
    });

    document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
      this.project.setZoom(this.project.zoom / 1.3);
      if (zoomSlider) zoomSlider.value = this.project.zoom;
    });

    this.project.addEventListener('zoomchange', (e) => {
      if (zoomSlider) zoomSlider.value = e.detail.zoom;
    });

    // Master Volume Slider
    const masterVolSlider = document.getElementById('master-volume-slider');
    masterVolSlider?.addEventListener('input', (e) => {
      this.audio.setMasterVolume(parseFloat(e.target.value));
    });

    // Fullscreen Preview Toggle
    document.getElementById('btn-fullscreen-preview')?.addEventListener('click', () => {
      const container = document.querySelector('.player-preview-card');
      if (!document.fullscreenElement) {
        container?.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    });

    // Grid Guides Toggle
    const btnGrid = document.getElementById('btn-toggle-grid');
    btnGrid?.addEventListener('click', () => {
      this.compositor.showGrid = !this.compositor.showGrid;
      btnGrid.classList.toggle('active', this.compositor.showGrid);
      this.compositor.renderFrame(this.project.currentTime, true);
    });

    // Tab Switching (Media Library vs Inspector on left pane)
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

    // Switch to inspector tab automatically when a clip is selected
    this.project.addEventListener('selectionchange', (e) => {
      if (e.detail.clipId && tabInspector && panelInspector) {
        tabInspector.classList.add('active');
        tabMedia?.classList.remove('active');
        panelInspector.style.display = 'flex';
        if (panelMedia) panelMedia.style.display = 'none';
      }
    });
  }

  initExportModal() {
    const modal = document.getElementById('export-modal');
    const btnOpenExport = document.getElementById('btn-export-video');
    const btnCloseExport = document.getElementById('btn-close-export');
    const btnStartExport = document.getElementById('btn-start-export');
    const btnCancelExport = document.getElementById('btn-cancel-export');

    const progressContainer = document.getElementById('export-progress-container');
    const progressBar = document.getElementById('export-progress-bar');
    const progressText = document.getElementById('export-progress-text');
    const exportSettings = document.getElementById('export-settings-form');

    btnOpenExport?.addEventListener('click', () => {
      modal.classList.add('open');
      progressContainer.style.display = 'none';
      exportSettings.style.display = 'block';
      btnStartExport.style.display = 'inline-flex';
    });

    btnCloseExport?.addEventListener('click', () => {
      modal.classList.remove('open');
      this.exporter.cancelExport();
    });

    btnCancelExport?.addEventListener('click', () => {
      this.exporter.cancelExport();
      modal.classList.remove('open');
    });

    btnStartExport?.addEventListener('click', async () => {
      exportSettings.style.display = 'none';
      progressContainer.style.display = 'block';
      btnStartExport.style.display = 'none';

      try {
        const fps = parseInt(document.getElementById('export-fps-select')?.value || '30', 10);
        const blob = await this.exporter.exportVideo({ fps }, (p) => {
          if (progressBar) progressBar.style.width = `${p.percentage}%`;
          if (progressText) progressText.textContent = `Rendering frame: ${p.percentage}% (${formatTimecode(p.currentTime, fps, false)} / ${formatTimecode(p.totalDuration, fps, false)})`;
        });

        if (progressText) progressText.textContent = 'Rendering complete! Downloading video...';
        this.exporter.downloadBlob(blob, `${this.project.name.replace(/\s+/g, '_')}_export`);

        setTimeout(() => {
          modal.classList.remove('open');
        }, 1500);
      } catch (err) {
        console.error('Export failed:', err);
        if (progressText) progressText.textContent = `Export failed: ${err.message}`;
      }
    });
  }

  startVUMeterLoop() {
    const vuBar = document.getElementById('vu-meter-bar');
    if (!vuBar) return;

    const updateVU = () => {
      const level = this.audio.getPeakLevel();
      const percent = Math.min(100, Math.round(level * 100));
      vuBar.style.height = `${percent}%`;

      if (percent > 85) {
        vuBar.style.backgroundColor = '#ef4444'; // Red clip
      } else if (percent > 65) {
        vuBar.style.backgroundColor = '#eab308'; // Amber warn
      } else {
        vuBar.style.backgroundColor = '#10b981'; // Green normal
      }

      requestAnimationFrame(updateVU);
    };

    requestAnimationFrame(updateVU);
  }
}

// Bootstrap application when DOM is ready
function boot() {
  window.editOnGoApp = new App();
}
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
