/**
 * EditOnGo - Timeline Playhead & Auto-Scroll Controller
 */

export class TimelinePlayhead {
  constructor(containerElement, projectState, onSeekCallback) {
    this.container = containerElement;
    this.project = projectState;
    this.onSeek = onSeekCallback;

    this.playheadEl = null;
    this.isDragging = false;

    this.initDOM();
    this.initEvents();
  }

  initDOM() {
    this.playheadEl = document.createElement('div');
    this.playheadEl.className = 'timeline-playhead';
    this.playheadEl.innerHTML = `
      <div class="playhead-handle" title="Drag playhead">
        <svg viewBox="0 0 12 14" width="12" height="14">
          <path d="M0 0 H12 V8 L6 14 L0 8 Z" fill="#ef4444" />
        </svg>
      </div>
      <div class="playhead-line"></div>
    `;
    this.container.appendChild(this.playheadEl);
  }

  initEvents() {
    const handle = this.playheadEl.querySelector('.playhead-handle');

    handle.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      this.isDragging = true;
      window.addEventListener('mousemove', this._onMouseMove);
      window.addEventListener('mouseup', this._onMouseUp);
    });
  }

  _onMouseMove = (e) => {
    if (!this.isDragging) return;
    const tracksContainer = document.querySelector('.timeline-tracks-area');
    if (!tracksContainer) return;

    const rect = tracksContainer.getBoundingClientRect();
    const scrollLeft = tracksContainer.scrollLeft;
    const x = e.clientX - rect.left + scrollLeft;
    const time = Math.max(0, Math.min(x / this.project.zoom, this.project.duration));

    if (this.onSeek) {
      this.onSeek(time);
    }
  };

  _onMouseUp = () => {
    if (this.isDragging) {
      this.isDragging = false;
      window.removeEventListener('mousemove', this._onMouseMove);
      window.removeEventListener('mouseup', this._onMouseUp);
    }
  };

  /**
   * Update playhead position on screen
   * @param {number} time 
   * @param {boolean} autoScroll 
   */
  update(time = this.project.currentTime, autoScroll = false) {
    const x = time * this.project.zoom;
    this.playheadEl.style.transform = `translateX(${x}px)`;

    // Auto-scroll timeline when playhead is nearing right edge
    if (autoScroll && this.project.isPlaying) {
      const scrollParent = document.querySelector('.timeline-scroll-container');
      if (scrollParent) {
        const clientWidth = scrollParent.clientWidth;
        const scrollLeft = scrollParent.scrollLeft;
        
        if (x > scrollLeft + clientWidth - 80) {
          scrollParent.scrollLeft = x - 100;
        } else if (x < scrollLeft) {
          scrollParent.scrollLeft = Math.max(0, x - 50);
        }
      }
    }
  }
}

