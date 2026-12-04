# WebRtcAudioCall

Every public member of `WebRtcAudioCall` and the RTP types it builds on: its options at each level, the codecs, and the ready-made defaults. This page is for developers who drive a call directly or need the exact behavior behind the endpoint.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `WebRtcAudioCall` | class | `HPD.Audio.WebRTC` | One WebRTC audio call: ICE, offer and answer, DTLS-SRTP, RTP, RTCP, and the codecs. |
| `WebRtcAudioCallOptions` | record | `HPD.Audio.WebRTC` | Configures a WebRTC call. |
| `RtpAudioCall` | abstract class | `HPD.Audio.Rtp` | A call whose audio runs on an `RtpAudioSession`. |
| `RtpAudioCallOptions` | abstract record | `HPD.Audio.Rtp` | Options every RTP call kind shares. |
| `RtpAudioCodec` | record | `HPD.Audio.Rtp` | A codec an RTP call may negotiate, with the Opus, PCMU, PCMA, and L16 presets. |
| `RtpPacingOptions` | record | `HPD.Audio.Rtp` | How outbound audio is paced. |
| `RealtimeMediaDefaults` | static class | `HPD.RealtimeMedia` | Ready-made options with DTLS and codecs. |

`WebRtcAudioCall` and its options are in the `HPD-Audio.WebRTC` package, the RTP types in `HPD-Audio.Rtp`, and `RealtimeMediaDefaults` in `HPD-RealtimeMedia`. The members every call has, such as `State`, `InboundAudio`, `Statistics`, and `HangUpAsync`, and the state, failure, and end types, are on [AudioCall](/reference/audio-call).

## WebRtcAudioCall

```csharp
public sealed class WebRtcAudioCall : RtpAudioCall
```

A call is created by one of two static methods: `AnswerAsync` answers a peer's offer, and `OfferAsync` makes an offer whose answer goes to `AcceptAnswerAsync`. The constructor is private. A call from `AnswerAsync` has `Direction` `Inbound`, and one from `OfferAsync` `Outbound`. A [`WebRtcAudioCallEndpoint`](/reference/webrtc-audio-call-endpoint) creates calls with `AnswerAsync` and admits them into an [`AudioCallHost`](/reference/audio-call-host). A call you create yourself runs no handler, and ending it is up to you: call `HangUpAsync` or dispose it. Its `Route` is `webrtc` (`RouteName`).

The call connects in the background as soon as both descriptions are known. `InboundAudio` and `OutboundAudio` exist from the answer, or from the offer in the format of the first available codec, before the call connects, so you can wire audio up front. An answer can only narrow what was offered: a different codec is converted at the call's edge, and an answer that sends or receives in one direction only completes the other direction's endpoint (`CanSendAudio`, `CanReceiveAudio`). Inbound audio arrives once the call connects; outbound frames written before that are dropped, not queued. Await `WaitForConnectedAsync` to learn the outcome.

WebRTC signaling carries no identity, so the call knows its parties only from the application: `AnswerAsync` and `OfferAsync` take `from` and `to`, which become `From` and `To` for the life of the call. `Playback.Accuracy` is `Sent`: `Playback.Played` is the audio the paced sender handed to the network; the peer's jitter buffer is not visible.

Local candidates are gathered before the description is written, so `LocalDescription` carries all of them and ends with end-of-candidates. The call does not trickle its own candidates. Remote candidates can come in the peer's description or later through `AddRemoteCandidateAsync`. When the peer ends its candidates, with `a=end-of-candidates` in its description or an empty trickled candidate, the call fails with `IceFailed` as soon as every candidate pair has failed, instead of after the ICE failed timeout. With no candidate pair at all, it still waits for the timeout, since a peer-reflexive candidate can arrive.

| Member | Kind | Summary |
| --- | --- | --- |
| `AnswerAsync` | static method | Answers a remote offer and starts connecting. |
| `OfferAsync` | static method | Creates an offer. |
| `NewId` | static method | Creates a random call id. |
| `RouteName` | constant | `"webrtc"`: the `Route` of every WebRTC call. |
| `AcceptAnswerAsync` | method | Applies the answer to an offer from `OfferAsync` and starts connecting. |
| `RenegotiateAsync` | method | Answers a later offer from the peer, such as an ICE restart. |
| `AddRemoteCandidateAsync` | method | Adds a trickled remote candidate. |
| `LocalDescription` | property | The local SDP to send to the peer. |
| `PeerConnection` | property | The call's bundled peer connection: ICE, DTLS, SRTP, and its one transceiver. |
| `Session` | property | The running media session once connected, from `RtpAudioCall`. |
| `Statistics` | property | Packet counts and round-trip time from the session, from `RtpAudioCall`. |

Inherited from [`AudioCall`](/reference/audio-call): `Id`, `Direction`, `From`, `To`, `Route`, `State`, `Failure`, `End`, `InboundAudio`, `OutboundAudio`, `CanSendAudio`, `CanReceiveAudio`, `CanSendDtmf`, `Playback`, `ReadAudioAsync`, `PlayAsync`, `ReadStateChangesAsync`, `ReadDtmfAsync`, `SendDtmfAsync`, `ClearOutboundAudioAsync`, `WaitForConnectedAsync`, `WaitForEndAsync`, `HangUpAsync`, and `DisposeAsync`.

A WebRTC call carries DTMF as RFC 4733 telephone events. Its descriptions offer `telephone-event/48000` on payload type 110 beside Opus and `telephone-event/8000` on 126 beside PCMU and PCMA, with events `0-15`, and an answer keeps only the event types whose clock rate matches a chosen codec. Received events arrive through `ReadDtmfAsync` with `DtmfSource.Rfc4733` and a duration; `SendDtmfAsync` sends events on the negotiated payload type, and `CanSendDtmf` is true while the call sends with telephone-event negotiated (or, under `RtpDtmfMode.Auto`, on a G.711 call, as in-band tones). Set `TelephoneEvents = false` to offer none. See [DTMF](/guides/dtmf).

For a WebRTC call, `Failure` is `IceFailed` when ICE finds no working pair or consent expires, and `DtlsFailed` when the DTLS-SRTP handshake or the fingerprint check fails. `State` follows ICE consent on the current path: a connected call shows `Disconnected` about 8 seconds after consent stops and fails with `ice_failed` about 16 seconds after. These timings are not configurable.

### AnswerAsync

```csharp
public static async Task<WebRtcAudioCall> AnswerAsync(
    string offerSdp,
    WebRtcAudioCallOptions options,
    string? id = null,
    AudioCallParty? from = null,
    AudioCallParty? to = null,
    CancellationToken cancellationToken = default)
```

Answers a remote offer. `id` becomes the call's `Id`; null creates one with `NewId()`. `from` is the peer that offered, such as the authenticated user of the signaling request, and `to` the party it called, when the application addresses calls to one. The call takes the ICE controlled role. It gathers local candidates for up to `options.GatheringTimeout`, writes the answer into `LocalDescription`, applies the offer's candidates, and starts connecting. Send `LocalDescription` back to the peer.

**Returns** the call, which has moved to `Connecting`.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `offerSdp`, `options`, or `options.Dtls` is null. |
| `ArgumentException` | No codec in `options.Codecs` is available, which includes an empty list. |
| `AudioCallException` with `IceFailed` | Every port in `options.Ports` is in use; the message names the range. Or no local candidate was gathered within `GatheringTimeout`; the message reads `No local ICE candidate was gathered; with relay-only, check the TURN server.` |
| `AudioCallException` with `OfferRejected` | The offer could not be parsed, applied, or answered. |
| `AudioCallException` with `NoCommonCodec` | The offer has no audio section with a codec in `options.Codecs`, or the negotiated audio has no usable codec. |
| `AudioCallException` with `InvalidState` | The local answer was not accepted. |

When it throws after gathering, the call is closed first.

### OfferAsync

```csharp
public static async Task<WebRtcAudioCall> OfferAsync(
    WebRtcAudioCallOptions options,
    string? id = null,
    AudioCallParty? from = null,
    AudioCallParty? to = null,
    CancellationToken cancellationToken = default)
```

Creates an offer. `id` becomes the call's `Id`; null creates one with `NewId()`. `from` is this side and `to` the peer being called, when the application knows them. The call takes the ICE controlling role. It gathers local candidates for up to `options.GatheringTimeout` and writes the offer into `LocalDescription`. Send it to the peer, then pass the peer's answer to `AcceptAnswerAsync`. The call does not connect until then. See [Place A Call](/guides/place-a-call).

**Returns** the call, in state `New`.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `options` or `options.Dtls` is null. |
| `ArgumentException` | No codec in `options.Codecs` is available, which includes an empty list. |
| `AudioCallException` with `IceFailed` | Every port in `options.Ports` is in use, or no local candidate was gathered within `GatheringTimeout`. |
| `AudioCallException` with `InvalidState` | The offer could not be written, or was not accepted as the local description. |

### NewId

```csharp
public static string NewId()
```

Creates a random call id: `pc_` followed by 16 lowercase hex digits, such as `pc_3f9a0c51d2e87b46`. `AnswerAsync` and `OfferAsync` use it when `id` is null, and the endpoint uses it for each new call.

### AcceptAnswerAsync

```csharp
public async Task AcceptAnswerAsync(string answerSdp, CancellationToken cancellationToken = default)
```

Applies the peer's answer to an offer from `OfferAsync`, applies the answer's candidates, and starts connecting. The call moves to `Connecting`.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `answerSdp` is null. |
| `ObjectDisposedException` | The call has ended or is ending. |
| `AudioCallException` with `InvalidState` | No offer is waiting for an answer: the call was answered with `AnswerAsync`, or an answer was already accepted. |
| `AudioCallException` with `AnswerRejected` | The answer could not be parsed or does not match the offer. |
| `AudioCallException` with `NoCommonCodec` | The negotiated audio has no usable codec. |

### RenegotiateAsync

```csharp
public async Task<string> RenegotiateAsync(string offerSdp, CancellationToken cancellationToken = default)
```

Answers a later offer from the peer on a connected call. An offer with new ICE credentials is an ICE restart: the call moves to a new path while audio keeps flowing on the old one. During the move `State` reads `Connecting`, then returns to `Connected`. A restart that fails leaves the call on its old path. Other changes apply to the running call. Candidates in the offer are added to the call.

**Returns** the answer SDP to send back. `LocalDescription` is set to it as well.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `offerSdp` is null. |
| `ObjectDisposedException` | The call has ended or is ending. |
| `AudioCallException` with `InvalidState` | The call has not connected, or the local answer was not accepted. |
| `AudioCallException` with `OfferRejected` | The offer could not be parsed, applied, or answered, or it carries no ICE credentials. |
| `AudioCallException` with `NoCommonCodec` | The offer shares no codec with `Codecs`. |
| `AudioCallException` with `RenegotiationRejected` | The offer changes the sending codec, which needs a new call. The call keeps running as before. |

See [Restart And Recovery](/guides/restart-and-recovery).

### AddRemoteCandidateAsync

```csharp
public async Task AddRemoteCandidateAsync(string candidate, string? sdpMid = null, CancellationToken cancellationToken = default)
```

Adds a trickled remote candidate: the `candidate:` line from the peer, as `RTCIceCandidate.candidate` gives it. An `a=` prefix is removed. An empty or whitespace string, or `end-of-candidates`, is the browser's end-of-candidates marker (RFC 8838): it ends the remote candidates, and once every candidate pair has failed the call fails with `IceFailed` at once.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `candidate` is null. |
| `ObjectDisposedException` | The call has ended or is ending. |

A candidate the call cannot use is ignored, not thrown: one whose transport is neither UDP nor TCP, an ICE-TCP `tcp` candidate (RFC 6544) while `IceTcp` is `Disabled` (the default), a `tcp active` or `tcp so` candidate in any case, one that does not parse, or an mDNS `.local` name, which the call does not resolve (RFC 8839 section 5.1). The call's peer connection logs it at Debug (event 5735), and the other candidates apply.

### LocalDescription

```csharp
public string LocalDescription { get; private set; }
```

The local SDP to send to the peer: the answer from `AnswerAsync` or `RenegotiateAsync`, or the offer from `OfferAsync`. It carries every gathered local candidate and ends with end-of-candidates.

With default options it advertises one host candidate at `127.0.0.1`. Set `AdvertisedAddress` or use TURN for a peer on another machine; see [Network Scenarios](/guides/network-scenarios).

### Session

```csharp
public RtpAudioSession? Session { get; }
```

The running media session once connected, for anything the call does not expose; null before. It carries the RTCP counters and the peer's reception report, `RemoteReceptionReport`, and its `Keying` is `RtpKeying.ProtectedByPath`: the session runs on the peer connection's stream, which applies SRTP. [`PeerConnection.Handshake`](#peerconnection) says which SRTP profile and DTLS role the handshake negotiated. See [RTP Audio Session](/guides/rtp-audio-session).

### PeerConnection

```csharp
public WebRtcPeerConnection PeerConnection { get; }
```

The call's [`WebRtcPeerConnection`](/reference/peer-connection), with one audio transceiver. It runs ICE, the DTLS handshake, and SRTP, and the call's `Session` runs on its transceiver's stream. Read it for what the call does not expose: `Handshake` (a `SecureHandshakeResult?` with `LocalRole` and `NegotiatedSrtpProfile`, null until DTLS completes), `LocalEndPoint` and `RemoteEndPoint` of the selected pair, `RejectedSrtpPackets`, and, on `Transceivers[0].Stream`, `NacksReceived` and `RetransmittedPackets`. The call reads the connection's events itself; do not call `ReadEventAsync`, `CreateOfferAsync`, or `SetRemoteOfferAsync` on it, and do not dispose it. The call disposes it when it ends.

### Statistics

```csharp
public override AudioCallStatistics Statistics { get; }
```

`ReceivedPackets` and `DroppedPackets` count RTP packets, and `RoundTripTime` comes from the peer's RTCP reports. All zero and null before the call connects. `RoundTripTime` stays null until the call has sent RTP. See [Call Quality](/guides/call-quality).

## WebRtcAudioCallOptions

```csharp
public sealed record WebRtcAudioCallOptions : RtpAudioCallOptions
{
    public required Func<DtlsRole, ISecureHandshake> Dtls { get; init; }
    public ReadOnlyMemory<IceServerOptions> IceServers { get; init; }
    public IceGatheringPolicy IcePolicy { get; init; } = IceGatheringPolicy.All;
    public IceTcpPolicy IceTcp { get; init; } = IceTcpPolicy.Disabled;
    public X509Certificate2? Certificate { get; init; }
    public IReadOnlyList<SrtpProtectionProfile> SrtpProfiles { get; init; } =
        [SrtpProtectionProfile.AeadAes128Gcm, SrtpProtectionProfile.Aes128CmHmacSha1_80];
    public TimeSpan GatheringTimeout { get; init; } = TimeSpan.FromSeconds(5);
    public ILoggerFactory? LoggerFactory { get; init; }
}
```

The WebRTC level of the options, on top of [`RtpAudioCallOptions`](#rtpaudiocalloptions) and [`AudioCallOptions`](/reference/audio-call#audiocalloptions). A record, so you adjust ready-made options with `with { ... }`. The defaults in the table are the record's own; `RealtimeMediaDefaults.WebRtc` sets `Dtls` and `Codecs` for you.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Dtls` | `Func<DtlsRole, ISecureHandshake>` | required | Creates the DTLS-SRTP handshake for a call in the role the SDP gives it. `BouncyCastleDtlsSrtpHandshake.ForCalls()` is the implementation the defaults use. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers. Each `stun:` entry is asked from the call's own socket and gives a server-reflexive candidate when its mapped address differs from the host candidate's; `turn:` and `turns:` entries give relay candidates, the first that allocates over each transport to the server (UDP, TCP, TLS), ranked in that order. URLs follow RFC 7064 and RFC 7065; see [URL Forms](/guides/turn-and-relay#url-forms). |
| `IcePolicy` | `IceGatheringPolicy` | `All` | Which local candidates are gathered and paired: `All`, `HostOnly`, or `RelayOnly`. Only `All` gathers server-reflexive candidates. `RelayOnly` gathers and pairs only relay candidates: the host candidate is hidden and direct checks are never answered. |
| `IceTcp` | `IceTcpPolicy` | `Disabled` | Whether ICE also runs over TCP to the peer's `tcp passive` candidates (RFC 6544, active side). Browsers offer no passive TCP candidate, so it matters only for a peer that listens for ICE over TCP; `RelayOnly` excludes it. Setting `WebRtc:IceTcp`. See [ICE-TCP](/guides/ice-tcp). |
| `Certificate` | `X509Certificate2?` | null | The DTLS certificate. Null creates a fresh self-signed ECDSA P-256 certificate per call. |
| `SrtpProfiles` | `IReadOnlyList<SrtpProtectionProfile>` | `AeadAes128Gcm`, `Aes128CmHmacSha1_80` | The SRTP profiles, in preference order. |
| `GatheringTimeout` | `TimeSpan` | 5 seconds | How long gathering local candidates may take before the description is written with what was found. |
| `LoggerFactory` | `ILoggerFactory?` | null | The loggers of calls created with these options and of the `WebRtcAudioCallEndpoint` that admits them; null logs nothing. Calls log under `HPD.Audio.WebRTC.WebRtcAudioCall`, the endpoint under `HPD.Audio.WebRTC.WebRtcAudioCallEndpoint`, media sessions under `HPD.Audio.Rtp.RtpAudioSession`, and candidate gathering under `HPD.Media.WebRTC.FullIceDatagramPathFactory`. In ASP.NET Core, `AddWebRtc` fills it from the application's services. See [Observability](/guides/observability). |

Inherited from `RtpAudioCallOptions`: `Codecs`, `BindAddress`, `Ports`, `AdvertisedAddress`, `RtcpInterval`, `JitterBuffer`, `Pacing`, `TelephoneEvents`, `Dtmf`, `ResamplerQuality`. Inherited from `AudioCallOptions`: `InboundAudioSink`, `InboundFrameCapacity`, `DetectInBandDtmf`.

`DtlsRole`, `ISecureHandshake`, and `SrtpProtectionProfile` are in `HPD.Media.Transport`. `IceServerOptions` and `IceGatheringPolicy` are in `HPD.Media.WebRTC`.

Every option is explained with examples in [Call Options](/guides/call-options).

## RtpAudioCall

```csharp
public abstract class RtpAudioCall : AudioCall
{
    public RtpAudioSession? Session { get; }
    public override AudioCallStatistics Statistics { get; }
    public override bool CanSendDtmf { get; }
    protected Action<RtpTelephoneEventObservation> TelephoneEventHandler { get; }
    protected Action<RtpSessionAlert> SessionAlertHandler { get; }
    protected IAudioFrameViewSink? SessionInboundAudioSink { get; }
    protected RtpAudioCall(string id, AudioCallDirection direction, AudioCallIdentity identity, RtpAudioCallOptions options);
    protected static void ValidateMediaOptions(RtpAudioCallOptions options);
    protected void SetSession(RtpAudioSession running);
    protected RtpAudioSession? DetachSession();
    protected virtual void OnSessionAlert(RtpSessionAlert alert);
}
```

The base of every call kind whose audio runs on an [`RtpAudioSession`](/guides/rtp-audio-session). `Session` is null until the call connects. `Statistics` is built from the session's `ReceivedRtpPackets`, `DroppedRtpPackets`, and `RoundTripTime`, and is all zero and null while `Session` is null. `CanSendDtmf` is the session's `CanSendDtmf`, false while `Session` is null, and `SendDtmfAsync` runs the session's `SendDtmfAsync`.

A call kind passes the protected members to the session it starts: `TelephoneEventHandler` as `TelephoneEventReceived` publishes each completed RFC 4733 event as a `DtmfEvent` with `DtmfSource.Rfc4733`; `SessionAlertHandler` as `Alert` calls `OnSessionAlert`, which fails the call with `AudioCallFailure.MediaTimeout` on `RtpSessionAlert.MediaTimeout` and leaves `RtpSessionAlert.KeyExpired` to a call kind that negotiates keys and overrides it; `SessionInboundAudioSink` as `InboundAudioSink` feeds `InboundAudio` through the in-band detector when `DetectInBandDtmf` is on. `ValidateMediaOptions` checks the jitter buffer, pacing, and DTMF options up front. `WebRtcAudioCall` sets no media timeout on its session.

The audio endpoints outlive the sessions beneath them. `SetSession` attaches a running session and sends `OutboundAudio` to it once the outbound path is open; called again with a replacement session (new keys, a new codec, a new path), it re-attaches the same endpoints, which are never recreated. `DetachSession` leaves the endpoints with no session: outbound frames are dropped and `Session` is null until the next `SetSession`; the session itself is not disposed. One `SessionInboundAudioSink` serves every session of the call, one at a time. A session that decodes or encodes at another rate than the endpoints, such as after a codec switch from 16 kHz to 8 kHz, is resampled at the call's edge with `ResamplerQuality`, so the endpoint format never changes. Inbound frames with another channel count, or at a rate the resampler does not support, are dropped; `SetSession` throws `ArgumentException` for a session that sends either.

From a handler, which receives an `AudioCall`, reach the session with a pattern:

```csharp
if (call is RtpAudioCall { Session: { } session })
{
    Console.WriteLine($"peer loss: {session.RemoteReceptionReport?.FractionLost}");
}
```

## RtpAudioCallOptions

```csharp
public abstract record RtpAudioCallOptions : AudioCallOptions
{
    public IReadOnlyList<RtpAudioCodec> Codecs { get; init; } = [RtpAudioCodec.Pcmu()];
    public IPAddress BindAddress { get; init; } = IPAddress.Any;
    public UdpPortRange? Ports { get; init; }
    public IPAddress? AdvertisedAddress { get; init; }
    public TimeSpan RtcpInterval { get; init; } = TimeSpan.FromSeconds(5);
    public RtpJitterBufferOptions? JitterBuffer { get; init; }
    public RtpPacingOptions? Pacing { get; init; } = new();
    public bool TelephoneEvents { get; init; } = true;
    public RtpDtmfOptions Dtmf { get; init; } = new();
    public AudioResamplerQuality ResamplerQuality { get; init; } = AudioResamplerQuality.Standard;
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Codecs` | `IReadOnlyList<RtpAudioCodec>` | `[RtpAudioCodec.Pcmu()]` | The codecs to offer or accept, in preference order. A codec whose `IsAvailable` returns false is left out; at least one must be available. |
| `BindAddress` | `IPAddress` | `IPAddress.Any` | The local address to bind. |
| `Ports` | `UdpPortRange?` | null | The UDP ports the call's socket may use. The call binds the first free port in the range; when every port is in use, creating the call fails with `IceFailed` and a message naming the range. Null lets the operating system pick an ephemeral port. `UdpPortRange` is in `HPD.Media.Transport`; see [Firewalls And Ports](/guides/firewalls-and-ports#limit-calls-to-a-port-range). |
| `AdvertisedAddress` | `IPAddress?` | null | The address to advertise when `BindAddress` is a wildcard. For a WebRTC call with the default `BindAddress` and no `AdvertisedAddress`, the host candidate is `127.0.0.1`. |
| `RtcpInterval` | `TimeSpan` | 5 seconds | The mean RTCP report interval. |
| `JitterBuffer` | `RtpJitterBufferOptions?` | null | The jitter buffer for inbound audio, or null to decode each packet as it arrives. Off by default. Turn it on when the call plays received audio out in real time, such as a bridge to another call; a consumer such as speech recognition gets the lowest latency without it. `RtpJitterBufferOptions` is in `HPD.Media.Rtp`; see [Call Quality](/guides/call-quality#smooth-playout). |
| `TelephoneEvents` | `bool` | true | Offers and accepts RFC 4733 telephone events, so digits travel beside the audio. |
| `Dtmf` | `RtpDtmfOptions` | `new()` | How DTMF is sent and received: mode, volume, gap, end packets, audio suppression, end timeout. See [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#options). |
| `Pacing` | `RtpPacingOptions?` | `new()` | How outbound audio is paced, or null to send each frame as it is written. On by default: audio written faster than real time goes out one frame duration apart, and `ClearOutboundAudioAsync` drops what is still queued. See [Call Options](/guides/call-options#pacing). |
| `ResamplerQuality` | `AudioResamplerQuality` | `Standard` | The filter used when a media session runs at another rate than the call's audio endpoints. A WebRTC call's endpoints always match its session, so it resamples nothing. `AudioResamplerQuality` is in `HPD.Audio.Resampling`; see [Audio Resampling](/reference/audio-resampling). |

## RtpPacingOptions

```csharp
public sealed record RtpPacingOptions
{
    public TimeSpan MaxQueuedDuration { get; init; } = TimeSpan.FromSeconds(2);
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxQueuedDuration` | `TimeSpan` | 2 seconds | How much encoded audio the pacing queue holds. Beyond it `TryWrite` returns false and `WriteAsync` waits for room. Must be positive. |

## RtpAudioCodec

```csharp
public sealed record RtpAudioCodec
{
    public required SdpRtpMap RtpMap { get; init; }
    public string? FmtpParameters { get; init; }
    public required IAudioCodecFactory Factory { get; init; }
    public Func<bool> IsAvailable { get; init; } = static () => true;

    public static RtpAudioCodec Opus(IAudioCodecFactory opus);
    public static RtpAudioCodec Pcmu();
    public static RtpAudioCodec Pcma();
    public static RtpAudioCodec L16(int sampleRate = 16000, int channelCount = 1, byte? payloadType = null);
    public static IAudioCodecFactory Combine(IReadOnlyList<RtpAudioCodec> codecs);
}
```

An audio codec an RTP call may negotiate: its SDP description and the factory that runs it. A record, so you adjust a preset with `with { ... }`.

| Member | Type | Description |
| --- | --- | --- |
| `RtpMap` | `SdpRtpMap` | The SDP `rtpmap`: payload type, encoding name, clock rate, and channels. `SdpRtpMap` is in `HPD.Media.Sdp`. |
| `FmtpParameters` | `string?` | The SDP `fmtp` parameters, or null. |
| `Factory` | `IAudioCodecFactory` | Creates the encoder and decoder. `IAudioCodecFactory` is in `HPD.Audio.Codecs`. |
| `IsAvailable` | `Func<bool>` | Whether the codec can run, checked when a call writes its description. A codec that returns false is left out of the offer or answer. Always true by default; a codec backed by a native library uses it to load the library on first use. |
| `Combine(codecs)` | `IAudioCodecFactory` | One factory over several codecs: the first available codec whose factory can make a format wins. Use it for `RtpAudioSessionOptions.Codecs`. |

The presets:

| Preset | Payload type | `rtpmap` | `fmtp` | Factory |
| --- | --- | --- | --- | --- |
| `Opus(opus)` | 111 | `opus/48000/2` | `minptime=10;useinbandfec=1` | The factory you pass, usually `new OpusCodecFactory(libOpusFactory)` |
| `Pcmu()` | 0 | `PCMU/8000` | none | `G711CodecFactory` |
| `Pcma()` | 8 | `PCMA/8000` | none | `G711CodecFactory` |
| `L16()` | 96 | `L16/16000` | none | `L16CodecFactory` |
| `L16(44100, 2)` | 10 | `L16/44100/2` | none | `L16CodecFactory` |
| `L16(44100)` | 11 | `L16/44100` | none | `L16CodecFactory` |

`Opus` matches the way browsers offer Opus, with in-band FEC. PCMU and PCMA use their static payload types.

`L16(sampleRate, channelCount, payloadType)` is linear 16-bit PCM in network byte order (RFC 3551 section 4.5.11). `sampleRate` is 8000 or more and is also the RTP clock rate; `channelCount` is 1 or 2. Without `payloadType`, 44.1 kHz uses its static payload type (10 for stereo, 11 for mono) and every other rate the dynamic payload type 96. An explicit `payloadType` must be dynamic (96 to 127) or the matching static one; anything else throws `ArgumentOutOfRangeException`. An answer takes the offer's payload type. Frames larger than 1200 bytes go out as several packets, so every datagram fits in 1500 bytes. See [Codecs](/guides/codecs#l16).

## RealtimeMediaDefaults

```csharp
public static class RealtimeMediaDefaults
{
    public static WebRtcAudioCallOptions WebRtc { get; }
    public static IReadOnlyList<RtpAudioCodec> Codecs { get; }
    public static string? OpusVersion { get; }
}
```

Ready-made settings, in the `HPD-RealtimeMedia` package.

| Member | Description |
| --- | --- |
| `WebRtc` | Options for `WebRtcAudioCall` and `WebRtcAudioCallEndpoint` with `Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls()` and `Codecs` from the `Codecs` property. Every other option keeps the record's default. A new instance is returned on each read; adjust it with `with { ... }`. |
| `Codecs` | Always Opus, then PCMU. The Opus entry's `IsAvailable` loads libopus, so where libopus does not load, for example on a platform without a bundled build, calls offer and accept PCMU alone. |
| `OpusVersion` | The loaded libopus version, such as `libopus 1.5.2`, or null when Opus is unavailable. Reading it loads libopus. |

Reading `WebRtc` or `Codecs` loads nothing. libopus loads once per process, the first time a call that lists the defaults' Opus writes its description, or when `OpusVersion` is read; the factory is shared by every call. Options whose `Codecs` you replace without the defaults' Opus never load it. Where it looks for libopus is in [Native libopus](/reference/native-libopus#how-the-library-is-found).

## Related

- [AudioCall](/reference/audio-call): the members, states, failures, and ends every call shares.
- [WebRtcAudioCallEndpoint](/reference/webrtc-audio-call-endpoint): creates calls from HTTP signaling.
- [Call Options](/guides/call-options): when to change each option.
- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and how to respond.
