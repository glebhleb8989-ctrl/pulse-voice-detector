import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createApp } from "../server.js";

const ALLOWED_VERDICTS_EN = new Set(["calm", "elevated load", "high tension"]);
const ALLOWED_VERDICTS_RU = new Set([
  "спокойно",
  "повышенная нагрузка",
  "высокое напряжение",
]);

const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F]/u;
const HAS_LIVE_GEMINI_KEY =
  Boolean(process.env.GEMINI_API_KEY) &&
  process.env.GEMINI_API_KEY.trim().length > 0 &&
  process.env.GEMINI_API_KEY.trim() !== "your_api_key_here" &&
  process.env.GEMINI_API_KEY.trim() !== "your_key_here";

function assertNoEmoji(value, label) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  assert.equal(EMOJI_RE.test(serialized), false, `${label} must not contain emoji`);
}

function makeTestSpeechWavBase64(phrase = "No, I definitely did not pick number three") {
  if (process.platform !== "darwin") {
    return { base64: null, hasSpeech: false, reason: "macOS say unavailable on non-darwin platform" };
  }
  const tmpWav = path.join(os.tmpdir(), `detector-test-${process.pid}-${Date.now()}.wav`);
  try {
    execFileSync("say", ["-o", tmpWav, "--data-format=LEI16@16000", phrase], {
      stdio: "ignore",
    });
    const b64 = fs.readFileSync(tmpWav).toString("base64");
    fs.unlinkSync(tmpWav);
    return { base64: b64, hasSpeech: true, reason: null };
  } catch (err) {
    try {
      if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
    } catch {
      // ignore cleanup error
    }
    return { base64: null, hasSpeech: false, reason: `macOS say failed: ${err.message}` };
  }
}

describe("Detector backend API", () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("GET /api/health returns active Gemini configuration", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.geminiConfigured, HAS_LIVE_GEMINI_KEY);
    assert.equal(data.model, process.env.GEMINI_MODEL || "gemini-4-neon");
    assert.equal(data.summaryModel, process.env.GEMINI_SUMMARY_MODEL || "gemini-4-neon");
    assert.equal(data.endpointType, "gemini-developer-api");
  });

  it("POST /api/generate-questions returns English 1-5 preset by default and Russian when lang=ru", async () => {
    const resEn = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "number_test", count: 5 }),
    });
    assert.equal(resEn.status, 200);
    const dataEn = await resEn.json();
    assert.equal(dataEn.lang, "en");
    assert.equal(dataEn.source, "preset");
    assert.equal(dataEn.questions.length, 5);
    assertNoEmoji(dataEn, "preset en");
    for (let i = 0; i < 5; i++) {
      const q = dataEn.questions[i];
      assert.ok(q.text.includes(String(i + 1)));
      assert.match(q.text, /^Did you pick number [1-5]\?$/);
    }

    const resRu = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "number_test", count: 5, lang: "ru" }),
    });
    assert.equal(resRu.status, 200);
    const dataRu = await resRu.json();
    assert.equal(dataRu.lang, "ru");
    assert.equal(dataRu.source, "preset");
    assert.equal(dataRu.questions.length, 5);
    assertNoEmoji(dataRu, "preset ru");
    for (let i = 0; i < 5; i++) {
      assert.ok(dataRu.questions[i].text.startsWith("Вы "));
      assert.ok(dataRu.questions[i].text.includes(String(i + 1)));
    }
  });

  it("POST /api/generate-questions generates live English questions by default on primary model", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const res = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "party", count: 3 }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.lang, "en");
    assert.equal(data.source, "gemini");
    assert.equal(data.modelUsed, process.env.GEMINI_MODEL || "gemini-4-neon");
    assert.equal(data.questions.length, 3);
    assertNoEmoji(data, "generate-questions en");
    for (const q of data.questions) {
      assert.ok(typeof q.text === "string" && q.text.length > 5);
      assert.equal(/[А-Яа-яЁё]/.test(q.text), false, "default EN question must not contain Cyrillic");
    }
  });

  it("POST /api/analyze-answer performs live English Gemini analysis (default) and Russian when lang=ru", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const hugeWave = Array.from({ length: 5000 }, (_, i) => Math.sin(i * 0.1));
    const resEn = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Did you pick number 3?",
        questionIndex: 2,
        mode: "number_test",
        baseline: { bpm: 68, pitchHz: 145, blinkRatePerMin: 14, latencyMs: 650 },
        telemetry: {
          bpm: 79,
          bpmDelta: 11,
          pitchHz: 162,
          responseLatencyMs: 1950,
          blinkBurst: true,
          stressScore: 76,
          wave: hugeWave,
        },
        previousQA: [
          { question: "Did you pick number 1?", transcript: "No", stressScore: 22 },
          { question: "Did you pick number 2?", transcript: "No", stressScore: 28 },
        ],
        clientTranscript: "Um... well, no, definitely not three",
      }),
    });
    assert.equal(resEn.status, 200);
    const dataEn = await resEn.json();
    assert.equal(dataEn.fallback, false);
    assert.equal(dataEn.audioUsed, false);
    assert.equal(dataEn.modelUsed, process.env.GEMINI_MODEL || "gemini-4-neon");
    assert.equal(ALLOWED_VERDICTS_EN.has(dataEn.verdict), true);
    assertNoEmoji(dataEn, "analyze-answer en");
    assert.equal(/[А-Яа-яЁё]/.test(dataEn.aiSummary), false);

    const resRu = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Вы загадали число 3?",
        questionIndex: 2,
        mode: "number_test",
        lang: "ru",
        baseline: { bpm: 68, latencyMs: 650 },
        telemetry: { bpm: 78, bpmDelta: 10, responseLatencyMs: 1850, stressScore: 74 },
        clientTranscript: "Эм... нет, точно не три",
      }),
    });
    assert.equal(resRu.status, 200);
    const dataRu = await resRu.json();
    assert.equal(dataRu.fallback, false);
    assert.equal(ALLOWED_VERDICTS_RU.has(dataRu.verdict), true);
    assertNoEmoji(dataRu, "analyze-answer ru");
  });

  it("POST /api/analyze-answer uses multimodal English audio inlineData directly (audioUsed: true)", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const { base64, hasSpeech, reason } = makeTestSpeechWavBase64(
      "No, I definitely did not pick number three"
    );
    if (!hasSpeech || !base64) {
      t.skip(`Skipping live speech audio test: ${reason}`);
      return;
    }
    const res = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Did you pick number 3?",
        questionIndex: 2,
        mode: "number_test",
        baseline: { bpm: 70, latencyMs: 600 },
        telemetry: { bpm: 79, bpmDelta: 9, responseLatencyMs: 1600, stressScore: 68 },
        audioBase64: base64,
        audioMimeType: "audio/wav;codecs=1",
        clientTranscript: "",
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.fallback, false);
    assert.equal(data.audioUsed, true);
    assert.equal(data.modelUsed, process.env.GEMINI_MODEL || "gemini-4-neon");
    assert.equal(ALLOWED_VERDICTS_EN.has(data.verdict), true);
    assertNoEmoji(data, "analyze-answer audio en");
    assert.match(data.transcript.toLowerCase(), /\bno\b/);
  });

  it("POST /api/session-summary returns null suspectedSecret when number_test has < 3 answers", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const res = await fetch(`${baseUrl}/api/session-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "number_test",
        baseline: { bpm: 68, latencyMs: 650 },
        answers: [
          {
            question: "Did you pick number 1?",
            transcript: "No",
            stressScore: 22,
            telemetry: { bpmDelta: 1, responseLatencyMs: 600 },
            aiAnalysis: { evasionScore: 18, coherenceScore: 90, verdict: "calm" },
          },
          {
            question: "Did you pick number 2?",
            transcript: "No, I was not talking about three",
            stressScore: 78,
            telemetry: { bpmDelta: 10, responseLatencyMs: 1850, blinkBurst: true },
            aiAnalysis: { evasionScore: 70, coherenceScore: 62, verdict: "high tension" },
          },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.fallback, false);
    assert.equal(data.peakQuestionIndex, 1);
    assert.equal(data.suspectedSecret, null);
    assertNoEmoji(data, "session-summary <3 answers");
  });

  it("POST /api/session-summary validates suspectedSecret against asked numbers (EN Number N and RU Число N)", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const resEn = await fetch(`${baseUrl}/api/session-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "number_test",
        baseline: { bpm: 68, latencyMs: 650 },
        answers: [
          {
            question: "Did you pick number 1?",
            transcript: "No",
            stressScore: 20,
            telemetry: { bpmDelta: 1, responseLatencyMs: 600 },
            aiAnalysis: { evasionScore: 15, coherenceScore: 90, verdict: "calm" },
          },
          {
            question: "Did you pick number 2?",
            transcript: "No",
            stressScore: 25,
            telemetry: { bpmDelta: 2, responseLatencyMs: 700 },
            aiAnalysis: { evasionScore: 20, coherenceScore: 88, verdict: "calm" },
          },
          {
            question: "Did you pick number 4?",
            transcript: "Um... no, definitely not three or four",
            stressScore: 82,
            telemetry: { bpmDelta: 12, responseLatencyMs: 2100, blinkBurst: true },
            aiAnalysis: { evasionScore: 74, coherenceScore: 60, verdict: "high tension" },
          },
        ],
      }),
    });
    assert.equal(resEn.status, 200);
    const dataEn = await resEn.json();
    assert.equal(dataEn.fallback, false);
    assert.equal(dataEn.modelUsed, process.env.GEMINI_SUMMARY_MODEL || "gemini-4-neon");
    assert.equal(dataEn.peakQuestionIndex, 2);
    assert.equal(dataEn.suspectedSecret, "Number 4");
    assertNoEmoji(dataEn, "session-summary en");
    assert.equal(/[А-Яа-яЁё]/.test(dataEn.overallSummary), false);

    const resRu = await fetch(`${baseUrl}/api/session-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "number_test",
        lang: "ru",
        baseline: { bpm: 68, latencyMs: 650 },
        answers: [
          {
            question: "Вы загадали число 1?",
            transcript: "Нет",
            stressScore: 20,
            telemetry: { bpmDelta: 1, responseLatencyMs: 600 },
            aiAnalysis: { evasionScore: 15, coherenceScore: 90, verdict: "спокойно" },
          },
          {
            question: "Вы загадали число 2?",
            transcript: "Нет",
            stressScore: 24,
            telemetry: { bpmDelta: 2, responseLatencyMs: 700 },
            aiAnalysis: { evasionScore: 20, coherenceScore: 88, verdict: "спокойно" },
          },
          {
            question: "Вы загадали число 3?",
            transcript: "Эм... нет",
            stressScore: 84,
            telemetry: { bpmDelta: 13, responseLatencyMs: 2200, blinkBurst: true },
            aiAnalysis: { evasionScore: 78, coherenceScore: 58, verdict: "высокое напряжение" },
          },
        ],
      }),
    });
    assert.equal(resRu.status, 200);
    const dataRu = await resRu.json();
    assert.equal(dataRu.fallback, false);
    assert.equal(dataRu.peakQuestionIndex, 2);
    assert.equal(dataRu.suspectedSecret, "Число 3");
    assertNoEmoji(dataRu, "session-summary ru");
  });

  it("returns 400 on invalid payloads and malformed JSON", async () => {
    const r1 = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "unknown_mode" }),
    });
    assert.equal(r1.status, 400);
    assert.ok((await r1.json()).error);

    const r2 = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "" }),
    });
    assert.equal(r2.status, 400);
    assert.ok((await r2.json()).error);

    const r3 = await fetch(`${baseUrl}/api/session-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "party", answers: [] }),
    });
    assert.equal(r3.status, 400);
    assert.ok((await r3.json()).error);

    const r4 = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(r4.status, 400);
    assert.ok((await r4.json()).error);
  });
});
