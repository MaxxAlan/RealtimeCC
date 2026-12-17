// Dedicated tab audio protocol; transport and session authorization are separate.
export const TAB_PCM_BYTES = 2560;
export const TAB_AUDIO_HEADER_BYTES = 8;
export const TAB_AUDIO_FRAME_BYTES = TAB_AUDIO_HEADER_BYTES + TAB_PCM_BYTES;

export interface TabAudioFrame {
  sequence: number;
  buffer: ArrayBuffer;
}

export function decodeTabAudioFrame(data: Uint8Array): TabAudioFrame {
  if (data.byteLength !== TAB_AUDIO_FRAME_BYTES) throw new Error('Invalid tab audio frame length');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, false) !== 0x52544343) throw new Error('Invalid tab audio magic');
  const sequence = view.getUint32(4, false);
  const buffer = new ArrayBuffer(TAB_PCM_BYTES);
  new Uint8Array(buffer).set(data.subarray(TAB_AUDIO_HEADER_BYTES));
  return { sequence, buffer };
}

export class TabAudioSequence {
  private next = 0;
  public dropped = 0;
  accept(sequence: number): boolean {
    if (!Number.isSafeInteger(sequence) || sequence < this.next || sequence > 0xffffffff) return false;
    this.dropped += sequence - this.next;
    this.next = sequence + 1;
    return true;
  }
}
