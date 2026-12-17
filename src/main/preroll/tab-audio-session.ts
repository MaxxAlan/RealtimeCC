import crypto from 'node:crypto';
import { decodeTabAudioFrame, TabAudioSequence } from './tab-audio-protocol';

export class TabAudioSession {
  private active: { tabId: number; nonce: string; sequence: TabAudioSequence; owner: object | null } | null = null;
  constructor(private readonly onAudio: (chunk: { buffer: ArrayBuffer; capturedAt: number }) => void, private readonly onDisconnect?: () => void) {}

  // Only the trusted desktop session controller may call begin.
  begin(tabId: number): string {
    if (!Number.isSafeInteger(tabId) || tabId < 0) throw new Error('Invalid tab ID');
    const nonce = crypto.randomBytes(24).toString('hex');
    this.active = { tabId, nonce, sequence: new TabAudioSequence(), owner: null };
    return nonce;
  }

  attach(tabId: number, nonce: string, owner: object): boolean {
    const session = this.active;
    if (!session || session.tabId !== tabId || session.owner !== null || typeof nonce !== 'string') return false;
    const expected = Buffer.from(session.nonce);
    const actual = Buffer.from(nonce);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
    session.owner = owner;
    return true;
  }

  ingest(owner: object, data: Uint8Array): boolean {
    const session = this.active;
    if (!session || session.owner !== owner) return false;
    const frame = decodeTabAudioFrame(data);
    if (!session.sequence.accept(frame.sequence)) return false;
    this.onAudio({ buffer: frame.buffer, capturedAt: Date.now() });
    return true;
  }

  disconnect(owner: object): void {
    if (this.active?.owner === owner) { this.stop(); this.onDisconnect?.(); }
  }

  stop(): void { this.active = null; }
  get droppedFrames(): number { return this.active?.sequence.dropped ?? 0; }
}
