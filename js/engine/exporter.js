/**
 * EditOnGo - Video Export & Rendering Engine
 * Renders the composition to a downloadable video file using Canvas Stream & MediaRecorder.
 */

export class VideoExporter {
  constructor(projectState, compositor, audioEngine) {
    this.project = projectState;
    this.compositor = compositor;
    this.audio = audioEngine;
    this.isExporting = false;
    this.mediaRecorder = null;
    this.recordedChunks = [];
  }

  /**
   * Find actual content duration (end time of the latest clip)
   * @returns {number}
   */
  getContentDuration() {
    let maxEnd = 0;
    for (const clip of this.project.clips.values()) {
      const end = clip.startTime + clip.duration;
      if (end > maxEnd) maxEnd = end;
    }
    return Math.max(1, maxEnd);
  }

  /**
   * Export video
   * @param {Object} options 
   * @param {Function} onProgress 
   * @returns {Promise<Blob>}
   */
  async exportVideo(options = {}, onProgress = () => {}) {
    if (this.isExporting) throw new Error('Export is already in progress.');
    this.isExporting = true;

    const totalDuration = options.duration || this.getContentDuration();
    const fps = options.fps || this.project.fps || 30;
    const originalTime = this.project.currentTime;
    const wasPlaying = this.project.isPlaying;

    if (wasPlaying) {
      this.project.isPlaying = false;
      this.audio.pauseAll();
    }

    await this.audio.ensureContext();

    // Setup canvas stream
    const canvas = this.compositor.canvas;
    const stream = canvas.captureStream(fps);

    // Setup audio destination if available
    let combinedStream = stream;
    let audioDest = null;
    if (this.audio.audioCtx) {
      audioDest = this.audio.audioCtx.createMediaStreamDestination();
      this.audio.masterGain.connect(audioDest);
      const audioTracks = audioDest.stream.getAudioTracks();
      if (audioTracks.length > 0) {
        combinedStream = new MediaStream([
          ...stream.getVideoTracks(),
          audioTracks[0]
        ]);
      }
    }

    // Supported mime types
    const mimeTypes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
    ];
    let selectedMimeType = '';
    for (const mime of mimeTypes) {
      if (MediaRecorder.isTypeSupported(mime)) {
        selectedMimeType = mime;
        break;
      }
    }

    this.recordedChunks = [];
    const recorderOptions = selectedMimeType ? { mimeType: selectedMimeType, videoBitsPerSecond: 8000000 } : {};
    this.mediaRecorder = new MediaRecorder(combinedStream, recorderOptions);

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.recordedChunks.push(event.data);
      }
    };

    return new Promise((resolve, reject) => {
      this.mediaRecorder.onstop = () => {
        const mime = selectedMimeType || 'video/webm';
        const blob = new Blob(this.recordedChunks, { type: mime });
        this.isExporting = false;

        // Restore audio graph
        if (audioDest && this.audio.audioCtx) {
          try {
            this.audio.masterGain.disconnect(audioDest);
          } catch (_) {}
        }

        // Restore original time
        this.project.seek(originalTime);
        resolve(blob);
      };

      this.mediaRecorder.onerror = (err) => {
        this.isExporting = false;
        reject(err);
      };

      // Start recording
      this.mediaRecorder.start(100);

      // Realtime frame stepping render loop
      const startTime = performance.now();
      const intervalMs = 1000 / fps;
      let currentRenderTime = 0;

      const renderStep = () => {
        if (!this.isExporting) return;

        if (currentRenderTime > totalDuration) {
          // Finish export
          setTimeout(() => {
            if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
              this.mediaRecorder.stop();
            }
          }, 300);
          return;
        }

        // Render current frame
        this.compositor.renderFrame(currentRenderTime, true);
        this.audio.syncAudio(currentRenderTime, true);

        // Progress callback
        const progress = Math.min(1.0, currentRenderTime / totalDuration);
        onProgress({
          progress,
          currentTime: currentRenderTime,
          totalDuration,
          percentage: Math.round(progress * 100),
        });

        currentRenderTime += 1 / fps;
        setTimeout(renderStep, intervalMs);
      };

      renderStep();
    });
  }

  /**
   * Trigger direct browser download of blob
   * @param {Blob} blob 
   * @param {string} filename 
   */
  downloadBlob(blob, filename = null) {
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const name = filename || `EditOnGo_Export_${new Date().toISOString().slice(0,10)}_${Date.now().toString().slice(-4)}.${ext}`;
    
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  cancelExport() {
    if (this.isExporting && this.mediaRecorder) {
      this.isExporting = false;
      if (this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      }
    }
  }
}

