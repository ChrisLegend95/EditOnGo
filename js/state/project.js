/**
 * EditOnGo - Central Project State Management
 * Handles tracks, clips, assets, selection, history (undo/redo), and overlap allocation.
 */

import { TRACK_TYPES, DEFAULT_PROJECT, TIMELINE_CONFIG, CLIP_COLORS, ASPECT_RATIOS } from './constants.js';
import { generateId, clamp } from '../utils/formatters.js';

export class ProjectState extends EventTarget {
  constructor() {
    super();

    this.id = generateId('proj');
    this.name = DEFAULT_PROJECT.name;
    this.fps = DEFAULT_PROJECT.fps;
    this.duration = DEFAULT_PROJECT.duration;
    this.aspectRatio = DEFAULT_PROJECT.aspectRatio;
    this.width = DEFAULT_PROJECT.width;
    this.height = DEFAULT_PROJECT.height;

    // Media Library Assets
    this.assets = new Map();

    // Multi-track model
    // Video tracks are ordered from top to bottom (V2 overlays over V1, so V2 is higher layer than V1)
    this.videoTracks = [
      { id: 'v_track_2', name: 'Video 2', type: TRACK_TYPES.VIDEO, visible: true, locked: false, opacity: 1 },
      { id: 'v_track_1', name: 'Video 1', type: TRACK_TYPES.VIDEO, visible: true, locked: false, opacity: 1 },
    ];

    // Audio tracks are ordered top to bottom (A1, A2...)
    this.audioTracks = [
      { id: 'a_track_1', name: 'Audio 1', type: TRACK_TYPES.AUDIO, muted: false, solo: false, volume: 1.0, pan: 0 },
      { id: 'a_track_2', name: 'Audio 2', type: TRACK_TYPES.AUDIO, muted: false, solo: false, volume: 1.0, pan: 0 },
    ];

    // All clips on timeline
    this.clips = new Map();

    // Playhead & UI State
    this.currentTime = 0; // seconds
    this.isPlaying = false;
    this.selectedClipId = null;
    this.selectedTrackId = null;
    this.zoom = TIMELINE_CONFIG.DEFAULT_ZOOM; // pixels per second
    this.scrollLeft = 0;
    this.isSnappingEnabled = true;
    this.activeTool = 'select'; // 'select' | 'split'

    // History stack for Undo/Redo
    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 40;
    this._isPerformingUndoRedo = false;
  }

  // --- Snapshot & History Management ---

  saveHistoryState(actionDescription = 'Change') {
    if (this._isPerformingUndoRedo) return;

    const snapshot = {
      action: actionDescription,
      videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
      audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
      clips: Array.from(this.clips.values()).map(c => ({ ...c })),
      duration: this.duration,
      width: this.width,
      height: this.height,
      aspectRatio: this.aspectRatio,
    };

    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = []; // clear redo on new action
    this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return;
    this._isPerformingUndoRedo = true;

    // Save current state to redo
    const currentSnapshot = {
      action: 'Current',
      videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
      audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
      clips: Array.from(this.clips.values()).map(c => ({ ...c })),
      duration: this.duration,
      width: this.width,
      height: this.height,
      aspectRatio: this.aspectRatio,
    };
    this.redoStack.push(currentSnapshot);

    const prevState = this.undoStack.pop();
    this._restoreState(prevState);

    this._isPerformingUndoRedo = false;
    this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  redo() {
    if (!this.canRedo()) return;
    this._isPerformingUndoRedo = true;

    const currentSnapshot = {
      action: 'Current',
      videoTracks: JSON.parse(JSON.stringify(this.videoTracks)),
      audioTracks: JSON.parse(JSON.stringify(this.audioTracks)),
      clips: Array.from(this.clips.values()).map(c => ({ ...c })),
      duration: this.duration,
      width: this.width,
      height: this.height,
      aspectRatio: this.aspectRatio,
    };
    this.undoStack.push(currentSnapshot);

    const nextState = this.redoStack.pop();
    this._restoreState(nextState);

    this._isPerformingUndoRedo = false;
    this.dispatchEvent(new CustomEvent('historychange', { detail: { canUndo: this.canUndo(), canRedo: this.canRedo() } }));
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  _restoreState(snapshot) {
    this.videoTracks = JSON.parse(JSON.stringify(snapshot.videoTracks));
    this.audioTracks = JSON.parse(JSON.stringify(snapshot.audioTracks));
    this.clips.clear();
    for (const c of snapshot.clips) {
      this.clips.set(c.id, { ...c });
    }
    this.duration = snapshot.duration;
    this.width = snapshot.width;
    this.height = snapshot.height;
    this.aspectRatio = snapshot.aspectRatio;

    // deselect if selected clip doesn't exist anymore
    if (this.selectedClipId && !this.clips.has(this.selectedClipId)) {
      this.selectedClipId = null;
    }
  }

  // --- Aspect Ratio & Project Settings ---

  setAspectRatio(ratioKey) {
    if (ASPECT_RATIOS[ratioKey]) {
      this.saveHistoryState('Change Aspect Ratio');
      this.aspectRatio = ratioKey;
      this.width = ASPECT_RATIOS[ratioKey].width;
      this.height = ASPECT_RATIOS[ratioKey].height;
      this.dispatchEvent(new CustomEvent('projectsettingschanged', { detail: { aspectRatio: ratioKey, width: this.width, height: this.height } }));
    }
  }

  // --- Track Management ---

  addVideoTrack(name = null) {
    this.saveHistoryState('Add Video Track');
    const trackNum = this.videoTracks.length + 1;
    const newTrack = {
      id: generateId('v_track'),
      name: name || `Video ${trackNum}`,
      type: TRACK_TYPES.VIDEO,
      visible: true,
      locked: false,
      opacity: 1,
    };
    // Higher video tracks are on top of the list (z-index higher)
    this.videoTracks.unshift(newTrack);
    this.dispatchEvent(new CustomEvent('trackschange'));
    return newTrack;
  }

  addAudioTrack(name = null) {
    this.saveHistoryState('Add Audio Track');
    const trackNum = this.audioTracks.length + 1;
    const newTrack = {
      id: generateId('a_track'),
      name: name || `Audio ${trackNum}`,
      type: TRACK_TYPES.AUDIO,
      muted: false,
      solo: false,
      volume: 1.0,
      pan: 0,
    };
    this.audioTracks.push(newTrack);
    this.dispatchEvent(new CustomEvent('trackschange'));
    return newTrack;
  }

  removeTrack(trackId) {
    const isVideo = this.videoTracks.some(t => t.id === trackId);
    const isAudio = this.audioTracks.some(t => t.id === trackId);

    if (!isVideo && !isAudio) return;
    if (isVideo && this.videoTracks.length <= 1) return; // Keep at least 1 video track
    if (isAudio && this.audioTracks.length <= 1) return; // Keep at least 1 audio track

    this.saveHistoryState('Remove Track');

    // Remove any clips on this track
    const clipsToRemove = [];
    for (const [id, clip] of this.clips) {
      if (clip.trackId === trackId) clipsToRemove.push(id);
    }
    clipsToRemove.forEach(id => this.clips.delete(id));

    if (isVideo) {
      this.videoTracks = this.videoTracks.filter(t => t.id !== trackId);
    } else {
      this.audioTracks = this.audioTracks.filter(t => t.id !== trackId);
    }

    this.dispatchEvent(new CustomEvent('trackschange'));
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  getTrack(trackId) {
    return this.videoTracks.find(t => t.id === trackId) || this.audioTracks.find(t => t.id === trackId) || null;
  }

  // --- Asset Management ---

  addAsset(assetData) {
    const asset = {
      id: assetData.id || generateId('asset'),
      name: assetData.name || 'Untitled Media',
      type: assetData.type || 'video', // 'video' | 'audio' | 'image'
      url: assetData.url,
      blob: assetData.blob || null,
      duration: assetData.duration || 10,
      width: assetData.width || 1920,
      height: assetData.height || 1080,
      thumbnailUrl: assetData.thumbnailUrl || null,
      previewUrl: assetData.previewUrl || null,
      hasAudio: assetData.hasAudio ?? (assetData.type === 'audio' || assetData.type === 'video'),
      audioPeaks: assetData.audioPeaks || null,
      fileSize: assetData.fileSize || 0,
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

  // --- Smart Collision & Overlap Audio Allocation ---

  /**
   * Check if a time range collides with existing clips on a specific track
   * @param {string} trackId 
   * @param {number} startTime 
   * @param {number} duration 
   * @param {string|null} excludeClipId 
   * @returns {boolean}
   */
  hasTrackCollision(trackId, startTime, duration, excludeClipId = null) {
    const endTime = startTime + duration;
    for (const [id, clip] of this.clips) {
      if (id === excludeClipId || clip.trackId !== trackId) continue;
      const clipEnd = clip.startTime + clip.duration;
      // Overlap condition: start < clipEnd && end > clipStart (with 0.001 epsilon)
      if (startTime < clipEnd - 0.001 && endTime > clip.startTime + 0.001) {
        return true;
      }
    }
    return false;
  }

  /**
   * Find an available audio track that does not collide with [startTime, startTime + duration].
   * If all current audio tracks collide, automatically create a new audio track!
   * @param {number} startTime 
   * @param {number} duration 
   * @param {string|null} preferredTrackId 
   * @param {string|null} excludeClipId 
   * @returns {string} Track ID to use
   */
  findOrCreateAvailableAudioTrack(startTime, duration, preferredTrackId = null, excludeClipId = null) {
    // 1. Check preferred track first
    if (preferredTrackId && !this.hasTrackCollision(preferredTrackId, startTime, duration, excludeClipId)) {
      return preferredTrackId;
    }

    // 2. Iterate through existing audio tracks
    for (const track of this.audioTracks) {
      if (!this.hasTrackCollision(track.id, startTime, duration, excludeClipId)) {
        return track.id;
      }
    }

    // 3. All audio tracks have collisions -> Create a new audio track dynamically!
    const newTrack = this.addAudioTrack(`Audio ${this.audioTracks.length + 1}`);
    return newTrack.id;
  }

  // --- Clip Operations ---

  /**
   * Add a clip to the project. If adding a video with audio, automatically creates
   * and links an audio clip on an available audio track if overlap occurs.
   * @param {Object} clipData 
   * @param {boolean} createCompanionAudio 
   * @returns {Object} Created clip
   */
  addClip(clipData, createCompanionAudio = true) {
    this.saveHistoryState('Add Clip');

    const asset = this.getAsset(clipData.assetId);
    const clipType = clipData.type || (asset ? asset.type : TRACK_TYPES.VIDEO);
    const duration = clipData.duration || (asset ? asset.duration : 5);
    const startTime = Math.max(0, clipData.startTime ?? this.currentTime);

    // Pick a random or index-based aesthetic color
    const colorPalette = clipType === TRACK_TYPES.VIDEO ? CLIP_COLORS.VIDEO : CLIP_COLORS.AUDIO;
    const color = clipData.color || colorPalette[this.clips.size % colorPalette.length];

    const clipId = clipData.id || generateId(clipType === TRACK_TYPES.VIDEO ? 'v_clip' : 'a_clip');

    const clip = {
      id: clipId,
      assetId: clipData.assetId || null,
      name: clipData.name || (asset ? asset.name : 'Clip'),
      type: clipType,
      trackId: clipData.trackId,
      startTime: startTime,
      duration: duration,
      trimStart: clipData.trimStart || 0,
      sourceDuration: asset ? asset.duration : duration,
      color: color,
      // Video Properties
      opacity: clipData.opacity ?? 1,
      scale: clipData.scale ?? 1,
      positionX: clipData.positionX ?? 0,
      positionY: clipData.positionY ?? 0,
      rotation: clipData.rotation ?? 0,
      blendMode: clipData.blendMode || 'source-over',
      // Audio Properties
      volume: clipData.volume ?? 1,
      audioPeaks: asset?.audioPeaks || clipData.audioPeaks || null,
      // Link between paired video and audio clips
      linkedClipId: clipData.linkedClipId || null,
    };

    this.clips.set(clip.id, clip);

    // If it's a video asset with audio and companion audio is requested
    if (clipType === TRACK_TYPES.VIDEO && asset?.hasAudio && createCompanionAudio) {
      // Find or create an audio track that doesn't collide with overlapping audio
      const targetAudioTrackId = this.findOrCreateAvailableAudioTrack(startTime, duration);
      const audioClipId = generateId('a_clip');

      const audioClip = {
        id: audioClipId,
        assetId: asset.id,
        name: `${clip.name} (Audio)`,
        type: TRACK_TYPES.AUDIO,
        trackId: targetAudioTrackId,
        startTime: startTime,
        duration: duration,
        trimStart: clip.trimStart,
        sourceDuration: asset.duration,
        color: CLIP_COLORS.AUDIO[this.clips.size % CLIP_COLORS.AUDIO.length],
        volume: 1.0,
        audioPeaks: asset.audioPeaks,
        linkedClipId: clip.id,
      };

      clip.linkedClipId = audioClip.id;
      this.clips.set(audioClip.id, audioClip);
    }

    this._updateProjectDuration();
    this.selectClip(clip.id);
    this.dispatchEvent(new CustomEvent('projectchanged'));
    return clip;
  }

  /**
   * Move or adjust clip position and track
   * @param {string} clipId 
   * @param {number} newStartTime 
   * @param {string} newTrackId 
   */
  updateClipPosition(clipId, newStartTime, newTrackId = null) {
    const clip = this.clips.get(clipId);
    if (!clip) return;

    this.saveHistoryState('Move Clip');

    const prevStartTime = clip.startTime;
    const timeDelta = newStartTime - prevStartTime;
    clip.startTime = Math.max(0, newStartTime);

    if (newTrackId) {
      const track = this.getTrack(newTrackId);
      if (track && track.type === clip.type) {
        clip.trackId = newTrackId;
      }
    }

    // If clip is linked to companion audio/video clip, move companion clip accordingly
    if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
      const linkedClip = this.clips.get(clip.linkedClipId);
      const targetLinkedTime = Math.max(0, linkedClip.startTime + timeDelta);
      linkedClip.startTime = targetLinkedTime;

      // Ensure linked audio does not collide silently; if it does, move to available track
      if (linkedClip.type === TRACK_TYPES.AUDIO) {
        linkedClip.trackId = this.findOrCreateAvailableAudioTrack(
          linkedClip.startTime,
          linkedClip.duration,
          linkedClip.trackId,
          linkedClip.id
        );
      }
    }

    this._updateProjectDuration();
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  /**
   * Trim clip start or end handle
   * @param {string} clipId 
   * @param {'start'|'end'} handle 
   * @param {number} newTime 
   */
  trimClip(clipId, handle, newTime) {
    const clip = this.clips.get(clipId);
    if (!clip) return;

    this.saveHistoryState('Trim Clip');

    if (handle === 'start') {
      const maxStartTime = clip.startTime + clip.duration - TIMELINE_CONFIG.MIN_CLIP_DURATION;
      const clampedNewStart = clamp(newTime, Math.max(0, clip.startTime - clip.trimStart), maxStartTime);
      const diff = clampedNewStart - clip.startTime;

      clip.trimStart += diff;
      clip.duration -= diff;
      clip.startTime = clampedNewStart;

      // Sync linked clip if present
      if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
        const linked = this.clips.get(clip.linkedClipId);
        linked.trimStart = clip.trimStart;
        linked.duration = clip.duration;
        linked.startTime = clip.startTime;
      }
    } else if (handle === 'end') {
      const minEndTime = clip.startTime + TIMELINE_CONFIG.MIN_CLIP_DURATION;
      const maxEndTime = clip.startTime + (clip.sourceDuration - clip.trimStart);
      const clampedNewEnd = clamp(newTime, minEndTime, maxEndTime);

      clip.duration = clampedNewEnd - clip.startTime;

      if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
        const linked = this.clips.get(clip.linkedClipId);
        linked.duration = clip.duration;
      }
    }

    this._updateProjectDuration();
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  /**
   * Split clip at specified timecode (Razor tool)
   * @param {string} clipId 
   * @param {number} splitTime 
   */
  splitClip(clipId, splitTime = this.currentTime) {
    const clip = this.clips.get(clipId);
    if (!clip) return null;

    const clipStart = clip.startTime;
    const clipEnd = clip.startTime + clip.duration;

    if (splitTime <= clipStart + TIMELINE_CONFIG.MIN_CLIP_DURATION || splitTime >= clipEnd - TIMELINE_CONFIG.MIN_CLIP_DURATION) {
      return null; // split time outside valid interior
    }

    this.saveHistoryState('Split Clip');

    const firstDuration = splitTime - clipStart;
    const secondDuration = clip.duration - firstDuration;
    const secondTrimStart = clip.trimStart + firstDuration;

    // Resize first half
    clip.duration = firstDuration;

    // Create second half
    const secondClip = {
      ...clip,
      id: generateId(clip.type === TRACK_TYPES.VIDEO ? 'v_clip' : 'a_clip'),
      startTime: splitTime,
      duration: secondDuration,
      trimStart: secondTrimStart,
      linkedClipId: null, // will link if companion is also split
    };
    this.clips.set(secondClip.id, secondClip);

    // Also split linked companion clip if applicable
    if (clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
      const linked = this.clips.get(clip.linkedClipId);
      linked.duration = firstDuration;

      const secondLinkedClip = {
        ...linked,
        id: generateId('a_clip'),
        startTime: splitTime,
        duration: secondDuration,
        trimStart: secondTrimStart,
        linkedClipId: secondClip.id,
      };
      this.clips.set(secondLinkedClip.id, secondLinkedClip);
      secondClip.linkedClipId = secondLinkedClip.id;
    }

    this.selectClip(secondClip.id);
    this.dispatchEvent(new CustomEvent('projectchanged'));
    return secondClip;
  }

  /**
   * Delete clip from project
   * @param {string} clipId 
   * @param {boolean} deleteLinked 
   */
  deleteClip(clipId, deleteLinked = true) {
    const clip = this.clips.get(clipId);
    if (!clip) return;

    this.saveHistoryState('Delete Clip');

    if (deleteLinked && clip.linkedClipId && this.clips.has(clip.linkedClipId)) {
      this.clips.delete(clip.linkedClipId);
    }
    this.clips.delete(clipId);

    if (this.selectedClipId === clipId || this.selectedClipId === clip.linkedClipId) {
      this.selectedClipId = null;
    }

    this._updateProjectDuration();
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  /**
   * Update properties on a clip (transform, volume, opacity, etc.)
   * @param {string} clipId 
   * @param {Object} properties 
   */
  updateClipProperties(clipId, properties) {
    const clip = this.clips.get(clipId);
    if (!clip) return;

    Object.assign(clip, properties);
    this.dispatchEvent(new CustomEvent('clipupdated', { detail: { clip } }));
    this.dispatchEvent(new CustomEvent('projectchanged'));
  }

  // --- Selection & Playhead ---

  selectClip(clipId) {
    this.selectedClipId = clipId;
    this.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId, clip: this.clips.get(clipId) || null } }));
  }

  deselectAll() {
    this.selectedClipId = null;
    this.dispatchEvent(new CustomEvent('selectionchange', { detail: { clipId: null, clip: null } }));
  }

  seek(timeInSeconds) {
    this.currentTime = clamp(timeInSeconds, 0, this.duration);
    this.dispatchEvent(new CustomEvent('timeupdate', { detail: { time: this.currentTime } }));
  }

  setZoom(zoomVal) {
    this.zoom = clamp(zoomVal, TIMELINE_CONFIG.MIN_ZOOM, TIMELINE_CONFIG.MAX_ZOOM);
    this.dispatchEvent(new CustomEvent('zoomchange', { detail: { zoom: this.zoom } }));
  }

  setTool(toolName) {
    this.activeTool = toolName;
    this.dispatchEvent(new CustomEvent('toolchange', { detail: { tool: this.activeTool } }));
  }

  toggleSnapping() {
    this.isSnappingEnabled = !this.isSnappingEnabled;
    this.dispatchEvent(new CustomEvent('snapchange', { detail: { enabled: this.isSnappingEnabled } }));
  }

  // --- Helpers ---

  /**
   * Recalculate timeline total duration based on furthest clip edge
   */
  _updateProjectDuration() {
    let maxTime = DEFAULT_PROJECT.duration;
    for (const clip of this.clips.values()) {
      const clipEnd = clip.startTime + clip.duration;
      if (clipEnd > maxTime - 10) {
        maxTime = clipEnd + 20; // extend buffer
      }
    }
    this.duration = Math.max(DEFAULT_PROJECT.duration, maxTime);
    this.dispatchEvent(new CustomEvent('durationchange', { detail: { duration: this.duration } }));
  }

  /**
   * Get all active video and audio clips at a specific timecode
   * @param {number} time 
   * @returns {{ videoClips: Array, audioClips: Array }}
   */
  getActiveClips(time = this.currentTime) {
    const videoClips = [];
    const audioClips = [];

    // Map track visibility / mute states
    const visibleVideoTracks = new Set(this.videoTracks.filter(t => t.visible).map(t => t.id));
    const hasSoloAudio = this.audioTracks.some(t => t.solo);
    const audibleAudioTracks = new Set(
      this.audioTracks.filter(t => (hasSoloAudio ? t.solo : !t.muted)).map(t => t.id)
    );

    for (const clip of this.clips.values()) {
      if (time >= clip.startTime && time < clip.startTime + clip.duration) {
        if (clip.type === TRACK_TYPES.VIDEO && visibleVideoTracks.has(clip.trackId)) {
          videoClips.push(clip);
        } else if (clip.type === TRACK_TYPES.AUDIO && audibleAudioTracks.has(clip.trackId)) {
          audioClips.push(clip);
        }
      }
    }

    // Sort video clips according to track layering order
    // Video tracks order: top index in this.videoTracks array is highest layer (rendered last)
    const trackIndexMap = new Map();
    // Video tracks array has top track at index 0 (e.g. V2), bottom at index 1 (V1).
    // So to draw bottom-to-top, reverse the array order for rendering:
    [...this.videoTracks].reverse().forEach((t, idx) => trackIndexMap.set(t.id, idx));

    videoClips.sort((a, b) => {
      const aZ = trackIndexMap.get(a.trackId) ?? 0;
      const bZ = trackIndexMap.get(b.trackId) ?? 0;
      return aZ - bZ;
    });

    return { videoClips, audioClips };
  }

  /**
   * Find snap points near a given time
   * @param {number} targetTime 
   * @param {string|null} ignoreClipId 
   * @returns {number} Snapped time (or targetTime if no snap candidate)
   */
  getSnapTime(targetTime, ignoreClipId = null) {
    if (!this.isSnappingEnabled) return targetTime;

    const snapThresholdSec = TIMELINE_CONFIG.SNAP_THRESHOLD_PX / this.zoom;
    const candidates = [0, this.currentTime];

    for (const clip of this.clips.values()) {
      if (clip.id === ignoreClipId) continue;
      candidates.push(clip.startTime);
      candidates.push(clip.startTime + clip.duration);
    }

    let closestDist = Infinity;
    let closestTime = targetTime;

    for (const cand of candidates) {
      const dist = Math.abs(cand - targetTime);
      if (dist < snapThresholdSec && dist < closestDist) {
        closestDist = dist;
        closestTime = cand;
      }
    }

    return closestTime;
  }
}

