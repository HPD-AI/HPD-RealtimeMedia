# WebRtcCall

Every public member of `WebRtcCall` and the RTP types it builds on: its options at each level, the codecs, and the ready-made defaults. This page is for developers who drive a call directly or need the exact behavior behind the endpoint.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `WebRtcCall` | class | `HPD.Calls.WebRTC` | One WebRTC call: ICE, offer and answer, DTLS-SRTP, RTP, RTCP, and the codecs of its audio and video. |
| `WebRtcCallOptions` | record | `HPD.Calls.WebRTC` | Configures a WebRTC call. |
| `RtpCall` | abstract class | `HPD.Calls.Rtp` | A call whose audio runs on an `AudioPipeline` over an `RtpTransport`. |
| `RtpCallOptions` | abstract record | `HPD.Calls.Rtp` | Options every RTP call kind shares. |
| `RtpAudioCodec` | record | `HPD.Calls.Rtp` | A codec an RTP call may negotiate, with the Opus, PCMU, PCMA, and L16 presets. |
| `AudioSendScheduling` | record | `HPD.Audio.Rtp` | How outbound audio is scheduled one frame duration apart. |
| `RealtimeMediaDefaults` | static class | `HPD.RealtimeMedia` | Ready-made options with DTLS and codecs. |

`WebRtcCall` and its options are in the `HPD-Calls.WebRTC` package, the RTP call types in `HPD-Calls.Rtp`, `AudioSendScheduling` in `HPD-Audio.Rtp`, and `RealtimeMediaDefaults` in `HPD-RealtimeMedia`. The members every call has, such as `State`, `Audio.Inbound`, `Statistics`, and `HangUpAsync`, and the state, failure, and end types, are on [Call](/reference/call).

## WebRtcCall

```csharp
public sealed class WebRtcCall : RtpCall
```

A call is created by one of two static methods: `AnswerAsync` answers a peer's offer, and `OfferAsync` makes an offer whose answer goes to `AcceptAnswerAsync`. The constructor is private. A call from `AnswerAsync` has `Direction` `Inbound`, and one from `OfferAsync` `Outbound`. A [`WebRtcCallEndpoint`](/reference/webrtc-call-endpoint) creates calls with `AnswerAsync` and admits them into an [`CallHost`](/reference/call-host). A call you create yourself runs no handler, and ending it is up to you: call `HangUpAsync` or dispose it. Its `Route` is `webrtc` (`RouteName`).

The call connects in the background as soon as both descriptions are known. `Audio.Inbound` and `Audio.Outbound` exist from the answer, or from the offer in the format of the first available codec, before the call connects, so you can wire audio up front. An answer can only narrow what was offered: a different codec is converted at the call's edge, and an answer that sends or receives in one direction only leaves the other direction off (`Audio.State`). Inbound audio arrives once the call connects; outbound frames written before that are dropped, not queued. Await `WaitForConnectedAsync` to learn the outcome.

WebRTC signaling carries no identity, so the call knows its parties only from the application: `AnswerAsync` and `OfferAsync` take `from` and `to`, which become `From` and `To` for the life of the call. `Audio.Playback.Accuracy` is `Sent`: `Audio.Playback.Played` is the audio the paced sender handed to the network; the peer's jitter buffer is not visible.

Local candidates are gathered before the description is written, so `LocalDescription` carries all of them and ends with end-of-candidates. The call does not trickle its own candidates. Remote candidates can come in the peer's description or later through `AddRemoteCandidateAsync`. When the peer ends its candidates, with `a=end-of-candidates` in its description or an empty trickled candidate, the call fails with `IceFailed` as soon as every candidate pair has failed, instead of after the ICE failed timeout. With no candidate pair at all, it still waits for the timeout, since a peer-reflexive candidate can arrive.

| Member | Kind | Summary |
| --- | --- | --- |
| `AnswerAsync` | static method | Answers a remote offer and starts connecting. |
| `OfferAsync` | static method | Creates an offer. |
| `NewId` | static method | Creates a random call id. |
| `RouteName` | constant | `"webrtc"`: the `Route` of every WebRTC call. |
| `AcceptAnswerAsync` | method | Applies the answer to an offer from `OfferAsync` and starts connecting. |
| `RenegotiateAsync` | method | Answers a later offer from the peer, such as an ICE restart or a camera turned on. |
| `Media` | property | The kinds of media negotiated, or offered. |
| `AddRemoteCandidateAsync` | method | Adds a trickled remote candidate. |
| `LocalDescription` | property | The local SDP to send to the peer. |
| `PeerConnection` | property | The call's bundled peer connection: ICE, DTLS, SRTP, and its transceivers. |
| `Pipeline` | property | The running audio pipeline once connected, from `RtpCall`. |
| `Transport` | property | The connection's RTP transport, from `RtpCall`. |
| `Statistics` | property | Round-trip time, bit rates, and refused packets, from `RtpCall`; the audio counters are `Audio.Statistics`. |

Inherited from [`Call`](/reference/call): `Id`, `Direction`, `From`, `To`, `Route`, `State`, `Failure`, `End`, `Audio.Inbound`, `Audio.Outbound`, `Audio.State`, `Video`, `Screen`, `PlayAsync`, `Dtmf.CanSend`, `Audio.Playback`, `Audio.ReadAsync`, `Audio.PlayAsync`, `ReadStateChangesAsync`, `Dtmf.ReadAsync`, `Dtmf.SendAsync`, `Audio.ClearAsync`, `WaitForConnectedAsync`, `WaitForEndAsync`, `HangUpAsync`, and `DisposeAsync`.

### Video

With `WebRtcCallOptions.Video` set, and a codec in its factory, `Video` and `Screen` are supported. Without it, every video section is rejected and none is offered.

A call reads an offer's sections by kind and order, and each section keeps its role:

| Section | Role |
| --- | --- |
| First audio | `Audio` |
| Second audio | Answered `inactive`: kept for screen sound, which is not carried |
| First video | `Video`, the camera |
| Second video | `Screen` |
| Any further one | Answered `inactive` |

A stopped or refused section gives its role back to a later one. An offer needs at least one audio or video section the call can take, or it is refused with `NoCommonCodec`, so a call can be video only. Audio can be added later by a renegotiation. The camera shares the voice's media stream, and the screen has its own. `Connected` means the transport connected, not that media arrived.

A WebRTC call carries DTMF as RFC 4733 telephone events. Its descriptions offer `telephone-event/48000` on payload type 110 beside Opus and `telephone-event/8000` on 126 beside PCMU and PCMA, with events `0-15`, and an answer keeps only the event types whose clock rate matches a chosen codec. Received events arrive through `Dtmf.ReadAsync` with `DtmfSource.Rfc4733` and a duration; `Dtmf.SendAsync` sends events on the negotiated payload type, and `Dtmf.CanSend` is true while the call sends with telephone-event negotiated (or, under `RtpDtmfMode.Auto`, on a G.711 call, as in-band tones). Set `TelephoneEvents = false` to offer none. See [DTMF](/guides/dtmf).

For a WebRTC call, `Failure` is `IceFailed` when ICE finds no working pair or consent expires, and `DtlsFailed` when the DTLS-SRTP handshake or the fingerprint check fails. `State` follows ICE consent on the current path: a connected call shows `Disconnected` about 8 seconds after consent stops and fails with `ice_failed` about 16 seconds after. These timings are not configurable. A peer that closes its DTLS association with `close_notify` or a fatal alert ends the call at once as a remote hang-up (`CallEnd.RemoteHungUp`, no failure): the peer connection reports it as `RemoteClosed`. When the RFC 8083 circuit breaker stops the call's transport, the peer connection raises `CircuitBreakerStopped` and the call fails with `MediaCongested` (`media_congested`, log event 5064), unless it is already closing.

### AnswerAsync

```csharp
public static async Task<WebRtcCall> AnswerAsync(
    string offerSdp,
    WebRtcCallOptions options,
    string? id = null,
    CallParty? from = null,
    CallParty? to = null,
    CancellationToken cancellationToken = default)
```

Answers a remote offer. `id` becomes the call's `Id`; null creates one with `NewId()`. `from` is the peer that offered, such as the authenticated user of the signaling request, and `to` the party it called, when the application addresses calls to one. The call takes the ICE controlled role. It gathers local candidates for up to `options.GatheringTimeout`, writes the answer into `LocalDescription`, applies the offer's candidates, and starts connecting. Send `LocalDescription` back to the peer.

**Returns** the call, which has moved to `Connecting`.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `offerSdp`, `options`, or `options.Dtls` is null. |
| `ArgumentException` | No codec in `options.Codecs` is available, which includes an empty list. |
| `CallException` with `IceFailed` | Every port in `options.Ports` is in use; the message names the range. Or no local candidate was gathered within `GatheringTimeout`; the message reads `No local ICE candidate was gathered; with relay-only, check the TURN server.` |
| `CallException` with `OfferRejected` | The offer could not be parsed, applied, or answered. |
| `CallException` with `NoCommonCodec` | The offer has no audio or video section the call can take, or the negotiated audio has no usable codec. |
| `CallException` with `InvalidState` | The local answer was not accepted. |

When it throws after gathering, the call is closed first.

### OfferAsync

```csharp
public static async Task<WebRtcCall> OfferAsync(
    WebRtcCallOptions options,
    string? id = null,
    CallParty? from = null,
    CallParty? to = null,
    CancellationToken cancellationToken = default)
```

Creates an offer. It has an audio section unless `options.OfferAudio` is false. With `options.Video`, it also has a section for the camera and one for the screen, all sending and receiving. `id` becomes the call's `Id`; null creates one with `NewId()`. `from` is this side and `to` the peer being called, when the application knows them. The call takes the ICE controlling role. It gathers local candidates for up to `options.GatheringTimeout` and writes the offer into `LocalDescription`. Send it to the peer, then pass the peer's answer to `AcceptAnswerAsync`. The call does not connect until then. See [Place A Call](/guides/place-a-call).

**Returns** the call, in state `New`.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `options` or `options.Dtls` is null. |
| `ArgumentException` | No codec in `options.Codecs` is available, or `OfferAudio` is false and `Video` is null. |
| `CallException` with `NoCommonCodec` | `OfferAudio` is false and the video codecs are not available. |
| `CallException` with `IceFailed` | Every port in `options.Ports` is in use, or no local candidate was gathered within `GatheringTimeout`. |
| `CallException` with `InvalidState` | The offer could not be written, or was not accepted as the local description. |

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
| `CallException` with `InvalidState` | No offer is waiting for an answer: the call was answered with `AnswerAsync`, or an answer was already accepted. |
| `CallException` with `AnswerRejected` | The answer could not be parsed or does not match the offer. |
| `CallException` with `NoCommonCodec` | The negotiated audio has no usable codec. |

### RenegotiateAsync

```csharp
public async Task<string> RenegotiateAsync(string offerSdp, CancellationToken cancellationToken = default)
```

Answers a later offer from the peer, also one that arrives before the call connected. An offer with new ICE credentials is an ICE restart: the call moves to a new path while media keeps flowing on the old one. During the move `State` reads `Connecting`, then returns to `Connected`. A restart that fails leaves the call on its old path. Other changes, such as a camera turned on or off, a screen share, or audio added to a video call, apply to the running call. Candidates in the offer are added to the call.

**Returns** the answer SDP to send back. `LocalDescription` is set to it as well.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `offerSdp` is null. |
| `ObjectDisposedException` | The call has ended or is ending. |
| `CallException` with `InvalidState` | The first exchange of descriptions has not happened, or the call ended. |
| `CallException` with `OfferRejected` | The offer could not be parsed, applied, or answered, or it carries no ICE credentials. |
| `CallException` with `NoCommonCodec` | The offer has no section the call can take, or could not be answered. |
| `CallException` with `RenegotiationRejected` | The offer changes the audio codec being sent after the call connected, which needs a new call. The call keeps running as before. |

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

### Pipeline

```csharp
public AudioPipeline? Pipeline { get; }
```

The running audio pipeline once connected, for anything the call does not expose; null before. It carries the peer's reception report, `RemoteReceptionReport`, the packet counters, and the jitter buffer's statistics. The pipeline runs on the transceiver's `Sender` and `Receiver`, which apply SRTP through the connection's transport. [`PeerConnection.Handshake`](#peerconnection) says which SRTP profile and DTLS role the handshake negotiated. See [Audio Pipeline](/guides/audio-pipeline).

### Transport

```csharp
public RtpTransport? Transport { get; }
```

The connection's [`RtpTransport`](/reference/rtp-transport), which counts RTCP, rejected SRTP packets, NACKs, and retransmissions in `Transport.Statistics`; null before the call connects.

### PeerConnection

```csharp
public WebRtcPeerConnection PeerConnection { get; }
```

The call's [`WebRtcPeerConnection`](/reference/peer-connection), with a transceiver for each section. It runs ICE, the DTLS handshake, and SRTP, and the call's `Pipeline` runs on its transceiver's sender and receiver. Read it for what the call does not expose: `Handshake` (a `SecureHandshakeResult?` with `LocalRole` and `NegotiatedSrtpProfile`, null until DTLS completes), `LocalEndPoint` and `RemoteEndPoint` of the selected pair, `RejectedSrtpPackets`, and, on `Transceivers[0].Stream`, `NacksReceived` and `RetransmittedPackets`. The call reads the connection's events itself; do not call `ReadEventAsync`, `CreateOfferAsync`, or `SetRemoteOfferAsync` on it, and do not dispose it. The call disposes it when it ends.

### Statistics

```csharp
public override CallStatistics Statistics { get; }
```

A [`CallStatistics`](/reference/call#callstatistics). `RoundTripTime` comes from the peer's RTCP reports, and stays null until the call has sent RTP. The audio counters are `Audio.Statistics`, and the video counters `Video.Statistics` and `Screen.Statistics`. All zero and null before the call connects. See [Call Quality](/guides/call-quality).

## WebRtcCallOptions

```csharp
public sealed record WebRtcCallOptions : RtpCallOptions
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
    public RtpVideoOptions? Video { get; init; }
    public bool OfferAudio { get; init; } = true;
}
```

The WebRTC level of the options, on top of [`RtpCallOptions`](#rtpcalloptions) and [`CallOptions`](/reference/call#calloptions). A record, so you adjust ready-made options with `with { ... }`. The defaults in the table are the record's own; `RealtimeMediaDefaults.WebRtc` sets `Dtls` and `Codecs` for you.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Dtls` | `Func<DtlsRole, ISecureHandshake>` | required | Creates the DTLS-SRTP handshake for a call in the role the SDP gives it. `BouncyCastleDtlsSrtpHandshake.ForCalls()` is the implementation the defaults use. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers. Each `stun:` entry is asked from the call's own socket and gives a server-reflexive candidate when its mapped address differs from the host candidate's; `turn:` and `turns:` entries give relay candidates, the first that allocates over each transport to the server (UDP, TCP, TLS), ranked in that order. URLs follow RFC 7064 and RFC 7065; see [URL Forms](/guides/turn-and-relay#url-forms). |
| `IcePolicy` | `IceGatheringPolicy` | `All` | Which local candidates are gathered and paired: `All`, `HostOnly`, or `RelayOnly`. Only `All` gathers server-reflexive candidates. `RelayOnly` gathers and pairs only relay candidates: the host candidate is hidden and direct checks are never answered. |
| `IceTcp` | `IceTcpPolicy` | `Disabled` | Whether ICE also runs over TCP to the peer's `tcp passive` candidates (RFC 6544, active side). Browsers offer no passive TCP candidate, so it matters only for a peer that listens for ICE over TCP; `RelayOnly` excludes it. Setting `WebRtc:IceTcp`. See [ICE-TCP](/guides/ice-tcp). |
| `Certificate` | `X509Certificate2?` | null | The DTLS certificate. Null creates a fresh self-signed ECDSA P-256 certificate per call. |
| `SrtpProfiles` | `IReadOnlyList<SrtpProtectionProfile>` | `AeadAes128Gcm`, `Aes128CmHmacSha1_80` | The SRTP profiles, in preference order. |
| `GatheringTimeout` | `TimeSpan` | 5 seconds | How long gathering local candidates may take before the description is written with what was found. |
| `LoggerFactory` | `ILoggerFactory?` | null | The loggers of calls created with these options and of the `WebRtcCallEndpoint` that admits them; null logs nothing. Calls log under `HPD.Calls.WebRTC.WebRtcCall`, the endpoint under `HPD.Calls.WebRTC.WebRtcCallEndpoint`, media sessions under `HPD.Audio.Rtp.AudioPipeline`, and candidate gathering under `HPD.Media.WebRTC.FullIceDatagramPathFactory`. Video pipelines log under `HPD.Video.Pipeline.VideoPipeline` (events 7200 to 7299). In ASP.NET Core, `AddWebRtc` fills it from the application's services. See [Observability](/guides/observability). |

| `Video` | `RtpVideoOptions?` | null | How the call sends and receives video. Null rejects video sections and offers none. `RealtimeMediaDefaults.Video` is ready-made. |
| `OfferAudio` | `bool` | true | Whether `OfferAsync` offers audio. False needs `Video`. It does not change how an offer is answered. |

### RtpVideoOptions

`HPD.Calls.Rtp.RtpVideoOptions`, a record.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Codecs` | `IVideoCodecFactory` | required | The video codecs. A factory with none leaves calls without video. |
| `Send` | `VideoSendOptions` | `new()` | How the camera, or avatar, is sent. `PlayoutDelay` must be null. |
| `ScreenSend` | `VideoSendOptions` | `new()` | How the screen is sent. |
| `Playout` | `VideoPlayout` | `Immediate` | When received frames are delivered. |
| `InboundFrameCapacity` | `int` | 3 | Frames that wait for the reader of each video. |
| `MaxBitrate` | `long?` | null | The most camera and screen send together, in bit/s. With both, the screen gets two thirds. |

`Validate()` checks the values. The `VideoSendOptions` members are in [Video Pipeline](/reference/video-pipeline#videopipelineoptions). The audio is sent at high priority, the screen at medium, and the camera at low.

Inherited from `RtpCallOptions`: `Codecs`, `BindAddress`, `Ports`, `AdvertisedAddress`, `RtcpInterval`, `JitterBuffer`, `Scheduling`, `TelephoneEvents`, `Dtmf`, `ResamplerQuality`. Inherited from `CallOptions`: `Audio` (`CallAudioOptions`: `Audio.InboundAudioSink`, `Audio.InboundFrameCapacity`, `Audio.DetectInBandDtmf`).

`DtlsRole`, `ISecureHandshake`, and `SrtpProtectionProfile` are in `HPD.Media.Transport`. `IceServerOptions` and `IceGatheringPolicy` are in `HPD.Media.WebRTC`.

Every option is explained with examples in [Call Options](/guides/call-options).

## RtpCall

```csharp
public abstract class RtpCall : Call
{
    public AudioPipeline? Pipeline { get; }
    public RtpTransport? Transport { get; }
    public override CallStatistics Statistics { get; }
    protected Action<RtpTelephoneEventObservation> TelephoneEventHandler { get; }
    protected Action<RtpTransportAlert> TransportAlertHandler { get; }
    protected IAudioFrameViewSink? PipelineInboundAudioSink { get; }
    protected RtpCall(string id, CallDirection direction, CallIdentity identity, RtpCallOptions options);
    protected static void ValidateMediaOptions(RtpCallOptions options);
    protected void SetPipeline(AudioPipeline running, RtpTransport? carrying = null);
    protected AudioPipeline? DetachPipeline();
    protected void PublishOutOfBandDtmf(in DtmfEvent dtmf);
    protected virtual void OnTransportAlert(RtpTransportAlert alert);
}
```

The base of every call kind whose audio runs on an [`AudioPipeline`](/guides/audio-pipeline) over an [`RtpTransport`](/reference/rtp-transport). `Pipeline` and `Transport` are null until the call connects. `Statistics` carries the pipeline's `RoundTripTime`, the transport's bit rates, and `RefusedPackets`. `Audio.Statistics` is built from the pipeline's `ReceivedRtpPackets`, `DroppedRtpPackets`, and `LostRtpPackets`, and is all zero while `Pipeline` is null. `Dtmf.CanSend` is the pipeline's `CanSendDtmf`, false while `Pipeline` is null, and `Dtmf.SendAsync` runs the pipeline's `SendDtmfAsync`.

A call kind passes the protected members to what it starts: `TelephoneEventHandler` as the pipeline's `TelephoneEventReceived` publishes each completed RFC 4733 event as a `DtmfEvent` with `DtmfSource.Rfc4733`; `TransportAlertHandler` as the transport's `Alert` calls `OnTransportAlert`, which fails the call with `CallFailure.MediaTimeout` on `RtpTransportAlert.MediaTimeout` and leaves `RtpTransportAlert.KeyExpired` to a call kind that negotiates keys. `PipelineInboundAudioSink` is the sink to give the pipeline as `Audio.InboundAudioSink`: it wraps `Audio.InboundAudioSink` and the in-band digit detector, and converts to the endpoints' format. `PublishOutOfBandDtmf` publishes a digit that arrived out of band, such as a data channel message, deduplicated against in-band digits when `Audio.DetectInBandDtmf` is on.

The audio endpoints outlive the pipelines beneath them. `SetPipeline` attaches a running pipeline (and the transport it belongs to) and sends `Audio.Outbound` to it once the outbound path is open; called again with a replacement pipeline (new keys, a new codec, a new path), it re-attaches the same endpoints, which are never recreated. `DetachPipeline` leaves the endpoints with no pipeline: outbound frames are dropped and `Pipeline` is null until the next `SetPipeline`.

From a handler, which receives a `Call`, reach the pipeline with a pattern:

```csharp
if (call is RtpCall { Pipeline: { } pipeline })
{
    Console.WriteLine($"peer loss: {pipeline.RemoteReceptionReport?.FractionLost}");
}
```

## RtpCallOptions

```csharp
public abstract record RtpCallOptions : CallOptions
{
    public IReadOnlyList<RtpAudioCodec> Codecs { get; init; } = [RtpAudioCodec.Pcmu()];
    public IPAddress BindAddress { get; init; } = IPAddress.Any;
    public UdpPortRange? Ports { get; init; }
    public IPAddress? AdvertisedAddress { get; init; }
    public TimeSpan RtcpInterval { get; init; } = TimeSpan.FromSeconds(5);
    public RtpJitterBufferOptions? JitterBuffer { get; init; }
    public AudioSendScheduling? Scheduling { get; init; } = new();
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
| `Scheduling` | `AudioSendScheduling?` | `new()` | How outbound audio is paced, or null to send each frame as it is written. On by default: audio written faster than real time goes out one frame duration apart, and `Audio.ClearAsync` drops what is still queued. See [Call Options](/guides/call-options#scheduling). |
| `ResamplerQuality` | `AudioResamplerQuality` | `Standard` | The filter used when a pipeline runs at another rate than the call's audio endpoints. A WebRTC call's endpoints always match its pipeline, so it resamples nothing. `AudioResamplerQuality` is in `HPD.Audio.Resampling`; see [Audio Resampling](/reference/audio-resampling). |

## AudioSendScheduling

```csharp
public sealed record AudioSendScheduling
{
    public TimeSpan MaxQueuedDuration { get; init; } = TimeSpan.FromSeconds(2);
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxQueuedDuration` | `TimeSpan` | 2 seconds | How much encoded audio the send queue holds. Beyond it `TryWrite` returns false and `WriteAsync` waits for room. Must be positive. |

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
| `Combine(codecs)` | `IAudioCodecFactory` | One factory over several codecs: the first available codec whose factory can make a format wins. Use it for `AudioPipelineOptions.Codecs`. |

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
    public static WebRtcCallOptions WebRtc { get; }
    public static RtpVideoOptions Video { get; }
    public static IReadOnlyList<RtpAudioCodec> Codecs { get; }
    public static string? OpusVersion { get; }
}
```

Ready-made settings, in the `HPD-RealtimeMedia` package.

| Member | Description |
| --- | --- |
| `WebRtc` | Options for `WebRtcCall` and `WebRtcCallEndpoint` with `Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls()` and `Codecs` from the `Codecs` property. Every other option keeps the record's default, so `Video` is null. A new instance is returned on each read; adjust it with `with { ... }`. |
| `Video` | Video options with VP8 through libvpx. libvpx loads on the first call that uses them; if it does not load, those calls have no video. Turn video on with `RealtimeMediaDefaults.WebRtc with { Video = RealtimeMediaDefaults.Video }`. |
| `Codecs` | Always Opus, then PCMU. The Opus entry's `IsAvailable` loads libopus, so where libopus does not load, for example on a platform without a bundled build, calls offer and accept PCMU alone. |
| `OpusVersion` | The loaded libopus version, such as `libopus 1.5.2`, or null when Opus is unavailable. Reading it loads libopus. |

Reading `WebRtc`, `Video`, or `Codecs` loads nothing. libopus loads once per process, the first time a call that lists the defaults' Opus writes its description, or when `OpusVersion` is read; the factory is shared by every call. Options whose `Codecs` you replace without the defaults' Opus never load it. Where it looks for libopus is in [Native libopus](/reference/native-libopus#how-the-library-is-found).

## Related

- [Call](/reference/call): the members, states, failures, and ends every call shares.
- [WebRtcCallEndpoint](/reference/webrtc-call-endpoint): creates calls from HTTP signaling.
- [Call Options](/guides/call-options): when to change each option.
- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and how to respond.
