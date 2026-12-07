// EditOnGo bundle patches — wires UI features the bundle exposes but never implemented:
//   1. Inspector clip-rename input (#clip-name-input) actually renames the selected clip.
//   (The 20 built-in background presets now live IN the bundle — see MediaLibrary
//   _bgPresets/addBackgrounds in app.bundle.js.)
// Loaded AFTER src/js/app.bundle.js (see index.html). Keep the bundle itself pristine.

(() => {
  'use strict';

  function boot() {
    const app = window.editOnGoApp;
    if (!app || !app.project) return false;

    const p = app.project;

    // ===== UI THEMES =====
    const THEMES = [
      { id: 'default', name: 'Midnight Blue', desc: 'The original dark blue studio look.',
        swatches: ['#0f141e', '#182030', '#3b82f6', '#8b5cf6'] },
      { id: 'forest', name: 'Forest Green', desc: 'Deep greens with a vibrant lime accent.',
        swatches: ['#0d1a12', '#173024', '#22c55e', '#10b981'] },
      { id: 'mono', name: 'Mono White', desc: 'Clean white & black light mode.',
        swatches: ['#ffffff', '#ececef', '#111113', '#8b8b94'] },
      { id: 'pink', name: 'Pink Pop', desc: 'Rose-tinted dark UI with a punchy pink accent.',
        swatches: ['#1f0d1a', '#2d1428', '#ec4899', '#f472b6'] },
      { id: 'purple', name: 'Royal Purple', desc: 'Rich violet darks with an electric purple accent.',
        swatches: ['#150e24', '#1f1536', '#a855f7', '#c084fc'] },
    ];

    const STORAGE_KEY = 'editongo-theme';

    function applyTheme(id) {
      if (id === 'default') document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', id);
      try { localStorage.setItem(STORAGE_KEY, id); } catch (e) {}
      const cards = document.querySelectorAll('.theme-card');
      cards.forEach((c) => c.classList.toggle('active', c.dataset.theme === id));
      if (window.editOnGoApp?.timeline && typeof window.editOnGoApp.timeline.updateLayout === 'function') {
        window.editOnGoApp.timeline.updateLayout();
      }
      if (window.editOnGoApp?.compositor && typeof window.editOnGoApp.compositor.renderFrame === 'function') {
        window.editOnGoApp.compositor.renderFrame(window.editOnGoApp.project.currentTime, true);
      }
    }

    function renderThemePicker() {
      const ctn = document.getElementById('theme-content');
      if (!ctn) return;
      const current = (() => { try { return localStorage.getItem(STORAGE_KEY) || 'default'; } catch (e) { return 'default'; } })();
      const cardHtml = THEMES.map((t) => `
        <button class="theme-card ${t.id === current ? 'active' : ''}" data-theme="${t.id}">
          <span class="theme-swatch-row">
            ${t.swatches.map((s) => `<span class="theme-swatch" style="background: ${s}"></span>`).join('')}
          </span>
          <span class="theme-name">${t.name}</span>
        </button>`).join('');
      ctn.innerHTML = `
        <div class="theme-heading">Color Themes</div>
        <div class="theme-grid">${cardHtml}</div>
        <div class="theme-heading" style="margin-top: 4px;">Preview</div>
        <div class="theme-hint">The whole editor restyles instantly — panels, buttons, sliders, timeline and inspector. Your choice is saved and remembered next time you open the editor.</div>`;
      ctn.querySelectorAll('.theme-card').forEach((card) => {
        card.addEventListener('click', () => applyTheme(card.dataset.theme));
      });
    }

    applyTheme((() => { try { return localStorage.getItem(STORAGE_KEY) || 'default'; } catch (e) { return 'default'; } })());

    const tabMedia = document.getElementById('tab-media');
    const tabInspector = document.getElementById('tab-inspector');
    const tabTheme = document.getElementById('tab-theme');
    const panelMedia = document.getElementById('panel-media-library');
    const panelInspector = document.getElementById('panel-inspector');
    const panelTheme = document.getElementById('panel-theme');

    function showPanel(panel) {
      [panelMedia, panelInspector, panelTheme].forEach((el) => { if (el) el.style.display = 'none'; });
      if (panel) panel.style.display = 'flex';
    }
    function setTab(tab) {
      [tabMedia, tabInspector, tabTheme].forEach((t) => { if (t) t.classList.remove('active'); });
      if (tab) tab.classList.add('active');
    }

    tabTheme?.addEventListener('click', () => {
      renderThemePicker();
      setTab(tabTheme);
      showPanel(panelTheme);
    });
    tabMedia?.addEventListener('click', () => { setTab(tabMedia); showPanel(panelMedia); });
    tabInspector?.addEventListener('click', () => { setTab(tabInspector); showPanel(panelInspector); });

    const inspectorCtn = document.getElementById('panel-inspector');
    if (inspectorCtn && !inspectorCtn.dataset.renameWired) {
      inspectorCtn.dataset.renameWired = '1';
      inspectorCtn.addEventListener('change', (e) => {
        const input = e.target;
        if (input && input.id === 'clip-name-input' && p.selectedClipId) {
          p.updateClipProperties(p.selectedClipId, { name: input.value }, true);
          p.dispatchEvent(new CustomEvent('projectchanged'));
        }
      });
      inspectorCtn.addEventListener('keydown', (e) => {
        if (e.target && e.target.id === 'clip-name-input' && e.key === 'Enter') e.target.blur();
      });
    }

    // ===== PROJECT NAME (header) RENAME =====
    const nameInput = document.getElementById('header-project-name');
    const renameBtn = document.getElementById('btn-rename-project');
    if (nameInput && !nameInput.dataset.renameWired) {
      nameInput.dataset.renameWired = '1';
      const commit = () => {
        const v = nameInput.value.trim();
        if (v && v !== p.name) {
          p.name = v;
          p.dispatchEvent(new CustomEvent('projectchanged'));
          app.showToast?.(`Project renamed to "${v}"`, 2500);
        } else if (!v) {
          nameInput.value = p.name;
        }
        nameInput.blur();
      };
      nameInput.addEventListener('focus', () => nameInput.select());
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
        if (e.key === 'Escape') { nameInput.value = p.name; nameInput.blur(); }
      });
      nameInput.addEventListener('change', commit);
      nameInput.addEventListener('blur', commit);
      renameBtn?.addEventListener('click', () => { nameInput.focus(); nameInput.select(); });
    }

    // ===== MOV / QuickTime AUTO-CONVERSION =====
    // Chrome/Edge/Firefox <video> cannot play .mov (video/quicktime) at all —
    // canPlayType('video/quicktime') returns "". Without this, MOV imports stall
    // at the compositor's colored placeholder (clip name on a solid color) because
    // readyState never reaches 2. Fix: transcode MOV-like files to MP4/H.264+AAC
    // in-browser via ffmpeg.wasm before importing, so the preview plays them.
    wireMovAutoConvert(app);

    return true;
  }

  // ---- MOV auto-convert (standalone, runs after app boot) ----
  function wireMovAutoConvert(app) {
    const lib = app.mediaLibrary;
    if (!lib || lib._movPatched) return;
    lib._movPatched = true;

    const CONVERT_EXTS = ['mov', 'qt', 'm4v', 'mkv', 'avi', 'wmv', 'flv', 'm2ts', 'mts', 'ts', 'vob', 'mpg', 'mpeg', '3gp', '3g2', 'dav'];
    const isMovLike = (file) => {
      const name = (file && file.name) || '';
      const ext = name.split('.').pop().toLowerCase().split('?')[0];
      const t = (file && file.type) || '';
      return CONVERT_EXTS.includes(ext) || t === 'video/quicktime' || t === 'video/x-m4v';
    };

    let ffmpeg = null;
    let ffmpegLoading = null;
    async function loadFFmpeg(onProgress) {
      if (ffmpeg) return ffmpeg;
      if (ffmpegLoading) return ffmpegLoading;
      ffmpegLoading = (async () => {
        const { FFmpeg } = await import('https://esm.sh/@ffmpeg/ffmpeg@0.12.15');
        const ff = new FFmpeg();
        ff.on('progress', ({ progress }) => {
          try { onProgress && onProgress(progress); } catch (e) {}
        });
        // Perchance preview blocks cross-origin Worker URLs, so boot ffmpeg's
        // internal worker from a same-origin Blob URL (verified pattern).
        const workerCode = 'import "https://esm.sh/@ffmpeg/ffmpeg@0.12.15/es2022/worker.mjs";';
        const classWorkerURL = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
        const base = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
        await ff.load({ classWorkerURL, coreURL: base + '/ffmpeg-core.js', wasmURL: base + '/ffmpeg-core.wasm' });
        ffmpeg = ff;
        return ff;
      })();
      try {
        return await ffmpegLoading;
      } catch (e) {
        ffmpegLoading = null;
        throw e;
      }
    }

    async function transcodeToMp4(file, onProgress) {
      const ff = await loadFFmpeg(onProgress);
      const { fetchFile } = await import('https://esm.sh/@ffmpeg/util@0.12.2');
      const safe = String(file.name || 'video').replace(/[^a-zA-Z0-9.]+/g, '_');
      const inName = 'in_' + Date.now() + '_' + safe;
      const outName = 'out_' + Date.now() + '.mp4';
      try { await ff.deleteFile(inName); } catch (e) {}
      try { await ff.deleteFile(outName); } catch (e) {}
      await ff.writeFile(inName, await fetchFile(file));
      // ultrafast + crf 23: fast import conversion, broadly compatible H.264.
      const ret = await ff.exec(['-i', inName, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', outName]);
      if (ret !== 0) throw new Error('converter exited with code ' + ret);
      const data = await ff.readFile(outName);
      const bytes = data && data.buffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data;
      try { await ff.deleteFile(inName); } catch (e) {}
      try { await ff.deleteFile(outName); } catch (e) {}
      const baseName = String(file.name || 'video').replace(/\.[^.]+$/, '') || 'video';
      return new File([bytes], baseName + '.mp4', { type: 'video/mp4' });
    }

    const origHandleFiles = lib.handleFiles.bind(lib);
    lib.handleFiles = async function (files) {
      const list = Array.from(files || []);
      if (!list.length) return origHandleFiles(list);
      const needsConvert = list.filter(isMovLike);
      if (!needsConvert.length) {
        const imported = await origHandleFiles(list);
        warnUnplayableVideos(app, imported);
        return imported;
      }
      // Convert MOV-like files first, then import everything together.
      app.showLoading && app.showLoading('Preparing converter… (first use downloads ~32MB once)');
      const converted = [];
      const passthrough = [];
      try {
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          if (!isMovLike(f)) { passthrough.push(f); continue; }
          const label = f.name || 'video';
          try {
            app.showLoading && app.showLoading('Converting ' + label + ' for preview… (0%)');
            const mp4 = await transcodeToMp4(f, (pr) => {
              const pct = Math.round(Math.max(0, Math.min(1, pr || 0)) * 100);
              app.showLoading && app.showLoading('Converting ' + label + ' for preview… (' + pct + '%)');
            });
            converted.push(mp4);
            app.showToast && app.showToast('Converted ' + label + ' to MP4 for preview', 3500);
          } catch (e) {
            console.warn('MOV convert failed, importing original:', label, e);
            passthrough.push(f);
            app.showToast && app.showToast('Could not auto-convert ' + label + ' (' + (e.message || 'converter failed') + '). ' +
              'If it shows as a solid color, convert it to MP4 H.264 externally and re-import.', 7000);
          }
        }
      } finally {
        app.hideLoading && app.hideLoading();
      }
      const imported = await origHandleFiles([...passthrough, ...converted]);
      warnUnplayableVideos(app, imported);
      return imported;
    };

    // If a video element later errors (unsupported codec inside an MP4 etc.),
    // surface a one-time toast instead of leaving the silent colored box.
    try {
      const comp = app.compositor;
      const origGet = comp.getMediaElement && comp.getMediaElement.bind(comp);
      const warned = new Set();
      if (origGet) {
        comp.getMediaElement = function (asset) {
          const el = origGet(asset);
          if (el && el instanceof HTMLVideoElement && asset && asset.id && !el._movErrWired) {
            el._movErrWired = true;
            el.addEventListener('error', () => {
              if (warned.has(asset.id)) return;
              warned.add(asset.id);
              app.showToast && app.showToast('Cannot play "' + (asset.name || 'video') + '" in this browser (unsupported codec/container). ' +
                'Convert it to MP4 (H.264 + AAC) and re-import.', 8000);
            });
          }
          return el;
        };
      }
    } catch (e) {}

    function warnUnplayableVideos(app, imported) {
      try {
        const bad = (imported || []).filter((a) => a && a.type === 'video' && !a.thumbnailUrl);
        if (bad.length) {
          app.showToast && app.showToast('"' + (bad[0].name || 'video') + '" may not preview (browser cannot decode it). ' +
            'For MOV/ProRes/HEVC/MKV: it is auto-converted on import when possible — if this one still shows as a solid color, convert to MP4 H.264 externally and re-import.', 8000);
        }
      } catch (e) {}
    }
  }

  if (!boot()) {
    const t = setInterval(() => { if (boot()) clearInterval(t); }, 300);
    setTimeout(() => clearInterval(t), 15000);
  }
})();
