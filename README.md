# Pulse Voice Detector

A local web application for real-time physiological stress, cognitive load, and speech marker estimation. It combines contactless webcam pulse extraction (rPPG), facial and blink tracking via MediaPipe, acoustic voice analysis through Web Audio API, and multimodal answer evaluation powered by Gemini 4.

> Honest framing: this tool tracks relative changes in heart rate, blink patterns, response pauses, facial tension, and speech markers against your personal baseline calibration. It is an indicator of stress and cognitive load, not an absolute lie detector.

## Interface Preview

### Start Screen (Desktop)

![Desktop start screen](docs/screenshots/desktop-start-en.png)

### Live Session and Answer Analysis (Desktop)

![Desktop live session screen](docs/screenshots/desktop-session-en.png)

### Final Session Report (Desktop)

![Desktop session report screen](docs/screenshots/desktop-report-en.png)

### Mobile Views (Start and Session)

![Mobile start screen](docs/screenshots/mobile-start-en.png)

![Mobile live session screen](docs/screenshots/mobile-session-en.png)

## Key Features

- **Contactless Heart Rate (rPPG)**: extracts the blood volume pulse from the forehead region using the POS (Plane-Orthogonal-to-Skin) algorithm with bandpass filtering, signal quality scoring, and motion gating.
- **Facial Cues and Blink Bursts**: runs MediaPipe FaceLandmarker in the browser to measure post-answer blink bursts, lip and brow tension, and gaze aversion, with an automatic fixed-ROI fallback when offline.
- **Voice and Response Latency**: measures answer onset latency, fundamental vocal pitch via YIN, frame-level pitch and energy variability, and speech-to-pause ratio through Web Audio API.
- **Personal Baseline Calibration**: records three calm baseline questions before every session so all stress scores reflect deviations from your own resting metrics.
- **3-Second Post-Answer Capture**: after each answer ends, sensors keep sampling for 3 extra seconds to capture delayed heart-rate spikes and post-response blink bursts.
- **Multimodal Gemini 4 Analysis**: transcribes spoken answers directly from recorded audio clips, identifies verbal hesitation or evasion cues, checks contradictions against earlier answers, and builds an end-of-session report.
- **Four Session Modes**:
  - `number_test`: classic Concealed Information Test where you pick a secret number from 1 to 5 and calmly answer No to every question.
  - `party`: light, engaging questions for friends.
  - `interview`: confidence and stress-resilience practice for interviews and negotiations.
  - `custom`: write your own questions or generate a topic-based set with Gemini.
- **Bilingual Interface (`EN / RU`)**: English by default with a one-tap header switch to Russian covering the UI, question presets, local signal triggers, TTS, speech recognition, and Gemini prompts.
- **Optional Spoken Questions (TTS)**: built-in Web Speech Synthesis toggle that finishes speaking before audio recording begins so system audio does not contaminate your answer clip.
- **Mobile-First Minimal Dark UI**: designed for unobstructed video framing and one-thumb operation on phones, scaling cleanly to a centered studio layout on desktop screens.

## Project Structure

- `server.js`: local Express server serving static assets from `public/`, exposing JSON API routes with a 15 MB body limit, and binding to `127.0.0.1` by default.
- `lib/gemini.js`: Gemini Developer API integration using header authentication (`x-goog-api-key`), audio `inlineData` support, strict JSON validation, model fallback, and local telemetry fallback.
- `public/index.html`, `public/styles.css`, `public/app.js`: client interface, calibration and session controller, inline audio playback, and final summary chart.
- `public/signals/rppg.js`: POS pulse extraction, sliding window tracking, and staleness protection.
- `public/signals/face.js`: MediaPipe FaceLandmarker wrapper, full-resolution forehead sampling, blink detection, and facial cue metrics.
- `public/signals/audio.js`: YIN pitch estimation, voice activity detection, pause metrics, and isolated MediaRecorder capture.
- `public/signals/fusion.js`: `BaselineCalibrator` and `computeStressAssessment` multi-channel scoring with English and Russian trigger copy.
- `tests/backend.test.js`, `tests/signals.test.js`: automated test suites for the backend API and signal processing modules.

## Quick Start

### Requirements

- Node.js 22 or newer
- Modern browser with camera and microphone access (Chrome, Safari, Edge)
- Gemini Developer API key

### Installation and Launch

```bash
git clone https://github.com/glebhleb8989-ctrl/pulse-voice-detector.git
cd pulse-voice-detector
npm install
cp .env.example .env
```

Open `.env`, paste your `GEMINI_API_KEY`, and start the local server:

```bash
npm start
```

Open `http://127.0.0.1:3000` (or `http://localhost:3000`) in your browser.

### Running Tests

Run the full test suite (signal math plus backend API tests; live Gemini tests skip cleanly when no real key is configured):

```bash
npm test
```

Run only the backend API tests:

```bash
npm run test:backend
```

## Environment Configuration (`.env`)

Create a local `.env` file by copying `.env.example`. All supported environment variables are listed below:

- `GEMINI_API_KEY` (required for cloud analysis): your Gemini Developer API key. Without a key, the app still runs in local biometric fallback mode.
- `PORT` (optional, default `3000`): local HTTP server port.
- `HOST` (optional, default `127.0.0.1`): local bind address. Keeping `127.0.0.1` restricts access to your own machine so the key-backed proxy is not exposed to your local network.
- `GEMINI_MODEL` (optional, default `gemini-4-neon`): primary multimodal model for question generation and per-answer audio analysis. In live benchmarks, `gemini-4-neon` delivers the highest transcription fidelity and deepest analysis (around 7 to 10 s per audio answer; runs asynchronously so the local score appears immediately).
- `GEMINI_SUMMARY_MODEL` (optional, default `gemini-4-neon`): model used for the final session synthesis report (around 9.7 s).
- `GEMINI_FALLBACK_MODEL` (optional, default `gemini-4-carbon`): fast Gemini 4 fallback model used automatically if the primary model hits a transient error (around 4.7 s per audio answer and around 5.3 s per summary).

### Example `.env`

```env
GEMINI_API_KEY=your_api_key_here
PORT=3000
HOST=127.0.0.1
GEMINI_MODEL=gemini-4-neon
GEMINI_SUMMARY_MODEL=gemini-4-neon
GEMINI_FALLBACK_MODEL=gemini-4-carbon
```

### Faster Per-Answer Latency Option

If you prefer faster per-answer turnaround (around 4.7 s instead of 7 to 10 s), switch `GEMINI_MODEL` to `gemini-4-carbon` in `.env` while keeping `gemini-4-neon` for the final report:

```env
GEMINI_MODEL=gemini-4-carbon
GEMINI_SUMMARY_MODEL=gemini-4-neon
GEMINI_FALLBACK_MODEL=gemini-4-carbon
```

### Secret Hygiene

- Never commit `.env` to version control. Both `.env` and `.env.*` (except `.env.example`) are excluded in `.gitignore`.
- `GEMINI_API_KEY` stays strictly on the server, is sent to Google only through the `x-goog-api-key` HTTP header (never in URLs or logs), and is never served to the browser.

## REST API

- `GET /api/health`: returns server health, whether Gemini is configured, active `model` and `summaryModel`, and `endpointType`.
- `POST /api/generate-questions`: generates questions in English (`lang` default `en`) or Russian (`lang` set to `ru`) for `number_test`, `party`, `interview`, and `custom` modes with instant local presets.
- `POST /api/analyze-answer`: evaluates an audio clip (when present), transcript, biometric telemetry, and prior answers to return evasion score, coherence score, verbal markers, contradiction note, summary, and verdict.
- `POST /api/session-summary`: produces an overall report, peak tension question index, key patterns, and a concealed-information hypothesis only when at least 3 answers exist with a clear contrast.

## Disclaimer

This project is built for research, learning, and interactive demos. Physiological shifts such as elevated heart rate, pauses, blink bursts, or vocal tension can be triggered by fatigue, nervousness, ambient lighting, temperature, or question complexity. Outputs are not proof of truth or deception and must not be used for legal, employment, or medical decisions.

## License

Released under the MIT License. See [LICENSE](LICENSE) for full terms.
