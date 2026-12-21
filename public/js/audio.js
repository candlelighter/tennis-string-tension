/**
 * Acoustic signal processing engine for tennis stringbed frequency detection.
 *
 * Supports:
 * 1. Real-time microphone capture via Web Audio API (voice processing disabled)
 * 2. Automatic tap transient detection + post-impact ring FFT peak extraction
 * 3. Parabolic (quadratic) interpolation on FFT magnitude bins for < 0.2 Hz precision
 * 4. Offline audio file decoding + Radix-2 FFT analysis
 * 5. Physically realistic test ping synthesizer for verification without a physical racket
 */

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT (size must be power of 2).
 */
export function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

/**
 * Find the dominant narrowband resonant peak inside [minHz, maxHz] using
 * parabolic interpolation on decibel magnitudes.
 */
export function findPeakInSpectrumDb(magDb, sampleRate, fftSize, minHz = 300, maxHz = 900) {
  const binHz = sampleRate / fftSize;
  const startBin = Math.max(2, Math.floor(minHz / binHz));
  const endBin = Math.min(magDb.length - 2, Math.ceil(maxHz / binHz));
  if (endBin <= startBin) return null;

  let peakBin = startBin;
  let peakVal = -Infinity;
  const bandValues = [];

  for (let i = startBin; i <= endBin; i++) {
    const v = magDb[i];
    bandValues.push(v);
    if (v > peakVal) {
      peakVal = v;
      peakBin = i;
    }
  }

  // Median noise floor inside the search band
  bandValues.sort((a, b) => a - b);
  const medianFloor = bandValues[Math.floor(bandValues.length * 0.5)] ?? -100;
  const snrDb = peakVal - medianFloor;

  // Parabolic interpolation around peakBin
  const y1 = magDb[peakBin - 1];
  const y2 = magDb[peakBin];
  const y3 = magDb[peakBin + 1];
  const denom = y1 - 2 * y2 + y3;
  let delta = 0;
  if (Math.abs(denom) > 1e-6) {
    delta = (0.5 * (y1 - y3)) / denom;
    delta = Math.max(-0.5, Math.min(0.5, delta));
  }

  const frequencyHz = (peakBin + delta) * binHz;
  return {
    frequencyHz: Number(frequencyHz.toFixed(2)),
    peakDb: Number(peakVal.toFixed(1)),
    floorDb: Number(medianFloor.toFixed(1)),
    snrDb: Number(snrDb.toFixed(1)),
    peakBin,
  };
}

/**
 * Analyze a PCM Float32Array slice (e.g. from uploaded audio or synthesized ping)
 * using Hann windowing, zero-padded 16384-point FFT, and parabolic interpolation.
 */
export function analyzePcmBuffer(samples, sampleRate, minHz = 300, maxHz = 900) {
  // Locate the strongest impact peak in the buffer
  let maxAbs = 0;
  let maxIdx = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) {
      maxAbs = a;
      maxIdx = i;
    }
  }
  if (maxAbs < 1e-5) {
    throw new Error('Audio clip appears silent. Try tapping closer to the microphone.');
  }

  // Skip initial ~20ms broadband impact click, then capture up to ~180ms of stringbed ring
  const skipSamples = Math.floor(sampleRate * 0.02);
  const ringSamples = Math.floor(sampleRate * 0.18);
  const start = Math.min(maxIdx + skipSamples, Math.max(0, samples.length - Math.floor(sampleRate * 0.06)));
  const available = Math.min(ringSamples, samples.length - start);

  const fftSize = 16384;
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const N = Math.min(available, fftSize);

  for (let i = 0; i < N; i++) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    re[i] = samples[start + i] * hann;
  }

  fftRadix2(re, im);

  const half = fftSize >> 1;
  const magDb = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    const mag = Math.hypot(re[i], im[i]) / (N * 0.5);
    magDb[i] = 20 * Math.log10(Math.max(mag, 1e-9));
  }

  const peak = findPeakInSpectrumDb(magDb, sampleRate, fftSize, minHz, maxHz);
  if (!peak) {
    throw new Error('Could not detect a resonant stringbed frequency in the search band.');
  }
  return {
    ...peak,
    magDb,
    sampleRate,
    fftSize,
  };
}

/**
 * Synthesize a realistic tennis stringbed ping at targetHz (with jitter + decay + subtle 2nd mode)
 * and analyze it with the exact same FFT pipeline.
 */
export function synthesizeAndAnalyzeTap(targetHz, minHz = 300, maxHz = 900, playSound = true) {
  const sampleRate = 48000;
  const durationSec = 0.35;
  const length = Math.floor(sampleRate * durationSec);
  const samples = new Float32Array(length);

  // Add slight realistic tap-to-tap variation (+/- 1.2 Hz)
  const actualHz = targetHz + (Math.random() - 0.5) * 2.4;
  const onset = Math.floor(sampleRate * 0.015);

  for (let i = onset; i < length; i++) {
    const t = (i - onset) / sampleRate;
    const attack = Math.min(1, t / 0.004);
    const fundamental = Math.sin(2 * Math.PI * actualHz * t) * Math.exp(-t * 14.0);
    const overtone2 = 0.22 * Math.sin(2 * Math.PI * (actualHz * 1.59) * t) * Math.exp(-t * 28.0);
    const frameThump = 0.12 * Math.sin(2 * Math.PI * 165 * t) * Math.exp(-t * 45.0);
    const click = t < 0.008 ? (Math.random() * 2 - 1) * 0.25 * (1 - t / 0.008) : 0;
    const noise = (Math.random() * 2 - 1) * 0.004;
    samples[i] = attack * (0.65 * fundamental + overtone2 + frameThump + click) + noise;
  }

  if (playSound && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const buffer = ctx.createBuffer(1, length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 0.22;
      src.buffer = buffer;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      src.onended = () => ctx.close().catch(() => {});
    } catch {
      // Ignore autoplay restrictions
    }
  }

  return analyzePcmBuffer(samples, sampleRate, minHz, maxHz);
}

/**
 * Decode an uploaded audio File/Blob and detect the stringbed fundamental frequency.
 */
export async function analyzeAudioFile(file, minHz = 300, maxHz = 900) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error('Web Audio API is not supported in this browser.');
  const arrayBuffer = await file.arrayBuffer();
  const ctx = new Ctx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    return analyzePcmBuffer(channelData, audioBuffer.sampleRate, minHz, maxHz);
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Real-time microphone listener + FFT visualizer + automatic tap detector.
 */
export class StringAcousticMeter {
  constructor({ onSpectrum, onTapDetected, onStateChange, onError }) {
    this.onSpectrum = onSpectrum;
    this.onTapDetected = onTapDetected;
    this.onStateChange = onStateChange;
    this.onError = onError;

    this.audioCtx = null;
    this.stream = null;
    this.analyser = null;
    this.wakeLock = null;
    this.rafId = null;
    this.running = false;

    this.minHz = 300;
    this.maxHz = 900;
    this.sensitivity = 0.70; // 0..1 (higher = easier to trigger)

    this.ambientRms = 0.005;
    this.lastTapTimestamp = 0;
    this.pendingCapture = null;
  }

  setSearchBand(minHz, maxHz) {
    this.minHz = Math.max(150, Number(minHz) || 300);
    this.maxHz = Math.min(1500, Number(maxHz) || 900);
  }

  setSensitivity(value) {
    this.sensitivity = Math.max(0.1, Math.min(1.0, Number(value) || 0.55));
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access requires a modern browser over HTTPS (or localhost).');
    }

    try {
      // Create & resume AudioContext synchronously inside user tap gesture (required on iOS Safari)
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        throw new Error('Web Audio API is not supported in this browser.');
      }
      this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      // Prefer raw unprocessed audio; gracefully fall back if a mobile mic rejects specific constraints
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (constraintErr) {
        if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'TypeError') {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }

      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      // Keep phone screen awake while listening for stringbed taps
      if (navigator.wakeLock?.request) {
        navigator.wakeLock.request('screen').then((lock) => {
          this.wakeLock = lock;
        }).catch(() => {});
      }

      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      try {
        this.analyser.fftSize = 16384;
      } catch {
        this.analyser.fftSize = 8192;
      }
      this.analyser.smoothingTimeConstant = 0.15;
      source.connect(this.analyser);

      this.freqBuffer = new Float32Array(this.analyser.frequencyBinCount);
      this.timeBuffer = new Float32Array(2048);
      this.running = true;
      this.ambientRms = 0.005;
      this.lastTapTimestamp = 0;
      this.pendingCapture = null;

      this.onStateChange?.({ running: true, sampleRate: this.audioCtx.sampleRate });
      this.loop();
    } catch (err) {
      this.stop();
      const msg = err?.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access in browser settings or use Audio Upload / Test Tap.'
        : err?.message || 'Unable to start microphone.';
      this.onError?.(msg);
      throw new Error(msg);
    }
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.pendingCapture = null;
    this.onStateChange?.({ running: false, sampleRate: 0 });
  }

  loop() {
    if (!this.running || !this.analyser || !this.audioCtx) return;

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    this.analyser.getFloatFrequencyData(this.freqBuffer);

    // Compute RMS amplitude
    let sumSq = 0;
    for (let i = 0; i < this.timeBuffer.length; i++) {
      const s = this.timeBuffer[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.timeBuffer.length);
    const levelDb = 20 * Math.log10(Math.max(rms, 1e-6));

    const sampleRate = this.audioCtx.sampleRate;
    const fftSize = this.analyser.fftSize;
    const livePeak = findPeakInSpectrumDb(this.freqBuffer, sampleRate, fftSize, this.minHz, this.maxHz);

    const now = performance.now();

    // Map sensitivity (0.1..1.0) to trigger threshold:
    // higher sensitivity => lower RMS floor, multiplier, and SNR lock threshold
    const minTriggerRms = 0.004 + (1 - this.sensitivity) * 0.036;
    const multiplier = 1.6 + (1 - this.sensitivity) * 2.0;
    const triggerLevel = Math.max(minTriggerRms, this.ambientRms * multiplier);
    const minSnrDb = 5.0 + (1 - this.sensitivity) * 7.0;

    // Slowly track ambient noise floor when quiet
    if (!this.pendingCapture && rms < triggerLevel) {
      this.ambientRms = this.ambientRms * 0.96 + rms * 0.04;
    }

    // Detect tap onset (refractory period: 380 ms)
    if (!this.pendingCapture && rms >= triggerLevel && now - this.lastTapTimestamp > 380) {
      this.pendingCapture = {
        startedAt: now,
        samples: [],
      };
    }

    // Collect post-transient ring frames (15ms to 165ms after onset)
    if (this.pendingCapture) {
      const elapsed = now - this.pendingCapture.startedAt;
      if (elapsed >= 15 && elapsed <= 165 && livePeak && livePeak.snrDb >= minSnrDb) {
        this.pendingCapture.samples.push({
          ...livePeak,
          magDb: new Float32Array(this.freqBuffer),
        });
      }
      if (elapsed > 170) {
        const candidates = this.pendingCapture.samples;
        this.pendingCapture = null;
        if (candidates.length > 0) {
          // Choose peak frame with highest SNR (cleanest stringbed resonance)
          candidates.sort((a, b) => b.snrDb - a.snrDb);
          const best = candidates[0];
          this.lastTapTimestamp = now;
          this.onTapDetected?.({
            frequencyHz: best.frequencyHz,
            snrDb: best.snrDb,
            peakDb: best.peakDb,
            source: 'microphone',
            magDb: best.magDb,
            sampleRate,
            fftSize,
          });
        }
      }
    }

    this.onSpectrum?.({
      magDb: this.freqBuffer,
      sampleRate,
      fftSize,
      rms,
      levelDb,
      livePeak,
      isCapturing: Boolean(this.pendingCapture),
    });

    this.rafId = requestAnimationFrame(() => this.loop());
  }
}

/**
 * Draw real-time or captured frequency spectrum onto a <canvas>.
 */
export function drawSpectrumCanvas(canvas, {
  magDb,
  sampleRate,
  fftSize,
  minHz = 300,
  maxHz = 900,
  detectedHz = null,
  expectedHz = null,
  idleHint = 'Start microphone, upload an audio clip, or simulate a tap to view spectrum',
}) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || 640;
  const height = canvas.clientHeight || 200;
  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);

  const displayMinHz = 180;
  const displayMaxHz = 1150;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  // Dark instrument background
  ctx.fillStyle = '#0d1614';
  ctx.fillRect(0, 0, width, height);

  const hzToX = (hz) => padLeft + ((hz - displayMinHz) / (displayMaxHz - displayMinHz)) * plotW;

  // Highlight active search band
  const bandX1 = Math.max(padLeft, hzToX(minHz));
  const bandX2 = Math.min(padLeft + plotW, hzToX(maxHz));
  ctx.fillStyle = 'rgba(200, 241, 53, 0.07)';
  ctx.fillRect(bandX1, padTop, Math.max(0, bandX2 - bandX1), plotH);

  ctx.strokeStyle = 'rgba(200, 241, 53, 0.22)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(bandX1, padTop);
  ctx.lineTo(bandX1, padTop + plotH);
  ctx.moveTo(bandX2, padTop);
  ctx.lineTo(bandX2, padTop + plotH);
  ctx.stroke();
  ctx.setLineDash([]);

  // Grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(218, 232, 226, 0.6)';

  for (let hz = 200; hz <= 1100; hz += 100) {
    const x = hzToX(hz);
    ctx.beginPath();
    ctx.moveTo(x, padTop);
    ctx.lineTo(x, padTop + plotH);
    ctx.stroke();
    if (hz % 200 === 0 || hz === 300 || hz === 500 || hz === 700 || hz === 900) {
      ctx.textAlign = 'center';
      ctx.fillText(`${hz}`, x, height - 8);
    }
  }

  for (let i = 0; i <= 3; i++) {
    const y = padTop + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();
  }

  // Expected frequency marker (subtle cyan dashed line)
  if (expectedHz && expectedHz >= displayMinHz && expectedHz <= displayMaxHz) {
    const ex = hzToX(expectedHz);
    ctx.strokeStyle = 'rgba(94, 211, 243, 0.55)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(ex, padTop);
    ctx.lineTo(ex, padTop + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(94, 211, 243, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(`Est ~${Math.round(expectedHz)} Hz`, Math.min(ex + 4, width - 92), padTop + 12);
  }

  // Spectrum trace
  if (magDb && sampleRate && fftSize) {
    const binHz = sampleRate / fftSize;
    const minDb = -105;
    const maxDb = -15;
    const startBin = Math.max(1, Math.floor(displayMinHz / binHz));
    const endBin = Math.min(magDb.length - 1, Math.ceil(displayMaxHz / binHz));

    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, 'rgba(200, 241, 53, 0.42)');
    grad.addColorStop(1, 'rgba(200, 241, 53, 0.02)');

    ctx.beginPath();
    let firstX = padLeft;
    for (let b = startBin; b <= endBin; b++) {
      const hz = b * binHz;
      const x = hzToX(hz);
      const norm = Math.max(0, Math.min(1, (magDb[b] - minDb) / (maxDb - minDb)));
      const y = padTop + plotH - norm * plotH;
      if (b === startBin) {
        firstX = x;
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }

    ctx.strokeStyle = '#c8f135';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Fill area under trace
    ctx.lineTo(hzToX(endBin * binHz), padTop + plotH);
    ctx.lineTo(firstX, padTop + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(218, 232, 226, 0.45)';
    ctx.textAlign = 'center';
    ctx.font = '13px system-ui, -apple-system, sans-serif';
    ctx.fillText(idleHint, padLeft + plotW / 2, padTop + plotH / 2);
  }

  // Detected peak marker
  if (detectedHz && detectedHz >= displayMinHz && detectedHz <= displayMaxHz) {
    const px = hzToX(detectedHz);
    ctx.strokeStyle = '#ff8a5b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, padTop);
    ctx.lineTo(px, padTop + plotH);
    ctx.stroke();

    ctx.fillStyle = '#ff8a5b';
    ctx.beginPath();
    ctx.arc(px, padTop + 8, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = px > width - 110 ? 'right' : 'left';
    const labelX = px > width - 110 ? px - 8 : px + 8;
    ctx.fillText(`${detectedHz.toFixed(1)} Hz`, labelX, padTop + 12);
  }

  // Y-axis unit label
  ctx.fillStyle = 'rgba(218, 232, 226, 0.5)';
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('dB', 8, padTop + 10);
  ctx.textAlign = 'right';
  ctx.fillText('Hz', width - 6, height - 8);

  ctx.restore();
}
