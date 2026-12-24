# Migrating To 3.0

This guide moves code from the 2.x names to 3.0: the old and new name of every type that was renamed or moved, the members that moved onto `call.Audio` and `call.Dtmf`, the options that changed shape, and the few behaviors that differ on the wire. It is for developers who upgrade an application, a custom call kind, or a client.

## When To Use This

Use it when a build fails after you update the packages, or before you update, to size the change. Most of the change is renaming, and the audio behavior is the same: a call carries the same audio, the same DTMF, and the same wire signaling. What differs is the names, where the audio members live, and the lower RTP and SDP layers, which are now media-neutral.

The reshape has three parts:

- **The call model.** `AudioCall` becomes `Call`, and its audio and DTMF members move to `call.Audio` and `call.Dtmf`. Every route package moves from `HPD-Audio.*` to `HPD-Calls.*`. See [Call Model](/concepts/call-model).
- **The RTP core.** One [`RtpTransport`](/reference/rtp-transport) per media path replaces the per-stream session, with W3C-shaped senders and receivers. `RtpAudioSession` becomes `AudioPipeline`, which runs on a transport.
- **The pins.** LiveKit server moves to v1.14.1 and LiveKit SIP to v1.29.0.

## Rename Table

Apply these renames first, as plain text replacements, longest name first. Each row lists the old name and the new one.

### Call Model

| Old | New |
| --- | --- |
| `AudioCall` | `Call` |
| `AudioCallHost`, `AudioCallHostOptions`, `AudioCallHandler`, `AudioCallHandlerStart` | `CallHost`, `CallHostOptions`, `CallHandler`, `CallHandlerStart` |
| `IAudioCallHandler`, `IAudioCallDialer`, `AudioCallDialRequest` | `ICallHandler`, `ICallDialer`, `CallDialRequest` |
| `AudioCallState`, `AudioCallDirection`, `AudioCallFailure`, `AudioCallEnd`, `AudioCallException` | `CallState`, `CallDirection`, `CallFailure`, `CallEnd`, `CallException` |
| `AudioCallParty`, `AudioCallIdentity` | `CallParty`, `CallIdentity` |
| `AudioCallStatistics` (`ReceivedPackets`, `DroppedPackets`, `RoundTripTime`) | `CallStatistics` (`RoundTripTime`) and `call.Audio.Statistics` (`AudioStatistics`: `ReceivedPackets`, `DroppedPackets`, `LostPackets`) |
| `AudioCallOptions` | `CallOptions`, with the audio options in `CallOptions.Audio` (`CallAudioOptions`) |
| `AudioCallDiagnostics`, `AudioCallMetrics`, `AudioCallRefusalReasons` | `CallDiagnostics`, `CallMetrics`, `CallRefusalReasons` |
| `AudioCallPlayback` | `AudioPlayback` |
| `AudioCallFailure` JSON schema, `AudioCallProblem` | `CallFailure`, `CallProblem` |

The meter and activity source (`HPD.RealtimeMedia`) and the instrument names (`hpd.call.*`, `hpd.calls.*`, `hpd.call.audio.packets.lost`) do not change.

### Route Packages And Types

| Old package and types | New package and types |
| --- | --- |
| `HPD-Audio.Calls` (`HPD.Audio.Calls`) | `HPD-Calls` (`HPD.Calls`) |
| `HPD-Audio.Rtp`: `RtpAudioCall`, `RtpAudioCallOptions`, `RtpAudioCodec` | `HPD-Calls.Rtp` (`HPD.Calls.Rtp`): `RtpCall`, `RtpCallOptions`, `RtpAudioCodec` |
| `HPD-Audio.WebRTC`: `WebRtcAudioCall`, `WebRtcAudioCallOptions`, `WebRtcAudioCallEndpoint`, `WebRtcAudioCallJsonContext` | `HPD-Calls.WebRTC` (`HPD.Calls.WebRTC`): `WebRtcCall`, `WebRtcCallOptions`, `WebRtcCallEndpoint`, `WebRtcCallJsonContext` |
| `HPD-Audio.Sip`: `SipAudioCall`, `SipAudioCallOptions`, `SipEndpoint`, the trunks, `SipSdpNegotiator`, `SipRtpMedia` | `HPD-Calls.Sip` (`HPD.Calls.Sip`): `SipCall`, `SipCallOptions`, `SipEndpoint`, the trunks, `SipSdpNegotiator`, `SipRtpMedia` |
| `HPD-Audio.Carriers`, `HPD-Audio.Carriers.Twilio`: `CarrierAudioCall`, `CarrierAudioCallOptions`, `CarrierAudioCallStatistics` | `HPD-Calls.Carriers`, `HPD-Calls.Carriers.Twilio` (`HPD.Calls.Carriers`, `HPD.Calls.Carriers.Twilio`): `CarrierCall`, `CarrierCallOptions`, `CarrierCallStatistics` |
| `HPD-Audio.LiveKit`: `LiveKitAudioCall`, `LiveKitAudioCallOptions` | `HPD-Calls.LiveKit` (`HPD.Calls.LiveKit`): `LiveKitCall`, `LiveKitCallOptions` |
| `HPD-Audio.Bridging` (`AudioBridge`) | Unchanged; it bridges `call.Audio` of two `Call`s. |

`HPD-Audio.Rtp` keeps the audio pipeline, `RtpAudioMediaMap`, and the DTMF and jitter-buffer options. Every package keeps its folder layout, and the package IDs follow the project names. The loggers move with the types: `HPD.Calls.CallHost`, `HPD.Calls.WebRTC.WebRtcCall`, `HPD.Calls.Sip.SipCall`, and so on.

### Hosting And ASP.NET Core

| Old | New |
| --- | --- |
| `AddAudioCalls` (three overloads), `IAudioCallsBuilder` | `AddCalls`, `ICallsBuilder` |
| `IAudioCallFrontEnd`, `AudioCallsBuilderExtensions.AddFrontEnd` | `ICallFrontEnd` (with a `Media` property), `CallsBuilderExtensions.AddFrontEnd` |
| `AddSip`, `AddLiveKit`, `AddWebRtc`, `AddTwilio`, `AddCarriers` | The same names, on `ICallsBuilder`. |
| `MapAudioCalls(webRtcPattern, carrierPattern)` | `MapCalls(webRtcPattern, carrierPattern)` |
| `IHealthChecksBuilder.AddAudioCalls`, the check name `audio-calls-host` | `AddCalls`, the check name `calls-host` |
| `AudioCallRoutes`, `AudioCallProblem`, `AudioCallProblemJsonContext` | `CallRoutes`, `CallProblem`, `CallProblemJsonContext` |
| `RealtimeMediaDefaults.WebRtc`, `.Sip`, `.LiveKit` | The same names, returning the renamed options. |
| The logger `HPD.RealtimeMedia.Hosting.AudioCalls` | `HPD.RealtimeMedia.Hosting.Calls` |

Configuration section names do not change. They are your choice, and `LiveKit:Audio` is a codec setting.

### Contract And TypeScript Client

| Old | New |
| --- | --- |
| `contracts/hpd-realtime-media-v2.json`, version 2.3.0 | `contracts/hpd-realtime-media-v3.json`, version 3.0.0 |
| `CallRoutes.OpenApiDocumentName` `"hpd-realtime-media-v2"` and `ContractVersion` `"2.3.0"` | `"hpd-realtime-media-v3"` and `"3.0.0"` |
| The tag `WebRtcAudioCalls`; the schemas `AudioCallFailure` and `AudioCallProblem` | `WebRtcCalls`; `CallFailure` and `CallProblem` |
| `RealtimeAudioCall`, `RealtimeAudioCallState`, `RealtimeAudioCallOptions`, `RealtimeAudioCallStats` | `RealtimeCall`, `RealtimeCallState`, `RealtimeCallOptions`, `RealtimeCallStats` |

The `@hpd/realtime-media-client` package is version 0.2.0. The contract adds the reason `media_not_supported`. Paths, operation IDs (`SendOffer`, `SendCandidates`, `HangUp`), and request and response shapes do not change, so a browser, a pipecat client, and an old copy of the TypeScript client keep working against a 3.0 server; only generated code and the contract file names change. See [Signaling API](/reference/signaling-api).

### RTP, SDP, And The Peer Connection

| Old | New |
| --- | --- |
| `RtpAudioSession`, `RtpAudioSessionOptions` | `AudioPipeline`, `AudioPipelineOptions`. It starts with `AudioPipeline.Start(options)`, which is synchronous, on an `RtpSender` and `RtpReceiver` of an `RtpTransport`. |
| `RtpAudioSessionOptions.Pacing`, `RtpCallOptions.Pacing`, `RtpPacingOptions` | `Scheduling`, `AudioSendScheduling` |
| `RtpAudioSession` options `Path`, `RtcpPath`, `Keying`, `LocalSsrc`, `CanonicalName`, `RtcpInterval`, `Latching`, `Inactivity`, `EarlyMediaCapacity`, `RemoteChanged`, `Alert` | The options of `RtpTransportOptions`: `Path`, `RtcpPath`, `Keying`, `CanonicalName`, `Rtcp.Interval`, `Latching`, `Inactivity`, `EarlyMediaCapacity`, `RemoteChanged`, `Alert`; the SSRC is `RtpSenderInit.Ssrc`. |
| `IRtpKeying`, `RtpKeying.ProtectedByPath`, `IRtpStreamPath` | `RtpKeying.Srtp(factory)` for DTLS-SRTP keys. `None` and `Sdes(material)` stay. |
| `RtpSessionAlert` | `RtpTransportAlert` |
| `RtpLatchingOptions`, `RtpInactivityOptions`, `RtpRemoteChange` (in `HPD.Audio.Rtp`) | The same names in `HPD.Media.RtpTransport` |
| `RtpCall.Session`, `SipRtpMedia.Session` | `RtpCall.Pipeline` and `RtpCall.Transport`; `SipRtpMedia.Pipeline` and `SipRtpMedia.Transport` |
| `SdpAudioNegotiation`, `SdpAudioOfferOptions` | `SdpMediaNegotiator`, `SdpMediaOfferOptions` (with `Kind` and `Formats`) |
| `RtpAudioMediaMap.TryCreate(localSection, remoteSection, ...)` | `RtpAudioMediaMap.TryCreate(RtpAudioMediaMapSide local, RtpAudioMediaMapSide remote, ...)`, each built with `RtpAudioMediaMapSide.FromSdp(section)` |
| `SdpRtpAudioFormatMapBuilder` | Removed. `RtpAudioMediaMapSide.FromSdp` reads a section's codecs. |
| `WebRtcSessionDescriptionBuilder` | Removed. The peer connection writes its own descriptions, and `SdpMediaNegotiator` offers and answers one section. |
| `WebRtcMediaStream` (`transceiver.Stream`) | `transceiver.Sender` and `transceiver.Receiver`, on `connection.Transport` |
| `WebRtcHeaderExtensions` | `RtpHeaderExtension` (`AudioLevelUri`, `MidUri`) and `RtpHeaderExtensionCapability` |
| `WebRtcPeerConnectionOptions.Audio` | `Codecs` (`RtpCodecCapabilities`), with `FormatRules` |
| `WebRtcPeerConnectionOptions.EnableNack` | A codec capability lists `RtpRtcpFeedback.Nack`. |
| `WebRtcPeerConnectionOptions.UnknownSsrc`, `StreamReceiveCapacity` | `Transport.UnknownSsrc`, `Transport.AudioReceiveCapacity` (`WebRtcTransportOptions`) |
| `WebRtcUnknownSsrcOptions` | `RtpUnknownSsrcOptions` |
| `WebRtcTransceiverInit` `StreamId`, `Audio` | `StreamIds`; `Kind` is required and `SendEncodings` is new. A transceiver's codecs come from the connection's `Codecs`, narrowed with `SetCodecPreferences`. |
| `IWebRtcPacketProtectorFactoryProvider.Create(material)` | `Create(material, replayWindowSize)` |

Events and loggers move with the types. `RtpSessionStarted` and the other `RtpSession*` events of ids 5200 to 5300 are `AudioPipeline*`, and the events of the path, remote address, keys, media timeout, and unknown SSRCs that the session logged (5203 to 5205, 5208 to 5210, and 5727 to 5729) are the transport's, in ids 5800 to 5899 under `HPD.Media.RtpTransport`. [Metrics And Events](/reference/metrics-and-events) lists them.

### LiveKit

| Old | New |
| --- | --- |
| `LiveKitLocalAudioTrack`, `LiveKitRemoteAudioTrack` | `LiveKitLocalTrack`, `LiveKitRemoteTrack`, each with a `Kind` (`LiveKitTrackType`) |
| `RemoteAudioTracks` | `RemoteTracks` |
| `LiveKitRemoteAudioTrackSubscribedEvent`, `LiveKitRemoteAudioTrackUnsubscribedEvent` | `LiveKitRemoteTrackSubscribedEvent`, `LiveKitRemoteTrackUnsubscribedEvent` |
| `LiveKitAudioTrackOptions.Audio` | `LiveKitAudioTrackOptions.Codecs` |

`PublishAudioTrackAsync`, `LiveKitRoomOptions.SubscribeAudio`, `AudioTrackSelection`, and `LiveKitAudioTrackSelection` keep their names: they choose audio tracks, and they return `LiveKitLocalTrack`. `LiveKitTrackInfo` gains `Width`, `Height`, `Layers`, and `Codecs`, which describe the remote tracks a room reports.

## Move Members To call.Audio And call.Dtmf

| Old, on the call | New |
| --- | --- |
| `InboundAudio`, `OutboundAudio` | `call.Audio.Inbound`, `call.Audio.Outbound`. Neither is null. |
| `CanReceiveAudio`, `CanSendAudio` | `call.Audio.CanReceive`, `call.Audio.CanSend` |
| `ReadAudioAsync(ct)` | `call.Audio.ReadAsync(ct)` |
| `PlayAsync(...)` (both overloads), `Playback` | `call.Audio.PlayAsync(...)`, `call.Audio.Playback` |
| `ClearOutboundAudioAsync(ct)` | `call.Audio.ClearAsync(ct)` |
| The pause and resume of outbound audio | `call.Audio.PauseAsync(ct)`, `call.Audio.Resume()` |
| `CanSendDtmf`, `ReadDtmfAsync`, `SendDtmfAsync` | `call.Dtmf.CanSend`, `call.Dtmf.ReadAsync`, `call.Dtmf.SendAsync` |
| `call.Statistics.ReceivedPackets`, `.DroppedPackets` | `call.Audio.Statistics.ReceivedPackets`, `.DroppedPackets` (and `.LostPackets`) |
| `call.Statistics.RoundTripTime` | Unchanged. |

A call kind that derives from `Call` keeps its protected hooks: `CreateAudioEndpoints`, `RestrictAudioDirections`, `AttachOutbound`, `OpenOutbound`, `SetConnected`, `Fail`, `Transition`, `PublishDtmf`, and `SendDtmfCoreAsync`.

The audio options of a call move into `CallOptions.Audio`: `InboundAudioSink`, `InboundFrameCapacity`, and `DetectInBandDtmf`. Configuration keys with those names are unchanged.

```csharp
using HPD.Calls;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Audio = new CallAudioOptions { InboundFrameCapacity = 100, DetectInBandDtmf = true }
};
```

## Before And After

A handler that echoes audio and reads digits:

```csharp
// Before
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
    {
        call.OutboundAudio.TryWrite(frame);
    }
});
app.MapAudioCalls();

// After
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))
    {
        call.Audio.Outbound.TryWrite(frame);
    }
});
app.MapCalls();
```

## Behavior That Differs

Audio behavior is the same, with these exceptions. Each has a test that fails without it.

1. **The WebRTC offer** carries session-level `a=extmap-allow-mixed`. Chrome and Firefox accept it.
2. **Retransmissions** are protected again when they are resent, instead of resending stored SRTP bytes. On the wire it is the same packet: the same SSRC, sequence number, and payload, with a newly computed SRTP tag from the same key and index.
3. **One RTCP compound per transport** covers all its senders and receivers, where there was one per session. LiveKit calls had several sessions per connection, so they send fewer, combined RTCP packets with one CNAME.
4. **`MaxPacketSize` is 1200**, where it was 1500. Audio packets are well under both, and the `SendPacketTime` limits come from the sender's payload budget.
5. **The ICE-TCP send queue** is sized in bytes: 256 KiB of RTP and RTCP packets, with 32 KiB kept for control traffic.
6. **The SRTP replay window** is configurable up to 1024 packets. Audio stays at 64.
7. **The names, the contract 3.0.0, the TypeScript client 0.2.0, and the health check name `calls-host`** are the renames above.
8. **Extmap answers follow RFC 8285 section 7.** A direction qualifier on an offered extension is answered in reverse (`sendonly` with `recvonly`, `recvonly` with `sendonly`), and the extension is left out when this side cannot use that direction. Identifiers 4096 to 4351 are renumbered into the valid range, and identifiers outside 1 to 255 and 4096 to 4351 are not answered. Chrome and Firefox send none of these, so browser answers do not change.
9. **RTCP sender reports follow the sender state of RFC 3550 section 6.3.8.** A sender that stops sending falls back to receiver reports after two report intervals; it used to send sender reports for as long as the session lived. BYE is skipped when more than 50 members are known, or when nothing was ever sent (RFC 3550 section 6.3.7).
10. **A WebRTC renegotiation that stops sending** ends a DTMF digit in progress with its end packets.
11. **Unknown payload types** are dropped without concealment. They are counted in `UnknownPayloadPackets`.
12. **The playback pause race is fixed.** A call kind's pause during a playback keeps the playback's tail, and the application's `call.Audio.Resume()` does not end that pause.

### Liveness Per Route

Each route detects a gone peer in its own way:

- **WebRTC and LiveKit** use ICE consent freshness (RFC 7675). A call becomes `Disconnected` after 8 seconds without consent and fails with `IceFailed` after 16. LiveKit resumes, then rejoins. These routes have no RTP inactivity timer: RTP silence is a normal state with a muted track, `replaceTrack(null)`, DTX, or an absent LiveKit publisher. `WebRtcPeerConnectionOptions.Transport` does not expose `Inactivity`.
- **SIP** keeps RTP inactivity: 30 s at first, then 15 s between packets, suspended while the call is on hold. SIP has no consent mechanism, and the media timeout is the only way to detect a far end that never sends BYE.

A peer that closes its DTLS association with `close_notify` and has no data channel is noticed only when consent expires, 16 seconds later.

## Video

Calls and `WebRtcPeerConnection` carry no video. A video transceiver throws `NotSupportedException("video media is not supported")` (an `ArgumentException` with the same reason from option validation), a remote offer's video section is answered with port 0, and a dial request for video fails with `CallFailure.MediaNotSupported`. More than one encoding throws `NotSupportedException("simulcast is not supported")`, and a scalability mode throws `NotSupportedException("scalability modes are not supported")`. See [Call Model](/concepts/call-model#media-kinds). Video over an `RtpTransport` your application creates is in [Send And Receive Video](/guides/send-and-receive-video).

## LiveKit Pins

LiveKit server is `livekit/livekit-server:v1.14.1` and LiveKit SIP is `livekit/sip:v1.29.0`. The room client speaks signal protocol version 18, which the server accepts; the protocol definitions are livekit/protocol at commit `74479d5d92ba`. See [LiveKit](/reference/livekit) and [Compatibility](/reference/compatibility#livekit).

## Pitfalls

### A Partial Rename

Replacing `AudioCall` with `Call` inside every identifier gets most names right, because the route types, the host, the options, and the hosting methods drop the same word. Three need their own rows first: `AudioCallPlayback` becomes `AudioPlayback`, `AudioCallStatistics` becomes `CallStatistics` with its packet counters moved to `call.Audio.Statistics`, and the audio options of `AudioCallOptions` move into `CallOptions.Audio`. The package and namespace names, the members that moved onto `call.Audio` and `call.Dtmf`, and the RTP and SDP names are not a text replacement; fix them by hand.

### A Nullable Audio Endpoint

`call.Audio.Inbound` and `call.Audio.Outbound` are never null, so a `!` after the old members is no longer needed. A direction the call does not carry has a completed endpoint instead.

### A Pipeline Without A Transport

`AudioPipeline.Start` needs a sender with a negotiated codec. Create the `RtpTransport`, add a sender and a receiver, and call `Apply` before you start the pipeline. See [Audio Pipeline](/guides/audio-pipeline).

## Next

- [Call Model](/concepts/call-model): the media-neutral call.
- [RtpTransport](/reference/rtp-transport): the transport under every RTP route.
- [Signaling API](/reference/signaling-api): the 3.0.0 contract.
- [Changelog](/changelog/): the entry for this release.
