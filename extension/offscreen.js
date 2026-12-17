// Offscreen capture lifecycle. Transport is deliberately not enabled yet.
let capture = null;
let generation = 0;
async function stopCapture() {
  generation++;
  const old = capture;
  capture = null;
  if (!old) return;
  old.socket?.close();
  old.stream.getTracks().forEach(track => track.stop());
  try { old.node?.disconnect(); } catch {}
  try { old.source?.disconnect(); } catch {}
  await old.context?.close().catch(() => {});
}
async function startCapture(streamId, transport) {
  const stopping = stopCapture();
  const epoch = generation;
  await stopping;
  if (epoch !== generation) throw new Error('Capture cancelled');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: false
  });
  if (epoch !== generation) {
    stream.getTracks().forEach(track => track.stop());
    throw new Error('Capture cancelled');
  }
  const current = { stream, context: null, source: null, node: null };
  capture = current;
  try {
    const context = current.context = new AudioContext();
    await context.audioWorklet.addModule('pcm-worklet.js');
    if (capture !== current) throw new Error('Capture cancelled');
    current.source = context.createMediaStreamSource(stream);
    current.node = new AudioWorkletNode(context, 'realtimecc-pcm');
    const socket = current.socket = new WebSocket('ws://127.0.0.1:' + transport.port + '/tab-audio');
    let authenticated = false;
    const timer = setTimeout(() => { if (!authenticated && capture === current) void stopCapture(); }, 3000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', v: 1, tabId: transport.tabId, nonce: transport.nonce }));
    socket.onmessage = event => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'hello-ack' && msg.status === 'authenticated') { authenticated = true; clearTimeout(timer); }
      } catch {}
    };
    socket.onclose = () => { clearTimeout(timer); if (capture === current) void stopCapture(); };
    socket.onerror = () => socket.close();
    current.node.port.onmessage = ({ data }) => {
      if (!authenticated || capture !== current || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 32768) return;
      if (data?.type !== 'pcm' || !(data.buffer instanceof ArrayBuffer) || data.buffer.byteLength !== 2560) return;
      const frame = new Uint8Array(2568);
      const header = new DataView(frame.buffer);
      header.setUint32(0, 0x52544343);
      header.setUint32(4, data.sequence);
      frame.set(new Uint8Array(data.buffer), 8);
      socket.send(frame);
    };
    current.source.connect(current.node).connect(context.destination);
    for (const track of stream.getTracks()) {
      track.addEventListener('ended', () => { if (capture === current) void stopCapture(); });
    }
    await context.resume();
    if (capture !== current) throw new Error('Capture cancelled');
  } catch (error) {
    if (capture === current) await stopCapture();
    throw error;
  }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.target !== 'realtimecc-offscreen') return;
  if (message.type === 'capture-stop') {
    stopCapture().then(() => reply({ ok: true }), error => reply({ ok: false, error: String(error) }));
    return true;
  }
  if (message.type === 'capture-start' && typeof message.streamId === 'string') {
    const t = message.transport;
    if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65535 || !Number.isSafeInteger(t.tabId) || t.tabId < 0 || !/^[a-f0-9]{48}$/.test(t.nonce || '')) { reply({ ok: false, error: 'Invalid transport' }); return; }
    startCapture(message.streamId, t).then(() => reply({ ok: true }), error => reply({ ok: false, error: String(error) }));
    return true;
  }
});
