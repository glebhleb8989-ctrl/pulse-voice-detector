import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  getGeminiStatus,
  generateQuestions,
  analyzeAnswer,
  generateSessionSummary,
  normalizeLang,
} from "./lib/gemini.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "15mb" }));
  app.use(express.static(PUBLIC_DIR));

  app.get("/api/health", (_req, res) => {
    const status = getGeminiStatus();
    res.json({
      ok: true,
      geminiConfigured: status.geminiConfigured,
      model: status.model,
      summaryModel: status.summaryModel,
      endpointType: status.endpointType,
    });
  });

  app.post("/api/generate-questions", async (req, res, next) => {
    try {
      const body = req.body || {};
      const mode = body.mode ?? "number_test";
      const topic = body.topic ?? "";
      const count = body.count ?? 5;
      const lang = body.lang ?? "en";

      const allowedModes = new Set(["number_test", "party", "interview", "custom"]);
      if (typeof mode !== "string" || !allowedModes.has(mode)) {
        return res.status(400).json({
          error: "Invalid mode. Allowed values: number_test, party, interview, custom.",
        });
      }
      if (typeof topic !== "string") {
        return res.status(400).json({ error: "Field topic must be a string." });
      }
      if (typeof lang !== "string") {
        return res.status(400).json({ error: "Field lang must be a string (en or ru)." });
      }
      const parsedCount = Number(count);
      if (!Number.isFinite(parsedCount) || parsedCount < 1 || parsedCount > 10) {
        return res.status(400).json({ error: "Field count must be a number from 1 to 10." });
      }

      const result = await generateQuestions({
        mode,
        topic,
        count: Math.round(parsedCount),
        lang: normalizeLang(lang),
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.post("/api/analyze-answer", async (req, res, next) => {
    try {
      const body = req.body || {};
      if (typeof body.question !== "string" || body.question.trim().length === 0) {
        return res
          .status(400)
          .json({ error: "Field question is required and must be a non-empty string." });
      }
      if (
        body.audioBase64 !== undefined &&
        body.audioBase64 !== null &&
        typeof body.audioBase64 !== "string"
      ) {
        return res.status(400).json({ error: "Field audioBase64 must be a base64 string." });
      }
      if (body.previousQA !== undefined && !Array.isArray(body.previousQA)) {
        return res.status(400).json({ error: "Field previousQA must be an array." });
      }
      if (body.lang !== undefined && typeof body.lang !== "string") {
        return res.status(400).json({ error: "Field lang must be a string (en or ru)." });
      }

      const result = await analyzeAnswer({
        question: body.question.trim(),
        questionIndex: Number.isFinite(Number(body.questionIndex))
          ? Number(body.questionIndex)
          : 0,
        mode: typeof body.mode === "string" ? body.mode : "custom",
        lang: normalizeLang(body.lang),
        baseline: body.baseline && typeof body.baseline === "object" ? body.baseline : {},
        telemetry: body.telemetry && typeof body.telemetry === "object" ? body.telemetry : {},
        previousQA: Array.isArray(body.previousQA) ? body.previousQA : [],
        audioBase64: body.audioBase64 || null,
        audioMimeType: typeof body.audioMimeType === "string" ? body.audioMimeType : null,
        clientTranscript: typeof body.clientTranscript === "string" ? body.clientTranscript : "",
      });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.post("/api/session-summary", async (req, res, next) => {
    try {
      const body = req.body || {};
      if (!Array.isArray(body.answers) || body.answers.length === 0) {
        return res
          .status(400)
          .json({ error: "Field answers is required and must be a non-empty array." });
      }
      if (body.lang !== undefined && typeof body.lang !== "string") {
        return res.status(400).json({ error: "Field lang must be a string (en or ru)." });
      }

      const result = await generateSessionSummary({
        mode: typeof body.mode === "string" ? body.mode : "custom",
        lang: normalizeLang(body.lang),
        baseline: body.baseline && typeof body.baseline === "object" ? body.baseline : {},
        answers: body.answers,
      });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.use("/api", (_req, res) => {
    return res.status(404).json({ error: "API route not found." });
  });

  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ error: "Request body exceeds the 15 MB limit." });
    }
    if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
      return res.status(400).json({ error: "Invalid JSON in request body." });
    }
    const safeMsg = String(err?.message || "Internal server error")
      .replace(/key=[^&\s]+/gi, "key=[REDACTED]")
      .replace(/\b[A-Z]{2}\.[A-Za-z0-9._-]{20,}\b/g, "[REDACTED]")
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]");
    console.error("[server] error:", safeMsg);
    return res.status(500).json({ error: "Internal server error." });
  });

  return app;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "127.0.0.1";
  const app = createApp();
  app.listen(port, host, () => {
    const status = getGeminiStatus();
    console.log(
      `[detector] Server listening on http://${host}:${port} (gemini=${
        status.geminiConfigured ? `${status.model} / summary=${status.summaryModel}` : "unconfigured"
      }, endpoint=${status.endpointType})`
    );
  });
}
