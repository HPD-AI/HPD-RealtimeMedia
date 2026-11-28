# Changelog

Breaking changes to HPD-RealtimeMedia, newest first. Every other page on this site describes the current API only; these entries are the one place that says what changed and how to move code across.

| Date | Change | Breaks |
| --- | --- | --- |
| 2026-11-28 | [Carrier Calls](/changelog/2026-11-28-carrier-calls): phone calls through carriers with `CarrierAudioCall` and `CarrierCallEndpoint`, a Twilio provider, `AudioBridge` for connecting two calls, `MapCarrierCalls`, and `AudioCallHost.MaxCalls`. | None |
| 2026-11-28 | [Media Foundations](/changelog/2026-11-28-media-foundations): `HPD-Audio.Resampling`, the L16 codec, an inbound jitter buffer with loss concealment, outbound pacing with backpressure and `ClearOutboundAudioAsync`, and the DTMF model on `AudioCall`. | `AudioEncoding.Pcm16` renamed, `IRealtimeAudioDecoder.Capabilities`, `OutboundAudio.WriteAsync` waits, WebRTC calls paced by default |
| 2026-11-28 | [Hang-Up And Network Fixes](/changelog/2026-11-28-hang-up-and-network-fixes): a `DELETE` hang-up and signaling contract `2.1.0`, UDP port ranges, server-reflexive candidates from the call's socket, end-of-candidates, SDP connection data, and lazy libopus loading. | Removed ICE options and types, TypeScript `close()` behavior, signaling contract version |
| 2026-11-27 | [One Call Model](/changelog/2026-11-27-call-model): `AudioCall` and `AudioCallHost` for every call kind, an RTP audio session with pluggable keying, and signaling contract `2.0.0`. | .NET API, signaling contract version, TypeScript type names |

## Next

- [Carrier Calls](/changelog/2026-11-28-carrier-calls): the phone, Twilio, and bridging packages, and what changed in the existing ones.
- [Media Foundations](/changelog/2026-11-28-media-foundations): resampling, L16, the jitter buffer, pacing, and DTMF, and how to move code across.
- [Hang-Up And Network Fixes](/changelog/2026-11-28-hang-up-and-network-fixes): what was added and removed, and how to move code across.
- [Getting Started](/getting-started/): the current API from the first call.
