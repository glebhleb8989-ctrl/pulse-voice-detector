import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createApp } from "../server.js";

const ALLOWED_VERDICTS = new Set([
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

function makeTestSpeechWavBase64() {
  if (process.platform !== "darwin") {
    return { base64: null, hasSpeech: false, reason: "macOS `say` unavailable on non-darwin platform" };
  }
  const tmpWav = path.join(os.tmpdir(), `detector-test-${process.pid}.wav`);
  try {
    execFileSync("say", ["-o", tmpWav, "--data-format=LEI16@16000", "Нет, точно нет"], {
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
    return { base64: null, hasSpeech: false, reason: `macOS \`say\` failed: ${err.message}` };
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

  it("POST /api/generate-questions returns classic 1–5 preset for number_test", async () => {
    const res = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "number_test", count: 5 }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(Array.isArray(data.questions), true);
    assert.equal(data.questions.length, 5);
    assert.equal(data.source, "preset");
    for (let i = 0; i < 5; i++) {
      const q = data.questions[i];
      assert.ok(q.id);
      assert.ok(q.text.includes(String(i + 1)));
      assert.ok(q.text.startsWith("Вы "), "number_test preset should use polite «Вы» register");
      assert.equal(q.category, "number_test");
      assert.ok(typeof q.hint === "string" && q.hint.length > 0);
    }
  });

  it("POST /api/generate-questions generates live Russian questions on primary model without silent fallback", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const res = await fetch(`${baseUrl}/api/generate-questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "party",
        count: 4,
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(Array.isArray(data.questions), true);
    assert.equal(data.questions.length, 4);
    assert.equal(data.source, "gemini");
    assert.equal(data.modelUsed, process.env.GEMINI_MODEL || "gemini-4-neon");
    assertNoEmoji(data, "generate-questions");
    for (const q of data.questions) {
      assert.ok(typeof q.id === "string" && q.id.length > 0);
      assert.ok(typeof q.text === "string" && q.text.length > 5);
      assert.ok(typeof q.hint === "string");
    }
  });

  it("POST /api/analyze-answer performs live Gemini analysis on telemetry + text (with oversized wave stripped)", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const hugeWave = Array.from({ length: 5000 }, (_, i) => Math.sin(i * 0.1));
    const res = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Ты загадал число 3?",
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
          triggers: ["рост пульса +11 уд/мин", "пауза ответа 1.95с", "всплеск моргания"],
        },
        previousQA: [
          { question: "Ты загадал число 1?", transcript: "Нет", stressScore: 22 },
          { question: "Ты загадал число 2?", transcript: "Нет", stressScore: 28 },
        ],
        clientTranscript: "Эм... ну, нет, точно не три",
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.fallback, false);
    assert.equal(data.audioUsed, false);
    assert.equal(data.modelUsed, process.env.GEMINI_MODEL || "gemini-4-neon");
    assertNoEmoji(data, "analyze-answer text");
    assert.ok(typeof data.transcript === "string" && data.transcript.length > 0);
    assert.ok(Number.isInteger(data.evasionScore) && data.evasionScore >= 0 && data.evasionScore <= 100);
    assert.ok(Number.isInteger(data.coherenceScore) && data.coherenceScore >= 0 && data.coherenceScore <= 100);
    assert.equal(Array.isArray(data.verbalMarkers), true);
    assert.ok(data.contradictionNote === null || typeof data.contradictionNote === "string");
    assert.ok(typeof data.aiSummary === "string" && data.aiSummary.length > 15);
    assert.equal(ALLOWED_VERDICTS.has(data.verdict), true);
  });

  it("POST /api/analyze-answer uses multimodal audio inlineData directly (audioUsed: true)", async (t) => {
    if (!HAS_LIVE_GEMINI_KEY) {
      t.skip("GEMINI_API_KEY is not configured; skipping live Gemini test");
      return;
    }
    const { base64, hasSpeech, reason } = makeTestSpeechWavBase64();
    if (!hasSpeech || !base64) {
      t.skip(`Skipping live speech audio test: ${reason}`);
      return;
    }
    const res = await fetch(`${baseUrl}/api/analyze-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Ты загадал число 1?",
        questionIndex: 0,
        mode: "number_test",
        baseline: { bpm: 70, latencyMs: 600 },
        telemetry: { bpm: 71, bpmDelta: 1, responseLatencyMs: 620, stressScore: 18 },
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
    assertNoEmoji(data, "analyze-answer audio");
    assert.equal(ALLOWED_VERDICTS.has(data.verdict), true);
    assert.ok(typeof data.aiSummary === "string" && data.aiSummary.length > 10);
    assert.match(data.transcript.toLowerCase(), /нет/);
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
            question: "Вы загадали число 1?",
            transcript: "Нет",
            stressScore: 22,
            telemetry: { bpmDelta: 1, responseLatencyMs: 600 },
            aiAnalysis: { evasionScore: 18, coherenceScore: 90, verdict: "спокойно" },
          },
          {
            question: "Вы загадали число 2?",
            transcript: "Нет, я вообще не про три говорил",
            stressScore: 78,
            telemetry: { bpmDelta: 10, responseLatencyMs: 1850, blinkBurst: true },
            aiAnalysis: { evasionScore: 70, coherenceScore: 62, verdict: "высокое напряжение" },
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

  it("POST /api/session-summary validates suspectedSecret against actually asked numbers (3 answers, unasked digit in transcript)", async (t) => {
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
            question: "Вы загадали число 1?",
            transcript: "Нет",
            stressScore: 20,
            telemetry: { bpmDelta: 1, responseLatencyMs: 600 },
            aiAnalysis: { evasionScore: 15, coherenceScore: 90, verdict: "спокойно" },
          },
          {
            question: "Вы загадали число 2?",
            transcript: "Нет",
            stressScore: 25,
            telemetry: { bpmDelta: 2, responseLatencyMs: 700 },
            aiAnalysis: { evasionScore: 20, coherenceScore: 88, verdict: "спокойно" },
          },
          {
            question: "Вы загадали число 4?",
            transcript: "Эм... нет, точно не три и не четыре",
            stressScore: 82,
            telemetry: { bpmDelta: 12, responseLatencyMs: 2100, blinkBurst: true },
            aiAnalysis: { evasionScore: 74, coherenceScore: 60, verdict: "высокое напряжение" },
          },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.fallback, false);
    assert.equal(data.modelUsed, process.env.GEMINI_SUMMARY_MODEL || "gemini-4-neon");
    assertNoEmoji(data, "session-summary");
    assert.ok(typeof data.overallSummary === "string" && data.overallSummary.length > 20);
    assert.equal(data.peakQuestionIndex, 2);
    assert.equal(Array.isArray(data.keyPatterns), true);
    assert.ok(data.keyPatterns.length > 0);
    assert.equal(data.suspectedSecret, "Число 4");
    assert.ok(typeof data.disclaimer === "string" && data.disclaimer.length > 15);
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
