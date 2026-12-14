/**
 * Multi-Modal Baseline Calibration & Stress / Cognitive-Load Fusion.
 *
 * Pure ES Module — zero DOM/browser dependencies, directly testable in Node.js.
 */

const FLOOR_STDS = Object.freeze({
  bpm: 3.5, // BPM
  latency: 250, // ms
  pitch: 10.0, // Hz
  jitter: 0.45, // % (frame-to-frame f0 variability)
  shimmer: 1.2, // % (frame-to-frame RMS variability)
  blinkRate: 10.0, // blinks/min (accounts for Poisson variance on ~3s post-answer window)
  facialTension: 0.08, // 0..1
  gazeAversion: 0.1, // 0..1
  pauseDensity: 0.8, // pauses per 10s
});

const DEFAULT_BASELINE = Object.freeze({
  sampleCount: 0,
  bpmMean: null,
  bpmEffectiveMean: null,
  bpmStd: FLOOR_STDS.bpm,
  latencyMean: 650,
  latencyStd: FLOOR_STDS.latency,
  pitchMean: 155,
  pitchStd: FLOOR_STDS.pitch,
  jitterMean: 0.85,
  jitterStd: FLOOR_STDS.jitter,
  shimmerMean: 2.5,
  shimmerStd: FLOOR_STDS.shimmer,
  blinkRateMean: 15,
  blinkRateStd: FLOOR_STDS.blinkRate,
  facialTensionMean: 0.14,
  facialTensionStd: FLOOR_STDS.facialTension,
  gazeAversionMean: 0.12,
  gazeAversionStd: FLOOR_STDS.gazeAversion,
  pauseDensityMean: 0.5,
  pauseDensityStd: FLOOR_STDS.pauseDensity,
  rppgValid: false,
});

const SEVERITY_RANK = Object.freeze({ high: 3, medium: 2, low: 1 });

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function mean(arr) {
  if (!arr.length) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function sampleStd(arr, avg = mean(arr)) {
  if (arr.length < 2) return 0;
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - avg;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / arr.length);
}

/**
 * Normalize either flat answer metrics or nested `{ rppg, audio/voice, face }` objects
 * into a single canonical shape.
 */
function normalizeMetrics(raw = {}) {
  if (!raw || typeof raw !== 'object') return {};
  const rppg = raw.rppg && typeof raw.rppg === 'object' ? raw.rppg : {};
  const voice =
    (raw.voice && typeof raw.voice === 'object' && raw.voice) ||
    (raw.audio && typeof raw.audio === 'object' && raw.audio) ||
    {};
  const face = raw.face && typeof raw.face === 'object' ? raw.face : {};

  const pick = (...vals) => {
    for (const v of vals) {
      if (isFiniteNum(v)) return v;
    }
    return null;
  };

  const avgLipTension = pick(raw.avgLipTension, face.avgLipTension, raw.lipTension, face.lipTension);
  const avgBrowTension = pick(
    raw.avgBrowTension,
    face.avgBrowTension,
    raw.browTension,
    face.browTension
  );
  let avgFacialTension = pick(raw.avgFacialTension, face.avgFacialTension, raw.facialTension);
  if (avgFacialTension === null && (avgLipTension !== null || avgBrowTension !== null)) {
    const parts = [avgLipTension, avgBrowTension].filter((v) => v !== null);
    avgFacialTension = mean(parts);
  }

  let pauseDensity = pick(raw.pauseDensity, voice.pauseDensity);
  if (pauseDensity === null) {
    const pauseCount = pick(raw.pauseCount, voice.pauseCount);
    const durationMs = pick(raw.durationMs, voice.durationMs);
    if (pauseCount !== null && durationMs !== null && durationMs > 500) {
      pauseDensity = (pauseCount / (durationMs / 1000)) * 10;
    }
  }

  const blendshapesAvailable =
    raw.blendshapesAvailable !== undefined
      ? Boolean(raw.blendshapesAvailable)
      : face.blendshapesAvailable !== undefined
        ? Boolean(face.blendshapesAvailable)
        : null;

  return {
    bpmMean: pick(raw.bpmMean, rppg.bpmMean, raw.bpm, rppg.bpm),
    bpmPeak: pick(raw.bpmPeak, rppg.bpmPeak),
    bpmPostPeak: pick(raw.bpmPostPeak, rppg.bpmPostPeak),
    rppgQuality: pick(raw.rppgQuality, rppg.rppgQuality, rppg.quality) ?? 0,

    responseLatencyMs: pick(raw.responseLatencyMs, voice.responseLatencyMs, raw.latencyMs),
    pitchMean: pick(raw.pitchMean, voice.pitchMean, raw.f0, voice.f0),
    jitter: pick(raw.jitter, voice.jitter),
    shimmer: pick(raw.shimmer, voice.shimmer),
    pauseDensity,
    voicedSampleCount: pick(raw.voicedSampleCount, voice.voicedSampleCount),

    blinkRateDuring: pick(raw.blinkRateDuring, face.blinkRateDuring, raw.blinkRatePerMin, face.blinkRatePerMin),
    blinkRatePost: pick(raw.blinkRatePost, face.blinkRatePost),
    blinkCountPost: pick(raw.blinkCountPost, face.blinkCountPost),
    postDurationMs: pick(raw.postDurationMs, face.postDurationMs),
    avgLipTension,
    avgBrowTension,
    avgFacialTension,
    avgGazeAversion: pick(raw.avgGazeAversion, face.avgGazeAversion, raw.gazeAversion, face.gazeAversion),
    blendshapesAvailable,
  };
}

function computeEffectiveBpm(sample) {
  const candidates = [sample.bpmPostPeak, sample.bpmPeak, sample.bpmMean].filter(
    (v) => v !== null && v >= 42 && v <= 180
  );
  if (candidates.length === 0) return null;
  const peakBpm = Math.max(...candidates);
  const meanBpm = sample.bpmMean !== null && sample.bpmMean >= 42 && sample.bpmMean <= 180
    ? sample.bpmMean
    : peakBpm;
  return {
    peakBpm,
    meanBpm,
    effectiveBpm: peakBpm * 0.7 + meanBpm * 0.3,
  };
}

/**
 * Aggregates 2–3 calm calibration answers into a personal biometric & voice baseline
 * with physiological std floors to prevent unstable z-scores.
 */
export class BaselineCalibrator {
  constructor() {
    this.samples = [];
  }

  reset() {
    this.samples = [];
  }

  addSample(sample) {
    const norm = normalizeMetrics(sample);
    this.samples.push(norm);
    return this.samples.length;
  }

  getSampleCount() {
    return this.samples.length;
  }

  computeBaseline() {
    const bpms = [];
    const effectiveBpms = [];
    const latencies = [];
    const pitches = [];
    const jitters = [];
    const shimmers = [];
    const blinkRates = [];
    const tensions = [];
    const gazes = [];
    const pauses = [];

    for (const s of this.samples) {
      if (s.rppgQuality >= 0.25) {
        const bpmStats = computeEffectiveBpm(s);
        if (bpmStats) {
          bpms.push(bpmStats.meanBpm);
          effectiveBpms.push(bpmStats.effectiveBpm);
        }
      }
      if (s.responseLatencyMs !== null && s.responseLatencyMs >= 0) {
        latencies.push(s.responseLatencyMs);
      }
      if (s.pitchMean !== null && s.pitchMean >= 65 && s.pitchMean <= 450) {
        pitches.push(s.pitchMean);
      }
      if (s.jitter !== null && s.jitter >= 0) {
        jitters.push(s.jitter);
      }
      if (s.shimmer !== null && s.shimmer >= 0) {
        shimmers.push(s.shimmer);
      }
      if (s.blendshapesAvailable !== false && s.blinkRateDuring !== null && s.blinkRateDuring >= 0) {
        const avgBlink =
          s.blinkRatePost !== null
            ? (s.blinkRateDuring + s.blinkRatePost) * 0.5
            : s.blinkRateDuring;
        blinkRates.push(avgBlink);
      }
      if (s.blendshapesAvailable !== false && s.avgFacialTension !== null) {
        tensions.push(s.avgFacialTension);
      }
      if (s.blendshapesAvailable !== false && s.avgGazeAversion !== null) {
        gazes.push(s.avgGazeAversion);
      }
      if (s.pauseDensity !== null && s.pauseDensity >= 0) {
        pauses.push(s.pauseDensity);
      }
    }

    const stat = (values, fallbackMean, floorStd, decimals = 2) => {
      if (!values.length) {
        return {
          mean: fallbackMean,
          std: floorStd,
        };
      }
      const m = mean(values);
      const sd = Math.max(sampleStd(values, m), floorStd);
      return {
        mean: Number(m.toFixed(decimals)),
        std: Number(sd.toFixed(decimals)),
      };
    };

    const bpm = stat(bpms, null, FLOOR_STDS.bpm, 1);
    const bpmEff = stat(effectiveBpms, bpm.mean, FLOOR_STDS.bpm, 1);
    const latency = stat(latencies, DEFAULT_BASELINE.latencyMean, FLOOR_STDS.latency, 0);
    const pitch = stat(pitches, DEFAULT_BASELINE.pitchMean, FLOOR_STDS.pitch, 1);
    const jitter = stat(jitters, DEFAULT_BASELINE.jitterMean, FLOOR_STDS.jitter, 2);
    const shimmer = stat(shimmers, DEFAULT_BASELINE.shimmerMean, FLOOR_STDS.shimmer, 2);
    const blinkRate = stat(blinkRates, DEFAULT_BASELINE.blinkRateMean, FLOOR_STDS.blinkRate, 1);
    const tension = stat(tensions, DEFAULT_BASELINE.facialTensionMean, FLOOR_STDS.facialTension, 3);
    const gaze = stat(gazes, DEFAULT_BASELINE.gazeAversionMean, FLOOR_STDS.gazeAversion, 3);
    const pause = stat(pauses, DEFAULT_BASELINE.pauseDensityMean, FLOOR_STDS.pauseDensity, 2);

    return {
      sampleCount: this.samples.length,
      bpmMean: bpm.mean,
      bpmEffectiveMean: bpmEff.mean,
      bpmStd: bpmEff.std,
      latencyMean: latency.mean,
      latencyStd: latency.std,
      pitchMean: pitch.mean,
      pitchStd: pitch.std,
      jitterMean: jitter.mean,
      jitterStd: jitter.std,
      shimmerMean: shimmer.mean,
      shimmerStd: shimmer.std,
      blinkRateMean: blinkRate.mean,
      blinkRateStd: blinkRate.std,
      facialTensionMean: tension.mean,
      facialTensionStd: tension.std,
      gazeAversionMean: gaze.mean,
      gazeAversionStd: gaze.std,
      pauseDensityMean: pause.mean,
      pauseDensityStd: pause.std,
      rppgValid: bpms.length > 0,
    };
  }
}

function resolveBaseline(input) {
  const b = { ...DEFAULT_BASELINE, ...(input || {}) };
  if (!isFiniteNum(b.bpmEffectiveMean) && isFiniteNum(b.bpmMean)) {
    b.bpmEffectiveMean = b.bpmMean;
  }
  b.bpmStd = Math.max(isFiniteNum(b.bpmStd) ? b.bpmStd : FLOOR_STDS.bpm, FLOOR_STDS.bpm);
  b.latencyStd = Math.max(
    isFiniteNum(b.latencyStd) ? b.latencyStd : FLOOR_STDS.latency,
    FLOOR_STDS.latency
  );
  b.pitchStd = Math.max(isFiniteNum(b.pitchStd) ? b.pitchStd : FLOOR_STDS.pitch, FLOOR_STDS.pitch);
  b.jitterStd = Math.max(
    isFiniteNum(b.jitterStd) ? b.jitterStd : FLOOR_STDS.jitter,
    FLOOR_STDS.jitter
  );
  b.shimmerStd = Math.max(
    isFiniteNum(b.shimmerStd) ? b.shimmerStd : FLOOR_STDS.shimmer,
    FLOOR_STDS.shimmer
  );
  b.blinkRateStd = Math.max(
    isFiniteNum(b.blinkRateStd) ? b.blinkRateStd : FLOOR_STDS.blinkRate,
    FLOOR_STDS.blinkRate
  );
  b.facialTensionStd = Math.max(
    isFiniteNum(b.facialTensionStd) ? b.facialTensionStd : FLOOR_STDS.facialTension,
    FLOOR_STDS.facialTension
  );
  b.gazeAversionStd = Math.max(
    isFiniteNum(b.gazeAversionStd) ? b.gazeAversionStd : FLOOR_STDS.gazeAversion,
    FLOOR_STDS.gazeAversion
  );
  b.pauseDensityStd = Math.max(
    isFiniteNum(b.pauseDensityStd) ? b.pauseDensityStd : FLOOR_STDS.pauseDensity,
    FLOOR_STDS.pauseDensity
  );
  return b;
}

const STRINGS = Object.freeze({
  en: {
    labels: {
      calm: 'calm',
      elevated: 'elevated load',
      high: 'high tension',
    },
    rppgPostTitle: 'Delayed pulse spike',
    rppgPostDetail: 'Peak pulse in the 2-4s post-answer window rose above your baseline',
    rppgLiveTitle: 'Elevated heart rate',
    rppgLiveDetail: 'Pulse during the answer rose noticeably above your personal baseline',
    rppgDelta: (n) => `+${n} bpm`,
    latencyTitle: 'Response delay',
    latencyDetail: 'Pause before speaking was noticeably longer than your baseline reaction time',
    latencyDelta: (sec) => `+${sec}s`,
    pitchUpTitle: 'Higher vocal pitch',
    pitchUpDetail: 'Fundamental voice pitch rose compared to your calm baseline',
    pitchShiftTitle: 'Vocal pitch shift',
    pitchShiftDetail: 'Noticeable shift in vocal pitch relative to your baseline',
    pitchDelta: (sign, n) => `${sign}${n} Hz`,
    varTitle: 'Vocal pitch and volume variability',
    varDetail: 'Frame-to-frame pitch and loudness variability increased compared to calm speech',
    varDelta: (n) => `+${n}% var`,
    pauseTitle: 'Fragmented speech pace',
    pauseDetail: 'More mid-answer pauses occurred than in your calm baseline',
    pauseDelta: (n) => `+${n} pauses/10s`,
    blinkFreezeTitle: 'Blink freeze and rebound',
    blinkFreezeDetail: 'Blink rate dropped during the answer followed by a rebound right after',
    blinkBurstTitle: 'Post-answer blink burst',
    blinkBurstDetail: 'Blink rate rose noticeably in the first seconds after answering',
    blinkDelta: (n) => `+${n}/min`,
    tensionTitle: 'Facial muscle tension',
    tensionDetail: 'Increased lip press and brow tension detected during the answer',
    gazeTitle: 'Gaze aversion',
    gazeDetail: 'More frequent gaze shifts away from the camera than usual',
    evasionTitle: 'Evasive phrasing',
    evasionMarkers: (list) => `Verbal markers: ${list}`,
    evasionFallback: 'AI noted an indirect or distanced answering style',
    contradictionTitle: 'Possible inconsistency',
    contradictionDelta: 'context',
  },
  ru: {
    labels: {
      calm: 'спокойно',
      elevated: 'повышенная нагрузка',
      high: 'высокое напряжение',
    },
    rppgPostTitle: 'Отложенный скачок пульса',
    rppgPostDetail: 'Пиковый пульс в окне 2–4 с после ответа превысил базовый уровень',
    rppgLiveTitle: 'Учащение пульса',
    rppgLiveDetail: 'Пульс во время ответа заметно выше персональной нормы',
    rppgDelta: (n) => `+${n} уд/мин`,
    latencyTitle: 'Задержка перед ответом',
    latencyDetail: 'Пауза до начала речи заметно длиннее базового времени реакции',
    latencyDelta: (sec) => `+${sec} с`,
    pitchUpTitle: 'Повышение тона голоса',
    pitchUpDetail: 'Основная частота голоса поднялась относительно спокойной нормы',
    pitchShiftTitle: 'Сдвиг тона голоса',
    pitchShiftDetail: 'Заметное изменение высоты голоса относительно базового уровня',
    pitchDelta: (sign, n) => `${sign}${n} Гц`,
    varTitle: 'Нестабильность тона и громкости',
    varDetail: 'Выросла вариативность частоты и громкости голоса относительно спокойной речи',
    varDelta: (n) => `+${n}% вар.`,
    pauseTitle: 'Рваный темп речи',
    pauseDetail: 'Увеличилось количество пауз внутри ответа',
    pauseDelta: (n) => `+${n} пауз/10с`,
    blinkFreezeTitle: 'Замирание и всплеск моргания',
    blinkFreezeDetail: 'Подавление моргания во время ответа с заметной разрядкой сразу после',
    blinkBurstTitle: 'Всплеск моргания после ответа',
    blinkBurstDetail: 'Частота морганий заметно выросла в первые секунды после ответа',
    blinkDelta: (n) => `+${n} /мин`,
    tensionTitle: 'Напряжение мимики',
    tensionDetail: 'Зафиксировано сжатие губ и повышенное напряжение в области бровей',
    gazeTitle: 'Отведение взгляда',
    gazeDetail: 'Чаще обычного наблюдалось смещение взгляда в сторону от камеры',
    evasionTitle: 'Уклончивая формулировка',
    evasionMarkers: (list) => `Речевые маркеры: ${list}`,
    evasionFallback: 'ИИ отметил косвенный или дистанцированный стиль ответа',
    contradictionTitle: 'Возможная нестыковка',
    contradictionDelta: 'контекст',
  },
});

function resolveLang(options) {
  return options && options.lang === 'ru' ? 'ru' : 'en';
}

function labelForScore(score, lang = 'en') {
  const dict = STRINGS[lang] || STRINGS.en;
  if (score >= 65) return dict.labels.high;
  if (score >= 38) return dict.labels.elevated;
  return dict.labels.calm;
}

/**
 * Multi-modal stress & cognitive-load scoring against a personal baseline.
 *
 * @param {object} baseline Output of BaselineCalibrator.computeBaseline()
 * @param {object} answerMetrics Flat or nested `{ rppg, audio/voice, face }` answer telemetry
 * @param {object | null} [aiAnalysis=null] Optional Gemini analysis `{ evasionScore, coherenceScore, contradictionNote, verbalMarkers }`
 * @param {{ lang?: 'en' | 'ru' }} [options={}] Localization options (defaults to `{ lang: 'en' }`)
 * @returns {{
 *   stressScore: number,
 *   confidence: number,
 *   label: string,
 *   channelScores: { rppg: number | null, voice: number | null, face: number | null, ai: number | null },
 *   triggers: Array<{ channel: string, title: string, detail: string, deltaText: string, severity: 'low' | 'medium' | 'high' }>
 * }}
 */
export function computeStressAssessment(baseline, answerMetrics, aiAnalysis = null, options = {}) {
  const lang = resolveLang(options);
  const t = STRINGS[lang];
  const base = resolveBaseline(baseline);
  const m = normalizeMetrics(answerMetrics);
  const triggers = [];

  // -------------------------------------------------------------------------
  // 1. rPPG Channel (prioritizing peak BPM during answer + 2–4s post-answer)
  // -------------------------------------------------------------------------
  let rppgScore = null;
  let rppgWeight = 0;
  const rppgQuality = clamp(isFiniteNum(m.rppgQuality) ? m.rppgQuality : 0, 0, 1);

  const bpmStats = computeEffectiveBpm(m);
  const baselineBpmRef = isFiniteNum(base.bpmEffectiveMean) ? base.bpmEffectiveMean : base.bpmMean;

  if (rppgQuality >= 0.25 && isFiniteNum(baselineBpmRef) && bpmStats) {
    const { peakBpm, effectiveBpm } = bpmStats;
    const deltaBpm = effectiveBpm - baselineBpmRef;
    const zBpm = Math.max(0, deltaBpm) / base.bpmStd;

    rppgScore = Math.round(clamp(12 + zBpm * 24, 0, 100));
    rppgWeight = 0.32 * clamp((rppgQuality - 0.18) / 0.55, 0.25, 1);

    if (deltaBpm >= 5) {
      const severity = deltaBpm >= 10 ? 'high' : deltaBpm >= 7 ? 'medium' : 'low';
      const postDriven =
        m.bpmPostPeak !== null && (m.bpmMean === null || m.bpmPostPeak >= m.bpmMean + 2);
      const shownDelta = isFiniteNum(base.bpmMean) ? peakBpm - base.bpmMean : deltaBpm;
      triggers.push({
        channel: 'rppg',
        title: postDriven ? t.rppgPostTitle : t.rppgLiveTitle,
        detail: postDriven ? t.rppgPostDetail : t.rppgLiveDetail,
        deltaText: t.rppgDelta(Math.round(Math.max(deltaBpm, shownDelta))),
        severity,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. Voice Channel (latency, pitch shift, jitter/shimmer, pause density)
  // -------------------------------------------------------------------------
  let voiceScore = null;
  let voiceWeight = 0;
  const voiceParts = [];

  if (m.responseLatencyMs !== null && isFiniteNum(base.latencyMean)) {
    const deltaMs = m.responseLatencyMs - base.latencyMean;
    const zLat = Math.max(0, deltaMs) / base.latencyStd;
    voiceParts.push({ w: 0.38, z: zLat });

    if (deltaMs >= 350) {
      const severity = deltaMs >= 900 ? 'high' : deltaMs >= 550 ? 'medium' : 'low';
      const deltaSec = (deltaMs / 1000).toFixed(1);
      triggers.push({
        channel: 'voice',
        title: t.latencyTitle,
        detail: t.latencyDetail,
        deltaText: t.latencyDelta(deltaSec),
        severity,
      });
    }
  }

  if (m.pitchMean !== null && isFiniteNum(base.pitchMean)) {
    const deltaHz = m.pitchMean - base.pitchMean;
    // Upward pitch shift carries stronger stress signal; strong downward drop also signals control/load
    const zPitch =
      deltaHz >= 0
        ? deltaHz / base.pitchStd
        : (Math.abs(deltaHz) / base.pitchStd) * 0.45;
    voiceParts.push({ w: 0.28, z: zPitch });

    if (Math.abs(deltaHz) >= 12) {
      const severity = Math.abs(deltaHz) >= 24 ? 'high' : Math.abs(deltaHz) >= 16 ? 'medium' : 'low';
      const sign = deltaHz > 0 ? '+' : '';
      triggers.push({
        channel: 'voice',
        title: deltaHz > 0 ? t.pitchUpTitle : t.pitchShiftTitle,
        detail: deltaHz > 0 ? t.pitchUpDetail : t.pitchShiftDetail,
        deltaText: t.pitchDelta(sign, Math.round(deltaHz)),
        severity,
      });
    }
  }

  if (m.jitter !== null && isFiniteNum(base.jitterMean)) {
    const deltaJitter = m.jitter - base.jitterMean;
    const zJitter = Math.max(0, deltaJitter) / base.jitterStd;
    let zPerturb = zJitter;
    if (m.shimmer !== null && isFiniteNum(base.shimmerMean)) {
      const zShimmer = Math.max(0, m.shimmer - base.shimmerMean) / base.shimmerStd;
      zPerturb = zJitter * 0.65 + zShimmer * 0.35;
    }
    voiceParts.push({ w: 0.2, z: zPerturb });

    if (deltaJitter >= 0.55) {
      const severity = deltaJitter >= 1.1 ? 'high' : deltaJitter >= 0.75 ? 'medium' : 'low';
      triggers.push({
        channel: 'voice',
        title: t.varTitle,
        detail: t.varDetail,
        deltaText: t.varDelta(deltaJitter.toFixed(1)),
        severity,
      });
    }
  }

  if (m.pauseDensity !== null && isFiniteNum(base.pauseDensityMean)) {
    const deltaPause = m.pauseDensity - base.pauseDensityMean;
    const zPause = Math.max(0, deltaPause) / base.pauseDensityStd;
    voiceParts.push({ w: 0.14, z: zPause });

    if (deltaPause >= 1.1) {
      const severity = deltaPause >= 2.2 ? 'high' : 'medium';
      triggers.push({
        channel: 'voice',
        title: t.pauseTitle,
        detail: t.pauseDetail,
        deltaText: t.pauseDelta(deltaPause.toFixed(1)),
        severity,
      });
    }
  }

  if (voiceParts.length > 0) {
    const wSum = voiceParts.reduce((acc, p) => acc + p.w, 0);
    const weightedZ = voiceParts.reduce((acc, p) => acc + p.w * p.z, 0) / wSum;
    const peakZ = Math.max(...voiceParts.map((p) => p.z));
    // Blend average and peak z so one very strong vocal spike isn't diluted
    const combinedVoiceZ = weightedZ * 0.7 + peakZ * 0.3;
    voiceScore = Math.round(clamp(10 + combinedVoiceZ * 24, 0, 100));
    voiceWeight = 0.38 * clamp(wSum / 0.65, 0.5, 1);
  }

  // -------------------------------------------------------------------------
  // 3. Face Channel (blink freeze + post-answer blink burst, tension, gaze)
  // -------------------------------------------------------------------------
  let faceScore = null;
  let faceWeight = 0;
  const faceParts = [];

  if (m.blendshapesAvailable !== false) {
    const hasBlinkDuring = m.blinkRateDuring !== null;
    const postWindowLongEnough = m.postDurationMs === null || m.postDurationMs >= 2000;
    const postCountEnoughForBurst = m.blinkCountPost === null || m.blinkCountPost >= 2;
    const hasValidBlinkPost = m.blinkRatePost !== null && postWindowLongEnough;

    if ((hasBlinkDuring || hasValidBlinkPost) && isFiniteNum(base.blinkRateMean)) {
      const freezeDrop = hasBlinkDuring
        ? Math.max(0, base.blinkRateMean - m.blinkRateDuring) / base.blinkRateStd
        : 0;
      const postDelta = hasValidBlinkPost ? m.blinkRatePost - base.blinkRateMean : 0;
      // Ignore single-blink Poisson noise on short (~3s) post-answer windows
      const burstRise =
        hasValidBlinkPost && postCountEnoughForBurst
          ? Math.max(0, postDelta) / base.blinkRateStd
          : 0;
      const reboundGap =
        hasBlinkDuring && hasValidBlinkPost && postCountEnoughForBurst
          ? Math.max(0, m.blinkRatePost - m.blinkRateDuring - 10) / (base.blinkRateStd * 1.2)
          : 0;
      const zBlink = freezeDrop * 0.35 + burstRise * 0.45 + reboundGap * 0.25;
      faceParts.push({ w: 0.44, z: zBlink });

      const frozeDuring = hasBlinkDuring && base.blinkRateMean - m.blinkRateDuring >= 6;
      if (
        hasValidBlinkPost &&
        postCountEnoughForBurst &&
        (postDelta >= 12 || (frozeDuring && postDelta >= 9))
      ) {
        const severity = postDelta >= 22 ? 'high' : postDelta >= 15 ? 'medium' : 'low';
        triggers.push({
          channel: 'face',
          title: frozeDuring ? t.blinkFreezeTitle : t.blinkBurstTitle,
          detail: frozeDuring ? t.blinkFreezeDetail : t.blinkBurstDetail,
          deltaText: t.blinkDelta(Math.round(postDelta)),
          severity,
        });
      }
    }

    if (m.avgFacialTension !== null && isFiniteNum(base.facialTensionMean)) {
      const deltaTension = m.avgFacialTension - base.facialTensionMean;
      const zTension = Math.max(0, deltaTension) / base.facialTensionStd;
      faceParts.push({ w: 0.34, z: zTension });

      if (deltaTension >= 0.12) {
        const severity = deltaTension >= 0.24 ? 'high' : deltaTension >= 0.16 ? 'medium' : 'low';
        triggers.push({
          channel: 'face',
          title: t.tensionTitle,
          detail: t.tensionDetail,
          deltaText: `+${Math.round(deltaTension * 100)}%`,
          severity,
        });
      }
    }

    if (m.avgGazeAversion !== null && isFiniteNum(base.gazeAversionMean)) {
      const deltaGaze = m.avgGazeAversion - base.gazeAversionMean;
      const zGaze = Math.max(0, deltaGaze) / base.gazeAversionStd;
      faceParts.push({ w: 0.22, z: zGaze });

      if (deltaGaze >= 0.16) {
        const severity = deltaGaze >= 0.28 ? 'medium' : 'low';
        triggers.push({
          channel: 'face',
          title: t.gazeTitle,
          detail: t.gazeDetail,
          deltaText: `+${Math.round(deltaGaze * 100)}%`,
          severity,
        });
      }
    }
  }

  if (faceParts.length > 0) {
    const wSum = faceParts.reduce((acc, p) => acc + p.w, 0);
    const weightedZ = faceParts.reduce((acc, p) => acc + p.w * p.z, 0) / wSum;
    const peakZ = Math.max(...faceParts.map((p) => p.z));
    const combinedFaceZ = weightedZ * 0.72 + peakZ * 0.28;
    faceScore = Math.round(clamp(10 + combinedFaceZ * 24, 0, 100));
    faceWeight = 0.22 * clamp(wSum / 0.7, 0.5, 1);
  }

  // -------------------------------------------------------------------------
  // 4. Optional AI Merge (Gemini evasionScore & coherenceScore)
  // -------------------------------------------------------------------------
  let aiScore = null;
  let aiWeight = 0;

  if (aiAnalysis && typeof aiAnalysis === 'object') {
    const evasion = isFiniteNum(aiAnalysis.evasionScore)
      ? clamp(aiAnalysis.evasionScore, 0, 100)
      : null;
    const coherence = isFiniteNum(aiAnalysis.coherenceScore)
      ? clamp(aiAnalysis.coherenceScore, 0, 100)
      : null;

    if (evasion !== null || coherence !== null) {
      if (evasion !== null && coherence !== null) {
        aiScore = Math.round(evasion * 0.65 + (100 - coherence) * 0.35);
      } else if (evasion !== null) {
        aiScore = Math.round(evasion);
      } else {
        aiScore = Math.round(100 - coherence);
      }
      aiWeight = 0.22;

      if (evasion !== null && evasion >= 58) {
        triggers.push({
          channel: 'ai',
          title: t.evasionTitle,
          detail:
            Array.isArray(aiAnalysis.verbalMarkers) && aiAnalysis.verbalMarkers.length > 0
              ? t.evasionMarkers(aiAnalysis.verbalMarkers.slice(0, 3).join(', '))
              : t.evasionFallback,
          deltaText: `${Math.round(evasion)}/100`,
          severity: evasion >= 75 ? 'high' : 'medium',
        });
      }
      if (aiAnalysis.contradictionNote) {
        triggers.push({
          channel: 'ai',
          title: t.contradictionTitle,
          detail: String(aiAnalysis.contradictionNote),
          deltaText: t.contradictionDelta,
          severity: 'high',
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. Dynamic Weight Normalization + Physiological Spike Protection
  // -------------------------------------------------------------------------
  const physChannels = [
    { score: rppgScore, w: rppgWeight },
    { score: voiceScore, w: voiceWeight },
    { score: faceScore, w: faceWeight },
  ].filter((c) => c.score !== null && c.w > 0);

  const physWeightSum = physChannels.reduce((acc, c) => acc + c.w, 0);
  const physScore =
    physWeightSum > 0
      ? physChannels.reduce((acc, c) => acc + c.score * c.w, 0) / physWeightSum
      : null;

  // Do not let a calm AI text score erase a clear physiological spike
  if (physScore !== null && physScore >= 68 && aiScore !== null && aiScore < 45) {
    aiWeight = 0.08;
  }

  const activeChannels = [
    ...physChannels,
    ...(aiScore !== null && aiWeight > 0 ? [{ score: aiScore, w: aiWeight }] : []),
  ];

  const totalWeight = activeChannels.reduce((acc, c) => acc + c.w, 0);
  let stressScore = 0;
  if (totalWeight > 0) {
    stressScore = Math.round(
      clamp(
        activeChannels.reduce((acc, c) => acc + c.score * c.w, 0) / totalWeight,
        0,
        100
      )
    );
  }

  // Confidence reflects active modality coverage & signal quality
  const maxPossibleWeight = 0.32 + 0.38 + 0.22 + (aiScore !== null ? 0.22 : 0);
  const coverage = totalWeight > 0 ? clamp(totalWeight / maxPossibleWeight, 0, 1) : 0;
  const baselineFactor = base.sampleCount >= 2 ? 1.0 : base.sampleCount === 1 ? 0.85 : 0.7;
  const confidence =
    totalWeight > 0
      ? Number(clamp(0.2 + coverage * 0.78 * baselineFactor, 0.15, 0.98).toFixed(2))
      : 0;

  triggers.sort((a, b) => (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0));

  return {
    stressScore,
    confidence,
    label: labelForScore(stressScore, lang),
    channelScores: {
      rppg: rppgScore,
      voice: voiceScore,
      face: faceScore,
      ai: aiScore,
    },
    triggers,
  };
}
