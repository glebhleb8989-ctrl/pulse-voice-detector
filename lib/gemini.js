const DEFAULT_MODEL = "gemini-4-neon";
const DEFAULT_SUMMARY_MODEL = "gemini-4-neon";
const DEFAULT_FALLBACK_MODEL = "gemini-4-carbon";
const ENDPOINT_TYPE = "gemini-developer-api";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const PER_CALL_TIMEOUT_MS = 22000;
const OVERALL_DEADLINE_MS = 32000;
const MAX_TELEMETRY_JSON_CHARS = 4096;
const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

export const HONEST_DISCLAIMERS = {
  en: "This tool measures physiological stress, cognitive load, and speech markers relative to your personal baseline and is not an absolute lie detector.",
  ru: "Инструмент оценивает физиологический стресс, когнитивную нагрузку и речевые маркеры относительно вашего базового уровня и не является абсолютным детектором лжи.",
};

export const HONEST_DISCLAIMER = HONEST_DISCLAIMERS.en;

const VERDICTS_BY_LANG = {
  en: {
    calm: "calm",
    load: "elevated load",
    high: "high tension",
    allowed: new Set(["calm", "elevated load", "high tension"]),
  },
  ru: {
    calm: "спокойно",
    load: "повышенная нагрузка",
    high: "высокое напряжение",
    allowed: new Set(["спокойно", "повышенная нагрузка", "высокое напряжение"]),
  },
};

const ALLOWED_AUDIO_MIMES = new Map([
  ["audio/wav", "audio/wav"],
  ["audio/x-wav", "audio/wav"],
  ["audio/wave", "audio/wav"],
  ["audio/webm", "audio/webm"],
  ["audio/ogg", "audio/ogg"],
  ["audio/mp4", "audio/mp4"],
  ["audio/x-m4a", "audio/mp4"],
  ["audio/m4a", "audio/mp4"],
  ["audio/mpeg", "audio/mpeg"],
  ["audio/mp3", "audio/mpeg"],
  ["audio/aac", "audio/aac"],
  ["audio/flac", "audio/flac"],
]);

const PRESET_QUESTIONS_BY_LANG = {
  en: {
    number_test: [
      {
        id: "num-1",
        text: "Did you pick number 1?",
        category: "number_test",
        hint: "Think of a number from 1 to 5 and calmly answer No to every question",
      },
      {
        id: "num-2",
        text: "Did you pick number 2?",
        category: "number_test",
        hint: "Answer No at a steady pace without changing your tone",
      },
      {
        id: "num-3",
        text: "Did you pick number 3?",
        category: "number_test",
        hint: "Answer No and keep your breathing relaxed",
      },
      {
        id: "num-4",
        text: "Did you pick number 4?",
        category: "number_test",
        hint: "Answer No without rushing or pausing",
      },
      {
        id: "num-5",
        text: "Did you pick number 5?",
        category: "number_test",
        hint: "Answer No and wait for the 3-second post-answer capture",
      },
    ],
    party: [
      {
        id: "party-1",
        text: "Have you ever pretended not to see a message just to avoid replying?",
        category: "party",
        hint: "Keep your answer short and direct",
      },
      {
        id: "party-2",
        text: "Do you have a secret from close friends that you prefer not to share?",
        category: "party",
        hint: "Notice any pause before you begin speaking",
      },
      {
        id: "party-3",
        text: "Have you ever bent the rules or peeked during an important test or game?",
        category: "party",
        hint: "Answer calmly and plainly",
      },
      {
        id: "party-4",
        text: "Have you ever checked someone else's phone or messages without permission?",
        category: "party",
        hint: "Wait for the 3-second capture after answering",
      },
      {
        id: "party-5",
        text: "Have you ever canceled plans with a made-up excuse because you simply wanted to stay home?",
        category: "party",
        hint: "Speak at your normal pace",
      },
    ],
    interview: [
      {
        id: "int-1",
        text: "Tell me about a work mistake that still makes you slightly uncomfortable.",
        category: "interview",
        hint: "Measures speech confidence and stress load on tough questions",
      },
      {
        id: "int-2",
        text: "Is there any skill or achievement on your resume that you slightly exaggerated?",
        category: "interview",
        hint: "Keep a steady rhythm and avoid over-explaining",
      },
      {
        id: "int-3",
        text: "What is the real reason you are considering leaving your current role or project?",
        category: "interview",
        hint: "Stay concise and direct without long pauses",
      },
      {
        id: "int-4",
        text: "What is the lowest compensation package you would realistically accept?",
        category: "interview",
        hint: "Money questions often raise heart rate and vocal pitch",
      },
      {
        id: "int-5",
        text: "Have you ever strongly disagreed with a manager and chosen to stay silent?",
        category: "interview",
        hint: "Wait for the 3-second post-answer capture to finish",
      },
    ],
    custom: [
      {
        id: "custom-1",
        text: "Are you feeling completely calm and confident in your answers right now?",
        category: "custom",
        hint: "Answer naturally",
      },
      {
        id: "custom-2",
        text: "Is there a detail on this topic that feels uncomfortable to say out loud?",
        category: "custom",
        hint: "Answer directly and briefly",
      },
      {
        id: "custom-3",
        text: "Has your position on this issue changed over the past week?",
        category: "custom",
        hint: "Keep a steady speaking pace",
      },
      {
        id: "custom-4",
        text: "Would you repeat your previous answer without any qualifiers or caveats?",
        category: "custom",
        hint: "Focus on clear phrasing",
      },
      {
        id: "custom-5",
        text: "Is there anything important about this topic that you are holding back right now?",
        category: "custom",
        hint: "Wait for the 3-second capture after answering",
      },
    ],
  },
  ru: {
    number_test: [
      {
        id: "num-1",
        text: "Вы загадали число 1?",
        category: "number_test",
        hint: "Загадайте число от 1 до 5 и на каждый вопрос отвечайте спокойно «Нет»",
      },
      {
        id: "num-2",
        text: "Вы загадали число 2?",
        category: "number_test",
        hint: "Отвечайте «Нет» в ровном темпе, не меняя интонацию",
      },
      {
        id: "num-3",
        text: "Вы загадали число 3?",
        category: "number_test",
        hint: "Отвечайте «Нет» и сохраняйте спокойное дыхание",
      },
      {
        id: "num-4",
        text: "Вы загадали число 4?",
        category: "number_test",
        hint: "Отвечайте «Нет» и не торопитесь с паузой",
      },
      {
        id: "num-5",
        text: "Вы загадали число 5?",
        category: "number_test",
        hint: "Отвечайте «Нет» и дождитесь 3-секундного замера отклика",
      },
    ],
    party: [
      {
        id: "party-1",
        text: "Вы когда-нибудь притворялись, что не видели сообщение, чтобы не отвечать человеку?",
        category: "party",
        hint: "Отвечайте коротко и по существу",
      },
      {
        id: "party-2",
        text: "Есть ли у вас секрет от близких, о котором вы предпочитаете не рассказывать?",
        category: "party",
        hint: "Следите за паузой перед началом ответа",
      },
      {
        id: "party-3",
        text: "Вы когда-нибудь списывали или хитрили на важном экзамене или проверке?",
        category: "party",
        hint: "Отвечайте спокойно и прямо",
      },
      {
        id: "party-4",
        text: "Вы проверяли чужой телефон или переписку без разрешения?",
        category: "party",
        hint: "Дождитесь 3-секундного замера после ответа",
      },
      {
        id: "party-5",
        text: "Вы когда-нибудь отменяли встречу под выдуманным предлогом, потому что просто не хотели идти?",
        category: "party",
        hint: "Отвечайте в привычном темпе речи",
      },
    ],
    interview: [
      {
        id: "int-1",
        text: "Расскажите о рабочей ошибке, за которую вам до сих пор немного неловко.",
        category: "interview",
        hint: "Оценивается уверенность речи и уровень стресса при сложном вопросе",
      },
      {
        id: "int-2",
        text: "Есть ли в вашем резюме опыт или навык, который вы немного приукрасили?",
        category: "interview",
        hint: "Держите ровный ритм и избегайте лишних оправданий",
      },
      {
        id: "int-3",
        text: "Почему вы на самом деле рассматриваете смену текущей работы или проекта?",
        category: "interview",
        hint: "Говорите конкретно и без длинных пауз",
      },
      {
        id: "int-4",
        text: "Какой минимальный уровень дохода вы готовы принять на новой позиции?",
        category: "interview",
        hint: "Финансовые вопросы часто повышают пульс и тон голоса",
      },
      {
        id: "int-5",
        text: "Бывали ли ситуации, когда вы не соглашались с руководителем, но промолчали?",
        category: "interview",
        hint: "Дождитесь завершения 3-секундного замера отклика",
      },
    ],
    custom: [
      {
        id: "custom-1",
        text: "Вы сейчас полностью спокойны и уверены в своих словах?",
        category: "custom",
        hint: "Отвечайте естественно",
      },
      {
        id: "custom-2",
        text: "Есть ли деталь по этой теме, о которой вам некомфортно говорить вслух?",
        category: "custom",
        hint: "Отвечайте прямо и кратко",
      },
      {
        id: "custom-3",
        text: "Менялось ли ваше решение по этому вопросу за последнюю неделю?",
        category: "custom",
        hint: "Сохраняйте спокойный темп речи",
      },
      {
        id: "custom-4",
        text: "Вы готовы повторить свой ответ без оговорок и уточнений?",
        category: "custom",
        hint: "Следите за ясностью формулировок",
      },
      {
        id: "custom-5",
        text: "Есть ли что-то важное по этой теме, что вы сейчас умалчиваете?",
        category: "custom",
        hint: "Дождитесь 3-секундного замера после ответа",
      },
    ],
  },
};

export function normalizeLang(lang) {
  const raw = String(lang || "en").trim().toLowerCase();
  return raw.startsWith("ru") ? "ru" : "en";
}

function getApiKey() {
  return (process.env.GEMINI_API_KEY || "").trim();
}

function getFastModel() {
  return (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function getSummaryModel() {
  return (process.env.GEMINI_SUMMARY_MODEL || DEFAULT_SUMMARY_MODEL).trim() || DEFAULT_SUMMARY_MODEL;
}

function getFallbackModel() {
  return (process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL).trim() || DEFAULT_FALLBACK_MODEL;
}

function isPlaceholderKey(key) {
  return !key || key === "your_key_here" || key === "your_api_key_here";
}

export function getGeminiStatus() {
  const key = getApiKey();
  return {
    geminiConfigured: !isPlaceholderKey(key),
    model: getFastModel(),
    summaryModel: getSummaryModel(),
    endpointType: ENDPOINT_TYPE,
  };
}

function sanitizeErrorMessage(message) {
  return String(message || "Unknown error")
    .replace(/key=[^&\s]+/gi, "key=[REDACTED]")
    .replace(/\b[A-Z]{2}\.[A-Za-z0-9._-]{20,}\b/g, "[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]");
}

function stripEmojis(text) {
  return String(text || "")
    .replace(EMOJI_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function clampScore(value, fallback = 50) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeVerdict(verdict, score = 35, lang = "en") {
  const safeLang = normalizeLang(lang);
  const dict = VERDICTS_BY_LANG[safeLang];
  const v = stripEmojis(verdict).toLowerCase();
  if (dict.allowed.has(v)) return v;

  if (
    v.includes("high") ||
    v.includes("tension") ||
    v.includes("высок") ||
    v.includes("сильн") ||
    score >= 68
  ) {
    return dict.high;
  }
  if (
    v.includes("elevated") ||
    v.includes("load") ||
    v.includes("moderate") ||
    v.includes("повыш") ||
    v.includes("средн") ||
    v.includes("нагруз") ||
    score >= 38
  ) {
    return dict.load;
  }
  return dict.calm;
}

function normalizeAudioInput(audioBase64, audioMimeType) {
  if (!audioBase64 || typeof audioBase64 !== "string") return null;

  let raw = audioBase64.trim();
  let detectedMime = audioMimeType;

  if (raw.startsWith("data:")) {
    const commaIdx = raw.indexOf(",");
    if (commaIdx === -1) return null;
    const header = raw.slice(5, commaIdx);
    const mimeFromData = header.split(";")[0]?.trim();
    if (!detectedMime && mimeFromData) detectedMime = mimeFromData;
    raw = raw.slice(commaIdx + 1).trim();
  }

  raw = raw.replace(/\s+/g, "");
  if (raw.length < 32) return null;

  const baseMime = String(detectedMime || "audio/webm")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const normalizedMime = ALLOWED_AUDIO_MIMES.get(baseMime) || "audio/webm";

  return { data: raw, mimeType: normalizedMime };
}

function pruneForPrompt(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
  }
  if (typeof value === "string") {
    return value.length > 300 ? `${value.slice(0, 300)}...` : value;
  }
  if (typeof value === "boolean") return value;
  if (depth >= 4) return "[truncated]";
  if (Array.isArray(value)) {
    if (value.length > 16 && typeof value[0] === "number") {
      return `[numeric_series len=${value.length}]`;
    }
    return value.slice(0, 12).map((item) => pruneForPrompt(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(value)) {
      if (count >= 30) break;
      if (k === "wave" || k === "rawSamples" || k === "audioBase64" || k === "base64") continue;
      out[k] = pruneForPrompt(v, depth + 1);
      count++;
    }
    return out;
  }
  return undefined;
}

function serializeCappedJson(value, maxChars = MAX_TELEMETRY_JSON_CHARS) {
  try {
    const json = JSON.stringify(pruneForPrompt(value ?? {}));
    if (json.length <= maxChars) return json;
    return `${json.slice(0, maxChars - 14)}...[truncated]`;
  } catch {
    return "{}";
  }
}

function extractJsonFromText(text) {
  if (!text || typeof text !== "string") {
    throw new Error("Empty model response");
  }
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Failed to parse JSON from model response");
  }
}

async function callGeminiJson(
  parts,
  {
    models = null,
    temperature = 0.2,
    maxOutputTokens = 4096,
    thinkingLevel = "low",
    deadlineAt = Date.now() + OVERALL_DEADLINE_MS,
  } = {}
) {
  const apiKey = getApiKey();
  if (isPlaceholderKey(apiKey)) {
    const err = new Error("GEMINI_API_KEY is not configured");
    err.code = "NO_API_KEY";
    throw err;
  }

  const candidateList =
    Array.isArray(models) && models.length > 0
      ? [...new Set(models.filter(Boolean))]
      : [...new Set([getFastModel(), getFallbackModel()])];

  let lastError = null;

  for (const model of candidateList) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 1500) {
      const err = new Error("Gemini request exceeded overall deadline");
      err.code = "DEADLINE_EXCEEDED";
      throw lastError || err;
    }

    const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;
    const timeoutMs = Math.min(PER_CALL_TIMEOUT_MS, remainingMs);
    const generationConfig = {
      responseMimeType: "application/json",
      temperature,
      maxOutputTokens,
    };
    if (thinkingLevel) {
      generationConfig.thinkingConfig = { thinkingLevel };
    }

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        const err = new Error(
          `Gemini HTTP ${res.status} (${model}): ${sanitizeErrorMessage(errBody.slice(0, 240))}`
        );
        err.status = res.status;
        lastError = err;
        if (res.status === 400) throw err;
        continue;
      }

      const payload = await res.json();
      const candidate = payload?.candidates?.[0];
      const finishReason = candidate?.finishReason || "UNKNOWN";
      const responseParts = candidate?.content?.parts || [];
      const text = responseParts
        .filter((p) => typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
        .trim();

      if (!text) {
        console.warn(`[gemini] empty response (${model}, finishReason=${finishReason})`);
        throw new Error(`Gemini returned empty content (${model}, finishReason=${finishReason})`);
      }

      const data = extractJsonFromText(text);
      return { data, modelUsed: model };
    } catch (err) {
      lastError = err;
      if (err.status === 400) throw err;
    }
  }

  throw lastError || new Error("Gemini request failed");
}

function getPresetQuestions(mode, count = 5, lang = "en") {
  const safeLang = normalizeLang(lang);
  const bank = PRESET_QUESTIONS_BY_LANG[safeLang] || PRESET_QUESTIONS_BY_LANG.en;
  const list = bank[mode] || bank.custom;
  return list.slice(0, Math.max(1, Math.min(10, count)));
}

export async function generateQuestions({
  mode = "number_test",
  topic = "",
  count = 5,
  lang = "en",
} = {}) {
  const safeLang = normalizeLang(lang);
  const safeCount = Math.max(1, Math.min(10, Number(count) || 5));
  const safeMode = ["number_test", "party", "interview", "custom"].includes(mode)
    ? mode
    : "custom";
  const cleanTopic = String(topic || "").trim().slice(0, 300);

  // Classic concealed-information number test (1-5) is deterministic by design
  if (safeMode === "number_test" && !cleanTopic) {
    return {
      questions: getPresetQuestions("number_test", Math.min(safeCount, 5), safeLang),
      mode: safeMode,
      lang: safeLang,
      source: "preset",
      modelUsed: null,
    };
  }

  const prompt =
    safeLang === "ru"
      ? [
          "Сгенерируй набор вопросов на русском языке для локального анализатора стресса и когнитивной нагрузки.",
          `Режим: ${safeMode} (${
            {
              number_test:
                "Тест скрытой информации: пользователь загадал вариант и на все вопросы отвечает «Нет».",
              party:
                "Весёлые, острые, но этичные и безопасные вопросы для компании друзей, вызывающие лёгкое волнение.",
              interview:
                "Вопросы для тренировки стрессоустойчивости на собеседовании и сложных переговорах.",
              custom:
                "Пользовательский набор вопросов для проверки когнитивной нагрузки и эмоционального отклика.",
            }[safeMode]
          }).`,
          cleanTopic ? `Тема от пользователя: «${cleanTopic}».` : "",
          `Количество вопросов: ${safeCount}.`,
          "Требования:",
          "- Вопросы должны быть короткими, ясными, рассчитанными на устный ответ за 2–8 секунд.",
          "- Обращайся к пользователю на «вы» (вежливый нейтральный стиль, включая формулировки вопросов и подсказок).",
          "- Без оскорблений, травмирующих тем, политики и неэтичного контента.",
          "- Не используй эмодзи и декоративные пиктограммы ни в одном поле ответа.",
          "- Для каждого вопроса добавь короткую подсказку hint (до 80 символов).",
          "Верни строго JSON объект вида:",
          '{"questions":[{"id":"q-1","text":"...","category":"' + safeMode + '","hint":"..."}]}',
        ]
          .filter(Boolean)
          .join("\n")
      : [
          "Generate a set of questions in natural English for a local stress and cognitive-load detector.",
          `Mode: ${safeMode} (${
            {
              number_test:
                "Concealed Information Test: the user picks one secret option and calmly answers No to every question.",
              party:
                "Fun, slightly spicy, yet ethical and safe questions for friends that trigger mild tension.",
              interview:
                "Realistic job interview and negotiation stress-practice questions.",
              custom:
                "Custom questions to evaluate cognitive load and physiological response.",
            }[safeMode]
          }).`,
          cleanTopic ? `User topic: "${cleanTopic}".` : "",
          `Number of questions: ${safeCount}.`,
          "Requirements:",
          "- Keep questions short, clear, and answerable aloud in 2 to 8 seconds.",
          "- Avoid abusive, traumatic, political, or unethical topics.",
          "- Do not use emojis or decorative pictograms in any field.",
          "- Add a concise hint (under 80 characters) for each question.",
          "Return strictly a JSON object matching:",
          '{"questions":[{"id":"q-1","text":"...","category":"' + safeMode + '","hint":"..."}]}',
        ]
          .filter(Boolean)
          .join("\n");

  const defaultHint =
    safeLang === "ru"
      ? "Отвечайте спокойно и дождитесь 3-секундного замера"
      : "Answer calmly and wait for the 3-second capture";

  try {
    const { data, modelUsed } = await callGeminiJson([{ text: prompt }], {
      models: [getFastModel(), getFallbackModel()],
      temperature: 0.7,
      maxOutputTokens: 4096,
      thinkingLevel: "low",
    });
    const rawList = Array.isArray(data?.questions) ? data.questions : [];
    const normalized = rawList
      .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 3)
      .slice(0, safeCount)
      .map((item, idx) => ({
        id: stripEmojis(item.id || `${safeMode}-${idx + 1}`) || `${safeMode}-${idx + 1}`,
        text: stripEmojis(item.text),
        category: stripEmojis(item.category || safeMode) || safeMode,
        hint: stripEmojis(item.hint) || defaultHint,
      }))
      .filter((item) => item.text.length > 3);

    if (normalized.length > 0) {
      return {
        questions: normalized,
        mode: safeMode,
        lang: safeLang,
        source: "gemini",
        modelUsed,
      };
    }
  } catch {
    // Fall through to local presets
  }

  return {
    questions: getPresetQuestions(safeMode, safeCount, safeLang),
    mode: safeMode,
    lang: safeLang,
    source: "fallback",
    modelUsed: "local-fallback",
  };
}

function buildLocalAnswerFallback({ telemetry = {}, clientTranscript = "", lang = "en" }) {
  const safeLang = normalizeLang(lang);
  const stress = clampScore(
    telemetry.stressScore ?? telemetry.score ?? telemetry.compositeScore ?? 32,
    32
  );
  const latencyMs = Number(telemetry.responseLatencyMs ?? telemetry.latencyMs ?? 0);
  const bpmDelta = Number(telemetry.bpmDelta ?? telemetry.hrDelta ?? 0);
  const blinkBurst = Boolean(telemetry.blinkBurst || Number(telemetry.postBlinkRate ?? 0) > 25);

  const markers = [];
  if (safeLang === "ru") {
    if (latencyMs > 1800) markers.push("увеличенная пауза перед ответом");
    if (bpmDelta >= 5) markers.push(`рост пульса (+${Math.round(bpmDelta)} уд/мин)`);
    if (blinkBurst) markers.push("всплеск моргания после ответа");
    if (!markers.length) markers.push("локальная оценка без облачного анализа");
  } else {
    if (latencyMs > 1800) markers.push("extended response pause");
    if (bpmDelta >= 5) markers.push(`heart rate rise (+${Math.round(bpmDelta)} bpm)`);
    if (blinkBurst) markers.push("post-answer blink burst");
    if (!markers.length) markers.push("local telemetry estimate without cloud analysis");
  }

  const evasionScore = clampScore(Math.round(stress * 0.75 + (latencyMs > 1800 ? 15 : 0)), 30);
  const coherenceScore = clampScore(100 - Math.round(evasionScore * 0.45), 70);
  const verdict = normalizeVerdict("", stress, safeLang);

  const aiSummary =
    safeLang === "ru"
      ? "Облачный анализ Gemini временно недоступен, поэтому показана оценка по локальной телеметрии. " +
        `Зафиксирован уровень: «${verdict}». Результат отражает когнитивную нагрузку, а не факт лжи.`
      : "Cloud Gemini analysis is temporarily unavailable, so this result is based on local telemetry. " +
        `Detected level: ${verdict}. This reflects cognitive load rather than deception.`;

  return {
    transcript: stripEmojis(clientTranscript),
    evasionScore,
    coherenceScore,
    verbalMarkers: markers,
    contradictionNote: null,
    aiSummary,
    verdict,
    modelUsed: "local-fallback",
    audioUsed: false,
    fallback: true,
  };
}

export async function analyzeAnswer({
  question,
  questionIndex = 0,
  mode = "custom",
  lang = "en",
  baseline = {},
  telemetry = {},
  previousQA = [],
  audioBase64 = null,
  audioMimeType = null,
  clientTranscript = "",
} = {}) {
  const safeLang = normalizeLang(lang);
  const safeBaseline = baseline && typeof baseline === "object" ? baseline : {};
  const safeTelemetry = telemetry && typeof telemetry === "object" ? telemetry : {};
  const safePrevious = Array.isArray(previousQA)
    ? previousQA.slice(-8).map((item, idx) => ({
        index: idx,
        question: String(item?.question || "").slice(0, 200),
        transcript: String(item?.transcript || "").slice(0, 300),
        stressScore: item?.stressScore ?? null,
      }))
    : [];

  const audio = normalizeAudioInput(audioBase64, audioMimeType);
  const deadlineAt = Date.now() + OVERALL_DEADLINE_MS;

  const buildPrompt = (hasAudio) =>
    safeLang === "ru"
      ? [
          "Ты аналитик физиологического стресса, когнитивной нагрузки и речевых маркеров.",
          "ВАЖНО: ты НЕ выносишь категоричный вердикт «правда/ложь». Оценивай только признаки волнения, когнитивного усилия, уклончивости и согласованности речи. Не используй эмодзи и декоративные пиктограммы ни в одном поле ответа.",
          `Режим сессии: ${mode}. Номер вопроса: ${Number(questionIndex) + 1}.`,
          `Текущий вопрос: «${String(question || "").trim().slice(0, 300)}».`,
          hasAudio
            ? "К запросу приложено аудио ответа пользователя. Расшифруй русскую речь точно в поле transcript (если тишина или речь неразборчива, опирайся на clientTranscript или верни пустую строку). Учитывай также интонацию, паузы, заминки, самоисправления."
            : "Аудио не приложено — анализируй clientTranscript и телеметрию.",
          clientTranscript
            ? `Предварительный clientTranscript: «${String(clientTranscript).trim().slice(0, 500)}».`
            : "",
          `Базовый уровень пользователя (baseline): ${serializeCappedJson(safeBaseline)}`,
          `Телеметрия ответа (telemetry): ${serializeCappedJson(safeTelemetry)}`,
          safePrevious.length > 0
            ? `Предыдущие ответы в сессии: ${serializeCappedJson(safePrevious)}`
            : "Предыдущих ответов пока нет.",
          "Верни строго JSON объект со следующими полями:",
          "{",
          '  "transcript": "точная расшифровка ответа на русском (или пустая строка)",',
          '  "evasionScore": число 0..100 (уклончивость/когнитивная защита),',
          '  "coherenceScore": число 0..100 (связность и чёткость ответа),',
          '  "verbalMarkers": ["2-4 коротких маркера на русском, например: чёткий ответ, пауза перед началом, защитная оговорка"],',
          '  "contradictionNote": null или короткая строка на русском, если есть противоречие с предыдущими ответами,',
          '  "aiSummary": "2-3 конкретных честных предложения на русском о стрессе, когнитивной нагрузке и речевых признаках",',
          '  "verdict": строго одно из "спокойно" | "повышенная нагрузка" | "высокое напряжение"',
          "}",
        ]
          .filter(Boolean)
          .join("\n")
      : [
          "You are an analyst of physiological stress, cognitive load, and speech markers.",
          "IMPORTANT: You NEVER output an absolute truth/lie verdict. Evaluate only signs of stress, cognitive effort, evasiveness, and speech coherence. Respond strictly in English and do not use emojis or decorative pictograms in any field.",
          `Session mode: ${mode}. Question number: ${Number(questionIndex) + 1}.`,
          `Current question: "${String(question || "").trim().slice(0, 300)}".`,
          hasAudio
            ? "An audio clip of the user answer is attached. Transcribe the speech accurately into transcript (if silent or unintelligible, fall back to clientTranscript or return an empty string). Also account for vocal hesitations, pauses, fillers, and self-corrections."
            : "No audio clip is attached; analyze clientTranscript and telemetry.",
          clientTranscript
            ? `Preliminary clientTranscript: "${String(clientTranscript).trim().slice(0, 500)}".`
            : "",
          `Personal baseline: ${serializeCappedJson(safeBaseline)}`,
          `Answer telemetry: ${serializeCappedJson(safeTelemetry)}`,
          safePrevious.length > 0
            ? `Previous session answers: ${serializeCappedJson(safePrevious)}`
            : "No previous answers yet.",
          "Return strictly a JSON object with these fields:",
          "{",
          '  "transcript": "accurate transcript of the spoken answer (or empty string)",',
          '  "evasionScore": integer 0..100 (evasiveness / cognitive guarding),',
          '  "coherenceScore": integer 0..100 (clarity and coherence of the answer),',
          '  "verbalMarkers": ["2 to 4 concise English markers, e.g. clear direct reply, onset hesitation, defensive qualifier"],',
          '  "contradictionNote": null or a concise English note if there is a contradiction with earlier answers,',
          '  "aiSummary": "2 to 3 honest, concrete sentences in English about stress, cognitive load, and speech cues",',
          '  "verdict": strictly one of "calm" | "elevated load" | "high tension"',
          "}",
        ]
          .filter(Boolean)
          .join("\n");

  const normalizeResult = (data, modelUsed, audioUsed) => {
    const evasionScore = clampScore(data?.evasionScore, 30);
    const coherenceScore = clampScore(data?.coherenceScore, 75);
    const stressHint = Number(safeTelemetry?.stressScore ?? evasionScore);
    const blended = Math.round(
      (evasionScore + (Number.isFinite(stressHint) ? stressHint : evasionScore)) / 2
    );
    const verdict = normalizeVerdict(data?.verdict, blended, safeLang);

    const verbalMarkers = Array.isArray(data?.verbalMarkers)
      ? data.verbalMarkers
          .map((m) => stripEmojis(m))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const contradictionNote =
      typeof data?.contradictionNote === "string" && stripEmojis(data.contradictionNote).length > 0
        ? stripEmojis(data.contradictionNote)
        : null;

    const transcript =
      typeof data?.transcript === "string" && stripEmojis(data.transcript).length > 0
        ? stripEmojis(data.transcript)
        : stripEmojis(clientTranscript);

    const defaultSummary =
      safeLang === "ru"
        ? `Оценка ответа завершена (${verdict}). Зафиксированные признаки отражают уровень когнитивной нагрузки относительно базового состояния.`
        : `Answer analysis complete (${verdict}). Observed cues reflect relative cognitive load compared to your baseline.`;

    const aiSummary =
      typeof data?.aiSummary === "string" && stripEmojis(data.aiSummary).length > 0
        ? stripEmojis(data.aiSummary)
        : defaultSummary;

    return {
      transcript,
      evasionScore,
      coherenceScore,
      verbalMarkers,
      contradictionNote,
      aiSummary,
      verdict,
      modelUsed,
      audioUsed,
      fallback: false,
    };
  };

  try {
    if (audio) {
      try {
        const { data, modelUsed } = await callGeminiJson(
          [
            { inlineData: { mimeType: audio.mimeType, data: audio.data } },
            { text: buildPrompt(true) },
          ],
          {
            models: [getFastModel(), getFallbackModel()],
            temperature: 0.2,
            maxOutputTokens: 4096,
            thinkingLevel: "low",
            deadlineAt,
          }
        );
        return normalizeResult(data, modelUsed, true);
      } catch (audioErr) {
        if (audioErr.status !== 400) {
          throw audioErr;
        }
        const { data, modelUsed } = await callGeminiJson([{ text: buildPrompt(false) }], {
          models: [getFastModel(), getFallbackModel()],
          temperature: 0.2,
          maxOutputTokens: 4096,
          thinkingLevel: "low",
          deadlineAt,
        });
        return normalizeResult(data, modelUsed, false);
      }
    }

    const { data, modelUsed } = await callGeminiJson([{ text: buildPrompt(false) }], {
      models: [getFastModel(), getFallbackModel()],
      temperature: 0.2,
      maxOutputTokens: 4096,
      thinkingLevel: "low",
      deadlineAt,
    });
    return normalizeResult(data, modelUsed, false);
  } catch {
    return buildLocalAnswerFallback({
      telemetry: safeTelemetry,
      clientTranscript,
      lang: safeLang,
    });
  }
}

function findPeakIndex(answers) {
  let peakIdx = 0;
  let peakVal = -Infinity;
  answers.forEach((ans, idx) => {
    const score = Number(ans?.stressScore ?? ans?.telemetry?.stressScore ?? 0);
    if (score > peakVal) {
      peakVal = score;
      peakIdx = idx;
    }
  });
  return peakIdx;
}

function extractNumberDigitFromText(text) {
  const match = String(text || "").match(/\b([1-5])\b/);
  return match ? match[1] : null;
}

function formatNumberSecret(digit, lang = "en") {
  if (!digit) return null;
  return normalizeLang(lang) === "ru" ? `Число ${digit}` : `Number ${digit}`;
}

function extractNumberSecretFromQuestion(questionText, lang = "en") {
  const digit = extractNumberDigitFromText(questionText);
  return formatNumberSecret(digit, lang);
}

function computeScoreMargin(answers) {
  const scores = answers
    .map((ans) => Number(ans?.stressScore ?? ans?.telemetry?.stressScore ?? 0))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a);
  if (scores.length < 2) return 0;
  return scores[0] - scores[1];
}

function computeEvasionMargin(answers) {
  const scores = answers
    .map((ans) => Number(ans?.aiAnalysis?.evasionScore))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a);
  if (scores.length < 2) return 0;
  return scores[0] - scores[1];
}

function buildLocalSummaryFallback({ mode, answers, lang = "en" }) {
  const safeLang = normalizeLang(lang);
  const peakQuestionIndex = findPeakIndex(answers);
  const peakAnswer = answers[peakQuestionIndex] || {};
  const peakScore = clampScore(peakAnswer?.stressScore ?? peakAnswer?.telemetry?.stressScore ?? 0, 0);
  const margin = computeScoreMargin(answers);
  const suspectedSecret =
    mode === "number_test" && answers.length >= 3 && margin >= 8
      ? extractNumberSecretFromQuestion(peakAnswer.question, safeLang)
      : null;

  if (safeLang === "ru") {
    const keyPatterns = [
      `Наибольший индекс напряжения (${peakScore}/100) зафиксирован на вопросе №${peakQuestionIndex + 1}.`,
      `Всего проанализировано ответов: ${answers.length}.`,
    ];
    if (suspectedSecret) {
      keyPatterns.push(`Наиболее выраженный физиологический отклик совпал с вариантом «${suspectedSecret}».`);
    }
    return {
      overallSummary:
        `Локальная сводка сессии (${answers.length} вопр.): максимальный отклик зафиксирован на вопросе №${peakQuestionIndex + 1}` +
        (peakAnswer.question ? ` («${peakAnswer.question}»)` : "") +
        ` с индексом ${peakScore}/100. Итоговая оценка показывает динамику стресса и когнитивной нагрузки относительно калибровки.`,
      peakQuestionIndex,
      keyPatterns,
      suspectedSecret,
      disclaimer: HONEST_DISCLAIMERS.ru,
      modelUsed: "local-fallback",
      fallback: true,
    };
  }

  const keyPatterns = [
    `Highest tension index (${peakScore}/100) occurred on question ${peakQuestionIndex + 1}.`,
    `Total analyzed answers: ${answers.length}.`,
  ];
  if (suspectedSecret) {
    keyPatterns.push(`Strongest physiological response aligned with ${suspectedSecret}.`);
  }
  return {
    overallSummary:
      `Local session summary (${answers.length} answers): peak response occurred on question ${peakQuestionIndex + 1}` +
      (peakAnswer.question ? ` (${peakAnswer.question})` : "") +
      ` with an index of ${peakScore}/100. Results reflect stress and cognitive load relative to baseline calibration.`,
    peakQuestionIndex,
    keyPatterns,
    suspectedSecret,
    disclaimer: HONEST_DISCLAIMERS.en,
    modelUsed: "local-fallback",
    fallback: true,
  };
}

export async function generateSessionSummary({
  mode = "custom",
  lang = "en",
  baseline = {},
  answers = [],
} = {}) {
  const safeLang = normalizeLang(lang);
  const safeAnswers = Array.isArray(answers) ? answers.slice(0, 30) : [];
  if (safeAnswers.length === 0) {
    return {
      overallSummary:
        safeLang === "ru"
          ? "Нет записанных ответов для формирования итогового отчёта."
          : "No recorded answers are available to generate a session report.",
      peakQuestionIndex: 0,
      keyPatterns: [],
      suspectedSecret: null,
      disclaimer: HONEST_DISCLAIMERS[safeLang],
      modelUsed: "local-fallback",
      fallback: true,
    };
  }

  const compactAnswers = safeAnswers.map((a, idx) => ({
    index: idx,
    question: String(a?.question || "").slice(0, 250),
    transcript: String(a?.transcript || "").slice(0, 350),
    stressScore: Number(a?.stressScore ?? a?.telemetry?.stressScore ?? 0),
    telemetry: pruneForPrompt(a?.telemetry || {}),
    aiAnalysis: a?.aiAnalysis
      ? {
          evasionScore: a.aiAnalysis.evasionScore,
          coherenceScore: a.aiAnalysis.coherenceScore,
          verdict: a.aiAnalysis.verdict,
          verbalMarkers: Array.isArray(a.aiAnalysis.verbalMarkers)
            ? a.aiAnalysis.verbalMarkers.slice(0, 6)
            : [],
          contradictionNote: a.aiAnalysis.contradictionNote || null,
        }
      : null,
  }));

  const defaultPeak = findPeakIndex(safeAnswers);
  const askedNumberDigits = new Set(
    safeAnswers.map((a) => extractNumberDigitFromText(a?.question)).filter(Boolean)
  );

  const prompt =
    safeLang === "ru"
      ? [
          "Ты аналитик физиологического стресса и когнитивной нагрузки. Сформируй итоговый отчёт по сессии на русском языке.",
          "ВАЖНО: честно формулируй выводы — речь идёт о стрессе, когнитивном усилии и вегетативном отклике, а не об абсолютном доказательстве лжи. Не используй эмодзи и декоративные пиктограммы ни в одном поле ответа.",
          `Режим сессии: ${mode}.`,
          `Базовый уровень (baseline): ${serializeCappedJson(baseline || {})}`,
          `Ответы по порядку (индексы с 0): ${serializeCappedJson(compactAnswers, 8192)}`,
          mode === "number_test"
            ? `В режиме number_test пользователь загадал число и отвечал «Нет» на заданные вопросы (заданы числа: ${[...askedNumberDigits].join(", ") || "не указаны"}, всего ответов: ${safeAnswers.length}). Если ответов меньше 3 или отклики неразличимы (разница пикового stressScore со вторым меньше 8 баллов и нет явного речевого контраста), обязательно верни null в suspectedSecret. Иначе укажи в suspectedSecret ТОЛЬКО одно из фактически заданных чисел (например, «Число 2»).`
            : "Поле suspectedSecret верни как null (или короткую гипотезу о наиболее чувствительной теме, если это явно следует из данных).",
          "Верни строго JSON объект:",
          "{",
          '  "overallSummary": "3-4 содержательных предложения на русском с обзором динамики и пикового момента",',
          `  "peakQuestionIndex": целое число от 0 до ${safeAnswers.length - 1},`,
          '  "keyPatterns": ["2-4 конкретных наблюдения по сессии на русском"],',
          '  "suspectedSecret": строка или null,',
          '  "disclaimer": "короткое честное предупреждение, что это индикатор стресса и когнитивной нагрузки, а не абсолютный детектор лжи"',
          "}",
        ].join("\n")
      : [
          "You are an analyst of physiological stress and cognitive load. Write a concise final session report in English.",
          "IMPORTANT: frame conclusions honestly — these are stress, cognitive effort, and autonomic response signals, not absolute proof of deception. Do not use emojis or decorative pictograms in any field.",
          `Session mode: ${mode}.`,
          `Personal baseline: ${serializeCappedJson(baseline || {})}`,
          `Ordered answers (0-based indices): ${serializeCappedJson(compactAnswers, 8192)}`,
          mode === "number_test"
            ? `In number_test mode, the user picked a secret number and answered No to each question (asked numbers: ${[...askedNumberDigits].join(", ") || "none"}, total answers: ${safeAnswers.length}). If there are fewer than 3 answers or responses are indistinguishable (top stressScore is less than 8 points above the runner-up with no clear verbal contrast), you MUST return null for suspectedSecret. Otherwise return ONLY one of the actually asked numbers in the format "Number N" (for example, "Number 2").`
            : "Return null for suspectedSecret (or a brief hypothesis about the most sensitive topic if clearly supported by the data).",
          "Return strictly a JSON object:",
          "{",
          '  "overallSummary": "3 to 4 substantive sentences in English summarizing session dynamics and the peak moment",',
          `  "peakQuestionIndex": integer from 0 to ${safeAnswers.length - 1},`,
          '  "keyPatterns": ["2 to 4 concrete observations in English"],',
          '  "suspectedSecret": string or null,',
          '  "disclaimer": "short honest disclaimer stating this measures stress and cognitive load, not absolute truth or lies"',
          "}",
        ].join("\n");

  try {
    const { data, modelUsed } = await callGeminiJson([{ text: prompt }], {
      models: [getSummaryModel(), getFastModel(), getFallbackModel()],
      temperature: 0.25,
      maxOutputTokens: 4096,
      thinkingLevel: "low",
    });

    const rawPeak = Number(data?.peakQuestionIndex);
    const peakQuestionIndex =
      Number.isInteger(rawPeak) && rawPeak >= 0 && rawPeak < safeAnswers.length
        ? rawPeak
        : defaultPeak;

    const keyPatterns = Array.isArray(data?.keyPatterns)
      ? data.keyPatterns
          .map((item) => stripEmojis(item))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    let suspectedSecret =
      typeof data?.suspectedSecret === "string" && stripEmojis(data.suspectedSecret).length > 0
        ? stripEmojis(data.suspectedSecret)
        : null;
    if (mode === "number_test") {
      const stressMargin = computeScoreMargin(safeAnswers);
      const evasionMargin = computeEvasionMargin(safeAnswers);
      if (safeAnswers.length < 3) {
        suspectedSecret = null;
      } else {
        const secretDigit = extractNumberDigitFromText(suspectedSecret);
        const hasAskedDigit = Boolean(secretDigit && askedNumberDigits.has(secretDigit));
        const hasDistinctSignal = stressMargin >= 8 || evasionMargin >= 15;
        if (hasAskedDigit && hasDistinctSignal) {
          suspectedSecret = formatNumberSecret(secretDigit, safeLang);
        } else if (stressMargin >= 8) {
          suspectedSecret = extractNumberSecretFromQuestion(
            safeAnswers[peakQuestionIndex]?.question,
            safeLang
          );
        } else {
          suspectedSecret = null;
        }
      }
    }

    const overallSummary =
      typeof data?.overallSummary === "string" && stripEmojis(data.overallSummary).length > 0
        ? stripEmojis(data.overallSummary)
        : buildLocalSummaryFallback({ mode, answers: safeAnswers, lang: safeLang }).overallSummary;

    const disclaimer =
      typeof data?.disclaimer === "string" && stripEmojis(data.disclaimer).length > 0
        ? stripEmojis(data.disclaimer)
        : HONEST_DISCLAIMERS[safeLang];

    return {
      overallSummary,
      peakQuestionIndex,
      keyPatterns,
      suspectedSecret,
      disclaimer,
      modelUsed,
      fallback: false,
    };
  } catch {
    return buildLocalSummaryFallback({ mode, answers: safeAnswers, lang: safeLang });
  }
}
