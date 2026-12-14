import test from 'node:test';
import assert from 'node:assert/strict';

import { estimateBpmPOS, RppgProcessor } from '../public/signals/rppg.js';
import { detectPitchYIN } from '../public/signals/audio.js';
import { FaceTracker } from '../public/signals/face.js';
import { BaselineCalibrator, computeStressAssessment } from '../public/signals/fusion.js';

/**
 * Deterministic PRNG (Mulberry32) so tests never flake.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('estimateBpmPOS accurately recovers 75 BPM (1.25 Hz) from 30 FPS 10s synthetic RGB signal', () => {
  const fps = 30;
  const durationSec = 10;
  const count = fps * durationSec;
  const pulseHz = 1.25; // 75 BPM
  const rand = mulberry32(42);

  const samples = [];
  for (let i = 0; i < count; i++) {
    const tSec = i / fps;
    const tMs = Math.round(tSec * 1000);
    // Physiological hemoglobin absorption signature (strongest in G, weaker in B, weakest in R)
    const pulse = Math.sin(2 * Math.PI * pulseHz * tSec);
    // Add slow specular illumination drift common to all 3 channels (POS should reject this!)
    const specularDrift = 2.2 * Math.sin(2 * Math.PI * 0.25 * tSec) + 0.08 * tSec;
    const noise = () => (rand() - 0.5) * 0.12;

    const r = 178 + specularDrift + 0.25 * pulse + noise();
    const g = 138 + specularDrift + 1.15 * pulse + noise();
    const b = 114 + specularDrift + 0.5 * pulse + noise();
    samples.push({ t: tMs, r, g, b });
  }

  const result = estimateBpmPOS(samples, fps);
  assert.notEqual(result.bpm, null, 'BPM should not be null');
  assert.ok(
    Math.abs(result.bpm - 75) <= 3,
    `Expected BPM within 75 ± 3, got ${result.bpm}`
  );
  assert.ok(
    result.quality > 0.4,
    `Expected quality > 0.4, got ${result.quality}`
  );
  assert.ok(Array.isArray(result.wave) && result.wave.length === 120, 'Wave should have 120 points');
});

test('RppgProcessor tracks stream, respects motion gating, and records post-answer peak', () => {
  const processor = new RppgProcessor({ targetFps: 30, computeIntervalMs: 200 });
  const fps = 30;

  // Feed 6 seconds of 72 BPM (1.2 Hz) signal
  for (let i = 0; i < fps * 6; i++) {
    const tSec = i / fps;
    const pulse = Math.sin(2 * Math.PI * 1.2 * tSec);
    processor.pushFrame(
      { r: 175 + 0.2 * pulse, g: 135 + 1.1 * pulse, b: 112 + 0.45 * pulse },
      Math.round(tSec * 1000),
      0.05
    );
  }

  const state = processor.getState();
  assert.equal(state.ready, true);
  assert.ok(state.bpm !== null && Math.abs(state.bpm - 72) <= 4, `Unexpected BPM: ${state.bpm}`);
  assert.ok(state.quality > 0.4, `Unexpected quality: ${state.quality}`);

  // High motion frame must gate updates without throwing or polluting buffer
  const gated = processor.pushFrame({ r: 255, g: 0, b: 0 }, 6100, 0.85);
  assert.equal(gated.motionGated, true);

  // Per-question window tracking
  processor.startWindow();
  for (let i = 0; i < fps * 2; i++) {
    const tMs = 6200 + Math.round((i / fps) * 1000);
    const pulse = Math.sin(2 * Math.PI * 1.2 * (tMs / 1000));
    processor.pushFrame({ r: 175 + 0.2 * pulse, g: 135 + 1.1 * pulse, b: 112 + 0.45 * pulse }, tMs, 0.05);
  }
  processor.markPostAnswer();
  for (let i = 0; i < fps * 2; i++) {
    const tMs = 8300 + Math.round((i / fps) * 1000);
    const pulse = Math.sin(2 * Math.PI * 1.2 * (tMs / 1000));
    processor.pushFrame({ r: 175 + 0.2 * pulse, g: 135 + 1.1 * pulse, b: 112 + 0.45 * pulse }, tMs, 0.05);
  }
  const win = processor.getWindowMetrics();
  assert.ok(win.bpmMean !== null && win.bpmPostPeak !== null);
  assert.ok(win.rppgQuality > 0.3);
});

test('detectPitchYIN accurately detects 180 Hz sine wave at 44100 Hz and rejects silence', () => {
  const sampleRate = 44100;
  const targetHz = 180;
  const buf = new Float32Array(2048);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = 0.45 * Math.sin((2 * Math.PI * targetHz * i) / sampleRate);
  }

  const res = detectPitchYIN(buf, sampleRate);
  assert.notEqual(res.f0, null, 'Pitch should be detected');
  assert.ok(
    Math.abs(res.f0 - targetHz) <= 3,
    `Expected f0 within ${targetHz} ± 3 Hz, got ${res.f0}`
  );
  assert.ok(res.confidence > 0.85, `Expected high confidence, got ${res.confidence}`);

  const silence = new Float32Array(2048);
  const silentRes = detectPitchYIN(silence, sampleRate);
  assert.equal(silentRes.f0, null);
  assert.equal(silentRes.confidence, 0);
});

test('BaselineCalibrator + computeStressAssessment: calm vs high-stress vs low rPPG quality', () => {
  const calibrator = new BaselineCalibrator();

  // 3 calm baseline samples (intentionally tight variance to test physiological floor stds)
  calibrator.addSample({
    bpmMean: 70,
    rppgQuality: 0.72,
    responseLatencyMs: 620,
    pitchMean: 150,
    jitter: 0.8,
    shimmer: 2.2,
    pauseDensity: 0.4,
    blinkRateDuring: 15,
    blinkRatePost: 15,
    avgLipTension: 0.14,
    avgBrowTension: 0.12,
    avgGazeAversion: 0.1,
    blendshapesAvailable: true,
  });
  calibrator.addSample({
    bpmMean: 70,
    rppgQuality: 0.75,
    responseLatencyMs: 620,
    pitchMean: 150,
    jitter: 0.8,
    shimmer: 2.2,
    pauseDensity: 0.4,
    blinkRateDuring: 15,
    blinkRatePost: 15,
    avgLipTension: 0.14,
    avgBrowTension: 0.12,
    avgGazeAversion: 0.1,
    blendshapesAvailable: true,
  });
  calibrator.addSample({
    bpmMean: 71,
    rppgQuality: 0.7,
    responseLatencyMs: 640,
    pitchMean: 151,
    jitter: 0.82,
    shimmer: 2.3,
    pauseDensity: 0.5,
    blinkRateDuring: 14,
    blinkRatePost: 16,
    avgLipTension: 0.15,
    avgBrowTension: 0.13,
    avgGazeAversion: 0.11,
    blendshapesAvailable: true,
  });

  const baseline = calibrator.computeBaseline();
  assert.equal(baseline.sampleCount, 3);
  assert.equal(baseline.rppgValid, true);
  assert.ok(baseline.bpmStd >= 3.5, 'bpmStd should respect physiological floor');
  assert.ok(baseline.latencyStd >= 250, 'latencyStd should respect physiological floor');

  // 1. Calm answer -> score < 35 (default lang: "en")
  const calm = computeStressAssessment(baseline, {
    bpmMean: 71,
    bpmPeak: 72,
    bpmPostPeak: 71,
    rppgQuality: 0.76,
    responseLatencyMs: 660,
    pitchMean: 152,
    jitter: 0.85,
    shimmer: 2.3,
    pauseDensity: 0.5,
    blinkRateDuring: 15,
    blinkRatePost: 16,
    avgLipTension: 0.15,
    avgBrowTension: 0.13,
    avgGazeAversion: 0.12,
    blendshapesAvailable: true,
  });
  assert.ok(calm.stressScore < 35, `Calm score should be < 35, got ${calm.stressScore}`);
  assert.equal(calm.label, 'calm');
  assert.ok(calm.confidence > 0.7);

  // 2. High-stress answer -> score > 65 with English triggers by default
  const stressedMetrics = {
    bpmMean: 78,
    bpmPeak: 83,
    bpmPostPeak: 86,
    rppgQuality: 0.78,
    responseLatencyMs: 1850,
    pitchMean: 184,
    jitter: 2.1,
    shimmer: 5.4,
    pauseDensity: 2.8,
    blinkRateDuring: 4,
    blinkRatePost: 34,
    avgLipTension: 0.48,
    avgBrowTension: 0.42,
    avgGazeAversion: 0.44,
    blendshapesAvailable: true,
  };
  const emojiRe = /\p{Extended_Pictographic}|\uFE0F|\u200D/u;
  const stressed = computeStressAssessment(baseline, stressedMetrics);
  assert.ok(stressed.stressScore > 65, `Stressed score should be > 65, got ${stressed.stressScore}`);
  assert.equal(stressed.label, 'high tension');
  assert.ok(stressed.triggers.length >= 3, 'Expected multiple English triggers');
  const channelsTriggered = new Set(stressed.triggers.map((t) => t.channel));
  assert.ok(channelsTriggered.has('rppg'), 'Expected rppg trigger');
  assert.ok(channelsTriggered.has('voice'), 'Expected voice trigger');
  assert.ok(channelsTriggered.has('face'), 'Expected face trigger');
  for (const tr of stressed.triggers) {
    assert.ok(!/[А-Яа-яЁё]/.test(tr.title), `Default EN trigger title must not contain Cyrillic: ${tr.title}`);
    assert.ok(!/[А-Яа-яЁё]/.test(tr.detail), `Default EN trigger detail must not contain Cyrillic: ${tr.detail}`);
    assert.ok(!/[А-Яа-яЁё]/.test(tr.deltaText), `Default EN trigger delta must not contain Cyrillic: ${tr.deltaText}`);
    assert.ok(!emojiRe.test(tr.title + tr.detail + tr.deltaText), 'Triggers must contain zero emojis');
    assert.ok(['low', 'medium', 'high'].includes(tr.severity));
  }

  // 2b. Optional Russian localization ({ lang: "ru" })
  const stressedRu = computeStressAssessment(baseline, stressedMetrics, null, { lang: 'ru' });
  assert.equal(stressedRu.stressScore, stressed.stressScore);
  assert.equal(stressedRu.label, 'высокое напряжение');
  assert.equal(stressedRu.triggers.length, stressed.triggers.length);
  for (const tr of stressedRu.triggers) {
    assert.ok(/[А-Яа-яЁё]/.test(tr.title), `RU trigger title should be Russian: ${tr.title}`);
    assert.ok(!emojiRe.test(tr.title + tr.detail + tr.deltaText), 'RU triggers must contain zero emojis');
  }

  // 3. Low rPPG quality (< 0.25) degrades gracefully without NaN and excludes rPPG weight
  const lowQuality = computeStressAssessment(baseline, {
    bpmMean: Number.NaN,
    bpmPeak: 170,
    bpmPostPeak: 175,
    rppgQuality: 0.12,
    responseLatencyMs: 650,
    pitchMean: 152,
    jitter: 0.85,
    blinkRateDuring: 15,
    blinkRatePost: 15,
    avgLipTension: 0.14,
    avgBrowTension: 0.12,
    blendshapesAvailable: true,
  });
  assert.equal(lowQuality.channelScores.rppg, null, 'Low-quality rPPG should be dropped');
  assert.ok(Number.isFinite(lowQuality.stressScore), 'stressScore must not be NaN');
  assert.ok(Number.isFinite(lowQuality.confidence), 'confidence must not be NaN');
  assert.ok(lowQuality.stressScore < 35, `Should stay calm despite bogus low-quality rPPG, got ${lowQuality.stressScore}`);

  // 4. AI merge should not erase clear physiological spike
  const mergedWithCalmAI = computeStressAssessment(
    baseline,
    {
      bpmMean: 80,
      bpmPeak: 85,
      bpmPostPeak: 88,
      rppgQuality: 0.8,
      responseLatencyMs: 1900,
      pitchMean: 186,
      jitter: 2.2,
      blinkRateDuring: 4,
      blinkRatePost: 35,
      avgLipTension: 0.5,
      avgBrowTension: 0.44,
      blendshapesAvailable: true,
    },
    { evasionScore: 15, coherenceScore: 90 }
  );
  assert.ok(
    mergedWithCalmAI.stressScore > 65,
    `Physiological spike must remain high even with calm AI score, got ${mergedWithCalmAI.stressScore}`
  );
  assert.equal(typeof mergedWithCalmAI.channelScores.ai, 'number');
});

test('estimateBpmPOS rejects flat/short/white-noise signals with low quality', () => {
  const rand = mulberry32(99);
  const fps = 25;
  const noiseSamples = [];
  for (let i = 0; i < fps * 8; i++) {
    noiseSamples.push({
      t: Math.round((i / fps) * 1000),
      r: 150 + (rand() - 0.5) * 4,
      g: 130 + (rand() - 0.5) * 4,
      b: 110 + (rand() - 0.5) * 4,
    });
  }
  const noiseRes = estimateBpmPOS(noiseSamples, fps);
  assert.ok(noiseRes.quality < 0.35, `White noise should have low quality, got ${noiseRes.quality}`);

  const shortRes = estimateBpmPOS(noiseSamples.slice(0, 40), fps);
  assert.equal(shortRes.bpm, null);
  assert.equal(shortRes.quality, 0);
});

test('FaceTracker initializes safely in fallback mode outside browser and tracks windows without crashing', async () => {
  const tracker = new FaceTracker();
  const initRes = await tracker.init();
  assert.equal(initRes.mode, 'fallback');
  assert.equal(initRes.ready, true);

  tracker.startWindow(1000);
  tracker.markPostAnswer(3000);
  const win = tracker.getWindowMetrics(6000);
  assert.equal(win.duringDurationMs, 2000);
  assert.equal(win.postDurationMs, 3000);
  assert.equal(win.blendshapesAvailable, false);
  tracker.dispose();
});

test('computeStressAssessment accepts nested { rppg, audio, face } inputs and empty objects without NaN', () => {
  const emptyRes = computeStressAssessment(null, {});
  assert.equal(emptyRes.stressScore, 0);
  assert.equal(emptyRes.confidence, 0);
  assert.equal(emptyRes.label, 'calm');
  assert.equal(computeStressAssessment(null, {}, null, { lang: 'ru' }).label, 'спокойно');

  const cal = new BaselineCalibrator();
  cal.addSample({
    rppg: { bpmMean: 68, rppgQuality: 0.7 },
    audio: { responseLatencyMs: 600, pitchMean: 140, jitter: 0.8, shimmer: 2.0, pauseDensity: 0.4 },
    face: { blinkRateDuring: 14, blinkRatePost: 15, avgLipTension: 0.12, avgBrowTension: 0.12, blendshapesAvailable: true },
  });
  const baseline = cal.computeBaseline();

  const nestedRes = computeStressAssessment(baseline, {
    rppg: { bpmMean: 76, bpmPeak: 82, bpmPostPeak: 84, rppgQuality: 0.75 },
    audio: { responseLatencyMs: 1700, pitchMean: 175, jitter: 1.9, shimmer: 4.5, pauseDensity: 2.2 },
    face: { blinkRateDuring: 5, blinkRatePost: 32, avgLipTension: 0.44, avgBrowTension: 0.38, blendshapesAvailable: true },
  });
  assert.ok(nestedRes.stressScore > 65, `Expected > 65, got ${nestedRes.stressScore}`);
  assert.equal(nestedRes.label, 'high tension');
});

test('fusion prevents single-blink 3s false positives and rPPG peak-vs-mean baseline bias', () => {
  const cal = new BaselineCalibrator();
  for (let i = 0; i < 3; i++) {
    cal.addSample({
      rppg: { bpmMean: 70, bpmPeak: 74, bpmPostPeak: 74, rppgQuality: 0.75 },
      audio: { responseLatencyMs: 650, pitchMean: 150, jitter: 0.85, shimmer: 2.2, pauseDensity: 0.5 },
      face: {
        blinkRateDuring: 15,
        blinkRatePost: 15,
        avgLipTension: 0.14,
        avgBrowTension: 0.12,
        avgGazeAversion: 0.12,
        blendshapesAvailable: true,
      },
    });
  }
  const baseline = cal.computeBaseline();
  assert.equal(baseline.bpmMean, 70);
  assert.equal(baseline.bpmEffectiveMean, 72.8);
  assert.ok(baseline.blinkRateStd >= 10, `blinkRateStd floor should be >= 10, got ${baseline.blinkRateStd}`);

  // Calm answer with identical 4 BPM EMA peak noise AND 1 normal blink in 3s post-answer (= 20/min)
  const calmSingleBlink = computeStressAssessment(baseline, {
    rppg: { bpmMean: 70, bpmPeak: 74, bpmPostPeak: 74, rppgQuality: 0.75 },
    audio: { responseLatencyMs: 660, pitchMean: 151, jitter: 0.85, shimmer: 2.2, pauseDensity: 0.5 },
    face: {
      blinkRateDuring: 15,
      blinkRatePost: 20,
      blinkCountPost: 1,
      postDurationMs: 3000,
      avgLipTension: 0.14,
      avgBrowTension: 0.12,
      avgGazeAversion: 0.12,
      blendshapesAvailable: true,
    },
  });
  assert.equal(calmSingleBlink.channelScores.rppg, 12, 'No peak-vs-mean bias on matching calm rPPG');
  assert.equal(
    calmSingleBlink.triggers.some((t) => t.channel === 'face'),
    false,
    'Single blink in 3s post-answer must not trigger a blink-burst false positive'
  );
  assert.ok(calmSingleBlink.stressScore < 20, `Expected calm score < 20, got ${calmSingleBlink.stressScore}`);

  // Short post-answer window (< 2000ms) must not trigger a post-answer blink burst
  const shortPost = computeStressAssessment(baseline, {
    face: {
      blinkRateDuring: 15,
      blinkRatePost: 60,
      blinkCountPost: 2,
      postDurationMs: 1200,
      avgLipTension: 0.14,
      avgBrowTension: 0.12,
      blendshapesAvailable: true,
    },
  });
  assert.equal(
    shortPost.triggers.some((t) => t.channel === 'face'),
    false,
    'Post-answer window < 2000ms should not trigger a blink burst'
  );
});

test('RppgProcessor never leaks stale BPM into empty windows or getState(nowMs) after face loss', () => {
  const processor = new RppgProcessor({ targetFps: 30, computeIntervalMs: 200 });
  const fps = 30;

  // Build valid 75 BPM reading over 6 seconds
  for (let i = 0; i < fps * 6; i++) {
    const tSec = i / fps;
    const pulse = Math.sin(2 * Math.PI * 1.25 * tSec);
    processor.pushFrame(
      { r: 176 + 0.25 * pulse, g: 136 + 1.15 * pulse, b: 112 + 0.5 * pulse },
      Math.round(tSec * 1000),
      0.05
    );
  }
  const fresh = processor.getState(6000);
  assert.equal(fresh.ready, true);
  assert.equal(fresh.stale, false);
  assert.ok(fresh.bpm !== null && fresh.quality > 0.4);

  // Face lost: start a new window and push NO frames
  processor.startWindow();
  processor.markPostAnswer();
  const emptyWin = processor.getWindowMetrics();
  assert.equal(emptyWin.bpmMean, null);
  assert.equal(emptyWin.bpmPeak, null);
  assert.equal(emptyWin.bpmPostPeak, null);
  assert.equal(emptyWin.rppgQuality, 0);
  assert.equal(emptyWin.sampleCount, 0);

  // Staleness check after >2s without frames
  const stale = processor.getState(8500);
  assert.equal(stale.bpm, null);
  assert.equal(stale.quality, 0);
  assert.equal(stale.ready, false);
  assert.equal(stale.stale, true);

  // Neither BaselineCalibrator nor computeStressAssessment should accept the empty window
  const cal = new BaselineCalibrator();
  cal.addSample({ rppg: emptyWin, audio: { responseLatencyMs: 650 } });
  const baseline = cal.computeBaseline();
  assert.equal(baseline.rppgValid, false);
  assert.equal(baseline.bpmMean, null);

  const assessment = computeStressAssessment(
    { bpmMean: 70, bpmEffectiveMean: 70, bpmStd: 3.5 },
    { rppg: emptyWin, audio: { responseLatencyMs: 650 } }
  );
  assert.equal(assessment.channelScores.rppg, null);
});

test('computeStressAssessment supports en (default) and ru localization across all label tiers and AI triggers', () => {
  const baseline = {
    sampleCount: 3,
    bpmMean: 70,
    bpmEffectiveMean: 70,
    bpmStd: 3.5,
    latencyMean: 600,
    latencyStd: 250,
    pitchMean: 150,
    pitchStd: 10,
    jitterMean: 0.8,
    jitterStd: 0.45,
    blinkRateMean: 15,
    blinkRateStd: 10,
    facialTensionMean: 0.14,
    facialTensionStd: 0.08,
    gazeAversionMean: 0.12,
    gazeAversionStd: 0.1,
    pauseDensityMean: 0.5,
    pauseDensityStd: 0.8,
    rppgValid: true,
  };

  // Elevated load tier (38..64) + AI evasion & contradiction triggers
  const midMetrics = {
    bpmMean: 74,
    bpmPeak: 77,
    bpmPostPeak: 77,
    rppgQuality: 0.7,
    responseLatencyMs: 1150,
    pitchMean: 162,
    jitter: 1.2,
    blinkRateDuring: 12,
    blinkRatePost: 20,
    avgFacialTension: 0.22,
    blendshapesAvailable: true,
  };
  const ai = {
    evasionScore: 68,
    coherenceScore: 55,
    verbalMarkers: ['well', 'maybe'],
    contradictionNote: 'Earlier stated a different city',
  };

  const enMid = computeStressAssessment(baseline, midMetrics, ai);
  assert.ok(enMid.stressScore >= 38 && enMid.stressScore < 65, `Expected mid score 38..64, got ${enMid.stressScore}`);
  assert.equal(enMid.label, 'elevated load');
  const enAiTriggers = enMid.triggers.filter((tr) => tr.channel === 'ai');
  assert.equal(enAiTriggers.length, 2);
  assert.ok(enAiTriggers.some((tr) => tr.title === 'Evasive phrasing'));
  assert.ok(enAiTriggers.some((tr) => tr.title === 'Possible inconsistency' && tr.deltaText === 'context'));

  const ruMid = computeStressAssessment(baseline, midMetrics, ai, { lang: 'ru' });
  assert.equal(ruMid.stressScore, enMid.stressScore);
  assert.equal(ruMid.label, 'повышенная нагрузка');
  const ruAiTriggers = ruMid.triggers.filter((tr) => tr.channel === 'ai');
  assert.equal(ruAiTriggers.length, 2);
  assert.ok(ruAiTriggers.some((tr) => tr.title === 'Уклончивая формулировка'));
  assert.ok(ruAiTriggers.some((tr) => tr.title === 'Возможная нестыковка' && tr.deltaText === 'контекст'));

  // Unknown lang falls back cleanly to English
  const fallbackEn = computeStressAssessment(baseline, midMetrics, ai, { lang: 'de' });
  assert.equal(fallbackEn.label, 'elevated load');
});
