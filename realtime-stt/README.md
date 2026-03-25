# realtime-stt

Real-time speech-to-text using:
- `mic` on the client (raw PCM over WebSocket)
- a Node WebSocket server that batches ~3 seconds of audio and calls Groq Whisper

## Requirements

### sox (for `mic` on macOS)
```bash
brew install sox
```

## Setup

### Server
```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env` and set:
```env
GROQ_API_KEY=your_groq_api_key_here
PORT=8080
```

### Client
```bash
cd client
npm install
```

## Run

Open two terminals:

Terminal 1 (server):
```bash
cd server
node server.js
```

Expected output:
`🟢 WebSocket server listening on ws://localhost:8080`

Terminal 2 (client):
```bash
cd client
node client.js
```

Expected output:
`🎙️ Microphone active — speak now!`

Transcriptions will print in Terminal 1.

