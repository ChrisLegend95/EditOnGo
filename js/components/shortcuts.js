/**
 * EditOnGo - Keyboard Shortcuts & Hotkeys Manager
 */

export class ShortcutsManager {
  constructor(projectState, playerEngine) {
    this.project = projectState;
    this.player = playerEngine;

    this.initShortcuts();
  }

  initShortcuts() {
    window.addEventListener('keydown', (e) => {
      // Ignore shortcut if user is currently typing in an input or select
      const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        return;
      }

      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      // Space: Play / Pause
      if (e.code === 'Space') {
        e.preventDefault();
        this.player.togglePlay();
        return;
      }

      // Undo: Ctrl+Z / Cmd+Z
      if (isCtrlOrCmd && !e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        this.project.undo();
        return;
      }

      // Redo: Ctrl+Y / Cmd+Y or Ctrl+Shift+Z
      if ((isCtrlOrCmd && e.code === 'KeyY') || (isCtrlOrCmd && e.shiftKey && e.code === 'KeyZ')) {
        e.preventDefault();
        this.project.redo();
        return;
      }

      // Split Clip at Playhead: S or C
      if (e.code === 'KeyS' || e.code === 'KeyC') {
        e.preventDefault();
        if (this.project.selectedClipId) {
          this.project.splitClip(this.project.selectedClipId, this.project.currentTime);
        } else {
          // Split active clips at playhead
          const { videoClips, audioClips } = this.project.getActiveClips(this.project.currentTime);
          const allActive = [...videoClips, ...audioClips];
          if (allActive.length > 0) {
            this.project.splitClip(allActive[0].id, this.project.currentTime);
          }
        }
        return;
      }

      // Delete Clip: Delete or Backspace
      if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.project.selectedClipId) {
          e.preventDefault();
          this.project.deleteClip(this.project.selectedClipId);
        }
        return;
      }

      // Step Frames: Left / Right Arrows
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) {
          this.player.stepSeconds(-1);
        } else {
          this.player.stepFrames(-1);
        }
        return;
      }

      if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) {
          this.player.stepSeconds(1);
        } else {
          this.player.stepFrames(1);
        }
        return;
      }

      // Jump to Start / End: Home / End
      if (e.code === 'Home') {
        e.preventDefault();
        this.player.jumpTo('start');
        return;
      }

      if (e.code === 'End') {
        e.preventDefault();
        this.player.jumpTo('end');
        return;
      }

      // J / K / L Transport keys
      if (e.code === 'KeyJ') {
        e.preventDefault();
        this.player.stepSeconds(-2);
        return;
      }
      if (e.code === 'KeyK') {
        e.preventDefault();
        this.player.pause();
        return;
      }
      if (e.code === 'KeyL') {
        e.preventDefault();
        this.player.stepSeconds(2);
        return;
      }

      // Zoom Timeline: + / -
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.project.setZoom(this.project.zoom * 1.25);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        this.project.setZoom(this.project.zoom / 1.25);
        return;
      }
    });
  }
}

