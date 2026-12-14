import { RppgProcessor } from '/signals/rppg.js';
import { FaceTracker } from '/signals/face.js';
import { AudioAnalyzer } from '/signals/audio.js';
import { BaselineCalibrator, computeStressAssessment } from '/signals/fusion.js';

const CALIBRATION_QUESTIONS = [
  'Как тебя зовут?',
  'В каком городе ты сейчас находишься?',
  'Какой сегодня день недели?',
];

const POST_ANSWER_CAPTURE_MS = 3000;

const MODE_META = {
  number_test: {
    tip: 'Загадайте число от 1 до 5 и на все пять вопросов отвечайте «Нет».',
    fallbackQuestions: [
      { id: 'num-1', text: 'Вы загадали число 1?', category: 'Число 1', hint: 'Отвечайте «Нет»' },
      { id: 'num-2', text: 'Вы загадали число 2?', category: 'Число 2', hint: 'Отвечайте «Нет»' },
      { id: 'num-3', text: 'Вы загадали число 3?', category: 'Число 3', hint: 'Отвечайте «Нет»' },
      { id: 'num-4', text: 'Вы загадали число 4?', category: 'Число 4', hint: 'Отвечайте «Нет»' },
      { id: 'num-5', text: 'Вы загадали число 5?', category: 'Число 5', hint: 'Отвечайте «Нет»' },
    ],
  },
  party: {
    tip: 'Отвечайте прямо и без долгих раздумий — система покажет, какие темы вызвали наибольший отклик.',
    fallbackQuestions: [
      { id: 'p-1', text: 'Вы когда-нибудь читали чужие личные сообщения без спроса?', category: 'Личное', hint: '' },
      { id: 'p-2', text: 'Есть ли поступок за последний год, о котором вы жалеете до сих пор?', category: 'Опыт', hint: '' },
      { id: 'p-3', text: 'Вы когда-нибудь притворялись, что не заметили звонок или сообщение, чтобы не общаться?', category: 'Общение', hint: '' },
      { id: 'p-4', text: 'Вы всегда честно говорите друзьям, что думаете об их решениях?', category: 'Откровенность', hint: '' },
      { id: 'p-5', text: 'Есть ли сейчас секрет, который вы не готовы рассказать никому из знакомых?', category: 'Секрет', hint: '' },
    ],
  },
  interview: {
    tip: 'Тренировка уверенности: следим за задержкой начала речи, тембром и стабильностью пульса.',
    fallbackQuestions: [
      { id: 'i-1', text: 'Назовите профессиональную ошибку, за которую вам до сих пор неловко.', category: 'Ответственность', hint: '' },
      { id: 'i-2', text: 'Вы когда-нибудь приукрашивали свои достижения в резюме или на переговорах?', category: 'Честность', hint: '' },
      { id: 'i-3', text: 'Готовы ли вы назвать точную минимальную сумму, на которую реально согласитесь?', category: 'Торг', hint: '' },
      { id: 'i-4', text: 'Случалось ли вам соглашаться на дедлайн, заранее зная, что он нереалистичен?', category: 'Обязательства', hint: '' },
      { id: 'i-5', text: 'Что для вас важнее прямо сейчас: стабильность или резкий рост с риском?', category: 'Приоритет', hint: '' },
    ],
  },
  custom: {
    tip: 'Введите свои вопросы по одному в строке или сгенерируйте подборку по теме через Gemini AI.',
    fallbackQuestions: [
      { id: 'c-1', text: 'Вы полностью уверены в решении, которое приняли на этой неделе?', category: 'Вопрос 1', hint: '' },
      { id: 'c-2', text: 'Есть ли тема, которую вы сознательно избегаете в разговорах?', category: 'Вопрос 2', hint: '' },
      { id: 'c-3', text: 'Вы сказали сегодня всё, что действительно хотели сказать?', category: 'Вопрос 3', hint: '' },
    ],
  },
};

const state = {
  view: 'start', // 'start' | 'calibration' | 'session' | 'report'
  mode: 'number_test',
  mediaReady: false,
  stream: null,
  ttsEnabled: false,

  rppg: null,
  faceTracker: null,
  audioAnalyzer: null,
  calibrator: new BaselineCalibrator(),
  baseline: null,

  rafId: null,
  lastFrameTs: 0,
  lastFaceSeenMs: 0,
  lastTrackingMode: null,

  calibIndex: 0,
  calibBusy: false,

  sessionToken: 0,
  questions: [],
  questionIndex: 0,
  questionStage: 'idle', // 'idle' | 'speaking' | 'recording' | 'post_capture' | 'completed'
  postCaptureStartMs: 0,
  postCaptureTimer: null,
  ttsFallbackTimer: null,
  ttsToken: 0,

  answers: [],
  pendingAiPromises: [],
  sessionSummary: null,
};

const el = {
  body: document.body,
  btnBrandHome: document.getElementById('btn-brand-home'),
  headerAiDot: document.getElementById('header-ai-dot'),
  headerAiLabel: document.getElementById('header-ai-label'),

  viewStart: document.getElementById('view-start'),
  viewActive: document.getElementById('view-active'),
  viewReport: document.getElementById('view-report'),

  modeGrid: document.getElementById('mode-grid'),
  customDrawer: document.getElementById('custom-drawer'),
  customTopicInput: document.getElementById('custom-topic-input'),
  customTextarea: document.getElementById('custom-questions-textarea'),
  customGenStatus: document.getElementById('custom-gen-status'),
  btnGenerateCustom: document.getElementById('btn-generate-custom'),
  modeTip: document.getElementById('mode-tip'),
  mediaErrorBanner: document.getElementById('media-error-banner'),
  btnStart: document.getElementById('btn-start'),

  video: document.getElementById('camera-video'),
  videoPillDot: document.getElementById('video-pill-dot'),
  videoPillBpm: document.getElementById('video-pill-bpm'),
  videoPillState: document.getElementById('video-pill-state'),
  recPill: document.getElementById('rec-pill'),
  recPillText: document.getElementById('rec-pill-text'),

  panelCalibration: document.getElementById('panel-calibration'),
  calibProgressText: document.getElementById('calib-progress-text'),
  calibProgressBar: document.getElementById('calib-progress-bar'),
  calibQuestionText: document.getElementById('calib-question-text'),
  btnCalibBack: document.getElementById('btn-calib-back'),
  btnCalibNext: document.getElementById('btn-calib-next'),

  panelSession: document.getElementById('panel-session'),
  sessionProgressText: document.getElementById('session-progress-text'),
  sessionProgressBar: document.getElementById('session-progress-bar'),
  btnToggleTts: document.getElementById('btn-toggle-tts'),
  btnFinishEarly: document.getElementById('btn-finish-early'),
  sessionQuestionText: document.getElementById('session-question-text'),
  sessionQuestionHint: document.getElementById('session-question-hint'),
  postCaptureBox: document.getElementById('post-capture-box'),
  postCaptureText: document.getElementById('post-capture-text'),
  postCaptureSec: document.getElementById('post-capture-sec'),
  postCaptureBar: document.getElementById('post-capture-bar'),
  btnAskQuestion: document.getElementById('btn-ask-question'),
  btnFinishAnswer: document.getElementById('btn-finish-answer'),
  btnNextQuestion: document.getElementById('btn-next-question'),
  btnOpenReport: document.getElementById('btn-open-report'),
  latestResultSlot: document.getElementById('latest-result-slot'),

  reportHeroCard: document.getElementById('report-hero-card'),
  reportHeroKicker: document.getElementById('report-hero-kicker'),
  reportHeroTitle: document.getElementById('report-hero-title'),
  reportHeroDesc: document.getElementById('report-hero-desc'),
  reportPeakMeta: document.getElementById('report-peak-meta'),
  reportChart: document.getElementById('report-chart'),
  reportAiStatus: document.getElementById('report-ai-status'),
  reportSummaryBody: document.getElementById('report-summary-body'),
  reportPatternsList: document.getElementById('report-patterns-list'),
  reportBreakdownList: document.getElementById('report-breakdown-list'),
  reportDisclaimer: document.getElementById('report-disclaimer'),
  btnNewSession: document.getElementById('btn-new-session'),
  btnRecalibrateReport: document.getElementById('btn-recalibrate-report'),

  methodModal: document.getElementById('method-modal'),
  btnOpenMethod: document.getElementById('btn-open-method'),
  btnCloseMethod: document.getElementById('btn-close-method'),
  btnCloseMethodOk: document.getElementById('btn-close-method-ok'),
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getToneClass(score) {
  if (score >= 65) return 'tone-spike';
  if (score >= 38) return 'tone-load';
  return 'tone-calm';
}

function capitalize(text) {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ==================== VIEW NAVIGATION ==================== */
function setView(nextView) {
  state.view = nextView;
  el.body.dataset.view = nextView;

  el.viewStart.classList.toggle('hidden', nextView !== 'start');
  el.viewActive.classList.toggle('hidden', nextView !== 'calibration' && nextView !== 'session');
  el.viewReport.classList.toggle('hidden', nextView !== 'report');

  el.panelCalibration.classList.toggle('hidden', nextView !== 'calibration');
  el.panelSession.classList.toggle('hidden', nextView !== 'session');

  if (nextView !== 'session') {
    hideRecPill();
  }
}

function showRecPill(text, isPost = false) {
  el.recPill.classList.remove('hidden');
  el.recPill.classList.toggle('is-post', isPost);
  el.recPillText.textContent = text;
}

function hideRecPill() {
  el.recPill.classList.add('hidden');
  el.recPill.classList.remove('is-post');
}

/* ==================== TTS HELPERS ==================== */
function clearTtsTimer() {
  if (state.ttsFallbackTimer) {
    clearTimeout(state.ttsFallbackTimer);
    state.ttsFallbackTimer = null;
  }
}

function speakRussianThen(text, onDone) {
  if (!state.ttsEnabled || typeof window.speechSynthesis === 'undefined') {
    onDone();
    return false;
  }
  try {
    clearTtsTimer();
    window.speechSynthesis.cancel();
    const token = ++state.ttsToken;
    let finished = false;
    const finishOnce = () => {
      if (finished || token !== state.ttsToken) return;
      finished = true;
      clearTtsTimer();
      onDone();
    };

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ru-RU';
    utter.rate = 1.02;
    utter.onend = finishOnce;
    utter.onerror = finishOnce;

    state.ttsFallbackTimer = setTimeout(finishOnce, 8000);
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onDone();
    return false;
  }
}

function stopSpeech() {
  state.ttsToken += 1;
  clearTtsTimer();
  if (typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/* ==================== API HELPERS ==================== */
async function checkBackendHealth() {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.geminiConfigured) {
      el.headerAiDot.className = 'dot is-ok';
      el.headerAiLabel.textContent = data.model || 'Gemini AI';
    } else {
      el.headerAiDot.className = 'dot is-warn';
      el.headerAiLabel.textContent = 'Локально';
    }
  } catch {
    el.headerAiDot.className = 'dot is-err';
    el.headerAiLabel.textContent = 'Нет связи';
  }
}

async function fetchModeQuestions(mode, topic = '') {
  try {
    const payload = { mode, count: 5 };
    if (topic) payload.topic = topic;
    const res = await fetch('/api/generate-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data.questions) && data.questions.length > 0) {
      return data;
    }
  } catch {
    // Fallback below
  }
  return {
    questions: MODE_META[mode]?.fallbackQuestions || MODE_META.number_test.fallbackQuestions,
    source: 'fallback',
  };
}

function parseCustomQuestions() {
  return el.customTextarea.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      id: `custom-${idx + 1}`,
      text,
      category: `Вопрос ${idx + 1}`,
      hint: '',
    }));
}

/* ==================== MEDIA & SENSOR PIPELINE ==================== */
async function ensureMediaReady() {
  if (state.mediaReady) return true;
  el.mediaErrorBanner.classList.add('hidden');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Браузер не поддерживает доступ к камере и микрофону (проверьте localhost или HTTPS).');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: 'user',
        frameRate: { ideal: 30 },
      },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    state.stream = stream;
    el.video.srcObject = stream;
    await el.video.play();

    state.rppg = new RppgProcessor();
    state.faceTracker = new FaceTracker();
    state.audioAnalyzer = new AudioAnalyzer();

    await state.audioAnalyzer.init(stream);
    // Non-blocking background MediaPipe init so slow/blocked CDN never delays UI readiness
    state.faceTracker.init().catch(() => {});

    state.mediaReady = true;
    startTelemetryLoop();
    return true;
  } catch (err) {
    const message =
      err?.name === 'NotAllowedError'
        ? 'Доступ к камере или микрофону отклонён. Разрешите доступ в браузере и нажмите «Начать» ещё раз.'
        : err?.message || 'Не удалось подключить камеру и микрофон.';
    el.mediaErrorBanner.textContent = message;
    el.mediaErrorBanner.classList.remove('hidden');
    return false;
  }
}

function startTelemetryLoop() {
  if (state.rafId) cancelAnimationFrame(state.rafId);

  const tick = (now) => {
    state.rafId = requestAnimationFrame(tick);
    if (!state.mediaReady) return;

    // Strict <= 30 Hz throttle for video, rPPG, and YIN audio sampling
    if (now - state.lastFrameTs < 34) return;
    state.lastFrameTs = now;

    let faceRes = null;
    if (el.video.readyState >= 2 && state.faceTracker) {
      faceRes = state.faceTracker.analyzeVideoFrame(el.video, null, now);
    }

    if (faceRes) {
      // Reset rPPG buffer when tracking switches (e.g. fallback -> mediapipe) so ROIs never mix
      if (state.lastTrackingMode && faceRes.trackingMode !== state.lastTrackingMode) {
        state.rppg?.reset();
      }
      state.lastTrackingMode = faceRes.trackingMode;

      if (faceRes.faceDetected) {
        state.lastFaceSeenMs = now;
      } else if (state.lastFaceSeenMs > 0 && now - state.lastFaceSeenMs > 1500) {
        state.rppg?.reset();
        state.lastFaceSeenMs = 0;
      }
    }

    let rppgRes = state.rppg ? state.rppg.getState(now) : null;
    if (
      faceRes &&
      faceRes.faceDetected &&
      (faceRes.lightingScore ?? 0) >= 0.15 &&
      faceRes.foreheadRgb &&
      state.rppg
    ) {
      rppgRes = state.rppg.pushFrame(faceRes.foreheadRgb, now, faceRes.motionScore || 0);
    }

    const audioRes = state.audioAnalyzer ? state.audioAnalyzer.sample(now) : null;
    updateVideoPill(faceRes, rppgRes, audioRes);
  };

  state.rafId = requestAnimationFrame(tick);
}

function updateVideoPill(faceRes, rppgRes, audioRes) {
  if (faceRes?.faceDetected && rppgRes?.ready && rppgRes?.bpm) {
    el.videoPillBpm.textContent = `${Math.round(rppgRes.bpm)} уд/мин`;
  } else {
    el.videoPillBpm.textContent = '— уд/мин';
  }

  if (!faceRes) {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = 'Камера запускается';
    return;
  }

  if (audioRes?.isSpeaking) {
    el.videoPillDot.className = 'dot is-ok';
    el.videoPillState.textContent = 'Речь';
  } else if (!faceRes.faceDetected) {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = 'Наведите лицо';
  } else if (faceRes.lightingStatus === 'dark') {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = 'Мало света';
  } else if (faceRes.lightingStatus === 'bright') {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = 'Засвет';
  } else {
    el.videoPillDot.className = 'dot is-ok';
    el.videoPillState.textContent = 'Лицо в кадре';
  }
}

/* ==================== VIEW 2: CALIBRATION ==================== */
async function startCalibration() {
  if (!state.mediaReady) return;
  state.sessionToken += 1;
  stopSpeech();
  clearPostCaptureTimer();
  if (state.questionStage === 'recording' && state.audioAnalyzer) {
    await state.audioAnalyzer.stopQuestion().catch(() => {});
  }

  state.questionStage = 'idle';
  state.calibrator.reset();
  state.calibIndex = 0;
  state.calibBusy = false;

  setView('calibration');
  beginCalibrationQuestion(0);
}

function beginCalibrationQuestion(index) {
  state.calibIndex = index;
  const total = CALIBRATION_QUESTIONS.length;
  el.calibProgressText.textContent = `Калибровка ${index + 1} из ${total}`;
  el.calibProgressBar.style.width = `${Math.round(((index + 1) / total) * 100)}%`;
  el.calibQuestionText.textContent = CALIBRATION_QUESTIONS[index];
  el.btnCalibNext.textContent = index === total - 1 ? 'К вопросам' : 'Далее';
  el.btnCalibNext.disabled = false;

  const now = performance.now();
  state.rppg?.startWindow();
  state.faceTracker?.startWindow(now);
  state.audioAnalyzer?.startQuestion(now);
}

async function handleCalibrationNext() {
  if (state.calibBusy) return;
  state.calibBusy = true;
  el.btnCalibNext.disabled = true;

  try {
    const now = performance.now();
    const audioStop = state.audioAnalyzer ? await state.audioAnalyzer.stopQuestion() : { metrics: {} };
    const rppgMetrics = state.rppg ? state.rppg.getWindowMetrics() : {};
    const faceMetrics = state.faceTracker ? state.faceTracker.getWindowMetrics(now) : {};

    state.calibrator.addSample({
      rppg: rppgMetrics,
      audio: audioStop.metrics,
      face: faceMetrics,
    });

    if (state.calibIndex + 1 < CALIBRATION_QUESTIONS.length) {
      beginCalibrationQuestion(state.calibIndex + 1);
    } else {
      state.baseline = state.calibrator.computeBaseline();
      await prepareAndStartSession();
    }
  } finally {
    state.calibBusy = false;
  }
}

/* ==================== VIEW 3: SESSION ==================== */
async function prepareAndStartSession() {
  const token = ++state.sessionToken;
  el.sessionQuestionText.textContent = 'Подготавливаем вопросы...';
  el.sessionQuestionText.classList.add('is-placeholder');
  el.sessionQuestionHint.textContent = '';
  el.btnAskQuestion.classList.remove('hidden');
  el.btnAskQuestion.disabled = true;
  el.btnFinishAnswer.classList.add('hidden');
  el.btnNextQuestion.classList.add('hidden');
  el.btnOpenReport.classList.add('hidden');
  el.btnFinishEarly.classList.add('hidden');
  el.latestResultSlot.classList.add('hidden');
  el.latestResultSlot.innerHTML = '';

  revokeAnswerAudioUrls();
  state.answers = [];
  state.pendingAiPromises = [];
  state.sessionSummary = null;
  setView('session');

  let questions = [];
  if (state.mode === 'custom') {
    const parsed = parseCustomQuestions();
    if (parsed.length > 0) {
      questions = parsed;
    } else {
      const fetched = await fetchModeQuestions('custom', el.customTopicInput.value.trim());
      questions = fetched.questions;
    }
  } else {
    const fetched = await fetchModeQuestions(state.mode);
    questions = fetched.questions;
  }

  if (token !== state.sessionToken || state.view !== 'session') return;
  state.questions = questions;
  state.questionIndex = 0;
  renderCurrentSessionQuestion();
}

function renderCurrentSessionQuestion() {
  const total = state.questions.length;
  const idx = state.questionIndex;
  const q = state.questions[idx];
  if (!q) return;

  stopSpeech();
  state.questionStage = 'idle';
  el.sessionProgressText.textContent = `Вопрос ${idx + 1} из ${total}`;
  el.sessionProgressBar.style.width = `${Math.round((idx / Math.max(1, total)) * 100)}%`;

  // Preserve latency parity: keep question text hidden until «Задать вопрос»
  el.sessionQuestionText.textContent = 'Нажмите «Задать вопрос»';
  el.sessionQuestionText.classList.add('is-placeholder');
  el.sessionQuestionHint.textContent = q.hint || '';

  el.postCaptureBox.classList.add('hidden');
  el.btnAskQuestion.classList.remove('hidden');
  el.btnAskQuestion.disabled = false;
  el.btnFinishAnswer.classList.add('hidden');
  el.btnFinishAnswer.disabled = true;
  el.btnNextQuestion.classList.add('hidden');
  el.btnOpenReport.classList.add('hidden');
  el.btnFinishEarly.classList.toggle('hidden', state.answers.length === 0);
  hideRecPill();
}

function beginQuestionRecording() {
  if (state.view !== 'session') return;
  state.questionStage = 'recording';
  const now = performance.now();

  state.rppg?.startWindow();
  state.faceTracker?.startWindow(now);
  state.audioAnalyzer?.startQuestion(now);

  el.btnFinishAnswer.classList.remove('hidden');
  el.btnFinishAnswer.disabled = false;
  el.btnFinishAnswer.textContent = 'Ответ завершён';
  showRecPill('Запись', false);
}

function handleAskQuestion() {
  if (state.questionStage !== 'idle') return;
  const q = state.questions[state.questionIndex];
  if (!q) return;

  el.sessionQuestionText.textContent = q.text;
  el.sessionQuestionText.classList.remove('is-placeholder');
  el.btnAskQuestion.classList.add('hidden');
  el.latestResultSlot.classList.add('hidden');

  if (state.ttsEnabled && typeof window.speechSynthesis !== 'undefined') {
    state.questionStage = 'speaking';
    el.btnFinishAnswer.classList.remove('hidden');
    el.btnFinishAnswer.disabled = true;
    el.btnFinishAnswer.textContent = 'Озвучиваю...';
    showRecPill('Озвучивание', true);

    speakRussianThen(q.text, () => {
      if (state.questionStage === 'speaking') {
        beginQuestionRecording();
      }
    });
  } else {
    beginQuestionRecording();
  }
}

function clearPostCaptureTimer() {
  if (state.postCaptureTimer) {
    clearInterval(state.postCaptureTimer);
    state.postCaptureTimer = null;
  }
}

async function handleFinishAnswer() {
  if (state.questionStage !== 'recording') return;
  const token = state.sessionToken;
  state.questionStage = 'post_capture';
  el.btnFinishAnswer.disabled = true;
  el.btnFinishAnswer.classList.add('hidden');
  stopSpeech();

  const stopTs = performance.now();
  const audioStop = state.audioAnalyzer
    ? await state.audioAnalyzer.stopQuestion()
    : { audio: { blob: null, base64: '', mimeType: '', durationMs: 0 }, metrics: {} };

  // Abort cleanly if user navigated away or reset while stopQuestion() was awaiting
  if (token !== state.sessionToken || state.view !== 'session') return;

  state.rppg?.markPostAnswer();
  state.faceTracker?.markPostAnswer(stopTs);

  state.postCaptureStartMs = performance.now();
  el.postCaptureBox.classList.remove('hidden');
  el.postCaptureBar.style.width = '0%';
  el.postCaptureSec.textContent = '3.0 с';
  el.postCaptureText.textContent = 'Считываем отклик...';
  showRecPill('Отклик 3.0 с', true);

  clearPostCaptureTimer();
  state.postCaptureTimer = setInterval(() => {
    if (token !== state.sessionToken || state.view !== 'session') {
      clearPostCaptureTimer();
      return;
    }
    const elapsed = performance.now() - state.postCaptureStartMs;
    const remainingMs = Math.max(0, POST_ANSWER_CAPTURE_MS - elapsed);
    const remainingSec = (remainingMs / 1000).toFixed(1);
    const pct = Math.min(100, (elapsed / POST_ANSWER_CAPTURE_MS) * 100);

    el.postCaptureBar.style.width = `${pct.toFixed(1)}%`;
    el.postCaptureSec.textContent = `${remainingSec} с`;
    showRecPill(`Отклик ${remainingSec} с`, true);

    if (remainingMs <= 0) {
      clearPostCaptureTimer();
      finalizeAnswerCapture(audioStop, token);
    }
  }, 60);
}

function finalizeAnswerCapture(audioStop, token) {
  if (token !== state.sessionToken || state.view !== 'session') return;
  const qIndex = state.questionIndex;
  const q = state.questions[qIndex];
  if (!q) return;
  const now = performance.now();

  const rppgMetrics = state.rppg ? state.rppg.getWindowMetrics() : {};
  const faceMetrics = state.faceTracker ? state.faceTracker.getWindowMetrics(now) : {};
  const audioMetrics = audioStop?.metrics || {};
  const telemetry = { rppg: rppgMetrics, audio: audioMetrics, face: faceMetrics };

  const localAssessment = computeStressAssessment(state.baseline, telemetry, null);

  let audioUrl = null;
  if (audioStop?.audio?.blob && audioStop.audio.blob.size > 0) {
    audioUrl = URL.createObjectURL(audioStop.audio.blob);
  }

  const record = {
    id: `ans-${qIndex}-${Date.now()}`,
    questionIndex: qIndex,
    question: q.text,
    category: q.category || `Вопрос ${qIndex + 1}`,
    telemetry,
    audioUrl,
    assessment: localAssessment,
    aiStatus: 'pending',
    aiAnalysis: null,
    transcript: audioMetrics.liveTranscript || '',
  };

  state.answers.push(record);
  state.questionStage = 'completed';

  el.postCaptureBox.classList.add('hidden');
  hideRecPill();

  const total = Math.max(1, state.questions.length);
  el.sessionProgressBar.style.width = `${Math.round((state.answers.length / total) * 100)}%`;

  if (qIndex + 1 < state.questions.length) {
    el.btnNextQuestion.classList.remove('hidden');
    el.btnFinishEarly.classList.remove('hidden');
  } else {
    el.btnOpenReport.classList.remove('hidden');
    el.btnFinishEarly.classList.add('hidden');
  }

  renderLatestResultCard(record);

  const aiPromise = runGeminiAnswerAnalysis(record, audioStop?.audio || null, token);
  state.pendingAiPromises.push(aiPromise);
}

async function runGeminiAnswerAnalysis(record, audioPayload, token) {
  try {
    const previousQA = state.answers
      .filter((a) => a.questionIndex < record.questionIndex)
      .map((a) => ({
        question: a.question,
        transcript: a.transcript || a.aiAnalysis?.transcript || '',
        stressScore: a.assessment?.stressScore ?? 0,
      }));

    const body = {
      question: record.question,
      questionIndex: record.questionIndex,
      mode: state.mode,
      baseline: state.baseline,
      telemetry: record.telemetry,
      previousQA,
      clientTranscript: record.transcript || undefined,
    };

    if (audioPayload?.base64 && audioPayload.base64.length > 0) {
      body.audioBase64 = audioPayload.base64;
      body.audioMimeType = audioPayload.mimeType || 'audio/webm';
    }

    const res = await fetch('/api/analyze-answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const aiAnalysis = await res.json();

    record.aiAnalysis = aiAnalysis;
    record.aiStatus = 'done';
    if (aiAnalysis.transcript) {
      record.transcript = aiAnalysis.transcript;
    }

    record.assessment = computeStressAssessment(state.baseline, record.telemetry, aiAnalysis);
  } catch {
    record.aiStatus = 'error';
  }

  if (token !== state.sessionToken) return;

  // Update inline result card if it's still showing this record
  const currentLatest = state.answers[state.answers.length - 1];
  if (state.view === 'session' && currentLatest && currentLatest.id === record.id) {
    renderLatestResultCard(record);
  }
  if (state.view === 'report') {
    renderReportStructure();
  }
}

function renderLatestResultCard(record) {
  const existingDetails = el.latestResultSlot.querySelector('details');
  const wasOpen = Boolean(existingDetails && existingDetails.open);

  const a = record.assessment;
  const tone = getToneClass(a.stressScore);
  const triggers = Array.isArray(a.triggers) ? a.triggers.slice(0, 3) : [];
  const ch = a.channelScores || {};

  const reasonsHtml = triggers.length
    ? `<div class="reason-tags">${triggers
        .map(
          (t) => `<span class="reason-tag sev-${escapeHtml(t.severity || 'low')}">
            <span>${escapeHtml(t.title)}</span>
            ${t.deltaText ? `<span class="reason-delta">${escapeHtml(t.deltaText)}</span>` : ''}
          </span>`
        )
        .join('')}</div>`
    : '<div class="reason-tags"><span class="reason-tag">Показатели в пределах личной нормы</span></div>';

  let summaryHtml = '';
  if (record.aiStatus === 'pending') {
    summaryHtml = '<div class="skeleton"></div><div class="skeleton short"></div>';
  } else if (record.aiStatus === 'done' && record.aiAnalysis) {
    const ai = record.aiAnalysis;
    summaryHtml = `
      ${ai.aiSummary ? `<p class="result-summary">${escapeHtml(ai.aiSummary)}</p>` : ''}
      ${ai.contradictionNote ? `<p class="contradiction-box">Противоречие: ${escapeHtml(ai.contradictionNote)}</p>` : ''}
    `;
  } else {
    summaryHtml = '<p class="result-summary">Показана локальная оценка по камере и голосу.</p>';
  }

  const channelItems = [
    { label: 'Пульс', val: ch.rppg },
    { label: 'Голос', val: ch.voice },
    { label: 'Мимика', val: ch.face },
    { label: 'Речь AI', val: ch.ai },
  ]
    .map((c) => {
      const text = typeof c.val === 'number' && Number.isFinite(c.val) ? Math.round(c.val) : '—';
      return `<div class="channel-item"><span class="channel-label">${c.label}</span><span class="channel-val">${text}</span></div>`;
    })
    .join('');

  const ai = record.aiAnalysis;
  const transcriptText = ai?.transcript || record.transcript;
  const markers = Array.isArray(ai?.verbalMarkers) ? ai.verbalMarkers : [];

  el.latestResultSlot.innerHTML = `
    <article class="result-card ${tone}" id="card-${escapeHtml(record.id)}">
      <div class="result-head">
        <div class="result-score-wrap">
          <span class="result-score">${Math.round(a.stressScore)}</span>
          <span class="result-score-max">/ 100</span>
        </div>
        <span class="status-pill">${escapeHtml(capitalize(a.label))}</span>
      </div>
      ${reasonsHtml}
      ${summaryHtml}
      <details class="details-box" ${wasOpen ? 'open' : ''}>
        <summary class="details-summary">
          <span>Подробнее</span>
          <svg class="details-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div class="details-content">
          <div class="channels-grid">${channelItems}</div>
          ${transcriptText ? `<p class="transcript-quote">«${escapeHtml(transcriptText)}»</p>` : ''}
          ${
            markers.length
              ? `<div class="markers-row">${markers.map((m) => `<span class="marker-chip">${escapeHtml(m)}</span>`).join('')}</div>`
              : ''
          }
          ${
            record.audioUrl
              ? `<audio class="audio-player" controls preload="metadata" src="${escapeHtml(record.audioUrl)}"></audio>`
              : ''
          }
        </div>
      </details>
    </article>
  `;
  el.latestResultSlot.classList.remove('hidden');
}

/* ==================== VIEW 4: SUMMARY REPORT ==================== */
async function openReport() {
  if (!state.answers.length) return;
  stopSpeech();
  clearPostCaptureTimer();
  if (state.questionStage === 'recording' && state.audioAnalyzer) {
    await state.audioAnalyzer.stopQuestion().catch(() => {});
  }
  state.questionStage = 'idle';
  setView('report');

  renderReportStructure();

  if (state.pendingAiPromises.length > 0) {
    await Promise.race([
      Promise.allSettled(state.pendingAiPromises),
      new Promise((resolve) => setTimeout(resolve, 9000)),
    ]);
    renderReportStructure();
  }

  await fetchAndRenderSessionSummary();
}

function getPeakAnswerIndex() {
  if (!state.answers.length) return 0;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < state.answers.length; i++) {
    const score = state.answers[i].assessment?.stressScore ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function renderReportStructure(peakOverrideIndex = null) {
  const peakIdx =
    typeof peakOverrideIndex === 'number' &&
    peakOverrideIndex >= 0 &&
    peakOverrideIndex < state.answers.length
      ? peakOverrideIndex
      : getPeakAnswerIndex();

  const peakAnswer = state.answers[peakIdx];
  const peakScore = peakAnswer ? Math.round(peakAnswer.assessment?.stressScore ?? 0) : 0;

  // Hero highlight card (guard number_test suspect on >= 3 answers and >= 8pt lead over runner-up)
  const sortedScores = state.answers
    .map((a) => a.assessment?.stressScore ?? 0)
    .sort((x, y) => y - x);
  const hasEnoughForComparison = state.answers.length >= 3;
  const peakLead = sortedScores.length >= 2 ? sortedScores[0] - sortedScores[1] : 0;
  const hasDistinctPeak = hasEnoughForComparison && peakLead >= 8;
  const validatedSummarySecret = hasEnoughForComparison
    ? state.sessionSummary?.suspectedSecret || null
    : null;

  if (state.mode === 'number_test') {
    if (!hasEnoughForComparison) {
      el.reportHeroCard.classList.remove('is-highlight');
      el.reportHeroKicker.textContent = 'Тест «Загадай число 1–5»';
      el.reportHeroTitle.textContent = 'Недостаточно данных для сравнения';
      el.reportHeroDesc.textContent =
        'Ответьте минимум на 3 вопроса серии, чтобы сравнить отклики между числами.';
    } else if (validatedSummarySecret) {
      el.reportHeroCard.classList.add('is-highlight');
      el.reportHeroKicker.textContent = 'Наиболее вероятный отклик';
      el.reportHeroTitle.textContent = validatedSummarySecret;
      el.reportHeroDesc.textContent = peakAnswer
        ? `Пик реакции на вопросе «${peakAnswer.question}» (${peakScore}/100).`
        : '';
    } else if (hasDistinctPeak && peakAnswer) {
      el.reportHeroCard.classList.add('is-highlight');
      el.reportHeroKicker.textContent = 'Наиболее вероятный отклик';
      el.reportHeroTitle.textContent = peakAnswer.category || `Вопрос ${peakIdx + 1}`;
      el.reportHeroDesc.textContent = `Максимальное отклонение от нормы (${peakScore}/100) на вопросе «${peakAnswer.question}».`;
    } else {
      el.reportHeroCard.classList.remove('is-highlight');
      el.reportHeroKicker.textContent = 'Тест «Загадай число 1–5»';
      el.reportHeroTitle.textContent = 'Отклики неразличимы';
      el.reportHeroDesc.textContent = `Максимальный индекс (${peakScore}/100) слишком близок к остальным ответам, чтобы выделить одно число.`;
    }
  } else if (validatedSummarySecret) {
    el.reportHeroCard.classList.add('is-highlight');
    el.reportHeroKicker.textContent = 'Наиболее вероятный отклик';
    el.reportHeroTitle.textContent = validatedSummarySecret;
    el.reportHeroDesc.textContent = peakAnswer
      ? `Пик реакции на вопросе «${peakAnswer.question}» (${peakScore}/100).`
      : '';
  } else if (peakAnswer) {
    el.reportHeroCard.classList.toggle('is-highlight', peakScore >= 55);
    el.reportHeroKicker.textContent = `Пик напряжения — ${peakScore} / 100`;
    el.reportHeroTitle.textContent = peakAnswer.question;
    el.reportHeroDesc.textContent = `${capitalize(peakAnswer.assessment?.label || '')}. Нажмите на столбец ниже, чтобы посмотреть детали.`;
  }

  el.reportPeakMeta.textContent = peakAnswer ? `Пик: В${peakIdx + 1} (${peakScore})` : '';

  // Minimalist interactive bar chart
  el.reportChart.innerHTML = state.answers
    .map((ans, idx) => {
      const score = Math.round(ans.assessment?.stressScore ?? 0);
      const tone = getToneClass(score);
      const isPeak = idx === peakIdx;
      const heightPct = Math.max(10, Math.min(100, score));
      return `
        <button type="button" class="bar-col ${isPeak ? 'is-peak' : ''}" data-idx="${idx}" aria-label="Вопрос ${idx + 1}: ${score} из 100">
          <span class="bar-score">${score}</span>
          <span class="bar-track">
            <span class="bar-fill ${tone}" style="height:${heightPct}%"></span>
          </span>
          <span class="bar-label">В${idx + 1}</span>
        </button>
      `;
    })
    .join('');

  el.reportChart.querySelectorAll('.bar-col').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(`report-detail-${btn.dataset.idx}`);
      if (target) {
        target.open = true;
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });

  // Collapsible per-question list
  el.reportBreakdownList.innerHTML = state.answers
    .map((ans, idx) => {
      const score = Math.round(ans.assessment?.stressScore ?? 0);
      const tone = getToneClass(score);
      const isPeak = idx === peakIdx;
      const triggers = (ans.assessment?.triggers || []).slice(0, 4);
      const ai = ans.aiAnalysis;
      const transcriptText = ai?.transcript || ans.transcript;

      return `
        <details class="breakdown-item ${isPeak ? 'is-peak' : ''}" id="report-detail-${idx}" ${isPeak ? 'open' : ''}>
          <summary class="breakdown-summary">
            <div class="breakdown-left">
              <span class="breakdown-num">В${idx + 1}</span>
              <span class="breakdown-q">${escapeHtml(ans.question)}</span>
            </div>
            <span class="breakdown-score ${tone}">${score}</span>
          </summary>
          <div class="breakdown-body">
            <div class="reason-tags">
              ${
                triggers.length
                  ? triggers
                      .map(
                        (t) => `<span class="reason-tag sev-${escapeHtml(t.severity || 'low')}">
                          <span>${escapeHtml(t.title)}</span>
                          ${t.deltaText ? `<span class="reason-delta">${escapeHtml(t.deltaText)}</span>` : ''}
                        </span>`
                      )
                      .join('')
                  : '<span class="reason-tag">Показатели в пределах нормы</span>'
              }
            </div>
            ${transcriptText ? `<p class="transcript-quote">«${escapeHtml(transcriptText)}»</p>` : ''}
            ${ai?.aiSummary ? `<p class="result-summary">${escapeHtml(ai.aiSummary)}</p>` : ''}
            ${
              ai?.contradictionNote
                ? `<p class="contradiction-box">Противоречие: ${escapeHtml(ai.contradictionNote)}</p>`
                : ''
            }
            ${
              ans.audioUrl
                ? `<audio class="audio-player" controls preload="metadata" src="${escapeHtml(ans.audioUrl)}"></audio>`
                : ''
            }
          </div>
        </details>
      `;
    })
    .join('');
}

async function fetchAndRenderSessionSummary() {
  const token = state.sessionToken;
  el.reportAiStatus.textContent = 'Анализ...';
  el.reportSummaryBody.innerHTML = '<div class="skeleton"></div><div class="skeleton short"></div>';
  el.reportPatternsList.classList.add('hidden');

  try {
    const payload = {
      mode: state.mode,
      baseline: state.baseline,
      answers: state.answers.map((a) => ({
        question: a.question,
        transcript: a.transcript || a.aiAnalysis?.transcript || '',
        stressScore: a.assessment?.stressScore ?? 0,
        telemetry: a.telemetry,
        aiAnalysis: a.aiAnalysis,
      })),
    };

    const res = await fetch('/api/session-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const summary = await res.json();
    if (token !== state.sessionToken || state.view !== 'report') return;
    state.sessionSummary = summary;

    el.reportAiStatus.textContent = summary.fallback ? 'Локально' : summary.modelUsed || 'Gemini AI';
    el.reportSummaryBody.textContent = summary.overallSummary || 'Сводка готова.';

    if (Array.isArray(summary.keyPatterns) && summary.keyPatterns.length > 0) {
      el.reportPatternsList.innerHTML = summary.keyPatterns
        .map((p) => `<li>${escapeHtml(p)}</li>`)
        .join('');
      el.reportPatternsList.classList.remove('hidden');
    }

    if (summary.disclaimer) {
      el.reportDisclaimer.textContent = summary.disclaimer;
    }

    renderReportStructure(
      typeof summary.peakQuestionIndex === 'number' ? summary.peakQuestionIndex : null
    );
  } catch {
    if (token !== state.sessionToken || state.view !== 'report') return;
    el.reportAiStatus.textContent = 'Локально';
    const peakIdx = getPeakAnswerIndex();
    const peak = state.answers[peakIdx];
    el.reportSummaryBody.textContent = peak
      ? `Максимальный индекс стресса зафиксирован на вопросе ${peakIdx + 1} («${peak.question}») — ${Math.round(peak.assessment.stressScore)}/100.`
      : 'Сессия завершена.';
  }
}

function revokeAnswerAudioUrls() {
  for (const ans of state.answers) {
    if (ans.audioUrl) {
      try {
        URL.revokeObjectURL(ans.audioUrl);
      } catch {
        // ignore
      }
    }
  }
}

async function resetToStart() {
  state.sessionToken += 1;
  stopSpeech();
  clearPostCaptureTimer();
  if (state.view === 'calibration' || state.questionStage === 'recording') {
    await state.audioAnalyzer?.stopQuestion().catch(() => {});
  }
  revokeAnswerAudioUrls();
  state.answers = [];
  state.pendingAiPromises = [];
  state.sessionSummary = null;
  state.questions = [];
  state.questionIndex = 0;
  state.questionStage = 'idle';
  setView('start');
}

/* ==================== EVENT BINDINGS ==================== */
function bindEvents() {
  // Brand home link
  el.btnBrandHome.addEventListener('click', () => {
    if (state.view !== 'start') {
      resetToStart();
    }
  });

  // Mode cards
  el.modeGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    const mode = card.dataset.mode;
    if (!mode || !MODE_META[mode]) return;

    state.mode = mode;
    el.modeGrid.querySelectorAll('.mode-card').forEach((btn) => {
      const selected = btn.dataset.mode === mode;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    el.customDrawer.classList.toggle('hidden', mode !== 'custom');
    el.modeTip.textContent = MODE_META[mode].tip;
  });

  // Generate custom questions
  el.btnGenerateCustom.addEventListener('click', async () => {
    const topic = el.customTopicInput.value.trim();
    el.btnGenerateCustom.disabled = true;
    el.customGenStatus.textContent = 'Генерируем вопросы...';
    try {
      const data = await fetchModeQuestions('custom', topic);
      el.customTextarea.value = data.questions.map((q) => q.text).join('\n');
      el.customGenStatus.textContent =
        data.source === 'gemini'
          ? `Готово: ${data.questions.length} вопросов`
          : `Загружено ${data.questions.length} базовых вопросов`;
    } finally {
      el.btnGenerateCustom.disabled = false;
    }
  });

  // Single primary Start button: activates camera + mic and goes straight into Calibration
  el.btnStart.addEventListener('click', async () => {
    el.btnStart.disabled = true;
    el.btnStart.textContent = state.mediaReady ? 'Запуск...' : 'Подключаем камеру...';
    try {
      const ok = await ensureMediaReady();
      if (ok) {
        await startCalibration();
      }
    } finally {
      el.btnStart.disabled = false;
      el.btnStart.textContent = 'Начать';
    }
  });

  // Calibration controls
  el.btnCalibBack.addEventListener('click', resetToStart);
  el.btnCalibNext.addEventListener('click', handleCalibrationNext);

  // TTS toggle icon button
  el.btnToggleTts.addEventListener('click', () => {
    state.ttsEnabled = !state.ttsEnabled;
    el.btnToggleTts.setAttribute('aria-pressed', String(state.ttsEnabled));
    if (!state.ttsEnabled) {
      stopSpeech();
      if (state.questionStage === 'speaking') {
        beginQuestionRecording();
      }
    }
  });

  // Session controls
  el.btnAskQuestion.addEventListener('click', handleAskQuestion);
  el.btnFinishAnswer.addEventListener('click', handleFinishAnswer);
  el.btnNextQuestion.addEventListener('click', () => {
    if (state.questionIndex + 1 < state.questions.length) {
      state.questionIndex += 1;
      renderCurrentSessionQuestion();
    }
  });
  el.btnOpenReport.addEventListener('click', openReport);
  el.btnFinishEarly.addEventListener('click', openReport);

  // Report controls
  el.btnNewSession.addEventListener('click', resetToStart);
  el.btnRecalibrateReport.addEventListener('click', async () => {
    const ok = await ensureMediaReady();
    if (ok) {
      await startCalibration();
    }
  });

  // Method modal
  const closeModal = () => el.methodModal.classList.add('hidden');
  el.btnOpenMethod.addEventListener('click', () => el.methodModal.classList.remove('hidden'));
  el.btnCloseMethod.addEventListener('click', closeModal);
  el.btnCloseMethodOk.addEventListener('click', closeModal);
  el.methodModal.addEventListener('click', (e) => {
    if (e.target === el.methodModal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.methodModal.classList.contains('hidden')) {
      closeModal();
    }
  });
}

window.addEventListener('beforeunload', () => {
  if (state.rafId) cancelAnimationFrame(state.rafId);
  clearPostCaptureTimer();
  stopSpeech();
  revokeAnswerAudioUrls();
  state.audioAnalyzer?.dispose();
  state.faceTracker?.dispose();
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
  }
});

// Boot
bindEvents();
setView('start');
checkBackendHealth();
