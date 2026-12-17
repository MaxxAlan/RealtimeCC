// RealtimeCC Background Service Worker
const DEFAULT_PORT = 9876;
let ws = null;
let authenticated = false;
let reconnectTimer = null;
let handshakeTimer = null;
let reconnectDelayMs = 1000;
let config = { port: DEFAULT_PORT, token: '' };

const activeTabs = new Map(); // tabId -> { port, lastMedia }

// Load configuration
chrome.storage.local.get(['port', 'token'], (items) => {
  if (items.port) config.port = Number(items.port);
  if (items.token) config.token = String(items.token);
  connectWebSocket();
});

chrome.storage.onChanged.addListener((changes) => {
  let changed = false;
  if (changes.port) {
    config.port = Number(changes.port.newValue);
    changed = true;
  }
  if (changes.token) {
    config.token = String(changes.token.newValue);
    changed = true;
  }
  if (changed) {
    if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (ws) {
      const previous = ws;
      ws = null;
      authenticated = false;
      previous.close();
    }
    connectWebSocket();
  }
});

function connectWebSocket() {
  if (ws || !config.token) return;

  const url = `ws://127.0.0.1:${config.port}/ws`;
  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect();
    return;
  }

  const socket = ws;
  socket.onopen = () => {
    if (ws !== socket) return;
    handshakeTimer = setTimeout(() => { if (ws === socket && !authenticated) socket.close(); }, 5000);
    socket.send(JSON.stringify({
      type: 'hello',
      v: 1,
      token: config.token,
      browser: 'chrome'
    }));
  };

  socket.onmessage = (event) => {
    if (ws !== socket) return;
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'hello-ack' && msg.status === 'authenticated') {
        authenticated = true;
        reconnectDelayMs = 1000;
        if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }

    // Send latest media for all active tabs
    for (const [tabId, data] of activeTabs) {
      if (data.lastMedia) {
        sendWs({ type: 'media', tabId, ...data.lastMedia });
      }
    }
        return;
      }
      if (authenticated && msg.type === 'command') {
        const targetTab = activeTabs.get(msg.tabId);
        if (targetTab && targetTab.port) {
          targetTab.port.postMessage(msg);
        }
      }
    } catch {}
  };

  socket.onclose = (event) => {
    if (ws !== socket) return;
    ws = null;
    authenticated = false;
    if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
    if (event.code !== 1008) scheduleReconnect();
  };

  socket.onerror = () => {
    socket.close();
  };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectDelayMs = Math.min(10000, reconnectDelayMs * 1.5);
    connectWebSocket();
  }, reconnectDelayMs);
}

function sendWs(data) {
  if (authenticated && ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(data));
    } catch {}
  }
}

// Manage content script connections
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'realtimecc-video') return;

  const tabId = port.sender?.tab?.id;
  if (!Number.isSafeInteger(tabId) || tabId < 0 || port.sender?.frameId !== 0) { port.disconnect(); return; }
  const previous = activeTabs.get(tabId);
  activeTabs.set(tabId, { port, lastMedia: null });
  if (previous) { try { previous.port.disconnect(); } catch {} }

  port.onMessage.addListener((msg) => {
    if (activeTabs.get(tabId)?.port !== port || !msg || typeof msg !== 'object') return;

    if (msg.type === 'media') {
      const tabData = activeTabs.get(tabId);
      if (tabData) tabData.lastMedia = msg;
      sendWs({ type: 'media', ...msg, tabId });
    } else if (msg.type === 'tick') {
      sendWs({ type: 'tick', ...msg, tabId });
    } else if (msg.type === 'event') {
      if (msg.name === 'tab_closed') activeTabs.get(tabId).lastMedia = null;
      sendWs({ type: 'event', ...msg, tabId });
    } else if (msg.type === 'autoplay_rejected') {
      sendWs({ type: 'event', tabId, name: 'autoplay_rejected', message: msg.message });
    }
  });

  port.onDisconnect.addListener(() => {
    if (activeTabs.get(tabId)?.port !== port) return;
    activeTabs.delete(tabId);
    sendWs({ type: 'event', tabId, name: 'tab_closed' });
  });
});
