import { WebSocketServer } from "ws";
import { Groq } from "groq-sdk";
import { createWriteStream, unlink } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import { createReadStream } from "fs";
import dotenv from "dotenv";

dotenv.config();

// ── Config ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 8080;
const SAMPLE_RATE = 16000;
const CHANNELS = 1;
const BIT_DEPTH = 16; // bytes per sample = 2

// How many bytes to buffer before sending to Whisper.
// 16000 samples/s × 2 bytes × 3 s = 96 000 bytes  (~3-second window)
const CHUNK_THRESHOLD = SAMPLE_RATE * (BIT_DEPTH / 8) * CHANNELS * 3;

// ── Groq client ─────────────────────────────────────────────────────────────
if (!process.env.GROQ_API_KEY) {
  console.error("❌  GROQ_API_KEY is missing from .env");
  process.exit(1);
}

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ── WAV helpers ──────────────────────────────────────────────────────────────
/**
 * Build a minimal 44-byte WAV header for PCM 16-bit mono audio.
 * @param {number} pcmByteLength  Number of raw PCM bytes that follow.
 */
function buildWavHeader(pcmByteLength) {
  const header = Buffer.alloc(44);
  const totalSize = pcmByteLength + 36;

  header.write("RIFF", 0);
  header.writeUInt32LE(totalSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);          // PCM chunk size
  header.writeUInt16LE(1, 20);           // PCM format
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * CHANNELS * (BIT_DEPTH / 8), 28); // byte rate
  header.writeUInt16LE(CHANNELS * (BIT_DEPTH / 8), 32);               // block align
  header.writeUInt16LE(BIT_DEPTH, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

/**
 * Write PCM data to a temp WAV file, return the file path.
 * @param {Buffer} pcmBuffer
 * @returns {Promise<string>}
 */
function writeTempWav(pcmBuffer) {
  return new Promise((resolve, reject) => {
    const filePath = join(tmpdir(), `stt-${randomUUID()}.wav`);
    const ws = createWriteStream(filePath);

    ws.write(buildWavHeader(pcmBuffer.byteLength));
    ws.write(pcmBuffer);
    ws.end();

    ws.on("finish", () => resolve(filePath));
    ws.on("error", reject);
  });
}

/**
 * Delete a file silently.
 * @param {string} filePath
 */
function deleteTempFile(filePath) {
  unlink(filePath, (err) => {
    if (err) console.warn(`⚠️  Could not delete temp file ${filePath}:`, err.message);
  });
}

// ── Transcription ────────────────────────────────────────────────────────────
/**
 * Send a PCM buffer to Groq Whisper and return the transcript string.
 * @param {Buffer} pcmBuffer
 * @returns {Promise<string>}
 */
async function transcribe(pcmBuffer) {
  let filePath;
  try {
    filePath = await writeTempWav(pcmBuffer);

    const response = await groq.audio.transcriptions.create({
      file: createReadStream(filePath),
      model: "whisper-large-v3",
      response_format: "json",
      language: "en",
    });

    return response.text?.trim() ?? "";
  } finally {
    if (filePath) deleteTempFile(filePath);
  }
}

// ── WebSocket server ─────────────────────────────────────────────────────────
const wss = new WebSocketServer({ port: PORT });
console.log(`🟢  WebSocket server listening on ws://localhost:${PORT}`);

wss.on("connection", (ws, req) => {
  const clientId = randomUUID().slice(0, 8);
  console.log(`🔌  Client connected [${clientId}]`);

  // Per-connection PCM accumulation buffer
  let audioBuffer = Buffer.alloc(0);
  let isProcessing = false;

  ws.on("message", async (data) => {
    // data is a Buffer of raw PCM bytes sent by the client
    audioBuffer = Buffer.concat([audioBuffer, data]);

    // Once we have enough audio, and we're not already transcribing, fire off a request
    if (audioBuffer.byteLength >= CHUNK_THRESHOLD && !isProcessing) {
      isProcessing = true;

      // Grab what we have so far and reset the buffer for new incoming audio
      const chunk = audioBuffer;
      audioBuffer = Buffer.alloc(0);

      try {
        const text = await transcribe(chunk);
        if (text) {
          console.log(`📝  [${clientId}] ${text}`);
        }
      } catch (err) {
        console.error(`❌  Transcription error [${clientId}]:`, err.message ?? err);
      } finally {
        isProcessing = false;
      }
    }
  });

  ws.on("close", () => {
    console.log(`🔴  Client disconnected [${clientId}]`);
    audioBuffer = Buffer.alloc(0);
  });

  ws.on("error", (err) => {
    console.error(`⚠️  WebSocket error [${clientId}]:`, err.message);
  });
});

wss.on("error", (err) => {
  console.error("❌  Server error:", err.message);
});
