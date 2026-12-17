# Tab audio capture — implementation contract

Status: proposed; not implemented or runtime verified.

## P0 capture
Chrome/Edge MV3 (Chromium 116+): user clicks Start capture in extension; service worker obtains tabCapture stream ID and passes it to an offscreen document. Offscreen document owns MediaStream and AudioContext, restores audible playback through destination, and uses AudioWorklet to downmix and resample to 16 kHz signed PCM16 little-endian. Stop on explicit user action, track ended, tab closed, or app disconnect. Never silently restart capture.

## P0 transport
Use a dedicated authenticated loopback WebSocket endpoint, separate from existing 4 KB metadata bridge. Pairing token, protocol version, selected tab, capture session nonce, monotonically increasing sequence; binary frames of 80 ms (2560 bytes PCM), bounded buffering, explicit gap counters. Reject oversized, malformed, unauthenticated and stale frames. Never log PCM or pairing tokens. No remote bind.

## P0 Windows routing
Add exclusive session source selection: system loopback OR browser tab. Route accepted tab PCM into existing handleAudio({buffer,capturedAt}) only while the user-selected session is running. Disable loopback ingestion during tab sessions and reject frames from other tabs. Cloud requires explicit consent for the current session; disconnect stops forwarding, no automatic cloud restart. Local mode must not contact cloud endpoints.

## P1 captions
Return session-scoped caption events to selected tab only; render text with textContent, never HTML. Clear overlay on seek, stop and session change. Preserve native audio and allow caption overlay toggle.

## Acceptance
- Chrome and Edge on Windows 11: start/stop, tab close, navigation, app restart, permission rejection.
- Two audible tabs: only selected tab reaches ASR; no duplicated system loopback audio.
- Local offline: network disabled, captions and translation work with installed models.
- Cloud: no audio before consent; stop immediately on disconnect or revocation.
- Transport: reject wrong token, stale nonce, duplicate sequence, malformed frames; bounded memory under slow receiver.
- Measure capture-to-visible p50/p95, dropped audio and RTF; target p50 <500 ms and p95 <1000 ms for ASR, report translation latency separately. Benchmark GTX 1650 4 GB and CPU-only; do not claim targets until measured.
