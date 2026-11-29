# Changelog

Breaking changes to HPD-RealtimeMedia, newest first. Every other page on this site describes the current API only; these entries are the one place that says what changed and how to move code across.

| Date | Change | Breaks |
| --- | --- | --- |
| 2026-11-29 | [SIP Calls](/changelog/2026-11-29-sip-calls): SIP calls through trunks, PBXs, and softphones with `SipEndpoint` and `SipAudioCall`, trunk configuration, `AddSipEndpoint`, and a call model shared with SIP calls: `AudioCall.Direction`, seven call-outcome failure reasons, `Rejected` and `Transferred` endings, audio endpoints that outlive the media beneath them with an outbound gate, and `SipSdpNegotiator` rollback. | `CarrierCallDirection` replaced by `AudioCallDirection`, new `AudioCallFailure`, `AudioCallEnd`, and `DtmfSource` members, call-kind constructors and `OpenOutbound`, signaling contract `2.3.0` |
| 2026-11-29 | [SIP Signaling And STUN](/changelog/2026-11-29-sip-signaling): `HPD-Media.Sip`, a SIP stack with UDP, TCP, and TLS, RFC 3263 DNS, INVITE sessions over opaque bodies, digest authentication, registration, and OPTIONS; and `HPD-Media.Stun`, the STUN codec ICE, TURN, and SIP share. | The STUN types moved from `HPD.Media.WebRTC` to `HPD.Media.Stun`, `IceStunMessageClass` renamed |
| 2026-11-28 | [DTMF, SIP Media, And SDES](/changelog/2026-11-28-dtmf-sip-media-and-sdes): DTMF on every call kind and from the browser, `HPD-Audio.Sip` for the media of SIP calls, `HPD-Media.Sdes`, AES-192/256 and AES-256-GCM SRTP, and session latching, separate RTCP, media timeout, idle fill, and packet time. | `RtpAudioMediaMap.TryCreate` and `FormatMap`, `SrtpProtectionMaterial.Mki`, the SRTP builder name, a `UdpDatagramPath` constructor, `CarrierAudioCall.CanSendDtmf`, signaling contract `2.2.0` |
| 2026-11-28 | [Carrier Calls](/changelog/2026-11-28-carrier-calls): phone calls through carriers with `CarrierAudioCall` and `CarrierCallEndpoint`, a Twilio provider, `AudioBridge` for connecting two calls, `MapCarrierCalls`, and `AudioCallHost.MaxCalls`. | None |
| 2026-11-28 | [Media Foundations](/changelog/2026-11-28-media-foundations): `HPD-Audio.Resampling`, the L16 codec, an inbound jitter buffer with loss concealment, outbound pacing with backpressure and `ClearOutboundAudioAsync`, and the DTMF model on `AudioCall`. | `AudioEncoding.Pcm16` renamed, `IRealtimeAudioDecoder.Capabilities`, `OutboundAudio.WriteAsync` waits, WebRTC calls paced by default |
| 2026-11-28 | [Hang-Up And Network Fixes](/changelog/2026-11-28-hang-up-and-network-fixes): a `DELETE` hang-up and signaling contract `2.1.0`, UDP port ranges, server-reflexive candidates from the call's socket, end-of-candidates, SDP connection data, and lazy libopus loading. | Removed ICE options and types, TypeScript `close()` behavior, signaling contract version |
| 2026-11-27 | [One Call Model](/changelog/2026-11-27-call-model): `AudioCall` and `AudioCallHost` for every call kind, an RTP audio session with pluggable keying, and signaling contract `2.0.0`. | .NET API, signaling contract version, TypeScript type names |

## Next

- [SIP Calls](/changelog/2026-11-29-sip-calls): SIP calls, the endpoint, and trunks; the call model changes for them, and how to move code across.
- [SIP Signaling And STUN](/changelog/2026-11-29-sip-signaling): the SIP stack, the STUN package, and how to move STUN code across.
- [DTMF, SIP Media, And SDES](/changelog/2026-11-28-dtmf-sip-media-and-sdes): DTMF, SIP media, SDES, and how to move code across.
- [Carrier Calls](/changelog/2026-11-28-carrier-calls): the phone, Twilio, and bridging packages, and what changed in the existing ones.
- [Getting Started](/getting-started/): the current API from the first call.
