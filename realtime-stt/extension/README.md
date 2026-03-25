# Chrome Tab Audio STT Extension

This extension captures the active tab's audio and streams it to your local node STT/Translation server via WebSocket. The extension plays back the translated speech using Chrome's built-in SpeechSynthesis API.

## Installation

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle switch in the top right corner.
3. Click **Load unpacked**.
4. Select this `extension` folder (`/Users/shree/Documents/cursor/claude/talkflow/realtime-stt/extension`).

## Usage & Testing

1. Start your local translation server (e.g., `cd ../server && npm install && npm start`).
2. Navigate to a webpage that plays audio, such as a **YouTube** video or Twitch stream.
3. Pin the extension to your toolbar for easy access.
4. Click the extension icon. You'll see a red "REC" badge appear, indicating tab audio is actively being captured.
5. Watch your server console. You should see it connecting, processing audio fragments, and translating the transcriptions.
6. The extension will automatically speak the received translations aloud using your system's Text-to-Speech API!
7. Click the extension icon again to stop recording.

## How it Works
- MV3 service workers (`background.js`) cannot process live audio. So we use `chrome.tabCapture.getMediaStreamId` to capture the tab audio stream ID.
- This ID is passed to a hidden **Offscreen Document** (`offscreen.html`), which uses the Web Audio API to connect to `getUserMedia` with the specific tab source.
- `offscreen.js` converts the tab's audio to 16000Hz 16-bit PCM and sends it via WebSocket to the server.
- The offscreen document receives JSON responses from the websocket containing translations and uses `SpeechSynthesis` to speak it out loud.
