# Realtime Media 3.0

On 2026-12-20 HPD-RealtimeMedia moved to one media-neutral call model and one RTP transport under every route. `AudioCall` became `Call` with `call.Audio` and `call.Dtmf`, the route packages moved from `HPD-Audio.*` to `HPD-Calls.*`, `RtpAudioSession` became `AudioPipeline` on a new `RtpTransport`, the signaling contract became 3.0.0, and LiveKit moved to server v1.14.1 and LiveKit SIP v1.29.0. Audio behavior is the same except for the changes below.

## Why It Changed

**A call is more than its audio.** Identity, state, and digits do not depend on the media a call carries, and the media will grow beyond audio. `Call` now holds what every call has, and hands the audio to `call.Audio` and the digits to `call.Dtmf`. `call.Media` (`CallMediaKinds`) says what a call carries, and a route that does not carry a kind refuses a dial request for it with `CallFailure.MediaNotSupported`. Video is not yet supported.

**RTP belongs under every route.** WebRTC, SIP, and LiveKit each ran their own RTP session with their own idea of SSRCs, sequence numbers, RTCP, and retransmission. `HPD-Media.RtpTransport` is one transport per media path, with W3C-shaped transceivers, senders, and receivers, and the audio pipeline runs on it.

## Changed Behavior

| Before | After |
| --- | --- |
| `call.InboundAudio`, `OutboundAudio`, `ReadAudioAsync`, `PlayAsync`, `Playback`, `ClearOutboundAudioAsync` | `call.Audio.Inbound`, `Outbound`, `ReadAsync`, `PlayAsync`, `Playback`, `ClearAsync` |
| `call.CanSendDtmf`, `ReadDtmfAsync`, `SendDtmfAsync` | `call.Dtmf.CanSend`, `ReadAsync`, `SendAsync` |
| `AudioCallStatistics` held `ReceivedPackets`, `DroppedPackets`, and `RoundTripTime` | `CallStatistics` holds `RoundTripTime`, and `call.Audio.Statistics` holds `ReceivedPackets`, `DroppedPackets`, and `LostPackets` |
| `AudioCallOptions.InboundAudioSink`, `InboundFrameCapacity`, `DetectInBandDtmf` | The same members on `CallOptions.Audio` (`CallAudioOptions`) |
| The WebRTC offer had no `a=extmap-allow-mixed` | An offer carries session-level `a=extmap-allow-mixed`; an answer carries it only when the offer did |
| A NACK resent the stored SRTP bytes | The packet is written and protected again: the same SSRC, sequence number, and payload, with a newly computed SRTP tag |
| One RTCP compound per session | One per transport, with one CNAME |
| `MaxPacketSize` was 1500 | It is 1200 (`RtpTransportOptions.MaxPacketSize`) |
| The ICE-TCP send queue held 128 frames | It holds 256 KiB of RTP and RTCP packets, with 32 KiB kept for control traffic |
| The SRTP replay window was 64, with SDES alone able to change it | It is configurable up to 1024 per media kind; audio stays at 64 |
| A sender that stopped sending kept sending RTCP sender reports | It falls back to receiver reports after two report intervals, and skips BYE with more than 50 members or when nothing was sent (RFC 3550 sections 6.3.7 and 6.3.8) |
| `HPD-Audio.Rtp` held `RtpAudioCall`, the session, and the media map | `HPD-Calls.Rtp` holds `RtpCall`, `RtpCallOptions`, and `RtpAudioCodec`; `HPD-Audio.Rtp` holds `AudioPipeline` and the media map; `HPD-Media.RtpTransport` holds the transport |
| The signaling contract was `hpd-realtime-media-v2.json`, version 2.3.0, with the tag `WebRtcAudioCalls` | `hpd-realtime-media-v3.json`, version 3.0.0, with the tag `WebRtcCalls` and the new reason `media_not_supported`; the paths and shapes are the same |
| The TypeScript client was `RealtimeAudioCall` | `RealtimeCall`, in `@hpd/realtime-media-client` 0.2.0 |
| The health check was `audio-calls-host` | It is `calls-host` |
| LiveKit server v1.13.11 and LiveKit SIP v1.26.0 | v1.14.1 and v1.29.0; the protocol definitions are livekit/protocol `74479d5d92ba` |

Also in this release:

- An extmap answer follows RFC 8285 section 7: a direction qualifier on an offered extension is answered in reverse, identifiers 4096 to 4351 are renumbered into the valid range, and identifiers outside 1 to 255 and 4096 to 4351 are not answered. Browser answers do not change.
- A WebRTC renegotiation that stops sending ends a DTMF digit in progress with its end packets.
- Packets of unknown payload types are dropped without concealment and counted in `UnknownPayloadPackets`.
- The playback pause race is fixed: a call kind's pause during a playback keeps its tail, and the application's `call.Audio.Resume()` does not end that pause.
- WebRTC and LiveKit detect a gone peer by ICE consent freshness, and only SIP has an RTP media timeout.

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `Call.Media`, `CallMediaKinds`, `CallFailure.MediaNotSupported`, `ICallFrontEnd.Media`, `ICallDialer.Media`, `CallDialRequest.Media` | `HPD-Calls`, `HPD-RealtimeMedia.Hosting` | What a call or route carries, and the refusal of a dial request for a kind it does not carry. |
| `CallAudio`, `CallDtmf`, `AudioStatistics`, `CallAudioOptions` | `HPD-Calls` | The audio and the digits of a call. |
| `RtpTransport`, `RtpSender`, `RtpReceiver`, `RtpTransportOptions`, `RtpTransportParameters`, `RtpKeying.Srtp` | `HPD-Media.RtpTransport` | One transport per media path: senders, receivers, encodings, header extensions, packet size, the pacer, RTCP, retransmission, and the demultiplexer. |
| `AudioPipeline`, `AudioPipelineOptions`, `AudioSendScheduling`, `RtpAudioMediaMapSide` | `HPD-Audio.Rtp` | The audio on a transport; `RtpAudioMediaMap.TryCreate` takes a side for each end. |
| `SdpMediaNegotiator`, `SdpMediaOfferOptions`, `SdpFormatRules` | `HPD-Media.Sdp` | The generic offer and answer of one RTP m-line of any media kind. |
| `WebRtcTransceiverInit`, `WebRtcTransceiver.Sender`, `Receiver`, `SetCodecPreferences`, `Stop`; `WebRtcPeerConnectionOptions.Codecs`, `HeaderExtensions`, `Transport`; `WebRtcPeerConnection.Transport` | `HPD-Media.WebRTC` | Transceivers as in W3C WebRTC, and the connection's transport. |
| `LiveKitLocalTrack`, `LiveKitRemoteTrack`, `LiveKitTrackInfo.Width`, `Height`, `Layers`, `Codecs` | `HPD-Media.LiveKit` | LiveKit tracks of any kind, and what a room reports about a remote track. |
| `RtpCall.Pipeline`, `RtpCall.Transport`, `SipRtpMedia.Pipeline` | `HPD-Calls.Rtp`, `HPD-Calls.Sip` | The pipeline and the transport of an RTP call. |

## Removed

Nothing from the audio behavior is removed. These names are gone and have no alias: `RtpAudioSession`, `IRtpKeying`, `RtpKeying.ProtectedByPath`, `IRtpStreamPath`, `WebRtcMediaStream`, `WebRtcHeaderExtensions`, `WebRtcSessionDescriptionBuilder`, `SdpRtpAudioFormatMapBuilder`, `WebRtcPeerConnectionOptions.Audio`, `EnableNack`, `UnknownSsrc`, and `StreamReceiveCapacity`, and the `HPD-Audio.Calls`, `HPD-Audio.Sip`, `HPD-Audio.WebRTC`, `HPD-Audio.LiveKit`, and `HPD-Audio.Carriers` packages.

## Move Code Across

[Migrating To 3.0](/guides/migrating-to-3) lists every old and new name, the members that moved onto `call.Audio` and `call.Dtmf`, and the behavior that differs. The short version for a server:

```csharp
using HPD.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))
    {
        call.Audio.Outbound.TryWrite(frame);
    }
})
.AddWebRtc();

var app = builder.Build();
app.MapCalls();
app.Run();
```

**A client generated from the 2.x contract.** The paths, operations, and shapes are the same, so it keeps working. Regenerate it from `hpd-realtime-media-v3.json` to get the new `media_not_supported` reason.

**A log filter on `HPD.Audio.Rtp.RtpAudioSession` or events 5203 to 5205, 5208 to 5210, and 5727 to 5729.** Use `HPD.Audio.Rtp.AudioPipeline` (events 5200 to 5399) and, for the path, keys, media timeout, and unknown SSRCs, `HPD.Media.RtpTransport.RtpTransport` (events 5800 to 5899).

## Next

- [Migrating To 3.0](/guides/migrating-to-3): the name table and the steps.
- [Call Model](/concepts/call-model): `Call`, `call.Audio`, and `call.Dtmf`.
- [RtpTransport](/reference/rtp-transport): the transport under every RTP route.
- [Changelog](/changelog/): every release that changed the API.
