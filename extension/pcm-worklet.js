// Capture DSP only; no network or capture permission is requested here.
class RealtimeCCPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.remaining = this.ratio;
    this.sum = 0;
    this.frame = new Int16Array(1280);
    this.offset = 0;
    this.sequence = 0;
  }
  process(inputs, outputs) {
    const channels = inputs[0];
    if (!channels || !channels.length) return true;
    // Preserve playback through the worklet output.
    const output = outputs[0] || [];
    for (let c = 0; c < output.length; c++) {
      output[c].set(channels[c] || channels[0]);
    }
    for (let i = 0; i < channels[0].length; i++) {
      let mono = 0;
      for (const channel of channels) mono += channel[i] || 0;
      mono /= channels.length;
      let weight = 1;
      while (weight > 1e-9) {
        const take = Math.min(weight, this.remaining);
        this.sum += mono * take;
        this.remaining -= take;
        weight -= take;
        if (this.remaining <= 1e-9) {
          const sample = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.frame[this.offset++] = Math.round(sample * (sample < 0 ? 32768 : 32767));
          this.sum = 0;
          this.remaining = this.ratio;
          if (this.offset === this.frame.length) {
            const buffer = this.frame.buffer;
            this.port.postMessage({ type: 'pcm', sequence: this.sequence++, buffer }, [buffer]);
            this.frame = new Int16Array(1280);
            this.offset = 0;
          }
        }
      }
    }
    return true;
  }
}
registerProcessor('realtimecc-pcm', RealtimeCCPCM);
