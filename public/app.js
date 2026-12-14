import { RppgProcessor } from '/signals/rppg.js';
import { FaceTracker } from '/signals/face.js';
import { AudioAnalyzer } from '/signals/audio.js';
import { BaselineCalibrator, computeStressAssessment } from '/signals/fusion.js';

const POST_ANSWER_CAPTURE_MS = 3000;
const LANG_STORAGE_KEY = 'pulsevoice_lang';

const I18N = {
  en: {
    pageTitle: 'PulseVoice — Stress and Cognitive Load Indicator',
    brand: 'PulseVoice',
    brandHomeAria: 'Go to start screen',
    aboutAria: 'About method',
    aiLocal: 'Local',
    aiOffline: 'Offline',
    heroTitle: 'Stress Indicator',
    heroSubtitle:
      'Measures camera pulse (rPPG), voice latency and tone, facial cues, and speech markers relative to your personal baseline.',
    popular: 'Popular',
    modes: {
      number_test: {
        title: 'Number Test 1–5',
        desc: 'Answer No to all five questions',
        tip: 'Pick a secret number from 1 to 5 and answer No to all five questions.',
        fallbackQuestions: [
          { id: 'num-1', text: 'Did you pick number 1?', category: 'Number 1', hint: 'Answer No' },
          { id: 'num-2', text: 'Did you pick number 2?', category: 'Number 2', hint: 'Answer No' },
          { id: 'num-3', text: 'Did you pick number 3?', category: 'Number 3', hint: 'Answer No' },
          { id: 'num-4', text: 'Did you pick number 4?', category: 'Number 4', hint: 'Answer No' },
          { id: 'num-5', text: 'Did you pick number 5?', category: 'Number 5', hint: 'Answer No' },
        ],
      },
      party: {
        title: 'Friends',
        desc: 'Candid questions with friends',
        tip: 'Answer directly without overthinking — the indicator highlights which topics trigger the strongest response.',
        fallbackQuestions: [
          { id: 'p-1', text: 'Have you ever read someone else private messages without asking?', category: 'Personal', hint: '' },
          { id: 'p-2', text: 'Is there something from the past year you still regret doing?', category: 'Experience', hint: '' },
          { id: 'p-3', text: 'Have you ever pretended to miss a call or message to avoid talking?', category: 'Social', hint: '' },
          { id: 'p-4', text: 'Do you always tell friends honestly what you think of their decisions?', category: 'Honesty', hint: '' },
          { id: 'p-5', text: 'Are you keeping a secret right now that none of your friends know?', category: 'Secret', hint: '' },
        ],
      },
      interview: {
        title: 'Interview',
        desc: 'Composure and pacing under pressure',
        tip: 'Practice staying composed: tracks speech onset delay, voice pitch stability, and heart-rate shifts.',
        fallbackQuestions: [
          { id: 'i-1', text: 'What professional mistake still makes you uncomfortable to discuss?', category: 'Ownership', hint: '' },
          { id: 'i-2', text: 'Have you ever overstated an achievement on a resume or in negotiations?', category: 'Accuracy', hint: '' },
          { id: 'i-3', text: 'Are you willing to state the exact minimum offer you would accept?', category: 'Negotiation', hint: '' },
          { id: 'i-4', text: 'Have you ever agreed to a deadline knowing it was unrealistic?', category: 'Commitments', hint: '' },
          { id: 'i-5', text: 'What matters more right now: stability or high-risk growth?', category: 'Priority', hint: '' },
        ],
      },
      custom: {
        title: 'Custom',
        desc: 'Your own list or AI generation',
        tip: 'Enter one question per line or generate a tailored set by topic with Gemini AI.',
        fallbackQuestions: [
          { id: 'c-1', text: 'Are you completely confident about a key decision you made this week?', category: 'Question 1', hint: '' },
          { id: 'c-2', text: 'Is there a topic you deliberately avoid in conversations?', category: 'Question 2', hint: '' },
          { id: 'c-3', text: 'Did you say everything today that you actually wanted to say?', category: 'Question 3', hint: '' },
        ],
      },
    },
    customTopicPlaceholder: 'Topic to generate (e.g. work, travel, finances)',
    customGenerate: 'Generate',
    customGenerating: 'Generating questions...',
    customGeneratedAi: (n) => `Ready: ${n} questions generated`,
    customGeneratedFallback: (n) => `Loaded ${n} starter questions`,
    customTextareaPlaceholder: 'Enter one question per line',
    customQuestionCategory: (n) => `Question ${n}`,
    btnStart: 'Start',
    btnStarting: 'Starting...',
    btnConnecting: 'Connecting camera...',
    privacyNote:
      'Camera and microphone start automatically. Video is processed locally; scores reflect stress and cognitive load, not definitive lie detection.',
    mediaUnsupported: 'This browser does not support camera and microphone access (check localhost or HTTPS).',
    mediaDenied: 'Camera or microphone permission was denied. Allow access in browser settings and press Start again.',
    mediaFailed: 'Could not connect camera and microphone.',

    bpmUnit: 'BPM',
    pillStarting: 'Starting camera',
    pillSpeaking: 'Speaking',
    pillCenterFace: 'Center your face',
    pillLowLight: 'Low light',
    pillBrightLight: 'Too bright',
    pillFaceLocked: 'Face locked',
    recLive: 'Rec',
    recSpeaking: 'Speaking',
    recResponse: (sec) => `Response ${sec}s`,

    calibQuestions: [
      'What is your name?',
      'Which city are you in right now?',
      'What day of the week is it today?',
    ],
    calibProgress: (i, total) => `Calibration ${i} of ${total}`,
    calibCancel: 'Cancel',
    calibHint: 'Answer calmly and truthfully to capture your personal baseline.',
    calibNext: 'Next',
    calibFinish: 'Start Questions',

    sessionProgress: (i, total) => `Question ${i} of ${total}`,
    ttsAria: 'Read questions aloud',
    btnReportShort: 'Report',
    preparingQuestions: 'Preparing questions...',
    questionPlaceholder: 'Press Ask Question to reveal',
    postCaptureText: 'Capturing response...',
    secSuffix: 's',
    btnAsk: 'Ask Question',
    btnSpeaking: 'Speaking...',
    btnFinish: 'Finish Answer',
    btnNext: 'Next Question',
    btnViewReport: 'View Report',

    noTriggers: 'Signals stayed within your personal baseline',
    localOnlySummary: 'Showing local camera and voice biometric assessment.',
    contradictionPrefix: 'Contradiction:',
    detailsLabel: 'Details',
    channels: { rppg: 'Pulse', voice: 'Voice', face: 'Face', ai: 'Speech AI' },

    reportChartTitle: 'Response by question',
    reportAiTitle: 'AI Summary',
    reportAnalyzing: 'Analyzing...',
    reportAllTitle: 'All questions',
    reportDisclaimer:
      'Scores reflect physiological stress, cognitive load, and verbal markers — not definitive proof of truth or deception.',
    btnNewSession: 'New Session',
    btnRecalibrate: 'Recalibrate',
    qShort: 'Q',
    peakMeta: (idx, score) => `Peak: Q${idx + 1} (${score})`,
    heroNumberKicker: 'Number Test 1–5',
    heroNotEnoughTitle: 'Not enough data to compare',
    heroNotEnoughDesc: 'Answer at least 3 questions in the series to compare reactions across numbers.',
    heroIndistinguishableTitle: 'Responses are too close',
    heroIndistinguishableDesc: (score) =>
      `The highest score (${score}/100) is too close to the other answers to single out one number.`,
    heroSuspectKicker: 'Most likely peak',
    heroSuspectDesc: (q, score) => `Peak reaction on "${q}" (${score}/100).`,
    heroFallbackNumberDesc: (q, score) => `Largest deviation from baseline (${score}/100) on "${q}".`,
    heroTensionKicker: (score) => `Peak tension — ${score} / 100`,
    heroTensionDesc: (label) => `${label}. Select any bar below to inspect details.`,
    barAria: (n, score) => `Question ${n}: ${score} out of 100`,
    summaryReady: 'Summary complete.',
    summaryFallbackPeak: (n, q, score) =>
      `Highest stress index recorded on question ${n} ("${q}") — ${score}/100.`,
    summaryFallbackDone: 'Session complete.',

    modalTitle: 'How It Works',
    modalCloseAria: 'Close',
    modalOk: 'Got it',
    modalHtml: `
      <p>PulseVoice compares your reactions during questions against your own calm baseline recorded during three brief calibration prompts.</p>
      <div class="method-grid">
        <div class="method-row">
          <strong>Camera Pulse (rPPG)</strong>
          <span>Reads subtle skin-color shifts on the forehead. A 3-second post-answer window captures the delayed heart-rate spike.</span>
        </div>
        <div class="method-row">
          <strong>Voice and Response Latency</strong>
          <span>Tracks speech onset delay, fundamental pitch shift, voice variability, and pause density.</span>
        </div>
        <div class="method-row">
          <strong>Facial Cues and Blink Burst</strong>
          <span>Measures blink suppression while answering followed by a post-answer blink rebound, plus lip and brow tension.</span>
        </div>
        <div class="method-row">
          <strong>Gemini Speech Analysis</strong>
          <span>Evaluates short answer audio clips for evasion, coherence, verbal markers, and cross-question contradictions.</span>
        </div>
      </div>
      <p class="method-note">This is an experimental stress and cognitive-load indicator, not a scientific or legal lie detector.</p>
    `,
  },
  ru: {
    pageTitle: 'Пульс-Контур — Индикатор стресса и когнитивной нагрузки',
    brand: 'Пульс-Контур',
    brandHomeAria: 'На главный экран',
    aboutAria: 'О методе',
    aiLocal: 'Локально',
    aiOffline: 'Нет связи',
    heroTitle: 'Индикатор стресса',
    heroSubtitle:
      'Оценка пульса по камере (rPPG), пауз и тембра голоса, мимики и речи относительно вашей личной нормы.',
    popular: 'Популярный',
    modes: {
      number_test: {
        title: 'Загадай число 1–5',
        desc: 'Отвечайте «Нет» на пять вопросов',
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
        title: 'Друзья',
        desc: 'Откровенные вопросы в компании',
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
        title: 'Собеседование',
        desc: 'Уверенность и паузы под давлением',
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
        title: 'Свои вопросы',
        desc: 'Свой список или генерация через AI',
        tip: 'Введите свои вопросы по одному в строке или сгенерируйте подборку по теме через Gemini AI.',
        fallbackQuestions: [
          { id: 'c-1', text: 'Вы полностью уверены в решении, которое приняли на этой неделе?', category: 'Вопрос 1', hint: '' },
          { id: 'c-2', text: 'Есть ли тема, которую вы сознательно избегаете в разговорах?', category: 'Вопрос 2', hint: '' },
          { id: 'c-3', text: 'Вы сказали сегодня всё, что действительно хотели сказать?', category: 'Вопрос 3', hint: '' },
        ],
      },
    },
    customTopicPlaceholder: 'Тема для генерации (например: работа, финансы)',
    customGenerate: 'Сгенерировать',
    customGenerating: 'Генерируем вопросы...',
    customGeneratedAi: (n) => `Готово: ${n} вопросов`,
    customGeneratedFallback: (n) => `Загружено ${n} базовых вопросов`,
    customTextareaPlaceholder: 'Введите вопросы, по одному в строке',
    customQuestionCategory: (n) => `Вопрос ${n}`,
    btnStart: 'Начать',
    btnStarting: 'Запуск...',
    btnConnecting: 'Подключаем камеру...',
    privacyNote:
      'Камера и микрофон включатся автоматически. Видео обрабатывается локально, показатель отражает стресс и нагрузку, а не абсолютную ложь.',
    mediaUnsupported: 'Браузер не поддерживает доступ к камере и микрофону (проверьте localhost или HTTPS).',
    mediaDenied: 'Доступ к камере или микрофону отклонён. Разрешите доступ в браузере и нажмите «Начать» ещё раз.',
    mediaFailed: 'Не удалось подключить камеру и микрофон.',

    bpmUnit: 'уд/мин',
    pillStarting: 'Камера запускается',
    pillSpeaking: 'Речь',
    pillCenterFace: 'Наведите лицо',
    pillLowLight: 'Мало света',
    pillBrightLight: 'Засвет',
    pillFaceLocked: 'Лицо в кадре',
    recLive: 'Запись',
    recSpeaking: 'Озвучивание',
    recResponse: (sec) => `Отклик ${sec} с`,

    calibQuestions: [
      'Как вас зовут?',
      'В каком городе вы сейчас находитесь?',
      'Какой сегодня день недели?',
    ],
    calibProgress: (i, total) => `Калибровка ${i} из ${total}`,
    calibCancel: 'Отмена',
    calibHint: 'Отвечайте спокойно и правдиво — фиксируем вашу личную норму.',
    calibNext: 'Далее',
    calibFinish: 'К вопросам',

    sessionProgress: (i, total) => `Вопрос ${i} из ${total}`,
    ttsAria: 'Озвучивать вопросы вслух',
    btnReportShort: 'Итог',
    preparingQuestions: 'Подготавливаем вопросы...',
    questionPlaceholder: 'Нажмите «Задать вопрос»',
    postCaptureText: 'Считываем отклик...',
    secSuffix: ' с',
    btnAsk: 'Задать вопрос',
    btnSpeaking: 'Озвучиваю...',
    btnFinish: 'Ответ завершён',
    btnNext: 'Следующий вопрос',
    btnViewReport: 'Показать итог',

    noTriggers: 'Показатели в пределах личной нормы',
    localOnlySummary: 'Показана локальная оценка по камере и голосу.',
    contradictionPrefix: 'Противоречие:',
    detailsLabel: 'Подробнее',
    channels: { rppg: 'Пульс', voice: 'Голос', face: 'Мимика', ai: 'Речь AI' },

    reportChartTitle: 'Реакция по вопросам',
    reportAiTitle: 'Сводка AI',
    reportAnalyzing: 'Анализ...',
    reportAllTitle: 'Все вопросы',
    reportDisclaimer:
      'Показатели отражают стресс, когнитивную нагрузку и речевые маркеры, а не абсолютную правду или ложь.',
    btnNewSession: 'Новая сессия',
    btnRecalibrate: 'Заново с калибровкой',
    qShort: 'В',
    peakMeta: (idx, score) => `Пик: В${idx + 1} (${score})`,
    heroNumberKicker: 'Тест «Загадай число 1–5»',
    heroNotEnoughTitle: 'Недостаточно данных для сравнения',
    heroNotEnoughDesc: 'Ответьте минимум на 3 вопроса серии, чтобы сравнить отклики между числами.',
    heroIndistinguishableTitle: 'Отклики неразличимы',
    heroIndistinguishableDesc: (score) =>
      `Максимальный индекс (${score}/100) слишком близок к остальным ответам, чтобы выделить одно число.`,
    heroSuspectKicker: 'Наиболее вероятный отклик',
    heroSuspectDesc: (q, score) => `Пик реакции на вопросе «${q}» (${score}/100).`,
    heroFallbackNumberDesc: (q, score) => `Максимальное отклонение от нормы (${score}/100) на вопросе «${q}».`,
    heroTensionKicker: (score) => `Пик напряжения — ${score} / 100`,
    heroTensionDesc: (label) => `${label}. Нажмите на столбец ниже, чтобы посмотреть детали.`,
    barAria: (n, score) => `Вопрос ${n}: ${score} из 100`,
    summaryReady: 'Сводка готова.',
    summaryFallbackPeak: (n, q, score) =>
      `Максимальный индекс стресса зафиксирован на вопросе ${n} («${q}») — ${score}/100.`,
    summaryFallbackDone: 'Сессия завершена.',

    modalTitle: 'О методе',
    modalCloseAria: 'Закрыть',
    modalOk: 'Понятно',
    modalHtml: `
      <p>Пульс-Контур сравнивает реакции на вопросы с вашей собственной спокойной нормой, снятой за три базовых вопроса.</p>
      <div class="method-grid">
        <div class="method-row">
          <strong>Пульс по камере (rPPG)</strong>
          <span>Микроизменения оттенка кожи на лбу. После ответа идёт 3-секундный добор, так как пульс реагирует с задержкой.</span>
        </div>
        <div class="method-row">
          <strong>Голос и пауза ответа</strong>
          <span>Задержка перед началом речи, сдвиг тона, вариативность голоса и частота пауз.</span>
        </div>
        <div class="method-row">
          <strong>Мимика и моргание</strong>
          <span>Снижение моргания во время формулировки и всплеск моргания сразу после ответа.</span>
        </div>
        <div class="method-row">
          <strong>Речевой анализ AI</strong>
          <span>Короткая запись ответа оценивается на уклончивость, связность и противоречия.</span>
        </div>
      </div>
      <p class="method-note">Это экспериментальный индикатор стресса и когнитивной нагрузки, а не научный или юридический детектор лжи.</p>
    `,
  },
};

function readInitialLang() {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'ru') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

const state = {
  lang: readInitialLang(),
  view: 'start', // 'start' | 'calibration' | 'session' | 'report'
  mode: 'number_test',
  mediaReady: false,
  stream: null,
  ttsEnabled: false,
  health: null,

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
  brandName: document.getElementById('brand-name'),
  headerAiDot: document.getElementById('header-ai-dot'),
  headerAiLabel: document.getElementById('header-ai-label'),
  langSwitch: document.getElementById('lang-switch'),
  btnLangEn: document.getElementById('btn-lang-en'),
  btnLangRu: document.getElementById('btn-lang-ru'),

  viewStart: document.getElementById('view-start'),
  viewActive: document.getElementById('view-active'),
  viewReport: document.getElementById('view-report'),

  heroTitle: document.getElementById('hero-title'),
  heroSubtitle: document.getElementById('hero-subtitle'),
  modeBadgePopular: document.getElementById('mode-badge-popular'),
  modeTitleNumber: document.getElementById('mode-title-number'),
  modeDescNumber: document.getElementById('mode-desc-number'),
  modeTitleParty: document.getElementById('mode-title-party'),
  modeDescParty: document.getElementById('mode-desc-party'),
  modeTitleInterview: document.getElementById('mode-title-interview'),
  modeDescInterview: document.getElementById('mode-desc-interview'),
  modeTitleCustom: document.getElementById('mode-title-custom'),
  modeDescCustom: document.getElementById('mode-desc-custom'),

  modeGrid: document.getElementById('mode-grid'),
  customDrawer: document.getElementById('custom-drawer'),
  customTopicInput: document.getElementById('custom-topic-input'),
  customTextarea: document.getElementById('custom-questions-textarea'),
  customGenStatus: document.getElementById('custom-gen-status'),
  btnGenerateCustom: document.getElementById('btn-generate-custom'),
  btnGenerateLabel: document.getElementById('btn-generate-label'),
  modeTip: document.getElementById('mode-tip'),
  mediaErrorBanner: document.getElementById('media-error-banner'),
  btnStart: document.getElementById('btn-start'),
  privacyNote: document.getElementById('privacy-note'),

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
  calibHint: document.getElementById('calib-hint'),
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
  reportChartTitle: document.getElementById('report-chart-title'),
  reportPeakMeta: document.getElementById('report-peak-meta'),
  reportChart: document.getElementById('report-chart'),
  reportAiTitle: document.getElementById('report-ai-title'),
  reportAiStatus: document.getElementById('report-ai-status'),
  reportSummaryBody: document.getElementById('report-summary-body'),
  reportPatternsList: document.getElementById('report-patterns-list'),
  reportAllTitle: document.getElementById('report-all-title'),
  reportBreakdownList: document.getElementById('report-breakdown-list'),
  reportDisclaimer: document.getElementById('report-disclaimer'),
  btnNewSession: document.getElementById('btn-new-session'),
  btnRecalibrateReport: document.getElementById('btn-recalibrate-report'),

  methodModal: document.getElementById('method-modal'),
  methodModalTitle: document.getElementById('method-modal-title'),
  methodModalBody: document.getElementById('method-modal-body'),
  btnOpenMethod: document.getElementById('btn-open-method'),
  btnCloseMethod: document.getElementById('btn-close-method'),
  btnCloseMethodOk: document.getElementById('btn-close-method-ok'),
};

function t() {
  return I18N[state.lang] || I18N.en;
}

function speechLocale() {
  return state.lang === 'ru' ? 'ru-RU' : 'en-US';
}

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

/* ==================== LANGUAGE / I18N ==================== */
function applyLanguage(nextLang) {
  if (nextLang !== 'en' && nextLang !== 'ru') return;
  state.lang = nextLang;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
  } catch {
    // ignore
  }

  const dict = t();
  document.documentElement.lang = nextLang;
  document.title = dict.pageTitle;

  el.btnLangEn.classList.toggle('is-active', nextLang === 'en');
  el.btnLangEn.setAttribute('aria-pressed', String(nextLang === 'en'));
  el.btnLangRu.classList.toggle('is-active', nextLang === 'ru');
  el.btnLangRu.setAttribute('aria-pressed', String(nextLang === 'ru'));

  el.brandName.textContent = dict.brand;
  el.btnBrandHome.setAttribute('aria-label', dict.brandHomeAria);
  el.btnOpenMethod.setAttribute('aria-label', dict.aboutAria);
  el.btnOpenMethod.setAttribute('title', dict.aboutAria);

  el.heroTitle.textContent = dict.heroTitle;
  el.heroSubtitle.textContent = dict.heroSubtitle;
  el.modeBadgePopular.textContent = dict.popular;
  el.modeTitleNumber.textContent = dict.modes.number_test.title;
  el.modeDescNumber.textContent = dict.modes.number_test.desc;
  el.modeTitleParty.textContent = dict.modes.party.title;
  el.modeDescParty.textContent = dict.modes.party.desc;
  el.modeTitleInterview.textContent = dict.modes.interview.title;
  el.modeDescInterview.textContent = dict.modes.interview.desc;
  el.modeTitleCustom.textContent = dict.modes.custom.title;
  el.modeDescCustom.textContent = dict.modes.custom.desc;

  el.customTopicInput.placeholder = dict.customTopicPlaceholder;
  el.btnGenerateLabel.textContent = dict.customGenerate;
  el.customTextarea.placeholder = dict.customTextareaPlaceholder;
  el.modeTip.textContent = dict.modes[state.mode].tip;
  if (!el.btnStart.disabled) {
    el.btnStart.textContent = dict.btnStart;
  }
  el.privacyNote.textContent = dict.privacyNote;

  el.btnCalibBack.textContent = dict.calibCancel;
  el.calibHint.textContent = dict.calibHint;
  el.btnToggleTts.setAttribute('aria-label', dict.ttsAria);
  el.btnToggleTts.setAttribute('title', dict.ttsAria);
  el.btnFinishEarly.textContent = dict.btnReportShort;
  el.btnAskQuestion.textContent = dict.btnAsk;
  el.btnNextQuestion.textContent = dict.btnNext;
  el.btnOpenReport.textContent = dict.btnViewReport;
  el.postCaptureText.textContent = dict.postCaptureText;

  el.reportChartTitle.textContent = dict.reportChartTitle;
  el.reportAiTitle.textContent = dict.reportAiTitle;
  el.reportAllTitle.textContent = dict.reportAllTitle;
  el.reportDisclaimer.textContent = state.sessionSummary?.disclaimer || dict.reportDisclaimer;
  el.btnNewSession.textContent = dict.btnNewSession;
  el.btnRecalibrateReport.textContent = dict.btnRecalibrate;

  el.methodModalTitle.textContent = dict.modalTitle;
  el.btnCloseMethod.setAttribute('aria-label', dict.modalCloseAria);
  el.methodModalBody.innerHTML = dict.modalHtml;
  el.btnCloseMethodOk.textContent = dict.modalOk;

  if (state.audioAnalyzer) {
    state.audioAnalyzer.speechLang = speechLocale();
  }

  renderHealthLabel();

  if (state.view === 'calibration') {
    const total = dict.calibQuestions.length;
    el.calibProgressText.textContent = dict.calibProgress(state.calibIndex + 1, total);
    el.calibQuestionText.textContent = dict.calibQuestions[state.calibIndex] || dict.calibQuestions[0];
    el.btnCalibNext.textContent = state.calibIndex === total - 1 ? dict.calibFinish : dict.calibNext;
  } else if (state.view === 'session') {
    const total = Math.max(1, state.questions.length);
    el.sessionProgressText.textContent = dict.sessionProgress(state.questionIndex + 1, total);
    if (state.questionStage === 'idle') {
      el.sessionQuestionText.textContent = dict.questionPlaceholder;
    } else if (state.questionStage === 'speaking') {
      el.btnFinishAnswer.textContent = dict.btnSpeaking;
    } else if (state.questionStage === 'recording') {
      el.btnFinishAnswer.textContent = dict.btnFinish;
    }
    const latest = state.answers[state.answers.length - 1];
    if (latest && !el.latestResultSlot.classList.contains('hidden')) {
      latest.assessment = computeStressAssessment(
        state.baseline,
        latest.telemetry,
        latest.aiAnalysis,
        { lang: state.lang }
      );
      renderLatestResultCard(latest);
    }
  } else if (state.view === 'report' && state.answers.length > 0) {
    for (const ans of state.answers) {
      ans.assessment = computeStressAssessment(state.baseline, ans.telemetry, ans.aiAnalysis, {
        lang: state.lang,
      });
    }
    renderReportStructure(
      typeof state.sessionSummary?.peakQuestionIndex === 'number'
        ? state.sessionSummary.peakQuestionIndex
        : null
    );
  }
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

function speakThen(text, onDone) {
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
    utter.lang = speechLocale();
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
function renderHealthLabel() {
  const dict = t();
  if (!state.health) return;
  if (state.health.offline) {
    el.headerAiDot.className = 'dot is-err';
    el.headerAiLabel.textContent = dict.aiOffline;
  } else if (state.health.geminiConfigured) {
    el.headerAiDot.className = 'dot is-ok';
    el.headerAiLabel.textContent = state.health.model || 'Gemini AI';
  } else {
    el.headerAiDot.className = 'dot is-warn';
    el.headerAiLabel.textContent = dict.aiLocal;
  }
}

async function checkBackendHealth() {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.health = await res.json();
  } catch {
    state.health = { offline: true };
  }
  renderHealthLabel();
}

async function fetchModeQuestions(mode, topic = '') {
  try {
    const payload = { mode, count: 5, lang: state.lang };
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
  const dict = t();
  return {
    questions: dict.modes[mode]?.fallbackQuestions || dict.modes.number_test.fallbackQuestions,
    source: 'fallback',
  };
}

function parseCustomQuestions() {
  const dict = t();
  return el.customTextarea.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      id: `custom-${idx + 1}`,
      text,
      category: dict.customQuestionCategory(idx + 1),
      hint: '',
    }));
}

/* ==================== MEDIA & SENSOR PIPELINE ==================== */
async function ensureMediaReady() {
  if (state.mediaReady) return true;
  el.mediaErrorBanner.classList.add('hidden');
  const dict = t();

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(dict.mediaUnsupported);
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
    state.audioAnalyzer = new AudioAnalyzer({ speechLang: speechLocale() });

    await state.audioAnalyzer.init(stream);
    // Non-blocking background MediaPipe init so slow/blocked CDN never delays UI readiness
    state.faceTracker.init().catch(() => {});

    state.mediaReady = true;
    startTelemetryLoop();
    return true;
  } catch (err) {
    const message =
      err?.name === 'NotAllowedError'
        ? dict.mediaDenied
        : err?.message || dict.mediaFailed;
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
  const dict = t();
  if (faceRes?.faceDetected && rppgRes?.ready && rppgRes?.bpm) {
    el.videoPillBpm.textContent = `${Math.round(rppgRes.bpm)} ${dict.bpmUnit}`;
  } else {
    el.videoPillBpm.textContent = `— ${dict.bpmUnit}`;
  }

  if (!faceRes) {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = dict.pillStarting;
    return;
  }

  if (audioRes?.isSpeaking) {
    el.videoPillDot.className = 'dot is-ok';
    el.videoPillState.textContent = dict.pillSpeaking;
  } else if (!faceRes.faceDetected) {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = dict.pillCenterFace;
  } else if (faceRes.lightingStatus === 'dark') {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = dict.pillLowLight;
  } else if (faceRes.lightingStatus === 'bright') {
    el.videoPillDot.className = 'dot is-warn';
    el.videoPillState.textContent = dict.pillBrightLight;
  } else {
    el.videoPillDot.className = 'dot is-ok';
    el.videoPillState.textContent = dict.pillFaceLocked;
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
  const dict = t();
  state.calibIndex = index;
  const total = dict.calibQuestions.length;
  el.calibProgressText.textContent = dict.calibProgress(index + 1, total);
  el.calibProgressBar.style.width = `${Math.round(((index + 1) / total) * 100)}%`;
  el.calibQuestionText.textContent = dict.calibQuestions[index];
  el.btnCalibNext.textContent = index === total - 1 ? dict.calibFinish : dict.calibNext;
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

    if (state.calibIndex + 1 < t().calibQuestions.length) {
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
  const dict = t();
  const token = ++state.sessionToken;
  el.sessionQuestionText.textContent = dict.preparingQuestions;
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
  const dict = t();
  const total = state.questions.length;
  const idx = state.questionIndex;
  const q = state.questions[idx];
  if (!q) return;

  stopSpeech();
  state.questionStage = 'idle';
  el.sessionProgressText.textContent = dict.sessionProgress(idx + 1, total);
  el.sessionProgressBar.style.width = `${Math.round((idx / Math.max(1, total)) * 100)}%`;

  // Preserve latency parity: keep question text hidden until Ask Question
  el.sessionQuestionText.textContent = dict.questionPlaceholder;
  el.sessionQuestionText.classList.add('is-placeholder');
  el.sessionQuestionHint.textContent = q.hint || '';

  el.postCaptureBox.classList.add('hidden');
  el.btnAskQuestion.classList.remove('hidden');
  el.btnAskQuestion.disabled = false;
  el.btnAskQuestion.textContent = dict.btnAsk;
  el.btnFinishAnswer.classList.add('hidden');
  el.btnFinishAnswer.disabled = true;
  el.btnNextQuestion.classList.add('hidden');
  el.btnOpenReport.classList.add('hidden');
  el.btnFinishEarly.classList.toggle('hidden', state.answers.length === 0);
  hideRecPill();
}

function beginQuestionRecording() {
  if (state.view !== 'session') return;
  const dict = t();
  state.questionStage = 'recording';
  const now = performance.now();

  state.rppg?.startWindow();
  state.faceTracker?.startWindow(now);
  state.audioAnalyzer?.startQuestion(now);

  el.btnFinishAnswer.classList.remove('hidden');
  el.btnFinishAnswer.disabled = false;
  el.btnFinishAnswer.textContent = dict.btnFinish;
  showRecPill(dict.recLive, false);
}

function handleAskQuestion() {
  if (state.questionStage !== 'idle') return;
  const q = state.questions[state.questionIndex];
  if (!q) return;
  const dict = t();

  el.sessionQuestionText.textContent = q.text;
  el.sessionQuestionText.classList.remove('is-placeholder');
  el.btnAskQuestion.classList.add('hidden');
  el.latestResultSlot.classList.add('hidden');

  if (state.ttsEnabled && typeof window.speechSynthesis !== 'undefined') {
    state.questionStage = 'speaking';
    el.btnFinishAnswer.classList.remove('hidden');
    el.btnFinishAnswer.disabled = true;
    el.btnFinishAnswer.textContent = dict.btnSpeaking;
    showRecPill(dict.recSpeaking, true);

    speakThen(q.text, () => {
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
  const dict = t();
  state.questionStage = 'post_capture';
  el.btnFinishAnswer.disabled = true;
  el.btnFinishAnswer.classList.add('hidden');
  stopSpeech();

  const stopTs = performance.now();
  const audioStop = state.audioAnalyzer
    ? await state.audioAnalyzer.stopQuestion()
    : { audio: { blob: null, base64: '', mimeType: '', durationMs: 0 }, metrics: {} };

  if (token !== state.sessionToken || state.view !== 'session') return;

  state.rppg?.markPostAnswer();
  state.faceTracker?.markPostAnswer(stopTs);

  state.postCaptureStartMs = performance.now();
  el.postCaptureBox.classList.remove('hidden');
  el.postCaptureBar.style.width = '0%';
  el.postCaptureSec.textContent = `3.0${dict.secSuffix}`;
  el.postCaptureText.textContent = dict.postCaptureText;
  showRecPill(dict.recResponse('3.0'), true);

  clearPostCaptureTimer();
  state.postCaptureTimer = setInterval(() => {
    if (token !== state.sessionToken || state.view !== 'session') {
      clearPostCaptureTimer();
      return;
    }
    const d = t();
    const elapsed = performance.now() - state.postCaptureStartMs;
    const remainingMs = Math.max(0, POST_ANSWER_CAPTURE_MS - elapsed);
    const remainingSec = (remainingMs / 1000).toFixed(1);
    const pct = Math.min(100, (elapsed / POST_ANSWER_CAPTURE_MS) * 100);

    el.postCaptureBar.style.width = `${pct.toFixed(1)}%`;
    el.postCaptureSec.textContent = `${remainingSec}${d.secSuffix}`;
    showRecPill(d.recResponse(remainingSec), true);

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
  const dict = t();

  const rppgMetrics = state.rppg ? state.rppg.getWindowMetrics() : {};
  const faceMetrics = state.faceTracker ? state.faceTracker.getWindowMetrics(now) : {};
  const audioMetrics = audioStop?.metrics || {};
  const telemetry = { rppg: rppgMetrics, audio: audioMetrics, face: faceMetrics };

  const localAssessment = computeStressAssessment(state.baseline, telemetry, null, {
    lang: state.lang,
  });

  let audioUrl = null;
  if (audioStop?.audio?.blob && audioStop.audio.blob.size > 0) {
    audioUrl = URL.createObjectURL(audioStop.audio.blob);
  }

  const record = {
    id: `ans-${qIndex}-${Date.now()}`,
    questionIndex: qIndex,
    question: q.text,
    category: q.category || dict.customQuestionCategory(qIndex + 1),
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
      lang: state.lang,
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

    record.assessment = computeStressAssessment(state.baseline, record.telemetry, aiAnalysis, {
      lang: state.lang,
    });
  } catch {
    record.aiStatus = 'error';
  }

  if (token !== state.sessionToken) return;

  const currentLatest = state.answers[state.answers.length - 1];
  if (state.view === 'session' && currentLatest && currentLatest.id === record.id) {
    renderLatestResultCard(record);
  }
  if (state.view === 'report') {
    renderReportStructure();
  }
}

function renderLatestResultCard(record) {
  const dict = t();
  const existingDetails = el.latestResultSlot.querySelector('details');
  const wasOpen = Boolean(existingDetails && existingDetails.open);

  const a = record.assessment;
  const tone = getToneClass(a.stressScore);
  const triggers = Array.isArray(a.triggers) ? a.triggers.slice(0, 3) : [];
  const ch = a.channelScores || {};

  const reasonsHtml = triggers.length
    ? `<div class="reason-tags">${triggers
        .map(
          (tr) => `<span class="reason-tag sev-${escapeHtml(tr.severity || 'low')}">
            <span>${escapeHtml(tr.title)}</span>
            ${tr.deltaText ? `<span class="reason-delta">${escapeHtml(tr.deltaText)}</span>` : ''}
          </span>`
        )
        .join('')}</div>`
    : `<div class="reason-tags"><span class="reason-tag">${escapeHtml(dict.noTriggers)}</span></div>`;

  let summaryHtml = '';
  if (record.aiStatus === 'pending') {
    summaryHtml = '<div class="skeleton"></div><div class="skeleton short"></div>';
  } else if (record.aiStatus === 'done' && record.aiAnalysis) {
    const ai = record.aiAnalysis;
    summaryHtml = `
      ${ai.aiSummary ? `<p class="result-summary">${escapeHtml(ai.aiSummary)}</p>` : ''}
      ${
        ai.contradictionNote
          ? `<p class="contradiction-box">${escapeHtml(dict.contradictionPrefix)} ${escapeHtml(ai.contradictionNote)}</p>`
          : ''
      }
    `;
  } else {
    summaryHtml = `<p class="result-summary">${escapeHtml(dict.localOnlySummary)}</p>`;
  }

  const channelItems = [
    { label: dict.channels.rppg, val: ch.rppg },
    { label: dict.channels.voice, val: ch.voice },
    { label: dict.channels.face, val: ch.face },
    { label: dict.channels.ai, val: ch.ai },
  ]
    .map((c) => {
      const text = typeof c.val === 'number' && Number.isFinite(c.val) ? Math.round(c.val) : '—';
      return `<div class="channel-item"><span class="channel-label">${escapeHtml(c.label)}</span><span class="channel-val">${text}</span></div>`;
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
          <span>${escapeHtml(dict.detailsLabel)}</span>
          <svg class="details-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div class="details-content">
          <div class="channels-grid">${channelItems}</div>
          ${transcriptText ? `<p class="transcript-quote">${escapeHtml(transcriptText)}</p>` : ''}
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
  const dict = t();
  const peakIdx =
    typeof peakOverrideIndex === 'number' &&
    peakOverrideIndex >= 0 &&
    peakOverrideIndex < state.answers.length
      ? peakOverrideIndex
      : getPeakAnswerIndex();

  const peakAnswer = state.answers[peakIdx];
  const peakScore = peakAnswer ? Math.round(peakAnswer.assessment?.stressScore ?? 0) : 0;

  // Guard number_test suspect on >= 3 answers and >= 8pt lead over runner-up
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
      el.reportHeroKicker.textContent = dict.heroNumberKicker;
      el.reportHeroTitle.textContent = dict.heroNotEnoughTitle;
      el.reportHeroDesc.textContent = dict.heroNotEnoughDesc;
    } else if (validatedSummarySecret) {
      el.reportHeroCard.classList.add('is-highlight');
      el.reportHeroKicker.textContent = dict.heroSuspectKicker;
      el.reportHeroTitle.textContent = validatedSummarySecret;
      el.reportHeroDesc.textContent = peakAnswer
        ? dict.heroSuspectDesc(peakAnswer.question, peakScore)
        : '';
    } else if (hasDistinctPeak && peakAnswer) {
      el.reportHeroCard.classList.add('is-highlight');
      el.reportHeroKicker.textContent = dict.heroSuspectKicker;
      el.reportHeroTitle.textContent =
        peakAnswer.category || dict.customQuestionCategory(peakIdx + 1);
      el.reportHeroDesc.textContent = dict.heroFallbackNumberDesc(peakAnswer.question, peakScore);
    } else {
      el.reportHeroCard.classList.remove('is-highlight');
      el.reportHeroKicker.textContent = dict.heroNumberKicker;
      el.reportHeroTitle.textContent = dict.heroIndistinguishableTitle;
      el.reportHeroDesc.textContent = dict.heroIndistinguishableDesc(peakScore);
    }
  } else if (validatedSummarySecret) {
    el.reportHeroCard.classList.add('is-highlight');
    el.reportHeroKicker.textContent = dict.heroSuspectKicker;
    el.reportHeroTitle.textContent = validatedSummarySecret;
    el.reportHeroDesc.textContent = peakAnswer
      ? dict.heroSuspectDesc(peakAnswer.question, peakScore)
      : '';
  } else if (peakAnswer) {
    el.reportHeroCard.classList.toggle('is-highlight', peakScore >= 55);
    el.reportHeroKicker.textContent = dict.heroTensionKicker(peakScore);
    el.reportHeroTitle.textContent = peakAnswer.question;
    el.reportHeroDesc.textContent = dict.heroTensionDesc(
      capitalize(peakAnswer.assessment?.label || '')
    );
  }

  el.reportPeakMeta.textContent = peakAnswer ? dict.peakMeta(peakIdx, peakScore) : '';

  // Minimalist interactive bar chart
  el.reportChart.innerHTML = state.answers
    .map((ans, idx) => {
      const score = Math.round(ans.assessment?.stressScore ?? 0);
      const tone = getToneClass(score);
      const isPeak = idx === peakIdx;
      const heightPct = Math.max(10, Math.min(100, score));
      return `
        <button type="button" class="bar-col ${isPeak ? 'is-peak' : ''}" data-idx="${idx}" aria-label="${escapeHtml(dict.barAria(idx + 1, score))}">
          <span class="bar-score">${score}</span>
          <span class="bar-track">
            <span class="bar-fill ${tone}" style="height:${heightPct}%"></span>
          </span>
          <span class="bar-label">${escapeHtml(dict.qShort)}${idx + 1}</span>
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
              <span class="breakdown-num">${escapeHtml(dict.qShort)}${idx + 1}</span>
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
                        (tr) => `<span class="reason-tag sev-${escapeHtml(tr.severity || 'low')}">
                          <span>${escapeHtml(tr.title)}</span>
                          ${tr.deltaText ? `<span class="reason-delta">${escapeHtml(tr.deltaText)}</span>` : ''}
                        </span>`
                      )
                      .join('')
                  : `<span class="reason-tag">${escapeHtml(dict.noTriggers)}</span>`
              }
            </div>
            ${transcriptText ? `<p class="transcript-quote">${escapeHtml(transcriptText)}</p>` : ''}
            ${ai?.aiSummary ? `<p class="result-summary">${escapeHtml(ai.aiSummary)}</p>` : ''}
            ${
              ai?.contradictionNote
                ? `<p class="contradiction-box">${escapeHtml(dict.contradictionPrefix)} ${escapeHtml(ai.contradictionNote)}</p>`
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
  const dict = t();
  el.reportAiStatus.textContent = dict.reportAnalyzing;
  el.reportSummaryBody.innerHTML = '<div class="skeleton"></div><div class="skeleton short"></div>';
  el.reportPatternsList.classList.add('hidden');

  try {
    const payload = {
      mode: state.mode,
      lang: state.lang,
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

    el.reportAiStatus.textContent = summary.fallback ? dict.aiLocal : summary.modelUsed || 'Gemini AI';
    el.reportSummaryBody.textContent = summary.overallSummary || dict.summaryReady;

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
    const d = t();
    el.reportAiStatus.textContent = d.aiLocal;
    const peakIdx = getPeakAnswerIndex();
    const peak = state.answers[peakIdx];
    el.reportSummaryBody.textContent = peak
      ? d.summaryFallbackPeak(peakIdx + 1, peak.question, Math.round(peak.assessment.stressScore))
      : d.summaryFallbackDone;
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
  // Language switcher
  el.langSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.lang-btn');
    if (!btn) return;
    const nextLang = btn.dataset.lang;
    if (nextLang && nextLang !== state.lang) {
      applyLanguage(nextLang);
    }
  });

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
    if (!mode || !t().modes[mode]) return;

    state.mode = mode;
    el.modeGrid.querySelectorAll('.mode-card').forEach((btn) => {
      const selected = btn.dataset.mode === mode;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    el.customDrawer.classList.toggle('hidden', mode !== 'custom');
    el.modeTip.textContent = t().modes[mode].tip;
  });

  // Generate custom questions
  el.btnGenerateCustom.addEventListener('click', async () => {
    const dict = t();
    const topic = el.customTopicInput.value.trim();
    el.btnGenerateCustom.disabled = true;
    el.customGenStatus.textContent = dict.customGenerating;
    try {
      const data = await fetchModeQuestions('custom', topic);
      el.customTextarea.value = data.questions.map((q) => q.text).join('\n');
      const d = t();
      el.customGenStatus.textContent =
        data.source === 'gemini'
          ? d.customGeneratedAi(data.questions.length)
          : d.customGeneratedFallback(data.questions.length);
    } finally {
      el.btnGenerateCustom.disabled = false;
    }
  });

  // Single primary Start button
  el.btnStart.addEventListener('click', async () => {
    const dict = t();
    el.btnStart.disabled = true;
    el.btnStart.textContent = state.mediaReady ? dict.btnStarting : dict.btnConnecting;
    try {
      const ok = await ensureMediaReady();
      if (ok) {
        await startCalibration();
      }
    } finally {
      el.btnStart.disabled = false;
      el.btnStart.textContent = t().btnStart;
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
    state.stream.getTracks().forEach((tTrack) => tTrack.stop());
  }
});

// Boot
bindEvents();
applyLanguage(state.lang);
setView('start');
checkBackendHealth();
