import mic from "mic";
import WebSocket from "ws";
import { spawn } from "child_process";

// ── Config ──────────────────────────────────────────────────────────────────
const SERVER_URL = process.env.SERVER_URL || "ws://localhost:8080";

const MIC_CONFIG = {
  rate: "16000", // 16 kHz  — must match server expectation
  channels: "1", // mono
  bitwidth: "16", // 16-bit PCM
  encoding: "signed-integer",
  device: "default",
  exitOnSilence: 0, // never stop on silence
  fileType: "raw", // raw PCM, no WAV header
};

// ── WebSocket connection ─────────────────────────────────────────────────────
let ws;
let micInstance;
let micInputStream;
let ttsProcess;

function speakTranslatedText(text) {
  const trimmed = (text ?? "").toString().trim();
  if (!trimmed) return;

  // Browser/Electron-compatible path (if SpeechSynthesis exists).
  // Node.js CLI does not have it, so we fallback to macOS `say`.
  try {
    if (
      typeof globalThis.speechSynthesis !== "undefined" &&
      typeof globalThis.SpeechSynthesisUtterance !== "undefined"
    ) {
      globalThis.speechSynthesis.cancel(); // prevent overlapping speech
      const utter = new globalThis.SpeechSynthesisUtterance(trimmed);
      globalThis.speechSynthesis.speak(utter);
      return;
    }
  } catch (_) {
    // fall through to `say`
  }

  // macOS fallback: cancel previous speech by killing the active process.
  if (ttsProcess) {
    try {
      ttsProcess.kill("SIGKILL");
    } catch (_) {
      // ignore
    }
    ttsProcess = null;
  }

  const args = [];
  if (process.env.SAY_VOICE) args.push("-v", process.env.SAY_VOICE);

  // `say` speaks on macOS without extra dependencies.
  ttsProcess = spawn("say", [...args, trimmed], { stdio: "ignore" });
  ttsProcess.on("error", (err) => {
    console.error("❌  TTS error:", err?.message ?? err);
  });
  ttsProcess.on("exit", () => {
    ttsProcess = null;
  });
}

function handleServerMessage(data) {
  // `ws` passes messages as Buffer by default.
  const str = data?.toString?.() ?? "";
  let msg;
  try {
    msg = JSON.parse(str);
  } catch (_) {
    return; // ignore non-JSON messages
  }

  if (msg?.type !== "translation") return;
  if (msg?.translated) speakTranslatedText(msg.translated);
}

function connect() {
  console.log(`🔄  Connecting to ${SERVER_URL} …`);

  ws = new WebSocket(SERVER_URL);

  ws.on("open", () => {
    console.log("✅  Connected to server. Starting microphone …");
    startMic();
  });

  ws.on("message", (data) => {
    handleServerMessage(data);
  });

  ws.on("close", () => {
    console.log("🔴  Disconnected from server. Retrying in 3 s …");
    stopMic();
    setTimeout(connect, 3000);
  });

  ws.on("error", (err) => {
    console.error("⚠️  WebSocket error:", err.message);
    // The "close" event fires after "error", so reconnect happens there.
  });
}

// ── Microphone ────────────────────────────────────────────────────────────────
function startMic() {
  micInstance = mic(MIC_CONFIG);
  micInputStream = micInstance.getAudioStream();

  micInputStream.on("data", (chunk) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(chunk, (err) => {
        if (err) console.error("⚠️  Send error:", err.message);
      });
    }
  });

  micInputStream.on("error", (err) => {
    console.error("❌  Microphone error:", err.message);
    stopMic();
    // Attempt to restart mic after a short delay
    setTimeout(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        console.log("🔄  Restarting microphone …");
        startMic();
      }
    }, 1000);
  });

  micInstance.start();
  console.log("🎙️  Microphone active — speak now!");
}

function stopMic() {
  try {
    if (micInstance) {
      micInstance.stop();
      micInstance = null;
      micInputStream = null;
    }
  } catch (_) {
    // ignore errors on cleanup
  }
}

// ── Graceful shutdown ────────────────────────────────────────────────────────
function shutdown(signal) {
  console.log(`\n⛔  Received ${signal}. Shutting down …`);
  stopMic();
  if (ws) ws.close();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// ── Start ────────────────────────────────────────────────────────────────────
connect();

