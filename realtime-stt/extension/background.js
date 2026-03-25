let isRecording = false;
let currentLanguage = 'es'; // Default target language

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_STATE') {
    sendResponse({ isRecording, targetLanguage: currentLanguage });
    return true;
  }
  
  if (message.type === 'START') {
    currentLanguage = message.language || 'es';
    startRecording().then(() => sendResponse({ success: true }));
    return true;
  }
  
  if (message.type === 'STOP') {
    stopRecording().then(() => sendResponse({ success: true }));
    return true;
  }

  if (message.type === 'SET_LANGUAGE') {
    currentLanguage = message.language;
    // Route dynamic language update to offscreen document if currently recording
    if (isRecording) {
      chrome.runtime.sendMessage({
        type: 'UPDATE_LANGUAGE',
        language: currentLanguage
      });
    }
    sendResponse({ success: true });
    return true;
  }
});

async function startRecording() {
  // Query active tab specifically (since popup removed tab argument from action listener)
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || tabs.length === 0) return;
  const tab = tabs[0];

  const streamId = await new Promise((resolve) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
      resolve(id);
    });
  });

  if (!streamId) {
    console.error("Could not get media stream ID");
    return;
  }

  await setupOffscreenDocument('offscreen.html');

  // Start capture containing both the stream handle and chosen language
  chrome.runtime.sendMessage({
    type: 'START_CAPTURE',
    streamId: streamId,
    language: currentLanguage
  });

  isRecording = true;
  chrome.action.setBadgeText({ text: 'REC' });
  chrome.action.setBadgeBackgroundColor({ color: '#FF0000' });
}

async function stopRecording() {
  chrome.runtime.sendMessage({
    type: 'STOP_CAPTURE'
  });
  
  try {
    await chrome.offscreen.closeDocument();
  } catch (e) {
    // Already closed or not found
  }

  isRecording = false;
  chrome.action.setBadgeText({ text: '' });
}

async function setupOffscreenDocument(path) {
  const offscreenUrl = chrome.runtime.getURL(path);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl]
  });

  if (existingContexts.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: path,
    reasons: ['USER_MEDIA'],
    justification: 'Capturing tab audio for realtime translation'
  });
}
