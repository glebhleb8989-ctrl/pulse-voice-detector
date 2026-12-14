/**
 * Browser Voice Stress, Latency & Recording module.
 *
 * Pure ES Module — detectPitchYIN is pure JS and directly testable in Node.js.
 * Note: `jitter` and `shimmer` exported here measure frame-to-frame YIN period
 * and RMS variability (~30 Hz frame cadence) for relative baseline comparison,
 * not clinical cycle-to-cycle vocal fold perturbation.
 */

const VOICE_MIN_HZ = 75;
const VOICE_MAX_HZ = 420;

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
 * YIN fundamental frequency estimator (de Cheveigné & Kawahara, 2002).
 *
 * @param {Float32Array | number[]} float32Buffer Time-domain mono PCM samples in [-1, 1]
 * @param {number} sampleRate Audio sample rate in Hz (e.g. 44100 or 48000)
 * @param {object} [options]
 * @returns {{ f0: number | null, confidence: number, rms: number }}
 */
export function detectPitchYIN(float32Buffer, sampleRate, options = {}) {
  const minHz = options.minHz ?? VOICE_MIN_HZ;
  const maxHz = options.maxHz ?? VOICE_MAX_HZ;
  const threshold = options.threshold ?? 0.15;
  const minRms = options.minRms ?? 0.008;

  if (!float32Buffer || float32Buffer.length < 64 || !sampleRate || sampleRate <= 0) {
    return { f0: null, confidence: 0, rms: 0 };
  }

  const n = float32Buffer.length;
  let meanVal = 0;
  for (let i = 0; i < n; i++) meanVal += float32Buffer[i];
  meanVal /= n;

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const x = float32Buffer[i] - meanVal;
    sumSq += x * x;
  }
  const rms = Math.sqrt(sumSq / n);
  if (!Number.isFinite(rms) || rms < minRms) {
    return { f0: null, confidence: 0, rms: Number.isFinite(rms) ? rms : 0 };
  }

  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / minHz));
  if (tauMax <= tauMin + 2) {
    return { f0: null, confidence: 0, rms };
  }

  const windowSize = n - tauMax;
  const diff = new Float64Array(tauMax + 1);
  const cmndf = new Float64Array(tauMax + 1);
  cmndf[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < windowSize; j++) {
      const d = float32Buffer[j] - float32Buffer[j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
    runningSum += sum;
    cmndf[tau] = runningSum > 1e-12 ? (sum * tau) / runningSum : 1;
  }

  // Step 4: absolute threshold search inside [tauMin, tauMax]
  let tauEstimate = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= tauMax && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback to global minimum if reasonably periodic
  if (tauEstimate === -1) {
    let minVal = Infinity;
    let minTau = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        minTau = tau;
      }
    }
    if (minTau === -1 || minVal > 0.35) {
      return { f0: null, confidence: 0, rms };
    }
    tauEstimate = minTau;
  }

  // Step 5: parabolic interpolation around tauEstimate
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < tauMax) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-12) {
      const shift = (s2 - s0) / denom;
      if (Math.abs(shift) <= 1) {
        betterTau = tauEstimate + shift;
      }
    }
  }

  const f0 = sampleRate / betterTau;
  if (!Number.isFinite(f0) || f0 < minHz * 0.9 || f0 > maxHz * 1.1) {
    return { f0: null, confidence: 0, rms };
  }

  const confidence = clamp(1 - cmndf[tauEstimate], 0, 1);
  return {
    f0: Number(f0.toFixed(2)),
    confidence: Number(confidence.toFixed(3)),
    rms: Number(rms.toFixed(5)),
  };
}

function pickSupportedAudioMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return '';
}

function blobToBase64(blob) {
  return new Promise((resolve) => {
    if (!blob || blob.size === 0 || typeof FileReader === 'undefined') {
      resolve('');
      return;
    }
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    } catch {
      resolve('');
    }
  });
}

function computePerturbationPercent(values, maxRelativeJump = 0.25) {
  if (values.length < 3) return 0;
  let diffSum = 0;
  let pairCount = 0;
  let valSum = 0;
  for (let i = 0; i < values.length; i++) valSum += values[i];
  const avg = valSum / values.length;
  if (avg <= 1e-9) return 0;

  for (let i = 1; i < values.length; i++) {
    const d = Math.abs(values[i] - values[i - 1]);
    // Ignore octave errors / large discontinuities between separate syllables
    if (d / Math.max(values[i], values[i - 1], 1e-9) <= maxRelativeJump) {
      diffSum += d;
      pairCount++;
    }
  }
  if (pairCount === 0) return 0;
  return Number((((diffSum / pairCount) / avg) * 100).toFixed(2));
}

export class AudioAnalyzer {
  constructor(options = {}) {
    this.fftSize = options.fftSize ?? 2048;
    this.wavePoints = options.wavePoints ?? 96;
    this.sustainedSpeechMs = options.sustainedSpeechMs ?? 120;
    this.pauseThresholdMs = options.pauseThresholdMs ?? 350;
    this.enableSpeechRecognition = options.enableSpeechRecognition ?? true;
    this.speechLang = options.speechLang ?? 'ru-RU';

    this.audioCtx = null;
    this.sourceNode = null;
    this.analyser = null;
    this.buffer = null;
    this.audioStream = null;
    this.initialized = false;

    this.noiseFloor = 0.012;
    this._calibrationStartMs = 0;
    this.isSpeaking = false;
    this.lastRms = 0;
    this.lastF0 = null;
    this.lastJitter = 0;
    this.lastShimmer = 0;
    this.lastWave = new Array(this.wavePoints).fill(0);

    // Rolling voice perturbation buffers for live HUD
    this._livePeriods = [];
    this._liveAmps = [];
    this._lastSampleMs = 0;
    this._lastYinMs = 0;
    this.yinIntervalMs = options.yinIntervalMs ?? 33; // cap YIN at ~30 Hz even under 60 Hz rAF

    // Per-question state
    this._question = null;
    this._recorder = null;
    this._recordedChunks = [];
    this._recorderMimeType = '';
    this._recognition = null;
    this._finalTranscriptParts = [];
    this._interimTranscript = '';
  }

  /**
   * Attach to a MediaStream (can contain audio+video; uses audio tracks only).
   */
  async init(mediaStream) {
    if (!mediaStream) {
      throw new Error('AudioAnalyzer.init requires a MediaStream');
    }
    const audioTracks = mediaStream.getAudioTracks ? mediaStream.getAudioTracks() : [];
    if (audioTracks.length === 0) {
      throw new Error('MediaStream contains no audio tracks');
    }

    this.dispose();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser');
    }

    this.audioStream = new MediaStream(audioTracks);
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      try {
        await this.audioCtx.resume();
      } catch {
        // Will resume on next user gesture
      }
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.audioStream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = this.fftSize;
    this.analyser.smoothingTimeConstant = 0.2;
    this.sourceNode.connect(this.analyser);

    this.buffer = new Float32Array(this.analyser.fftSize);
    this.noiseFloor = 0.012;
    this._calibrationStartMs = performance.now();
    this._lastSampleMs = this._calibrationStartMs;
    this.initialized = true;

    return {
      sampleRate: this.audioCtx.sampleRate,
      fftSize: this.analyser.fftSize,
      recorderSupported: typeof MediaRecorder !== 'undefined',
      speechRecognitionSupported: Boolean(
        typeof window !== 'undefined' &&
          (window.SpeechRecognition || window.webkitSpeechRecognition)
      ),
    };
  }

  /**
   * Poll current microphone audio frame (call inside requestAnimationFrame or ~20-30 Hz loop).
   */
  sample(timestampMs = performance.now()) {
    if (!this.initialized || !this.analyser || !this.buffer) {
      return this.getState();
    }

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const dtMs = this._lastSampleMs > 0 ? clamp(timestampMs - this._lastSampleMs, 0, 250) : 33;
    this._lastSampleMs = timestampMs;

    this.analyser.getFloatTimeDomainData(this.buffer);

    // Compute RMS and downsampled waveform
    let sumSq = 0;
    const n = this.buffer.length;
    for (let i = 0; i < n; i++) {
      const x = this.buffer[i];
      sumSq += x * x;
    }
    const rms = Math.sqrt(sumSq / n);
    this.lastRms = rms;

    const stride = Math.max(1, Math.floor(n / this.wavePoints));
    const wave = new Array(this.wavePoints);
    for (let i = 0; i < this.wavePoints; i++) {
      wave[i] = clamp(this.buffer[Math.min(i * stride, n - 1)] * 2.5, -1, 1);
    }
    this.lastWave = wave;

    // Adaptive noise floor (faster during initial 1.2s calibration, slower afterwards during silence)
    const inInitialCal = timestampMs - this._calibrationStartMs < 1200;
    if (inInitialCal || (!this.isSpeaking && rms < this.noiseFloor * 1.9)) {
      const rate = inInitialCal ? 0.12 : 0.03;
      this.noiseFloor = clamp(this.noiseFloor + rate * (rms - this.noiseFloor), 0.004, 0.075);
    }

    // Voice Activity Detection with hysteresis
    const onsetThresh = Math.max(this.noiseFloor * 2.4, 0.016);
    const offsetThresh = Math.max(this.noiseFloor * 1.55, 0.011);
    if (!this.isSpeaking && rms >= onsetThresh) {
      this.isSpeaking = true;
    } else if (this.isSpeaking && rms < offsetThresh) {
      this.isSpeaking = false;
    }

    // Pitch, frame-to-frame f0/RMS variability when speaking (throttled to ~30 Hz for CPU efficiency)
    let f0 = null;
    let freshYin = false;
    if (this.isSpeaking) {
      if (this._lastYinMs === 0 || timestampMs - this._lastYinMs >= this.yinIntervalMs) {
        this._lastYinMs = timestampMs;
        freshYin = true;
        const pitchRes = detectPitchYIN(this.buffer, this.audioCtx.sampleRate, {
          minRms: offsetThresh * 0.8,
        });
        if (pitchRes.f0 !== null && pitchRes.confidence >= 0.62) {
          f0 = pitchRes.f0;
          this._livePeriods.push(1 / f0);
          this._liveAmps.push(rms);
          if (this._livePeriods.length > 40) this._livePeriods.shift();
          if (this._liveAmps.length > 40) this._liveAmps.shift();
          this.lastJitter = computePerturbationPercent(this._livePeriods, 0.2);
          this.lastShimmer = computePerturbationPercent(this._liveAmps, 0.45);
        }
        this.lastF0 = f0;
      } else {
        f0 = this.lastF0;
      }
    } else {
      this.lastF0 = null;
    }

    // Update active question tracking
    if (this._question && this._question.active) {
      const q = this._question;
      if (this.isSpeaking) {
        q.totalSpeechMs += dtMs;
        q.rmsValues.push(rms);

        // Latency detection: require sustained speech > sustainedSpeechMs
        if (q.responseLatencyMs === null) {
          if (q.pendingSpeechStartMs === null) {
            q.pendingSpeechStartMs = timestampMs;
          }
          if (timestampMs - q.pendingSpeechStartMs >= this.sustainedSpeechMs) {
            q.responseLatencyMs = Math.max(
              0,
              Math.round(q.pendingSpeechStartMs - q.questionAskedAtMs)
            );
            q.hasStartedSpeaking = true;
          }
        } else {
          // Close an active pause if we just resumed speaking
          if (q.silenceStartMs !== null) {
            const gapMs = timestampMs - q.silenceStartMs;
            if (gapMs >= this.pauseThresholdMs) {
              q.pauseCount++;
              q.totalPauseMs += gapMs;
            }
            q.silenceStartMs = null;
          }
        }

        if (freshYin && f0 !== null) {
          q.f0Values.push(f0);
          q.periods.push(1 / f0);
          q.voicedAmps.push(rms);
        }
      } else {
        // Reset short click/breath before sustained speech
        if (q.responseLatencyMs === null) {
          q.pendingSpeechStartMs = null;
        } else if (q.hasStartedSpeaking && q.silenceStartMs === null) {
          q.silenceStartMs = timestampMs;
        }
      }
    }

    return this.getState();
  }

  /**
   * Begin tracking a question answer (latency, pitch/jitter/shimmer, pauses, audio clip, live captions).
   */
  startQuestion(questionAskedAtMs = performance.now()) {
    this._stopRecognition();
    this._abortRecorder();

    this._finalTranscriptParts = [];
    this._interimTranscript = '';

    this._question = {
      active: true,
      questionAskedAtMs,
      startedAtMs: performance.now(),
      pendingSpeechStartMs: null,
      responseLatencyMs: null,
      hasStartedSpeaking: false,
      silenceStartMs: null,
      pauseCount: 0,
      totalPauseMs: 0,
      totalSpeechMs: 0,
      f0Values: [],
      periods: [],
      voicedAmps: [],
      rmsValues: [],
    };

    // Start MediaRecorder for answer audio clip (closure-scoped chunks prevent cross-clip contamination)
    const chunks = [];
    this._recordedChunks = chunks;
    this._recorderMimeType = pickSupportedAudioMimeType();
    if (this.audioStream && typeof MediaRecorder !== 'undefined') {
      try {
        const opts = this._recorderMimeType ? { mimeType: this._recorderMimeType } : undefined;
        const rec = new MediaRecorder(this.audioStream, opts);
        this._recorder = rec;
        this._recorderMimeType = rec.mimeType || this._recorderMimeType || 'audio/webm';
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };
        rec.start(250);
      } catch {
        this._recorder = null;
      }
    }

    // Start optional SpeechRecognition (non-blocking fallback)
    if (this.enableSpeechRecognition && typeof window !== 'undefined') {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        try {
          const rec = new SR();
          rec.lang = this.speechLang;
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const res = event.results[i];
              const text = res[0]?.transcript?.trim() || '';
              if (res.isFinal) {
                if (text) this._finalTranscriptParts.push(text);
              } else {
                interim += (interim ? ' ' : '') + text;
              }
            }
            this._interimTranscript = interim;
          };
          rec.onerror = () => {};
          rec.start();
          this._recognition = rec;
        } catch {
          this._recognition = null;
        }
      }
    }
  }

  /**
   * Stop recording & finalize metrics for the active question.
   *
   * @returns {Promise<{ audio: { blob: Blob | null, base64: string, mimeType: string, durationMs: number }, metrics: object }>}
   */
  async stopQuestion() {
    const now = performance.now();
    const q = this._question;
    if (q) {
      q.active = false;
    }

    this._stopRecognition();
    const audio = await this._stopRecorder(q ? now - q.startedAtMs : 0);

    const durationMs = q ? Math.max(0, Math.round(now - q.questionAskedAtMs)) : 0;
    const totalSpeechMs = q ? Math.round(q.totalSpeechMs) : 0;
    const totalPauseMs = q ? Math.round(q.totalPauseMs) : 0;
    const speechToPauseRatio =
      totalPauseMs > 0
        ? Number((totalSpeechMs / totalPauseMs).toFixed(2))
        : totalSpeechMs > 0
          ? 10
          : 0;
    const activeSpeechSpanSec = Math.max(1, (totalSpeechMs + totalPauseMs) / 1000);
    const pauseDensity = q ? Number(((q.pauseCount / activeSpeechSpanSec) * 10).toFixed(2)) : 0;

    const pitchMean = q && q.f0Values.length ? Number(mean(q.f0Values).toFixed(1)) : null;
    const pitchStd = q && q.f0Values.length > 1 ? Number(std(q.f0Values).toFixed(1)) : 0;
    const pitchPeak = q && q.f0Values.length ? Number(Math.max(...q.f0Values).toFixed(1)) : null;
    const jitter = q ? computePerturbationPercent(q.periods, 0.2) : 0;
    const shimmer = q ? computePerturbationPercent(q.voicedAmps, 0.45) : 0;
    const rmsMean = q && q.rmsValues.length ? Number(mean(q.rmsValues).toFixed(4)) : 0;

    const liveTranscript = this.getLiveTranscript();

    return {
      audio,
      metrics: {
        responseLatencyMs: q ? q.responseLatencyMs : null,
        durationMs,
        pitchMean,
        pitchStd,
        pitchPeak,
        jitter,
        shimmer,
        rmsMean,
        pauseCount: q ? q.pauseCount : 0,
        totalPauseMs,
        totalSpeechMs,
        speechToPauseRatio,
        pauseDensity,
        voicedSampleCount: q ? q.f0Values.length : 0,
        liveTranscript,
      },
    };
  }

  getLiveTranscript() {
    const joined = [...this._finalTranscriptParts, this._interimTranscript]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
    return joined;
  }

  getState() {
    const q = this._question;
    const totalSpeechMs = q ? q.totalSpeechMs : 0;
    const totalPauseMs = q ? q.totalPauseMs : 0;
    const speechToPauseRatio =
      totalPauseMs > 0
        ? Number((totalSpeechMs / totalPauseMs).toFixed(2))
        : totalSpeechMs > 0
          ? 10
          : 0;

    return {
      initialized: this.initialized,
      rms: Number(this.lastRms.toFixed(5)),
      level: clamp(this.lastRms * 5.5, 0, 1),
      wave: this.lastWave,
      noiseFloor: Number(this.noiseFloor.toFixed(5)),
      isSpeaking: this.isSpeaking,
      f0: this.lastF0,
      jitter: this.lastJitter,
      shimmer: this.lastShimmer,
      speechToPauseRatio,
      responseLatencyMs: q ? q.responseLatencyMs : null,
      liveTranscript: this.getLiveTranscript(),
    };
  }

  _stopRecognition() {
    if (this._recognition) {
      try {
        this._recognition.onresult = null;
        this._recognition.onerror = null;
        this._recognition.stop();
      } catch {
        // ignore
      }
      this._recognition = null;
    }
  }

  _abortRecorder() {
    const rec = this._recorder;
    this._recorder = null;
    this._recordedChunks = [];
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      if (rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    }
  }

  _stopRecorder(fallbackDurationMs) {
    return new Promise((resolve) => {
      const rec = this._recorder;
      const mimeType = this._recorderMimeType || 'audio/webm';
      this._recorder = null;

      if (!rec || rec.state === 'inactive') {
        resolve({
          blob: null,
          base64: '',
          mimeType,
          durationMs: Math.max(0, Math.round(fallbackDurationMs)),
        });
        return;
      }

      let settled = false;
      const finish = async () => {
        if (settled) return;
        settled = true;
        const chunks = this._recordedChunks;
        this._recordedChunks = [];
        const blob = chunks.length ? new Blob(chunks, { type: mimeType }) : null;
        const base64 = blob ? await blobToBase64(blob) : '';
        resolve({
          blob,
          base64,
          mimeType,
          durationMs: Math.max(0, Math.round(fallbackDurationMs)),
        });
      };

      const timeout = setTimeout(finish, 1500);
      rec.onstop = () => {
        clearTimeout(timeout);
        finish();
      };
      rec.onerror = () => {
        clearTimeout(timeout);
        finish();
      };
      try {
        rec.stop();
      } catch {
        clearTimeout(timeout);
        finish();
      }
    });
  }

  dispose() {
    this._stopRecognition();
    this._abortRecorder();
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.audioStream = null;
    this.buffer = null;
    this.initialized = false;
  }
}
