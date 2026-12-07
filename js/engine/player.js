/**
 * EditOnGo - Central Playback Controller & Synchronization Engine
 * Manages playback animation loop, high-precision timing, frame stepping, and loop points.
 */

import { clamp } from '../utils/formatters.js';

export class PlayerEngine {
  constructor(projectState, compositor, audioEngine) {
    this.project = projectState;
    this.compositor = compositor;
    this.audio = audioEngine;

    this.rafId = null;
    this.lastTimestamp = null;
    this.playbackSpeed = 1.0;
    this.isLooping = false;

    // Listen to project state events
    this.project.addEventListener('projectchanged', () => {
      this.audio.cleanupOrphanedElements();
      this.compositor.renderFrame(this.project.currentTime, true);
      this.audio.syncAudio(this.project.currentTime, this.project.isPlaying);
    });

    this.project.addEventListener('timeupdate', (e) => {
      this.compositor.renderFrame(e.detail.time);
      this.audio.syncAudio(e.detail.time, this.project.isPlaying);
    });
  }

  /**
   * Start playback
   */
  async play() {
    if (this.project.isPlaying) return;

    await this.audio.ensureContext();

    // If at the very end of timeline, start from 0
    if (this.project.currentTime >= this.project.duration - 0.05) {
      this.project.currentTime = 0;
    }

    this.project.isPlaying = true;
    this.lastTimestamp = performance.now();

    this.project.dispatchEvent(new CustomEvent('playbackchange', { detail: { isPlaying: true } }));
    this._tick(performance.now());
  }

  /**
   * Pause playback
   */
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

  /**
   * Toggle play / pause state
   */
  togglePlay() {
    if (this.project.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  /**
   * Seek to specific time
   * @param {number} time 
   */
  seek(time) {
    const clampedTime = clamp(time, 0, this.project.duration);
    this.project.currentTime = clampedTime;
    this.compositor.renderFrame(clampedTime);
    this.audio.syncAudio(clampedTime, this.project.isPlaying);
    this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: clampedTime } }));
  }

  /**
   * Step forward or backward by a specific frame count
   * @param {number} frameCount 
   */
  stepFrames(frameCount = 1) {
    this.pause();
    const frameDuration = 1 / this.project.fps;
    this.seek(this.project.currentTime + frameCount * frameDuration);
  }

  /**
   * Step forward or backward by seconds (e.g. 1s or 5s)
   * @param {number} seconds 
   */
  stepSeconds(seconds = 1) {
    this.pause();
    this.seek(this.project.currentTime + seconds);
  }

  /**
   * Jump to start or end of timeline
   * @param {'start'|'end'} destination 
   */
  jumpTo(destination = 'start') {
    if (destination === 'start') {
      this.seek(0);
    } else {
      this.seek(this.project.duration);
    }
  }

  /**
   * Set playback speed multiplier (e.g. 0.5, 1.0, 1.5, 2.0)
   * @param {number} speed 
   */
  setSpeed(speed) {
    this.playbackSpeed = Math.max(0.25, Math.min(4.0, speed));
  }

  /**
   * Toggle loop mode
   */
  toggleLoop() {
    this.isLooping = !this.isLooping;
    this.project.dispatchEvent(new CustomEvent('loopchange', { detail: { isLooping: this.isLooping } }));
    return this.isLooping;
  }

  /**
   * Main playback loop
   * @param {number} timestamp 
   */
  _tick(timestamp) {
    if (!this.project.isPlaying) return;

    const deltaMs = timestamp - (this.lastTimestamp || timestamp);
    this.lastTimestamp = timestamp;

    const deltaSec = (deltaMs / 1000) * this.playbackSpeed;
    let nextTime = this.project.currentTime + deltaSec;

    // Check end of timeline
    if (nextTime >= this.project.duration) {
      if (this.isLooping) {
        nextTime = 0;
      } else {
        nextTime = this.project.duration;
        this.pause();
        this.seek(nextTime);
        return;
      }
    }

    this.project.currentTime = nextTime;

    // Render frame and sync audio
    this.compositor.renderFrame(nextTime);
    this.audio.syncAudio(nextTime, true);

    // Notify timeline of time update
    this.project.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: nextTime } }));

    this.rafId = requestAnimationFrame((t) => this._tick(t));
  }
}

