import http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { TabAudioSession } from './tab-audio-session';
import { TAB_AUDIO_FRAME_BYTES } from './tab-audio-protocol';

// Mount on a dedicated loopback HTTP server, never on a public listener.
export function mountTabAudioTransport(server: http.Server, session: TabAudioSession): () => void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const upgrade = (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    if (request.url !== '/tab-audio' || !/^chrome-extension:\/\/[a-p]{32}$/.test(request.headers.origin || '') ||
        request.socket.remoteAddress !== '127.0.0.1') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws));
  };
  server.on('upgrade', upgrade);
  wss.on('connection', ws => {
    let authenticated = false;
    let count = 0;
    let windowStart = Date.now();
    const timeout = setTimeout(() => ws.terminate(), 3000);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { clearTimeout(timeout); session.disconnect(ws); });
    ws.on('message', (data, binary) => {
      try {
        const now = Date.now();
        if (now - windowStart >= 1000) { windowStart = now; count = 0; }
        if (++count > 30) { ws.close(1008, 'Rate limit'); return; }
        if (!authenticated) {
          if (binary) throw new Error('Authentication required');
          const msg = JSON.parse(data.toString());
          if (msg.type !== 'hello' || msg.v !== 1 || !session.attach(msg.tabId, msg.nonce, ws)) throw new Error('Unauthorized');
          authenticated = true;
          clearTimeout(timeout);
          ws.send(JSON.stringify({ type: 'hello-ack', status: 'authenticated' }));
          return;
        }
        if (!binary || !Buffer.isBuffer(data) || data.length !== TAB_AUDIO_FRAME_BYTES || !session.ingest(ws, data)) {
          ws.close(1008, 'Invalid audio frame');
        }
      } catch { ws.close(1008, 'Invalid message'); }
    });
  });
  return () => {
    server.off('upgrade', upgrade);
    for (const ws of wss.clients) { session.disconnect(ws); ws.terminate(); }
    wss.close();
  };
}
