/**
 * EditOnGo - Multi-track Audio Mixing & Web Audio Engine
 * Synchronizes audio playback, multi-track summing, volume mixing, mute/solo, and VU meter analysis.
 */

export class AudioEngine {
  constructor(projectState) {
    this.project = projectState;
    this.audioCtx = null;
    this.masterGain = null;
    this.analyser = null;
    this.isUnlocked = false;

    // Track Gain Nodes: trackId -> GainNode
    this.trackGainNodes = new Map();

    // Active Audio Media Elements: clipId -> HTMLAudioElement
    this.audioElements = new Map();

    // Volume level for VU meter
    this.masterVolume = 1.0;
  }

  /**
   * Unlock Web Audio context on user gesture
   */
  async ensureContext() {
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
      
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.setValueAtTime(this.masterVolume, this.audioCtx.currentTime);

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.8;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    this.isUnlocked = true;
  }

  /**
   * Get or create HTMLAudioElement for an audio or video clip's audio
   * @param {Object} clip 
   * @param {Object} asset 
   * @returns {HTMLAudioElement|null}
   */
  getAudioElement(clip, asset) {
    if (!asset || !asset.url) return null;

    if (this.audioElements.has(clip.id)) {
      return this.audioElements.get(clip.id);
    }

    const audio = new Audio();
    audio.src = asset.url;
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';

    this.audioElements.set(clip.id, audio);
    return audio;
  }

  /**
   * Synchronize audio elements with playhead and track gain states
   * @param {number} currentTime 
   * @param {boolean} isPlaying 
   */
  syncAudio(currentTime = this.project.currentTime, isPlaying = this.project.isPlaying) {
    const { audioClips } = this.project.getActiveClips(currentTime);
    const activeClipIds = new Set(audioClips.map(c => c.id));

    // Pause all audio elements that are not currently active
    for (const [clipId, audioEl] of this.audioElements) {
      if (!activeClipIds.has(clipId)) {
        if (!audioEl.paused) audioEl.pause();
      }
    }

    const hasSolo = this.project.audioTracks.some(t => t.solo);

    // Update active audio clips
    for (const clip of audioClips) {
      const asset = this.project.getAsset(clip.assetId);
      if (!asset) continue;

      const track = this.project.getTrack(clip.trackId);
      if (!track) continue;

      // Track mute / solo evaluation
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

      // Calculate effective volume: clip volume * track volume * master volume
      const effectiveVol = Math.max(0, Math.min(1, (clip.volume ?? 1) * (track.volume ?? 1) * this.masterVolume));
      audioEl.volume = effectiveVol;

      const mediaTime = clip.trimStart + (currentTime - clip.startTime);
      const clampedTime = Math.max(0, Math.min(mediaTime, asset.duration || 9999));

      if (isPlaying) {
        const drift = Math.abs(audioEl.currentTime - clampedTime);
        if (drift > 0.15) {
          audioEl.currentTime = clampedTime;
        }
        if (audioEl.paused && clampedTime < (asset.duration || 9999)) {
          audioEl.play().catch(() => {});
        }
      } else {
        if (!audioEl.paused) audioEl.pause();
        if (Math.abs(audioEl.currentTime - clampedTime) > 0.05) {
          audioEl.currentTime = clampedTime;
        }
      }
    }
  }

  /**
   * Pause all playing audio elements immediately
   */
  pauseAll() {
    for (const audioEl of this.audioElements.values()) {
      if (!audioEl.paused) {
        audioEl.pause();
      }
    }
  }

  /**
   * Set master volume level (0.0 to 1.0)
   * @param {number} vol 
   */
  setMasterVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setValueAtTime(this.masterVolume, this.audioCtx.currentTime);
    }
    this.syncAudio();
  }

  /**
   * Clean up audio elements for removed clips
   */
  cleanupOrphanedElements() {
    for (const clipId of this.audioElements.keys()) {
      if (!this.project.clips.has(clipId)) {
        const el = this.audioElements.get(clipId);
        el.pause();
        el.src = '';
        this.audioElements.delete(clipId);
      }
    }
  }

  /**
   * Get current RMS / Peak audio level for VU meter (0.0 to 1.0)
   * @returns {number}
   */
  getPeakLevel() {
    if (!this.analyser || !this.project.isPlaying) return 0;

    const buffer = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(buffer);

    let sum = 0;
    for (let i = 0; i < buffer.length; i++) {
      const val = (buffer[i] - 128) / 128;
      sum += val * val;
    }
    const rms = Math.sqrt(sum / buffer.length);
    return Math.min(1.0, rms * 3.5); // scale to visually pleasing range
  }
}

