document.addEventListener('DOMContentLoaded', async () => {
  const toggleBtn = document.getElementById('toggleBtn');
  const langSelect = document.getElementById('langSelect');
  const statusEl = document.getElementById('status');
  
  // Get initial state
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  let isRecording = response.isRecording;
  if (response.targetLanguage) {
    langSelect.value = response.targetLanguage;
  }
  
  updateUI(isRecording);

  toggleBtn.addEventListener('click', async () => {
    if (isRecording) {
      await chrome.runtime.sendMessage({ type: 'STOP' });
      isRecording = false;
    } else {
      const lang = langSelect.value;
      await chrome.runtime.sendMessage({ type: 'START', language: lang });
      isRecording = true;
    }
    updateUI(isRecording);
  });

  // Automatically update the background/offscreen if language changes while recording
  langSelect.addEventListener('change', async () => {
    const lang = langSelect.value;
    await chrome.runtime.sendMessage({ type: 'SET_LANGUAGE', language: lang });
  });

  function updateUI(recording) {
    if (recording) {
      toggleBtn.textContent = 'Stop Translation';
      toggleBtn.classList.add('stop');
      statusEl.textContent = 'Status: Running';
      statusEl.style.color = '#28a745';
    } else {
      toggleBtn.textContent = 'Start Translation';
      toggleBtn.classList.remove('stop');
      statusEl.textContent = 'Status: Stopped';
      statusEl.style.color = '#dc3545';
    }
  }
});
