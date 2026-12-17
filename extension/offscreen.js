// Offscreen capture lifecycle. Transport is deliberately not enabled yet.
let capture = null;
let generation = 0;
async function stopCapture() {
  generation++;
  const old = capture;
  capture = null;
  if (!old) return;
  old.stream.getTracks().forEach(track => track.stop());
  try { old.node?.disconnect(); } catch {}
  try { old.source?.disconnect(); } catch {}
  await old.context?.close().catch(() => {});
}
async function startCapture(streamId) {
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
    // Do not queue PCM messages until an authenticated transport is attached.
    current.node.port.onmessage = () => {};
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
    startCapture(message.streamId).then(() => reply({ ok: true }), error => reply({ ok: false, error: String(error) }));
    return true;
  }
});
