# One Call Model

On 2026-11-27 HPD-RealtimeMedia moved to one call model for every call kind. This entry explains why, lists every renamed and removed type, and shows how to move a server across. It is for developers upgrading code written against the earlier API.

## Why It Changed

**One call model for every call kind.** The call, its states, its failures, and the endpoint that ran handlers were all WebRTC types. A handler written for a WebRTC call could not serve any other kind of call. The call model now lives in its own package, `HPD-Audio.Calls`: `AudioCall` is the base of every call, and `AudioCallHost` runs one handler for every call, whatever signaling admitted it. `WebRtcAudioCall` is one kind of `AudioCall`, and `WebRtcAudioCallEndpoint` is one signaling front end of a host.

**An RTP session with pluggable keying.** The media session ran DTLS-SRTP and nothing else, with seven DTLS members on its options. It is now `RtpAudioSession` in `HPD-Audio.Rtp`, and an `IRtpKeying` decides how packets are protected: `RtpKeying.None` for plain RTP, or `DtlsSrtpKeying` for WebRTC. The fingerprint check is no longer optional, and a keying failure throws instead of returning null.

**Preparing telephony.** Phone calls carry audio on RTP with other keying and other signaling. With the call model, the RTP layer, and the SDP audio negotiation (`SdpAudioNegotiation`) independent of WebRTC, telephony call kinds can share the same handler, host, and session.

Along the way, three behaviors changed:

- `ReadStateChangesAsync` is a broadcast. Any number of readers can read it, each starting with the current state. A handler may read it.
- A handler that throws is reported, through `AudioCallHostOptions.HandlerFailed` (by default `Trace.TraceError`), and its call ends with `AudioCallEnd.HandlerFaulted`. Handler exceptions were silently discarded before.
- A call's packet counts and round-trip time are one snapshot, `call.Statistics`, available on every call kind.

## Packages

| Before | After |
| --- | --- |
| `HPD-Audio.Connections` | Deleted. `HPD-Audio.Calls` holds the call model. |
| (none) | `HPD-Audio.Calls`, namespace `HPD.Audio.Calls`: the call, host, states, failures, and statistics. Depends only on `HPD-Audio.Primitives`. |
| (none) | `HPD-Audio.Rtp`, namespace `HPD.Audio.Rtp`: the RTP call base, codecs, session, media map, pumps, and keying. |
| `HPD-Audio.WebRTC` | Keeps `WebRtcAudioCall`, `WebRtcAudioCallOptions`, `WebRtcAudioCallEndpoint`, and the signaling JSON types; adds `DtlsSrtpKeying`. |

`HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` bring the new packages in; install commands do not change.

## Renamed Types

| Before | After | Package |
| --- | --- | --- |
| `WebRtcAudioCallState` | `AudioCallState` (same members) | `HPD-Audio.Calls` |
| `WebRtcAudioCallFailure` | `AudioCallFailure` (same members, same wire names) | `HPD-Audio.Calls` |
| `WebRtcAudioCallException` | `AudioCallException` | `HPD-Audio.Calls` |
| `WebRtcAudioCodec` (`Opus`, `Pcmu`, `Pcma`) | `RtpAudioCodec`, plus `RtpAudioCodec.Combine(codecs)` | `HPD-Audio.Rtp` |
| `WebRtcAudioMediaSession` | `RtpAudioSession` | `HPD-Audio.Rtp` |
| `WebRtcAudioMediaSessionOptions` | `RtpAudioSessionOptions` (`CodecFactory` is `Codecs`; `Keying` replaces the DTLS members) | `HPD-Audio.Rtp` |
| `WebRtcAudioMediaMap`, `WebRtcAudioMediaMapStatus` | `RtpAudioMediaMap`, `RtpAudioMediaMapStatus`; `TryCreate` takes the negotiated SDP section | `HPD-Audio.Rtp` |
| `WebRtcAudioInboundPump`, `WebRtcAudioInboundStatus` | `RtpAudioInboundPump`, `RtpAudioInboundStatus` | `HPD-Audio.Rtp` |
| `WebRtcAudioOutboundPump`, `WebRtcAudioOutboundStatus` | `RtpAudioOutboundPump`, `RtpAudioOutboundStatus` | `HPD-Audio.Rtp` |
| `IWebRtcProtectedPacketSink` | `IProtectedRtpPacketSink` | `HPD-Audio.Rtp` |
| `RtpSenderStatistics` | Same name, namespace `HPD.Audio.Rtp` | `HPD-Audio.Rtp` |
| `WebRtcAudioCallDefaults` | `RealtimeMediaDefaults` | `HPD-RealtimeMedia` |
| `WebRtcAudioCallDefaults.Options` | `RealtimeMediaDefaults.WebRtc` (`Codecs` and `OpusVersion` keep their names) | `HPD-RealtimeMedia` |
| `WebRtcAudioCallProblem` | `AudioCallProblem` | `HPD-RealtimeMedia.AspNetCore` |
| `WebRtcAudioCallProblemJsonContext` | `AudioCallProblemJsonContext` | `HPD-RealtimeMedia.AspNetCore` |
| `WebRtcAudioSessionDescriptionOptions` | `WebRtcDescriptionOptions`; the audio members (`Mid`, `Port`, `Direction`, `PayloadTypes`, `RtpMaps`, `Fmtps`, `RtcpFeedback`, `ExtMaps`, `SsrcAttributes`, `Attributes`) move to its `Audio` member, an `SdpAudioOfferOptions` | `HPD-Media.WebRTC`, `HPD-Media.Sdp` |

## Changed Members

| Before | After |
| --- | --- |
| `new WebRtcAudioCallEndpoint(options, async call => ..., endpointOptions)` | `new WebRtcAudioCallEndpoint(host, options)`, with the handler on `new AudioCallHost(async (call, ct) => ...)` |
| Handler `Func<WebRtcAudioCall, Task>` | `AudioCallHandler(AudioCall call, CancellationToken ct)`; the token is canceled when the call ends first |
| `WebRtcAudioCallEndpointOptions { SingleCall = true }` | `AudioCallHostOptions { MaxCalls = 1 }` |
| `WebRtcAudioCallEndpoint.ActiveCalls` | `AudioCallHost.ActiveCalls` |
| `WebRtcAudioCallEndpoint.DisposeAsync` ended every call | Ends the calls that endpoint admitted, with `HostStopped`; the host keeps running |
| `WebRtcAudioCall.RoundTripTime` | `call.Statistics.RoundTripTime` |
| `WebRtcAudioCall.ReceivedRtpPackets` | `call.Statistics.ReceivedPackets` |
| `WebRtcAudioCall.DroppedRtpPackets` | `call.Statistics.DroppedPackets` |
| `WebRtcAudioCall.RemoteReceptionReport` | `call.Session?.RemoteReceptionReport` (`Session` is on `RtpAudioCall`) |
| `WebRtcAudioCall.Session` of type `WebRtcAudioMediaSession` | `RtpAudioCall.Session` of type `RtpAudioSession` |
| `WebRtcAudioCall.AnswerAsync(sdp, options, ct)`, `OfferAsync(options, ct)` | `AnswerAsync(sdp, options, id = null, ct)`, `OfferAsync(options, id = null, ct)`; pass the token by name or after `id` |
| `WebRtcAudioCall.DisposeAsync` | `AudioCall.HangUpAsync(reason)`; `DisposeAsync` hangs up with `HungUp` |
| `ReadStateChangesAsync`: one consumer, starting after `New` | A broadcast: any number of readers, each starting with the current state, ending after `Closed` |
| Handler exceptions discarded | Reported through `AudioCallHostOptions.HandlerFailed`; the call ends with `HandlerFaulted` |
| `session.Security` (the security context) | `session.Keying`; with DTLS, `(session.Keying as DtlsSrtpKeying)?.Result` has `NegotiatedSrtpProfile` and `LocalRole` |
| `WebRtcAudioMediaSession.StartAsync` returned null on a failed handshake | `RtpAudioSession.StartAsync` throws; `DtlsSrtpKeying` throws `AudioCallException` with `DtlsFailed` |
| `ExpectedPeerIdentity` nullable on the session options (null skipped the check) | `DtlsSrtpKeying.ExpectedPeerIdentity`, required |
| `WebRtcSessionDescriptionBuilder.TryCreateOffer/TryCreateAnswer` with `WebRtcAudioSessionDescriptionOptions` | The same methods with `WebRtcDescriptionOptions`; the SDP they write is unchanged |

New members: `AudioCall.End` (`AudioCallEnd`: `HungUp`, `RemoteHungUp`, `Failed`, `HandlerFaulted`, `HostStopped`), `AudioCall.Id`, `WaitForEndAsync`, `HangUpAsync`, `WebRtcAudioCall.NewId()`, `AudioCallHost.TryGetCall`, `EndAsync`, `AdmitAsync`, `RtpKeying.None`, `IRtpKeying`, and `SdpAudioNegotiation`.

## Removed Types

| Removed | Use instead |
| --- | --- |
| `IAudioConnection`, `AudioConnectionState`, `AudioCloseReason`, `AudioConnectionEventKind`, `AudioConnectionEvent` | `AudioCall`, `AudioCallState`, `AudioCallEnd` |
| `WebRtcAudioCallEndpointOptions` | `AudioCallHostOptions` |
| `WebRtcAudioSecurityContext`, `WebRtcAudioSecurityOptions`, `WebRtcAudioSecurityStatus` | `DtlsSrtpKeying` |
| `IWebRtcAudioPacketProtectorFactoryProvider` | Nothing to supply: `DtlsSrtpKeying` builds the SRTP protectors |
| `WebRtcAudioSessionSetup`, `WebRtcAudioSessionSetupOptions`, `WebRtcAudioSessionSetupStatus`, `WebRtcAudioSession` | `RtpAudioSession` with `DtlsSrtpKeying` |
| `WebRtcAudioRtcp` | Internal to `RtpAudioSession`; read the session's RTCP counters |

## Signaling Contract 2.0.0

The routes and the JSON bodies do not change: `POST` and `PATCH` on the endpoint's path, with the same requests, responses, and failure wire names. A client built against the earlier contract keeps working. What changes is naming:

| Before | After |
| --- | --- |
| OpenAPI document `hpd-realtime-media-v1`, served at `/openapi/hpd-realtime-media-v1.json` | `hpd-realtime-media-v2`, served at `/openapi/hpd-realtime-media-v2.json` |
| `info.version` `1.0.0` | `2.0.0` |
| Committed contract `contracts/hpd-realtime-media-v1.json` | `contracts/hpd-realtime-media-v2.json` |
| Component schema `WebRtcAudioCallFailure` | `AudioCallFailure` |
| Component schema `WebRtcAudioCallProblem` | `AudioCallProblem` |

Clients generated from the contract pick up the new schema names when regenerated.

## TypeScript Client

`@hpd/realtime-media-client` exports the generated types under the new schema names:

| Before | After |
| --- | --- |
| `WebRtcAudioCallFailure` | `AudioCallFailure` |
| `WebRtcAudioCallFailureValues` | `AudioCallFailureValues` |
| `WebRtcAudioCallProblem` | `AudioCallProblem` |

`RealtimeMediaError.reason` is typed `AudioCallFailure | RealtimeMediaClientReason`. Its values are the same strings. `RealtimeAudioCall` and its options do not change.

## Move A Server Across

Before:

```csharp
await using var calls = new WebRtcAudioCallEndpoint(
    WebRtcAudioCallDefaults.Options,
    async call =>
    {
        await call.WaitForConnectedAsync();
        Console.WriteLine($"rtt {call.RoundTripTime}");
    },
    new WebRtcAudioCallEndpointOptions { SingleCall = true });
app.MapWebRtcAudioCalls(calls);
```

After:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCalls();
var app = builder.Build();

await using var calls = new AudioCallHost(
    async (call, ct) =>
    {
        await call.WaitForConnectedAsync(ct);
        Console.WriteLine($"rtt {call.Statistics.RoundTripTime}");
    },
    new AudioCallHostOptions
    {
        MaxCalls = 1,
        HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
    });
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);
app.MapWebRtcAudioCalls(webrtc);
app.Run();
```

Then rename the remaining types with the tables above. A handler that read the end of a call from the inbound loop keeps working; one that needs a WebRTC member casts `call` to `WebRtcAudioCall`.

## Next

- [AudioCall](/reference/audio-call): the call model in full.
- [AudioCallHost](/reference/audio-call-host): handlers, limits, and handler failures.
- [RTP Audio Session](/guides/rtp-audio-session): the session and its keying.
- [Call Options](/guides/call-options): the three option levels.
