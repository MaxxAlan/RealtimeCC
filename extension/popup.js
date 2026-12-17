document.addEventListener('DOMContentLoaded', () => {
  const portInput = document.getElementById('port');
  const tokenInput = document.getElementById('token');
  const saveBtn = document.getElementById('saveBtn');
  const dot = document.getElementById('dot');
  const statusText = document.getElementById('statusText');

  chrome.storage.local.get(['port', 'token'], (items) => {
    if (items.port) portInput.value = items.port;
    if (items.token) tokenInput.value = items.token;
    checkConnection();
  });

  saveBtn.addEventListener('click', () => {
    const port = Number(portInput.value.trim() || 9876);
    const token = tokenInput.value.trim();
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      statusText.textContent = 'Invalid port';
      return;
    }

    chrome.storage.local.set({ port, token }, () => {
      statusText.textContent = 'Settings saved. Connecting...';
      setTimeout(checkConnection, 800);
    });
  });

  function checkConnection() {
    const port = Number(portInput.value.trim() || 9876);
    const token = tokenInput.value.trim();

    if (!token) {
      dot.className = 'badge';
      statusText.textContent = 'Token required';
      return;
    }

    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const timeout = setTimeout(() => {
        dot.className = 'badge';
        statusText.textContent = 'Authentication timed out';
        ws.close();
      }, 3000);
      let authenticated = false;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', v: 1, token, browser: 'chrome' }));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type !== 'hello-ack' || msg.status !== 'authenticated') return;
          authenticated = true;
          clearTimeout(timeout);
          dot.className = 'badge connected';
          statusText.textContent = 'Authenticated with RealtimeCC';
          ws.close();
        } catch {}
      };
      ws.onclose = (event) => {
        clearTimeout(timeout);
        if (!authenticated && event.code === 1008) {
          dot.className = 'badge';
          statusText.textContent = 'Invalid pairing token';
        }
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        dot.className = 'badge';
        statusText.textContent = 'App not running or port blocked';
      };
    } catch {
      dot.className = 'badge';
      statusText.textContent = 'Connection failed';
    }
  }
});
