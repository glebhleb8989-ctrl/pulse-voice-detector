/**
 * Camera Face Tracking & Facial Cues module.
 *
 * Uses MediaPipe Face Landmarker (@mediapipe/tasks-vision) via jsDelivr ESM CDN
 * with an automatic, crash-proof fallback to center-upper forehead ROI sampling.
 *
 * Pure ES Module — zero build step.
 */

const MEDIAPIPE_BUNDLE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const FALLBACK_FACE_BOX = Object.freeze({ x: 0.25, y: 0.12, w: 0.5, h: 0.74 });
const FALLBACK_FOREHEAD_ROI = Object.freeze({ x: 0.38, y: 0.18, w: 0.24, h: 0.11 });

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export class FaceTracker {
  constructor(options = {}) {
    this.initTimeoutMs = options.initTimeoutMs ?? 12000;
    this.roiSampleWidth = options.roiSampleWidth ?? 64;
    this.roiSampleHeight = options.roiSampleHeight ?? 32;
    this.blinkOnsetThreshold = options.blinkOnsetThreshold ?? 0.48;
    this.blinkReleaseThreshold = options.blinkReleaseThreshold ?? 0.28;
    this.minBlinkIntervalMs = options.minBlinkIntervalMs ?? 130;

    this.mode = 'fallback'; // 'mediapipe' | 'fallback'
    this.ready = false;
    this.initError = null;
    this.faceLandmarker = null;

    // Internal offscreen scratch canvas for fast RGB sampling (never clobbers HUD canvas)
    this._scratchCanvas = null;
    this._scratchCtx = null;

    // Temporal tracking state
    this._lastVideoTimestampMs = -1;
    this._lastFrameMs = 0;
    this._prevAnchor = null;
    this._prevRoiLuma = null;
    this._smoothedMotion = 0;

    // Blink detector state
    this._isBlinking = false;
    this._lastBlinkMs = 0;
    this.blinkCount = 0;
    this._blinkTimestamps = [];

    // Latest metrics
    this.lastMetrics = this._emptyFrameMetrics();

    // Per-question window tracking
    this._window = null;
  }

  /**
   * Dynamically load MediaPipe Face Landmarker; silently falls back to ROI mode on error/offline.
   */
  async init() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      this.mode = 'fallback';
      this.ready = true;
      return { mode: this.mode, ready: true, error: 'Non-browser environment' };
    }

    try {
      const vision = await withTimeout(
        import(MEDIAPIPE_BUNDLE_URL),
        this.initTimeoutMs,
        'MediaPipe import'
      );
      const { FilesetResolver, FaceLandmarker } = vision;
      if (!FilesetResolver || !FaceLandmarker) {
        throw new Error('MediaPipe exports unavailable');
      }

      const fileset = await withTimeout(
        FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
        this.initTimeoutMs,
        'MediaPipe WASM load'
      );

      let landmarker = null;
      // Try GPU first, fall back to CPU (essential for headless/VM browsers)
      for (const delegate of ['GPU', 'CPU']) {
        try {
          landmarker = await withTimeout(
            FaceLandmarker.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: FACE_LANDMARKER_MODEL_URL,
                delegate,
              },
              runningMode: 'VIDEO',
              numFaces: 1,
              outputFaceBlendshapes: true,
              outputFacialTransformationMatrixes: false,
            }),
            this.initTimeoutMs,
            `FaceLandmarker (${delegate})`
          );
          break;
        } catch (err) {
          this.initError = err?.message || String(err);
        }
      }

      if (!landmarker) {
        throw new Error(this.initError || 'FaceLandmarker initialization failed');
      }

      this.faceLandmarker = landmarker;
      this.mode = 'mediapipe';
      this.ready = true;
      this.initError = null;
      return { mode: 'mediapipe', ready: true, error: null };
    } catch (err) {
      this.mode = 'fallback';
      this.ready = true;
      this.initError = err?.message || String(err);
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[FaceTracker] Falling back to geometric ROI mode:', this.initError);
      }
      return { mode: 'fallback', ready: true, error: this.initError };
    }
  }

  _ensureScratchCanvas() {
    if (this._scratchCtx) return this._scratchCtx;
    if (typeof document === 'undefined') return null;
    this._scratchCanvas = document.createElement('canvas');
    this._scratchCanvas.width = this.roiSampleWidth;
    this._scratchCanvas.height = this.roiSampleHeight;
    this._scratchCtx = this._scratchCanvas.getContext('2d', { willReadFrequently: true });
    return this._scratchCtx;
  }

  _emptyFrameMetrics() {
    return {
      faceDetected: false,
      trackingMode: this.mode,
      blendshapesAvailable: false,
      faceBox: { ...FALLBACK_FACE_BOX },
      foreheadRoi: { ...FALLBACK_FOREHEAD_ROI },
      foreheadRgb: { r: 0, g: 0, b: 0 },
      lightingScore: 0,
      lightingStatus: 'dark',
      motionScore: 0,
      isBlinking: false,
      blinkCount: this.blinkCount,
      blinkRatePerMin: 0,
      lipTension: 0,
      browTension: 0,
      gazeAversion: 0,
    };
  }

  /**
   * Analyze a single video frame. Safe to call even while MediaPipe is still loading
   * or when running with a fake webcam in headless tests.
   *
   * @param {HTMLVideoElement} videoEl
   * @param {CanvasRenderingContext2D | null} [canvasCtx=null] Optional (not overwritten; internal canvas is used for sampling)
   * @param {number} [timestampMs=performance.now()]
   */
  analyzeVideoFrame(videoEl, canvasCtx = null, timestampMs = performance.now()) {
    void canvasCtx;
    if (
      !videoEl ||
      videoEl.readyState < 2 ||
      !videoEl.videoWidth ||
      !videoEl.videoHeight
    ) {
      return this.lastMetrics;
    }

    const dtSec =
      this._lastFrameMs > 0 ? clamp((timestampMs - this._lastFrameMs) / 1000, 0.008, 0.5) : 0.033;
    this._lastFrameMs = timestampMs;

    let faceDetected = false;
    let blendshapesAvailable = false;
    let faceBox = { ...FALLBACK_FACE_BOX };
    let foreheadRoi = { ...FALLBACK_FOREHEAD_ROI };
    let motionScore = this._smoothedMotion;
    let lipTension = 0;
    let browTension = 0;
    let gazeAversion = 0;

    // 1. Run MediaPipe Face Landmarker if active
    if (this.mode === 'mediapipe' && this.faceLandmarker) {
      try {
        // MediaPipe requires strictly increasing integer timestamps
        const mpTs = Math.max(Math.round(timestampMs), this._lastVideoTimestampMs + 1);
        this._lastVideoTimestampMs = mpTs;
        const result = this.faceLandmarker.detectForVideo(videoEl, mpTs);

        if (result?.faceLandmarks?.length > 0) {
          const lm = result.faceLandmarks[0];
          faceDetected = true;

          // Compute normalized bounding box
          let minX = 1,
            minY = 1,
            maxX = 0,
            maxY = 0;
          for (let i = 0; i < lm.length; i++) {
            const p = lm[i];
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
          const fw = clamp(maxX - minX, 0.05, 1);
          const fh = clamp(maxY - minY, 0.05, 1);
          faceBox = {
            x: clamp(minX, 0, 1 - fw),
            y: clamp(minY, 0, 1 - fh),
            w: fw,
            h: fh,
          };

          // Forehead ROI anchored to landmarks: #10 (top forehead), #151 (mid forehead), #9 (glabella)
          const topPt = lm[10] || { x: minX + fw * 0.5, y: minY + fh * 0.08 };
          const midPt = lm[151] || { x: minX + fw * 0.5, y: minY + fh * 0.16 };
          const browPt = lm[9] || { x: minX + fw * 0.5, y: minY + fh * 0.28 };
          const roiW = clamp(fw * 0.38, 0.04, 0.5);
          const roiH = clamp(Math.max((browPt.y - topPt.y) * 0.58, fh * 0.11), 0.03, 0.25);
          const roiCenterX = (topPt.x + midPt.x) * 0.5;
          const roiTopY = topPt.y + (browPt.y - topPt.y) * 0.18;
          foreheadRoi = {
            x: clamp(roiCenterX - roiW * 0.5, 0.01, 0.99 - roiW),
            y: clamp(roiTopY, 0.01, 0.99 - roiH),
            w: roiW,
            h: roiH,
          };

          // Head motion speed normalized by face width (using nose tip #1)
          const nose = lm[1] || { x: minX + fw * 0.5, y: minY + fh * 0.55 };
          if (this._prevAnchor) {
            const dx = (nose.x - this._prevAnchor.x) / fw;
            const dy = (nose.y - this._prevAnchor.y) / fh;
            const speed = Math.hypot(dx, dy) / dtSec; // face-widths per second
            const rawMotion = clamp(speed / 0.85, 0, 1);
            this._smoothedMotion = this._smoothedMotion * 0.65 + rawMotion * 0.35;
            motionScore = this._smoothedMotion;
          }
          this._prevAnchor = { x: nose.x, y: nose.y };

          // Blendshapes extraction
          const bsCats = result.faceBlendshapes?.[0]?.categories;
          if (Array.isArray(bsCats) && bsCats.length > 0) {
            blendshapesAvailable = true;
            const bs = Object.create(null);
            for (let i = 0; i < bsCats.length; i++) {
              bs[bsCats[i].categoryName] = bsCats[i].score;
            }

            const blinkAvg = ((bs.eyeBlinkLeft || 0) + (bs.eyeBlinkRight || 0)) * 0.5;
            this._updateBlinkState(blinkAvg, timestampMs);

            lipTension = clamp(
              mean([bs.mouthPressLeft || 0, bs.mouthPressRight || 0, bs.mouthPucker || 0]) * 1.35,
              0,
              1
            );
            browTension = clamp(
              mean([bs.browDownLeft || 0, bs.browDownRight || 0, bs.browInnerUp || 0]) * 1.35,
              0,
              1
            );
            const gazeHoriz = Math.max(
              bs.eyeLookOutLeft || 0,
              bs.eyeLookOutRight || 0,
              bs.eyeLookInLeft || 0,
              bs.eyeLookInRight || 0
            );
            const gazeVert = Math.max(
              bs.eyeLookUpLeft || 0,
              bs.eyeLookUpRight || 0,
              bs.eyeLookDownLeft || 0,
              bs.eyeLookDownRight || 0
            );
            gazeAversion = clamp(Math.max(gazeHoriz, gazeVert * 0.85), 0, 1);
          }
        } else {
          this._prevAnchor = null;
        }
      } catch (err) {
        // Never crash the animation loop; downgrade to fallback if MediaPipe throws repeatedly
        this.mode = 'fallback';
        this.initError = err?.message || String(err);
      }
    }

    // 2. Sample pixels inside foreheadRoi (works in both MediaPipe and fallback modes)
    const pixelStats = this._sampleForeheadPixels(videoEl, foreheadRoi);

    // Fallback motion & detection when MediaPipe landmarks weren't obtained
    if (!faceDetected) {
      if (this._prevRoiLuma !== null && pixelStats.lumaStd > 0.5) {
        const lumaDiff = Math.abs(pixelStats.lumaMean - this._prevRoiLuma) / 255;
        const rawMotion = clamp((lumaDiff / dtSec) * 1.2, 0, 1);
        this._smoothedMotion = this._smoothedMotion * 0.7 + rawMotion * 0.3;
        motionScore = this._smoothedMotion;
      }
      if (this.mode === 'fallback') {
        // In fallback mode, consider frame active if there is usable light & image signal
        faceDetected = pixelStats.lightingScore >= 0.15;
      }
    }
    this._prevRoiLuma = pixelStats.lumaMean;

    // Rolling 30-second blink rate
    const cutoff30 = timestampMs - 30000;
    while (this._blinkTimestamps.length > 0 && this._blinkTimestamps[0] < cutoff30) {
      this._blinkTimestamps.shift();
    }
    const blinkRatePerMin = blendshapesAvailable ? this._blinkTimestamps.length * 2 : 0;

    const metrics = {
      faceDetected,
      trackingMode: this.mode,
      blendshapesAvailable,
      faceBox,
      foreheadRoi,
      foreheadRgb: pixelStats.rgb,
      lightingScore: pixelStats.lightingScore,
      lightingStatus: pixelStats.lightingStatus,
      motionScore: Number(clamp(motionScore, 0, 1).toFixed(3)),
      isBlinking: this._isBlinking,
      blinkCount: this.blinkCount,
      blinkRatePerMin: Number(blinkRatePerMin.toFixed(1)),
      lipTension: Number(lipTension.toFixed(3)),
      browTension: Number(browTension.toFixed(3)),
      gazeAversion: Number(gazeAversion.toFixed(3)),
    };

    this.lastMetrics = metrics;
    this._recordWindowSample(metrics);
    return metrics;
  }

  _sampleForeheadPixels(videoEl, roi) {
    const ctx = this._ensureScratchCanvas();
    if (!ctx) {
      return {
        rgb: { r: 0, g: 0, b: 0 },
        lumaMean: 0,
        lumaStd: 0,
        lightingScore: 0,
        lightingStatus: 'dark',
      };
    }

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const dw = this.roiSampleWidth;
    const dh = this.roiSampleHeight;
    try {
      // Crop forehead ROI directly from full-resolution video to preserve skin pixel SNR
      const sx = clamp(Math.floor(roi.x * vw), 0, Math.max(0, vw - 2));
      const sy = clamp(Math.floor(roi.y * vh), 0, Math.max(0, vh - 2));
      const sw = clamp(Math.ceil(roi.w * vw), 2, vw - sx);
      const sh = clamp(Math.ceil(roi.h * vh), 2, vh - sy);

      ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, dw, dh);
      const data = ctx.getImageData(0, 0, dw, dh).data;
      const pixelCount = dw * dh;
      if (pixelCount <= 0) {
        return {
          rgb: { r: 0, g: 0, b: 0 },
          lumaMean: 0,
          lumaStd: 0,
          lightingScore: 0,
          lightingStatus: 'dark',
        };
      }

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let lumaSum = 0;
      let lumaSqSum = 0;
      let clippedDark = 0;
      let clippedBright = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        rSum += r;
        gSum += g;
        bSum += b;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        lumaSum += luma;
        lumaSqSum += luma * luma;
        if (luma < 18) clippedDark++;
        if (luma > 242) clippedBright++;
      }

      const rMean = rSum / pixelCount;
      const gMean = gSum / pixelCount;
      const bMean = bSum / pixelCount;
      const lumaMean = lumaSum / pixelCount;
      const lumaVar = Math.max(0, lumaSqSum / pixelCount - lumaMean * lumaMean);
      const lumaStd = Math.sqrt(lumaVar);

      const darkFrac = clippedDark / pixelCount;
      const brightFrac = clippedBright / pixelCount;

      let lightingScore = 1.0;
      let lightingStatus = 'ok';
      if (lumaMean < 65) {
        lightingScore = clamp((lumaMean - 15) / 50, 0, 1);
        lightingStatus = 'dark';
      } else if (lumaMean > 215) {
        lightingScore = clamp((255 - lumaMean) / 40, 0, 1);
        lightingStatus = 'bright';
      }
      lightingScore = clamp(lightingScore * (1 - (darkFrac + brightFrac) * 0.65), 0, 1);

      return {
        rgb: {
          r: Number(rMean.toFixed(2)),
          g: Number(gMean.toFixed(2)),
          b: Number(bMean.toFixed(2)),
        },
        lumaMean,
        lumaStd,
        lightingScore: Number(lightingScore.toFixed(3)),
        lightingStatus,
      };
    } catch {
      return {
        rgb: { r: 0, g: 0, b: 0 },
        lumaMean: 0,
        lumaStd: 0,
        lightingScore: 0,
        lightingStatus: 'dark',
      };
    }
  }

  _updateBlinkState(blinkScore, timestampMs) {
    if (!this._isBlinking && blinkScore >= this.blinkOnsetThreshold) {
      if (timestampMs - this._lastBlinkMs >= this.minBlinkIntervalMs) {
        this._isBlinking = true;
        this._lastBlinkMs = timestampMs;
        this.blinkCount++;
        this._blinkTimestamps.push(timestampMs);
        if (this._window) {
          if (this._window.phase === 'post') {
            this._window.blinkCountPost++;
          } else {
            this._window.blinkCountDuring++;
          }
        }
      }
    } else if (this._isBlinking && blinkScore <= this.blinkReleaseThreshold) {
      this._isBlinking = false;
    }
  }

  /**
   * Begin per-question facial metrics window.
   */
  startWindow(timestampMs = performance.now()) {
    this._window = {
      phase: 'during',
      startMs: timestampMs,
      postStartMs: null,
      blinkCountDuring: 0,
      blinkCountPost: 0,
      lipTensions: [],
      browTensions: [],
      gazeAversions: [],
      motions: [],
      frames: 0,
      faceDetectedFrames: 0,
      blendshapesFrames: 0,
    };
  }

  /**
   * Switch window to post-answer phase (to capture delayed blink burst!).
   */
  markPostAnswer(timestampMs = performance.now()) {
    if (!this._window) {
      this.startWindow(timestampMs);
    }
    if (this._window.postStartMs === null) {
      this._window.phase = 'post';
      this._window.postStartMs = timestampMs;
    }
  }

  _recordWindowSample(m) {
    if (!this._window) return;
    const w = this._window;
    w.frames++;
    if (m.faceDetected) w.faceDetectedFrames++;
    w.motions.push(m.motionScore);
    if (m.blendshapesAvailable) {
      w.blendshapesFrames++;
      w.lipTensions.push(m.lipTension);
      w.browTensions.push(m.browTension);
      w.gazeAversions.push(m.gazeAversion);
    }
  }

  /**
   * Return aggregated facial cue metrics for the current question window.
   */
  getWindowMetrics(timestampMs = performance.now()) {
    if (!this._window) {
      return {
        blinkCountDuring: 0,
        blinkCountPost: 0,
        blinkRateDuring: 0,
        blinkRatePost: 0,
        avgLipTension: 0,
        avgBrowTension: 0,
        avgFacialTension: 0,
        avgGazeAversion: 0,
        avgMotion: this.lastMetrics.motionScore,
        faceDetectedRatio: this.lastMetrics.faceDetected ? 1 : 0,
        blendshapesAvailable: this.lastMetrics.blendshapesAvailable,
        duringDurationMs: 0,
        postDurationMs: 0,
      };
    }

    const w = this._window;
    const duringEndMs = w.postStartMs ?? timestampMs;
    const duringDurationMs = Math.max(0, Math.round(duringEndMs - w.startMs));
    const postDurationMs =
      w.postStartMs !== null ? Math.max(0, Math.round(timestampMs - w.postStartMs)) : 0;

    const duringSec = duringDurationMs / 1000;
    const postSec = postDurationMs / 1000;

    const blinkRateDuring =
      duringSec >= 0.4 ? Number(((w.blinkCountDuring / duringSec) * 60).toFixed(1)) : 0;
    const blinkRatePost =
      postSec >= 0.4 ? Number(((w.blinkCountPost / postSec) * 60).toFixed(1)) : 0;

    const avgLipTension = Number(mean(w.lipTensions).toFixed(3));
    const avgBrowTension = Number(mean(w.browTensions).toFixed(3));
    const avgFacialTension = Number(((avgLipTension + avgBrowTension) * 0.5).toFixed(3));
    const avgGazeAversion = Number(mean(w.gazeAversions).toFixed(3));
    const avgMotion = Number(mean(w.motions).toFixed(3));
    const faceDetectedRatio =
      w.frames > 0 ? Number((w.faceDetectedFrames / w.frames).toFixed(3)) : 0;
    const blendshapesAvailable = w.blendshapesFrames > 0;

    return {
      blinkCountDuring: w.blinkCountDuring,
      blinkCountPost: w.blinkCountPost,
      blinkRateDuring,
      blinkRatePost,
      avgLipTension,
      avgBrowTension,
      avgFacialTension,
      avgGazeAversion,
      avgMotion,
      faceDetectedRatio,
      blendshapesAvailable,
      duringDurationMs,
      postDurationMs,
    };
  }

  dispose() {
    if (this.faceLandmarker) {
      try {
        this.faceLandmarker.close();
      } catch {
        // ignore
      }
      this.faceLandmarker = null;
    }
    this._scratchCanvas = null;
    this._scratchCtx = null;
    this.ready = false;
  }
}
