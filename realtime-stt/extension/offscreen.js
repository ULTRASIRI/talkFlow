let mediaStream = null;
let audioContext = null;
let scriptProcessor = null;
let websocket = null;
let isCapturing = false;
let currentLanguage = 'es';

// Dynamically load Chrome Speech Voices
let voices = [];
function loadVoices() {
  voices = speechSynthesis.getVoices();
}
// Chrome loads voices asynchronously, so we attach a listener
speechSynthesis.onvoiceschanged = loadVoices;
// Attempt initial load
loadVoices();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'START_CAPTURE') {
    currentLanguage = message.language || 'es';
    startCapture(message.streamId).catch(err => {
      console.error('Failed to start capture:', err);
    });
  } else if (message.type === 'STOP_CAPTURE') {
    stopCapture();
  } else if (message.type === 'UPDATE_LANGUAGE') {
    currentLanguage = message.language;
    if (websocket && websocket.readyState === WebSocket.OPEN) {
      websocket.send(JSON.stringify({ type: 'set_language', language: currentLanguage }));
    }
  }
});

async function startCapture(streamId) {
  if (isCapturing) return;
  isCapturing = true;

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });

    websocket = new WebSocket('ws://localhost:8080');

    websocket.onopen = () => {
      console.log('WebSocket connected');
      websocket.send(JSON.stringify({ type: 'set_language', language: currentLanguage }));
      processAudio();
    };

    websocket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'translation' && data.translated) {
          console.log(`[Ext] Original: ${data.original}`);
          console.log(`[Ext] Translated: ${data.translated}`);
          speakTranslation(data.translated);
        }
      } catch (e) {
        console.warn('Could not parse WebSocket message:', event.data);
      }
    };

    websocket.onclose = () => {
      console.log('WebSocket connection closed.');
      stopCapture();
    };

    websocket.onerror = (error) => {
      console.error('WebSocket error:', error);
      stopCapture();
    };

  } catch (err) {
    console.error('Error starting capture or connecting to WS:', err);
    stopCapture();
  }
}

function processAudio() {
  if (!mediaStream) return;
  audioContext = new AudioContext({ sampleRate: 16000 });
  const source = audioContext.createMediaStreamSource(mediaStream);
  
  // Use 4096 buffer size for rapid streaming (~250ms chunks)
  scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
  
  source.connect(scriptProcessor);
  
  scriptProcessor.onaudioprocess = (e) => {
    if (!isCapturing || !websocket || websocket.readyState !== WebSocket.OPEN) return;
    
    const inputData = e.inputBuffer.getChannelData(0);
    const pcmData = floatTo16BitPCM(inputData);
    websocket.send(pcmData);
  };
  
  const gainNode = audioContext.createGain();
  gainNode.gain.value = 0;
  scriptProcessor.connect(gainNode);
  gainNode.connect(audioContext.destination);
}

function floatTo16BitPCM(float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }
  
  return buffer;
}

function stopCapture() {
  isCapturing = false;
  
  if (websocket && websocket.readyState === WebSocket.OPEN) {
    websocket.close();
  }
  
  if (scriptProcessor) {
    scriptProcessor.disconnect();
    scriptProcessor = null;
  }
  
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  
  // Also halt any lingering speech cleanly
  speechSynthesis.cancel();
}

function speakTranslation(text) {
  // Stability: Ignore completely empty or extremely short erratic noise chunks
  if (typeof text !== 'string' || text.trim().length === 0) return;

  // Audio Control: Immediately cancel queued speech so the *newest* chunk plays instantly
  speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text.trim());
  
  // Ensure we have loaded voices. Fallback to immediate load if empty.
  if (voices.length === 0) {
    voices = speechSynthesis.getVoices();
  }

  // Determine standard BCP-47 language tag for voice matching
  let langMatcher = currentLanguage;
  if (currentLanguage === 'hi') langMatcher = 'hi-IN';
  else if (currentLanguage === 'es') langMatcher = 'es-';
  else if (currentLanguage === 'fr') langMatcher = 'fr-';
  else if (currentLanguage === 'en') langMatcher = 'en-';

  utterance.lang = langMatcher;

  // Search for the exact voice that supports this targeted language region
  let targetVoice = voices.find(v => v.lang.includes(langMatcher)) || 
                    voices.find(v => v.lang.startsWith(currentLanguage));

  if (targetVoice) {
    utterance.voice = targetVoice;
    console.log(`[TTS] Speaking with Voice: ${targetVoice.name} (${targetVoice.lang})`);
  } else {
    // Graceful fallback: Even if no exact matching voice is found, we log it and just let the system defaults try.
    console.log(`[TTS] No explicit voice found for '${langMatcher}', falling back to default voice.`);
  }

  // Queue up the spoken string instantly without waiting for sentence punctuation.
  speechSynthesis.speak(utterance);
}
