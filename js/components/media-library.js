/**
 * EditOnGo - Media Library & Asset Ingestion
 * Handles drag-drop file importing, thumbnail extraction, duration metadata, and built-in sample generators.
 */

import { formatDuration, formatFileSize, generateId } from '../utils/formatters.js';
import { getWaveformData } from '../utils/waveforms.js';
import { isMovLikeFile, guessKindFromName, transcodeToMp4 } from '../utils/mov-transcode.js';
import { TRACK_TYPES } from '../state/constants.js';

export class MediaLibrary {
  constructor(container, projectState) {
    this.container = container;
    this.project = projectState;

    this.dropzone = container.querySelector('#media-dropzone');
    this.fileInput = container.querySelector('#file-input');
    this.assetList = container.querySelector('#asset-list');
    this.btnImport = container.querySelector('#btn-import-media');
    this.btnSample = container.querySelector('#btn-load-sample');

    this.initEvents();
  }

  initEvents() {
    this.btnImport.addEventListener('click', () => this.fileInput.click());

    this.fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        this.handleFiles(Array.from(e.target.files));
        this.fileInput.value = '';
      }
    });

    if (this.btnSample) {
      this.btnSample.addEventListener('click', () => this.loadSamplePack());
    }

    // Drag and drop onto library panel
    this.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropzone.classList.add('dragover');
    });

    this.dropzone.addEventListener('dragleave', (e) => {
      if (!this.dropzone.contains(e.relatedTarget)) {
        this.dropzone.classList.remove('dragover');
      }
    });

    this.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropzone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        this.handleFiles(Array.from(e.dataTransfer.files));
      }
    });

    // Handle files dropped on timeline
    this.project.addEventListener('externalfilesdropped', async (e) => {
      const { files, dropTime, targetTrackId } = e.detail;
      const importedAssets = await this.handleFiles(files);
      if (importedAssets.length > 0) {
        // Place first asset directly at drop time
        const asset = importedAssets[0];
        const isVideo = asset.type === 'video';
        let trackId = targetTrackId || (isVideo ? this.project.videoTracks[0]?.id : this.project.audioTracks[0]?.id);

        this.project.addClip({
          assetId: asset.id,
          name: asset.name,
          type: isVideo ? TRACK_TYPES.VIDEO : TRACK_TYPES.AUDIO,
          trackId: trackId,
          startTime: dropTime,
          duration: asset.duration || 5,
          sourceDuration: asset.duration || 5,
        }, true);
      }
    });

    this.project.addEventListener('assetschange', () => this.render());
  }

  /**
   * Process and import multiple user media files
   * @param {File[]} files 
   * @returns {Promise<Object[]>}
   */
  async handleFiles(files) {
    const importedAssets = [];

    for (let file of files) {
      try {
        // Chrome/Edge/Firefox <video> cannot play .mov (video/quicktime) at all,
        // so MOV imports stall at the colored placeholder. Transcode first.
        if (isMovLikeFile(file)) {
          try {
            file = await transcodeToMp4(file);
          } catch (e) {
            console.warn('MOV auto-convert failed, importing original:', file.name, e);
          }
        }
        let isVideo = file.type.startsWith('video/');
        let isAudio = file.type.startsWith('audio/');
        let isImage = file.type.startsWith('image/');
        if (!isVideo && !isAudio && !isImage) {
          // Some OS/browsers report an empty file.type for .mov/.mkv — fall back to extension.
          const guessed = guessKindFromName(file);
          if (guessed === 'video') isVideo = true;
          else if (guessed === 'audio') isAudio = true;
          else if (guessed === 'image') isImage = true;
        }

        if (!isVideo && !isAudio && !isImage) {
          console.warn('Unsupported file format:', file.type, file.name);
          continue;
        }

        const url = URL.createObjectURL(file);
        let duration = 5;
        let width = 1920;
        let height = 1080;
        let thumbnailUrl = null;
        let audioPeaks = null;

        if (isVideo) {
          const meta = await this._extractVideoMetadata(url);
          duration = meta.duration;
          width = meta.width;
          height = meta.height;
          thumbnailUrl = meta.thumbnailUrl;
          audioPeaks = await getWaveformData(file, 200);
        } else if (isAudio) {
          const meta = await this._extractAudioMetadata(url);
          duration = meta.duration;
          audioPeaks = await getWaveformData(file, 200);
        } else if (isImage) {
          const meta = await this._extractImageMetadata(url);
          width = meta.width;
          height = meta.height;
          thumbnailUrl = url;
          duration = 5;
        }

        const asset = this.project.addAsset({
          name: file.name,
          type: isVideo ? 'video' : isAudio ? 'audio' : 'image',
          url: url,
          blob: file,
          duration: duration,
          width: width,
          height: height,
          thumbnailUrl: thumbnailUrl,
          hasAudio: isVideo || isAudio,
          audioPeaks: audioPeaks,
          fileSize: file.size,
        });

        importedAssets.push(asset);
      } catch (err) {
        console.error('Error importing media file:', file.name, err);
      }
    }

    return importedAssets;
  }

  _extractVideoMetadata(url) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.src = url;
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.currentTime = 0.5;

      video.onloadeddata = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 90;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.8);

        resolve({
          duration: isFinite(video.duration) ? video.duration : 10,
          width: video.videoWidth || 1920,
          height: video.videoHeight || 1080,
          thumbnailUrl: thumbnailUrl,
        });
      };

      video.onerror = () => {
        resolve({ duration: 10, width: 1920, height: 1080, thumbnailUrl: null });
      };
    });
  }

  _extractAudioMetadata(url) {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.src = url;
      audio.onloadedmetadata = () => {
        resolve({ duration: isFinite(audio.duration) ? audio.duration : 10 });
      };
      audio.onerror = () => resolve({ duration: 10 });
    });
  }

  _extractImageMetadata(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = url;
      img.onload = () => {
        resolve({ width: img.naturalWidth || 1920, height: img.naturalHeight || 1080 });
      };
      img.onerror = () => resolve({ width: 1920, height: 1080 });
    });
  }

  /**
   * Load rich built-in procedural sample videos and audio tracks
   */
  async loadSamplePack() {
    // Generate Sample 1: Neon Synthwave Intro Video
    const sample1 = this._createProceduralVideoAsset('Neon Intro (Demo)', '#3b82f6', '#8b5cf6', 8, 'synth');
    // Generate Sample 2: Cyber Countdown Video
    const sample2 = this._createProceduralVideoAsset('Cyber Motion (Demo)', '#10b981', '#06b6d4', 6, 'beat');
    // Generate Sample 3: Background Music Audio
    const sample3 = this._createProceduralAudioAsset('Electronic Ambient (Demo)', 12);

    this.project.addAsset(sample1);
    this.project.addAsset(sample2);
    this.project.addAsset(sample3);

    // Automatically add sample 1 to V1 and sample 2 to V2 with overlap to demonstrate multi-layering!
    this.project.addClip({
      assetId: sample1.id,
      name: sample1.name,
      type: TRACK_TYPES.VIDEO,
      trackId: this.project.videoTracks[1]?.id || this.project.videoTracks[0]?.id,
      startTime: 0,
      duration: sample1.duration,
      sourceDuration: sample1.duration,
    }, true);

    // Layer sample 2 on V2 overlapping starting at 3.5s (demonstrates video PiP/layering + auto audio track allocation!)
    this.project.addClip({
      assetId: sample2.id,
      name: sample2.name,
      type: TRACK_TYPES.VIDEO,
      trackId: this.project.videoTracks[0]?.id,
      startTime: 3.5,
      duration: sample2.duration,
      sourceDuration: sample2.duration,
      scale: 0.6,
      positionX: 300,
      positionY: -160,
    }, true);
  }

  _createProceduralVideoAsset(name, colorA, colorB, durationSec = 8, soundType = 'synth') {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');

    // Create thumbnail
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, colorA);
    grad.addColorStop(1, colorB);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(name, canvas.width / 2, canvas.height / 2);
    const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.85);

    // Generate audio tone waveform buffer
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const sampleRate = audioCtx.sampleRate;
    const buffer = audioCtx.createBuffer(2, sampleRate * durationSec, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    for (let i = 0; i < left.length; i++) {
      const t = i / sampleRate;
      const freq = soundType === 'synth' ? (220 + Math.sin(t * 4) * 55) : (110 + (i % (sampleRate / 2) < 500 ? 80 : 0));
      const s = Math.sin(2 * Math.PI * freq * t) * Math.exp(-((t % 1) * 2)) * 0.3;
      left[i] = s;
      right[i] = s;
    }

    // Encode to WAV data URI
    const wavBlob = this._audioBufferToWav(buffer);
    const mediaUrl = URL.createObjectURL(wavBlob);
    audioCtx.close();

    return {
      id: generateId('sample_vid'),
      name: name,
      type: 'video',
      url: mediaUrl,
      previewUrl: thumbnailUrl,
      thumbnailUrl: thumbnailUrl,
      duration: durationSec,
      width: 1280,
      height: 720,
      hasAudio: true,
      fileSize: wavBlob.size,
    };
  }

  _createProceduralAudioAsset(name, durationSec = 12) {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const sampleRate = audioCtx.sampleRate;
    const buffer = audioCtx.createBuffer(2, sampleRate * durationSec, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    for (let i = 0; i < left.length; i++) {
      const t = i / sampleRate;
      const beat = (Math.sin(2 * Math.PI * 130 * t) * Math.exp(-((t % 0.5) * 6)) * 0.4) +
                   (Math.sin(2 * Math.PI * 440 * t) * 0.1 * Math.sin(t * 2));
      left[i] = beat;
      right[i] = beat;
    }

    const wavBlob = this._audioBufferToWav(buffer);
    const mediaUrl = URL.createObjectURL(wavBlob);
    audioCtx.close();

    return {
      id: generateId('sample_aud'),
      name: name,
      type: 'audio',
      url: mediaUrl,
      thumbnailUrl: null,
      duration: durationSec,
      hasAudio: true,
      fileSize: wavBlob.size,
    };
  }

  _audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const format = 1; // PCM
    const bitDepth = 16;
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numChannels * bytesPerSample;
    const length = buffer.length;
    const dataLength = length * blockAlign;
    const bufferLength = 44 + dataLength;

    const arrayBuffer = new ArrayBuffer(bufferLength);
    const view = new DataView(arrayBuffer);

    function writeString(offset, string) {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(36, 'data');
    view.setUint32(40, dataLength, true);

    const channels = [];
    for (let i = 0; i < numChannels; i++) {
      channels.push(buffer.getChannelData(i));
    }

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, channels[ch][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
        offset += 2;
      }
    }

    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }

  render() {
    this.assetList.innerHTML = '';

    if (this.project.assets.size === 0) {
      this.assetList.innerHTML = `
        <div class="empty-media-msg">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <circle cx="8.5" cy="8.5" r="1.5"/>
            <polyline points="21 15 16 10 5 21"/>
          </svg>
          <p>No media files imported yet</p>
          <span>Drag & drop video/audio here or click below</span>
        </div>
      `;
      return;
    }

    for (const asset of this.project.assets.values()) {
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.draggable = true;
      card.dataset.assetId = asset.id;

      const isVideo = asset.type === 'video';
      const isAudio = asset.type === 'audio';

      card.innerHTML = `
        <div class="asset-thumb-wrapper">
          ${asset.thumbnailUrl
            ? `<img src="${asset.thumbnailUrl}" class="asset-thumb-img" alt="${asset.name}"/>`
            : `<div class="asset-thumb-placeholder ${asset.type}">
                ${isVideo
                  ? '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>'
                  : '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/></svg>'}
               </div>`
          }
          <span class="asset-dur-badge">${formatDuration(asset.duration)}</span>
        </div>
        <div class="asset-info">
          <div class="asset-name" title="${asset.name}">${asset.name}</div>
          <div class="asset-meta">${asset.type.toUpperCase()} • ${formatFileSize(asset.fileSize || 0)}</div>
        </div>
        <div class="asset-actions">
          <button class="btn-asset-add" title="Add to timeline">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
          </button>
          <button class="btn-asset-delete" title="Remove asset">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      `;

      // Drag start transfer data
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/json', JSON.stringify({
          id: asset.id,
          name: asset.name,
          type: asset.type,
          duration: asset.duration,
        }));
        e.dataTransfer.effectAllowed = 'copy';
      });

      // Add to timeline button
      card.querySelector('.btn-asset-add').addEventListener('click', () => {
        const isVid = asset.type === 'video';
        const targetTrack = isVid ? this.project.videoTracks[0]?.id : this.project.audioTracks[0]?.id;
        this.project.addClip({
          assetId: asset.id,
          name: asset.name,
          type: isVid ? TRACK_TYPES.VIDEO : TRACK_TYPES.AUDIO,
          trackId: targetTrack,
          startTime: this.project.currentTime,
          duration: asset.duration,
          sourceDuration: asset.duration,
        }, true);
      });

      // Delete asset button
      card.querySelector('.btn-asset-delete').addEventListener('click', () => {
        this.project.removeAsset(asset.id);
      });

      this.assetList.appendChild(card);
    }
  }
}

