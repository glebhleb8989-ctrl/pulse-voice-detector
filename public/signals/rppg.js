/**
 * Remote Photoplethysmography (rPPG) module using the POS
 * (Plane-Orthogonal-to-Skin) algorithm (Wang et al., IEEE TBME 2017).
 *
 * Pure ES Module — works in modern browsers and Node.js without a build step.
 */

const MIN_HZ = 0.7; // 42 BPM
const MAX_HZ = 3.0; // 180 BPM

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function mean(arr) {
  if (!arr.length) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function std(arr, avg = mean(arr)) {
  if (arr.length < 2) return 0;
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - avg;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / arr.length);
}

/**
 * Linearly remove DC offset and slope from a 1D signal.
 */
function detrendLinear(signal) {
  const n = signal.length;
  if (n < 2) return Float64Array.from(signal);
  const xMean = (n - 1) / 2;
  let ySum = 0;
  for (let i = 0; i < n; i++) ySum += signal[i];
  const yMean = ySum / n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMean;
    num += dx * (signal[i] - yMean);
    den += dx * dx;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = yMean - slope * xMean;

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = signal[i] - (intercept + slope * i);
  }
  return out;
}

/**
 * 2nd-order Butterworth biquad coefficients (RBJ / bilinear transform).
 */
function makeBiquad(type, cutoffHz, sampleRate, q = Math.SQRT1_2) {
  const fc = clamp(cutoffHz, 0.05, sampleRate * 0.45);
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);

  let b0, b1, b2, a0, a1, a2;
  if (type === 'highpass') {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
  } else {
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
  }
  a0 = 1 + alpha;
  a1 = -2 * cosW0;
  a2 = 1 - alpha;

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

function applyBiquadForward(input, c) {
  const n = input.length;
  const out = new Float64Array(n);
  let x1 = input[0] || 0;
  let x2 = x1;
  let y1 = x1;
  let y2 = x1;
  for (let i = 0; i < n; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Zero-phase forward-backward biquad filter with edge reflection padding.
 */
function filtfiltBiquad(signal, coeffs) {
  const n = signal.length;
  if (n < 6) return Float64Array.from(signal);
  const pad = Math.min(18, n - 2);
  const padded = new Float64Array(n + 2 * pad);

  for (let i = 0; i < pad; i++) {
    padded[i] = 2 * signal[0] - signal[pad - i];
  }
  for (let i = 0; i < n; i++) {
    padded[pad + i] = signal[i];
  }
  for (let i = 0; i < pad; i++) {
    padded[pad + n + i] = 2 * signal[n - 1] - signal[n - 2 - i];
  }

  const fwd = applyBiquadForward(padded, coeffs);
  const revIn = new Float64Array(fwd.length);
  for (let i = 0; i < fwd.length; i++) {
    revIn[i] = fwd[fwd.length - 1 - i];
  }
  const revOut = applyBiquadForward(revIn, coeffs);

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = revOut[revOut.length - 1 - (pad + i)];
  }
  return out;
}

function bandpassFilter(signal, fps, lowHz = MIN_HZ, highHz = MAX_HZ) {
  const hp = makeBiquad('highpass', lowHz, fps);
  const lp = makeBiquad('lowpass', highHz, fps);
  const afterHp = filtfiltBiquad(signal, hp);
  return filtfiltBiquad(afterHp, lp);
}

/**
 * Iterative radix-2 Cooley-Tukey FFT (in-place on real & imag Float64Arrays).
 */
function fftRadix2(re, im) {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[i + j];
        const uI = im[i + j];
        const vR = re[i + j + half] * wR - im[i + j + half] * wI;
        const vI = re[i + j + half] * wI + im[i + j + half] * wR;
        re[i + j] = uR + vR;
        im[i + j] = uI + vI;
        re[i + j + half] = uR - vR;
        im[i + j + half] = uI - vI;
        const nextWR = wR * wlenR - wI * wlenI;
        wI = wR * wlenI + wI * wlenR;
        wR = nextWR;
      }
    }
  }
}

/**
 * Resample timestamped RGB samples onto a uniform grid if timestamps are provided.
 */
function resampleUniform(samples, targetFps) {
  const n = samples.length;
  if (n < 2) {
    return {
      r: Float64Array.from(samples, (s) => s.r),
      g: Float64Array.from(samples, (s) => s.g),
      b: Float64Array.from(samples, (s) => s.b),
      fps: targetFps || 30,
      durationSec: 0,
    };
  }

  const hasValidT =
    typeof samples[0].t === 'number' &&
    typeof samples[n - 1].t === 'number' &&
    samples[n - 1].t > samples[0].t;

  if (!hasValidT) {
    const fps = targetFps && targetFps > 0 ? targetFps : 30;
    return {
      r: Float64Array.from(samples, (s) => s.r),
      g: Float64Array.from(samples, (s) => s.g),
      b: Float64Array.from(samples, (s) => s.b),
      fps,
      durationSec: (n - 1) / fps,
    };
  }

  const t0 = samples[0].t;
  const tEnd = samples[n - 1].t;
  const durationSec = (tEnd - t0) / 1000;
  const measuredFps = (n - 1) / durationSec;
  const fps = targetFps && targetFps > 0 ? targetFps : clamp(measuredFps, 10, 60);

  // Check if already effectively uniform at target fps
  const expectedStepMs = 1000 / fps;
  let maxJitter = 0;
  for (let i = 1; i < n; i++) {
    const dt = samples[i].t - samples[i - 1].t;
    const err = Math.abs(dt - expectedStepMs);
    if (err > maxJitter) maxJitter = err;
  }
  if (maxJitter < expectedStepMs * 0.08 && Math.abs(measuredFps - fps) < 0.5) {
    return {
      r: Float64Array.from(samples, (s) => s.r),
      g: Float64Array.from(samples, (s) => s.g),
      b: Float64Array.from(samples, (s) => s.b),
      fps,
      durationSec,
    };
  }

  const outCount = Math.max(2, Math.floor(durationSec * fps) + 1);
  const r = new Float64Array(outCount);
  const g = new Float64Array(outCount);
  const b = new Float64Array(outCount);

  let idx = 0;
  for (let i = 0; i < outCount; i++) {
    const tQuery = t0 + (i * 1000) / fps;
    while (idx < n - 2 && samples[idx + 1].t < tQuery) {
      idx++;
    }
    const s0 = samples[idx];
    const s1 = samples[Math.min(idx + 1, n - 1)];
    const span = s1.t - s0.t;
    const frac = span > 0 ? clamp((tQuery - s0.t) / span, 0, 1) : 0;
    r[i] = s0.r + (s1.r - s0.r) * frac;
    g[i] = s0.g + (s1.g - s0.g) * frac;
    b[i] = s0.b + (s1.b - s0.b) * frac;
  }

  return { r, g, b, fps, durationSec };
}

/**
 * Pure POS (Plane-Orthogonal-to-Skin) rPPG estimator.
 *
 * @param {Array<{t?: number, r: number, g: number, b: number}>} samples
 * @param {number} [fps] Optional target sample rate (Hz). Derived from timestamps if omitted.
 * @param {object} [options]
 * @returns {{ bpm: number | null, quality: number, snrDb: number, wave: number[], fps: number, durationSec: number }}
 */
export function estimateBpmPOS(samples, fps, options = {}) {
  const minSeconds = options.minSeconds ?? 4.0;
  const minHz = options.minHz ?? MIN_HZ;
  const maxHz = options.maxHz ?? MAX_HZ;
  const waveLength = options.waveLength ?? 120;

  if (!Array.isArray(samples) || samples.length < 16) {
    return { bpm: null, quality: 0, snrDb: -20, wave: [], fps: fps || 0, durationSec: 0 };
  }

  const resampled = resampleUniform(samples, fps);
  const { r, g, b, durationSec } = resampled;
  const fs = resampled.fps;
  const n = r.length;

  if (durationSec < minSeconds - 0.15 || n < Math.max(20, Math.floor(fs * 2.5))) {
    return { bpm: null, quality: 0, snrDb: -20, wave: [], fps: fs, durationSec };
  }

  // Wang et al. POS overlap-add window l = round(1.6 * fs)
  const winLen = clamp(Math.round(1.6 * fs), 8, Math.floor(n / 2));
  const H = new Float64Array(n);
  const s1 = new Float64Array(winLen);
  const s2 = new Float64Array(winLen);

  for (let start = 0; start <= n - winLen; start++) {
    let meanR = 0;
    let meanG = 0;
    let meanB = 0;
    for (let k = 0; k < winLen; k++) {
      meanR += r[start + k];
      meanG += g[start + k];
      meanB += b[start + k];
    }
    meanR /= winLen;
    meanG /= winLen;
    meanB /= winLen;

    const invR = Math.abs(meanR) > 1e-6 ? 1 / meanR : 0;
    const invG = Math.abs(meanG) > 1e-6 ? 1 / meanG : 0;
    const invB = Math.abs(meanB) > 1e-6 ? 1 / meanB : 0;

    let sum1 = 0;
    let sum2 = 0;
    for (let k = 0; k < winLen; k++) {
      const rn = r[start + k] * invR - 1;
      const gn = g[start + k] * invG - 1;
      const bn = b[start + k] * invB - 1;
      const v1 = gn - bn;
      const v2 = -2 * rn + gn + bn;
      s1[k] = v1;
      s2[k] = v2;
      sum1 += v1;
      sum2 += v2;
    }

    const m1 = sum1 / winLen;
    const m2 = sum2 / winLen;
    let var1 = 0;
    let var2 = 0;
    for (let k = 0; k < winLen; k++) {
      const d1 = s1[k] - m1;
      const d2 = s2[k] - m2;
      var1 += d1 * d1;
      var2 += d2 * d2;
    }
    const std1 = Math.sqrt(var1 / winLen);
    const std2 = Math.sqrt(var2 / winLen);
    const alpha = std2 > 1e-9 ? std1 / std2 : 0;

    let hMean = 0;
    for (let k = 0; k < winLen; k++) {
      hMean += s1[k] + alpha * s2[k];
    }
    hMean /= winLen;

    for (let k = 0; k < winLen; k++) {
      H[start + k] += s1[k] + alpha * s2[k] - hMean;
    }
  }

  // Detrend and bandpass filter into physiological heart rate band
  const detrended = detrendLinear(H);
  const filtered = bandpassFilter(detrended, fs, minHz, maxHz);

  const filteredStd = std(filtered);
  if (!Number.isFinite(filteredStd) || filteredStd < 1e-7) {
    return {
      bpm: null,
      quality: 0,
      snrDb: -20,
      wave: new Array(Math.min(waveLength, n)).fill(0),
      fps: fs,
      durationSec,
    };
  }

  // Build normalized live waveform (latest waveLength points, clamped to [-1, 1])
  const waveStart = Math.max(0, n - waveLength);
  const normScale = filteredStd * 2.4;
  const wave = [];
  for (let i = waveStart; i < n; i++) {
    wave.push(clamp(filtered[i] / normScale, -1, 1));
  }

  // Apply Hann window and zero-padded radix-2 FFT for high frequency resolution
  let fftSize = 2048;
  while (fftSize < n * 4) fftSize <<= 1;
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = filtered[i] * w;
  }
  fftRadix2(re, im);

  const binHz = fs / fftSize;
  const minBin = Math.max(1, Math.floor(minHz / binHz));
  const maxBin = Math.min((fftSize >> 1) - 2, Math.ceil(maxHz / binHz));

  const power = new Float64Array(maxBin + 2);
  let peakBin = minBin;
  let peakPower = -1;
  for (let k = minBin - 1; k <= maxBin + 1; k++) {
    const p = re[k] * re[k] + im[k] * im[k];
    power[k] = p;
    if (k >= minBin && k <= maxBin && p > peakPower) {
      peakPower = p;
      peakBin = k;
    }
  }

  if (peakPower <= 0) {
    return { bpm: null, quality: 0, snrDb: -20, wave, fps: fs, durationSec };
  }

  // Parabolic interpolation on log-power (or linear power) around peakBin
  const pL = power[peakBin - 1] || 0;
  const pC = power[peakBin];
  const pR = power[peakBin + 1] || 0;
  const denom = pL - 2 * pC + pR;
  let delta = 0;
  if (Math.abs(denom) > 1e-12) {
    delta = clamp((0.5 * (pL - pR)) / denom, -0.5, 0.5);
  }
  const peakHz = (peakBin + delta) * binHz;
  const bpm = peakHz * 60;

  // Signal-to-Noise Ratio inside [minHz, maxHz]
  const signalHalfWidthHz = 0.16;
  let signalPower = 0;
  let noisePower = 0;
  for (let k = minBin; k <= maxBin; k++) {
    const f = k * binHz;
    if (Math.abs(f - peakHz) <= signalHalfWidthHz) {
      signalPower += power[k];
    } else {
      noisePower += power[k];
    }
  }

  const snrRatio = signalPower / (noisePower + 1e-12);
  const snrDb = 10 * Math.log10(Math.max(snrRatio, 1e-6));

  // Map SNR (dB) cleanly to [0..1]:
  // White noise ~ -6 dB -> ~0.05; usable rPPG ~ 0..+4 dB -> 0.40..0.70; clean pulse > +6 dB -> 0.80..1.0
  const quality = clamp((snrDb + 6) / 14, 0, 1);

  return {
    bpm: Number.isFinite(bpm) ? Number(bpm.toFixed(2)) : null,
    quality: Number(quality.toFixed(3)),
    snrDb: Number(snrDb.toFixed(2)),
    wave,
    fps: Number(fs.toFixed(2)),
    durationSec: Number(durationSec.toFixed(2)),
  };
}

/**
 * Real-time sliding-window rPPG processor with motion gating, EMA smoothing,
 * and per-question / post-answer peak tracking.
 */
export class RppgProcessor {
  constructor(options = {}) {
    this.windowSeconds = options.windowSeconds ?? 9.5;
    this.minSeconds = options.minSeconds ?? 4.0;
    this.minQuality = options.minQuality ?? 0.25;
    this.motionThreshold = options.motionThreshold ?? 0.45;
    this.emaAlpha = options.emaAlpha ?? 0.22;
    this.waveLength = options.waveLength ?? 120;
    this.targetFps = options.targetFps ?? 25;
    this.computeIntervalMs = options.computeIntervalMs ?? 250;
    this.staleAfterMs = options.staleAfterMs ?? 2000;

    this.reset();
  }

  reset() {
    this.samples = [];
    this.bpm = null;
    this.rawBpm = null;
    this.quality = 0;
    this.snrDb = -20;
    this.wave = [];
    this.fps = 0;
    this.bufferSeconds = 0;
    this.ready = false;
    this.motionGated = false;
    this._lastSampleMs = 0;
    this._lastComputeMs = 0;
    this._lastValidBpmMs = 0;
    this._window = null;
  }

  /**
   * Push a forehead RGB frame sample.
   *
   * @param {{r: number, g: number, b: number}} rgb
   * @param {number} timestampMs
   * @param {number} [motionScore=0] Normalized head motion 0..1
   */
  pushFrame(rgb, timestampMs, motionScore = 0) {
    if (
      !rgb ||
      !Number.isFinite(rgb.r) ||
      !Number.isFinite(rgb.g) ||
      !Number.isFinite(rgb.b) ||
      !Number.isFinite(timestampMs)
    ) {
      return this.getState();
    }

    const motion = clamp(Number.isFinite(motionScore) ? motionScore : 0, 0, 1);
    this.motionGated = motion >= this.motionThreshold;

    // Pause buffer ingestion during heavy head motion so artifacts do not poison the window
    if (this.motionGated) {
      this.quality = Number((this.quality * 0.92).toFixed(3));
      return this.getState(timestampMs);
    }

    // Ensure monotonic timestamps; reset stale buffer after long pauses/gaps (> 1.2s)
    const last = this.samples[this.samples.length - 1];
    if (last && timestampMs <= last.t) {
      return this.getState(timestampMs);
    }
    if (last && timestampMs - last.t > 1200) {
      this.samples = [];
      this.bpm = null;
      this.rawBpm = null;
      this.quality = 0;
      this.snrDb = -20;
      this.wave = [];
      this.ready = false;
      this.bufferSeconds = 0;
      this._lastComputeMs = 0;
      this._lastValidBpmMs = 0;
    }

    this.samples.push({ t: timestampMs, r: rgb.r, g: rgb.g, b: rgb.b });
    this._lastSampleMs = timestampMs;

    // Trim sliding window
    const cutoff = timestampMs - this.windowSeconds * 1000;
    while (this.samples.length > 0 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }

    if (this.samples.length >= 2) {
      this.bufferSeconds = Number(
        ((this.samples[this.samples.length - 1].t - this.samples[0].t) / 1000).toFixed(2)
      );
    }

    const shouldCompute =
      this.bufferSeconds >= this.minSeconds &&
      (this._lastComputeMs === 0 || timestampMs - this._lastComputeMs >= this.computeIntervalMs);

    if (shouldCompute) {
      this._lastComputeMs = timestampMs;
      const est = estimateBpmPOS(this.samples, this.targetFps, {
        minSeconds: this.minSeconds,
        waveLength: this.waveLength,
      });

      // Down-weight quality smoothly for moderate motion
      const motionAtten = clamp(1 - (motion / this.motionThreshold) * 0.5, 0.35, 1);
      this.rawBpm = est.bpm;
      this.quality = Number((est.quality * motionAtten).toFixed(3));
      this.snrDb = est.snrDb;
      this.fps = est.fps;
      if (est.wave.length) {
        this.wave = est.wave;
      }

      if (this.rawBpm !== null && this.quality >= this.minQuality) {
        this.ready = true;
        this._lastValidBpmMs = timestampMs;

        // Adaptive EMA alpha: higher quality & lower motion = faster tracking
        const effectiveAlpha =
          this.emaAlpha * clamp(this.quality, 0.25, 1) * (1 - motion * 0.6);

        if (this.bpm === null) {
          this.bpm = this.rawBpm;
        } else {
          // Guard against single-frame harmonic jumps > 25 BPM
          const diff = this.rawBpm - this.bpm;
          const clampedTarget =
            Math.abs(diff) > 25 ? this.bpm + Math.sign(diff) * 12 : this.rawBpm;
          this.bpm = Number((this.bpm + effectiveAlpha * (clampedTarget - this.bpm)).toFixed(1));
        }
      } else if (this._lastValidBpmMs > 0 && timestampMs - this._lastValidBpmMs > 5000) {
        this.bpm = null;
      }

      this._recordWindowSample();
    }

    return this.getState(timestampMs);
  }

  startWindow() {
    this._window = {
      phase: 'during',
      duringBpms: [],
      postBpms: [],
      qualities: [],
    };
  }

  markPostAnswer() {
    if (!this._window) this.startWindow();
    this._window.phase = 'post';
  }

  _recordWindowSample() {
    if (!this._window) return;
    this._window.qualities.push(this.quality);
    if (this.bpm !== null && this.quality >= this.minQuality) {
      if (this._window.phase === 'post') {
        this._window.postBpms.push(this.bpm);
      } else {
        this._window.duringBpms.push(this.bpm);
      }
    }
  }

  getWindowMetrics() {
    if (!this._window) {
      return {
        bpmMean: null,
        bpmPeak: null,
        bpmPostPeak: null,
        rppgQuality: 0,
        sampleCount: 0,
      };
    }
    const all = [...this._window.duringBpms, ...this._window.postBpms];
    const rppgQuality = this._window.qualities.length
      ? Number(mean(this._window.qualities).toFixed(3))
      : 0;

    if (all.length === 0) {
      return {
        bpmMean: null,
        bpmPeak: null,
        bpmPostPeak: null,
        rppgQuality,
        sampleCount: 0,
      };
    }

    const bpmMean = Number(mean(all).toFixed(1));
    const bpmPeak = Number(Math.max(...all).toFixed(1));
    const bpmPostPeak = this._window.postBpms.length
      ? Number(Math.max(...this._window.postBpms).toFixed(1))
      : null;

    return {
      bpmMean,
      bpmPeak,
      bpmPostPeak,
      rppgQuality,
      sampleCount: all.length,
    };
  }

  getState(nowMs = null) {
    const isStale =
      Number.isFinite(nowMs) &&
      this._lastSampleMs > 0 &&
      nowMs - this._lastSampleMs > this.staleAfterMs;

    if (isStale) {
      return {
        bpm: null,
        rawBpm: null,
        quality: 0,
        snrDb: -20,
        wave: [],
        ready: false,
        stale: true,
        motionGated: this.motionGated,
        fps: 0,
        bufferSeconds: 0,
      };
    }

    return {
      bpm: this.bpm,
      rawBpm: this.rawBpm,
      quality: this.quality,
      snrDb: this.snrDb,
      wave: this.wave,
      ready: this.ready,
      stale: false,
      motionGated: this.motionGated,
      fps: this.fps,
      bufferSeconds: this.bufferSeconds,
    };
  }
}
