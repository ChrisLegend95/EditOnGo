/**
 * EditOnGo - Timeline Ruler
 * Dynamic canvas-based timeline ruler with adaptive time divisions, frame ticks, and scrub seeking.
 */

import { formatTimecode } from '../utils/formatters.js';

export class TimelineRuler {
  constructor(canvasElement, projectState, onSeekCallback) {
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.project = projectState;
    this.onSeek = onSeekCallback;

    this.isScrubbing = false;
    this.initEvents();
  }

  initEvents() {
    this.canvas.addEventListener('mousedown', (e) => {
      this.isScrubbing = true;
      this._handleSeek(e);
      window.addEventListener('mousemove', this._onMouseMove);
      window.addEventListener('mouseup', this._onMouseUp);
    });
  }

  _onMouseMove = (e) => {
    if (this.isScrubbing) {
      this._handleSeek(e);
    }
  };

  _onMouseUp = () => {
    if (this.isScrubbing) {
      this.isScrubbing = false;
      window.removeEventListener('mousemove', this._onMouseMove);
      window.removeEventListener('mouseup', this._onMouseUp);
    }
  };

  _handleSeek(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const time = x / this.project.zoom;
    if (this.onSeek) {
      this.onSeek(Math.max(0, Math.min(time, this.project.duration)));
    }
  }

  render(totalWidth) {
    const dpr = window.devicePixelRatio || 1;
    const height = 30;
    const width = Math.max(totalWidth, 1200);

    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;

    const ctx = this.ctx;
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#161b26';
    ctx.fillRect(0, 0, width, height);

    // Bottom border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height - 0.5);
    ctx.lineTo(width, height - 0.5);
    ctx.stroke();

    const zoom = this.project.zoom; // px per second
    const fps = this.project.fps;

    // Adaptive step sizing based on zoom
    let stepSec = 1;
    if (zoom < 20) stepSec = 10;
    else if (zoom < 40) stepSec = 5;
    else if (zoom < 80) stepSec = 2;
    else if (zoom < 160) stepSec = 1;
    else if (zoom < 300) stepSec = 0.5;
    else stepSec = 0.2; // frame level

    const totalSeconds = this.project.duration;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.font = '10px Inter, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    for (let t = 0; t <= totalSeconds; t += stepSec) {
      const x = t * zoom;
      const isMajor = Math.floor(t) === t && (t % (stepSec >= 5 ? stepSec : 1) === 0);

      ctx.beginPath();
      if (isMajor) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.moveTo(x + 0.5, height - 12);
        ctx.lineTo(x + 0.5, height);
        ctx.stroke();

        // Label
        const label = formatTimecode(t, fps, false);
        ctx.fillText(label, x + 4, 6);
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.moveTo(x + 0.5, height - 6);
        ctx.lineTo(x + 0.5, height);
        ctx.stroke();
      }
    }
  }
}

