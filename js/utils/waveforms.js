/**
 * EditOnGo - Audio Waveform Generator
 * Decodes audio data to extract peaks for realistic waveform display on timeline clips.
 */

const waveformCache = new Map();

/**
 * Extract peak data from an AudioBuffer
 * @param {AudioBuffer} audioBuffer 
 * @param {number} numSamples 
 * @returns {Float32Array} normalized peaks [0..1]
 */
export function extractPeaksFromBuffer(audioBuffer, numSamples = 200) {
  const channelData = audioBuffer.getChannelData(0);
  const totalLength = channelData.length;
  const blockSize = Math.floor(totalLength / numSamples);
  const peaks = new Float32Array(numSamples);

  for (let i = 0; i < numSamples; i++) {
    const start = i * blockSize;
    let max = 0;
    for (let j = 0; j < blockSize; j++) {
      const val = Math.abs(channelData[start + j] || 0);
      if (val > max) max = val;
    }
    peaks[i] = max;
  }

  // Normalize peaks so highest peak reaches ~0.95
  let globalMax = 0;
  for (let i = 0; i < numSamples; i++) {
    if (peaks[i] > globalMax) globalMax = peaks[i];
  }
  if (globalMax > 0) {
    for (let i = 0; i < numSamples; i++) {
      peaks[i] = peaks[i] / globalMax;
    }
  }

  return peaks;
}

/**
 * Extract peaks from an audio/video URL or Blob
 * @param {string|Blob} source 
 * @param {number} numSamples 
 * @returns {Promise<Float32Array>}
 */
export async function getWaveformData(source, numSamples = 200) {
  const cacheKey = typeof source === 'string' ? source : source.name || 'blob';
  if (waveformCache.has(cacheKey)) {
    return waveformCache.get(cacheKey);
  }

  try {
    let arrayBuffer;
    if (source instanceof Blob) {
      arrayBuffer = await source.arrayBuffer();
    } else {
      const response = await fetch(source);
      arrayBuffer = await response.arrayBuffer();
    }

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const peaks = extractPeaksFromBuffer(audioBuffer, numSamples);
    waveformCache.set(cacheKey, peaks);
    audioCtx.close();
    return peaks;
  } catch (err) {
    console.warn('Could not decode audio for waveform, generating synthetic peaks:', err);
    return generateSyntheticPeaks(numSamples);
  }
}

/**
 * Generate synthetic peaks for procedural or fallback waveforms
 * @param {number} numSamples 
 * @returns {Float32Array}
 */
export function generateSyntheticPeaks(numSamples = 200) {
  const peaks = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    const t = i / numSamples;
    const wave = (Math.sin(t * 24) * 0.4 + Math.sin(t * 53) * 0.3 + Math.random() * 0.3);
    peaks[i] = Math.max(0.1, Math.min(1.0, Math.abs(wave)));
  }
  return peaks;
}

/**
 * Render waveform into an HTML Canvas or SVG path
 * @param {Float32Array} peaks 
 * @param {number} width 
 * @param {number} height 
 * @param {string} strokeColor 
 * @param {string} fillColor 
 * @returns {string} SVG data URL
 */
export function createWaveformSVG(peaks, width = 400, height = 48, color = 'rgba(255, 255, 255, 0.45)') {
  if (!peaks || peaks.length === 0) return '';
  
  const step = width / peaks.length;
  const centerY = height / 2;
  let path = `M 0 ${centerY} `;

  // Top half
  for (let i = 0; i < peaks.length; i++) {
    const x = i * step;
    const amp = (peaks[i] * (centerY - 2));
    const y = centerY - amp;
    path += `L ${x.toFixed(1)} ${y.toFixed(1)} `;
  }

  // Bottom half
  for (let i = peaks.length - 1; i >= 0; i--) {
    const x = i * step;
    const amp = (peaks[i] * (centerY - 2));
    const y = centerY + amp;
    path += `L ${x.toFixed(1)} ${y.toFixed(1)} `;
  }

  path += 'Z';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="clip-waveform-svg">
    <path d="${path}" fill="${color}" opacity="0.6"/>
  </svg>`;
}

