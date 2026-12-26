# Packages

Every HPD-RealtimeMedia package, what it is for, and what it depends on. This page is for developers choosing what to reference and for anyone who needs the dependency graph.

| You are building | Reference |
| --- | --- |
| A server that answers browser or Twilio calls over HTTP with ASP.NET Core | `HPD-RealtimeMedia.AspNetCore` |
| A service on the .NET generic host with no web server, such as an agent that answers a SIP trunk | `HPD-RealtimeMedia.Hosting` |
| A server with another web framework, or your own signaling | `HPD-RealtimeMedia` |
| A server that answers or places phone calls through SIP trunks, PBXs, or softphones | `HPD-RealtimeMedia.Hosting` (`AddSip`), or `HPD-RealtimeMedia` alone for `SipEndpoint` without hosting |
| A voice agent or other handler in LiveKit rooms, including phone calls through LiveKit SIP | `HPD-RealtimeMedia.Hosting` (`AddLiveKit`), or `HPD-RealtimeMedia` alone for `LiveKitRooms` without hosting |
| LiveKit user tokens and the LiveKit server API, without calls | `HPD-Media.LiveKit` |
| WebRTC data channels over your own DTLS transport | `HPD-Media.Sctp` |
| Two calls connected so each party hears the other | `HPD-Audio.Bridging`, which `HPD-RealtimeMedia` brings |
| A provider for another carrier | `HPD-Calls.Carriers` |
| The media of SIP calls under your own signaling: SDP offer/answer, the RTP transport, and the audio pipeline | `HPD-Calls.Sip`, which `HPD-RealtimeMedia` brings |
| SIP signaling alone: registration, INVITE sessions, digest authentication, OPTIONS | `HPD-Media.Sip`, which `HPD-Calls.Sip` brings |
| SDES `a=crypto` lines in SDP you negotiate yourself | `HPD-Media.Sdes` |
| A browser page that calls the server | `@hpd/realtime-media-client` |
| A call with your own DTLS implementation | `HPD-Calls.WebRTC` |
| RTP and RTCP over a path of your own, with SRTP, NACK, congestion control, and a pacer | `HPD-Media.RtpTransport` |
| A bandwidth estimate, a bitrate allocator, and an RFC 8083 circuit breaker over time-stamped events | `HPD-Media.Congestion`, which `HPD-Media.RtpTransport` brings |
| Audio over RTP on a transport you create, with your own keying | `HPD-Audio.Rtp`, which `HPD-Calls.Rtp` brings |
| A custom call kind on RTP | `HPD-Calls.Rtp` |
| Code that runs or handles calls of any kind, such as a custom signaling front end | `HPD-Calls` |
| Audio at one sample rate connected to a call, model, or device at another | `HPD-Audio.Resampling` |

A web app with a browser page needs two:

```bash
dotnet add package HPD-RealtimeMedia.AspNetCore
npm install @hpd/realtime-media-client
```

A service with no web server needs one:

```bash
dotnet add package HPD-RealtimeMedia.Hosting
```

`HPD-RealtimeMedia` brings the call API, BouncyCastle DTLS, G.711, L16, Opus, the bundled libopus, `AudioBridge` with the resampler it uses, SIP calls (`SipEndpoint`, `SipCall`, and the SIP stack beneath them), carrier calls with the Twilio provider, and LiveKit calls (`LiveKitRooms`, `LiveKitCall`, and the room client beneath them). `HPD-RealtimeMedia.Hosting` brings `HPD-RealtimeMedia` and adds `AddCalls`, `AddSip`, `AddLiveKit`, the `ICallDialer` service, health checks, and configuration binding. `HPD-RealtimeMedia.AspNetCore` brings both and adds `AddWebRtc`, `AddTwilio`, `AddCarriers`, and `MapCalls`. The other .NET packages arrive through these; reference one directly only when you work with that layer.

`HPD-Calls.Sip` brings `HPD-Media.Sip` and `HPD-Media.Sdes`. `HPD-Media.Sip` brings `HPD-Media.Stun`. `HPD-Calls.LiveKit` brings `HPD-Media.LiveKit`, and `HPD-Media.WebRTC` brings `HPD-Media.Sctp`.

`HPD-Audio.Resampling` arrives through `HPD-Calls`, so every package that hosts or handles calls brings it. A project with no call package adds it with `dotnet add package HPD-Audio.Resampling`.

## The Main Path

The packages a call loads, from the top. An arrow means "references directly".

```text:no-line-numbers
HPD-RealtimeMedia.AspNetCore --> RealtimeMedia.Hosting, RealtimeMedia,
                                 Calls.WebRTC, Calls.Carriers,
                                 Calls.Sip, Calls
HPD-RealtimeMedia.Hosting ----> RealtimeMedia, Calls.LiveKit, Calls.Sip,
                                 Calls

HPD-RealtimeMedia
 +--> HPD-Audio.Bridging --> Calls, Primitives, Resampling
 +--> HPD-Calls.Carriers.Twilio --> HPD-Calls.Carriers
 +--> HPD-Calls.Carriers --> Calls, Codecs, Codecs.G711, Primitives,
 |                           Resampling
 +--> HPD-Calls.Sip       (below)
 +--> HPD-Calls.LiveKit   (below)
 +--> HPD-Calls.WebRTC
 |     +--> HPD-Media.WebRTC --> RtpTransport, Sctp, Sdp, Stun, Transport
 |     +--> HPD-Calls.Rtp ----> Calls, Codecs, Codecs.G711, Primitives,
 |     |                        Resampling, Audio.Rtp, Rtp, Rtp.Audio,
 |     |                        RtpTransport, Sdp, Transport
 |     +--> HPD-Audio.Rtp ----> Calls, Codecs, Codecs.G711, Primitives,
 |     |                        Resampling, Rtcp, Rtp.Audio,
 |     |                        Rtp.Audio.Sdp, Sdp, RtpTransport
 |     +--> HPD-Media.RtpTransport --> Buffers, Diagnostics, Rtcp,
 |     |                               Rtcp.Feedback, Rtp, Rtp.Repair,
 |     |                               Srtp, Transport
 |     +--> HPD-Media.Srtp ----> Transport, Diagnostics
 |     +--> HPD-Calls --> Primitives, Resampling
 |     +--> Rtp.Audio, Sdp, Transport, Primitives
 +--> HPD-Media.Dtls.BouncyCastle --> Transport
 +--> HPD-Audio.Codecs.Opus --------> Codecs, Primitives
 +--> HPD-Audio.Codecs.Opus.Native    (native libopus only)

HPD-Calls.Sip --> Calls, Primitives, Calls.Rtp, Audio.Rtp, RtpTransport,
                  Rtp.Audio, Sdes, Sdp, Media.Sip, Srtp, Transport
HPD-Calls.LiveKit --> Calls, Codecs, Primitives, Calls.Rtp, Audio.Rtp,
                      RtpTransport, Media.LiveKit, Rtp.Audio,
                      Rtp.Audio.Sdp, Sdp, Srtp, Transport, WebRTC
HPD-Media.LiveKit --> RtpTransport, Sdp, Transport, WebRTC
HPD-Media.Sctp --> Transport
HPD-Media.Sdes --> Sdp, Transport
HPD-Media.Sip --> HPD-Buffers, Diagnostics, Stun
HPD-Audio.Primitives --> HPD-Buffers
```

Short names drop the `HPD-Media.`, `HPD-Audio.`, or `HPD-` prefix. `HPD-Calls` references only `HPD-Audio.Primitives` and `HPD-Audio.Resampling` (for `Audio.PlayAsync`), so code written against `Call` and `CallHost` carries no RTP, SDP, or WebRTC. `HPD-Calls.Carriers` and `HPD-Audio.Bridging` reference no RTP or WebRTC package either: a phone call needs neither, and a bridge works on any two calls. `HPD-Media.RtpTransport` references no SDP, WebRTC, audio, call, Opus, or DTLS package: negotiated parameters arrive as typed values and keys as `RtpKeying`. `HPD-Audio.Rtp` knows nothing of ICE or DTLS, `HPD-Calls.Sip` references no WebRTC, DTLS, Opus, or carrier package, `HPD-Media.Sip` references no audio, SDP, or RTP package (session descriptions cross into it as opaque bodies, and `HPD-Calls.Sip` builds SIP calls on top of it), `HPD-Media.LiveKit` references no audio package and `HPD-Calls.LiveKit` no Opus or DTLS implementation, `HPD-Media.Sctp` references no RTP, SDP, or audio package, `HPD-Media.Sdes` does not reference the SRTP implementation, and `HPD-Calls.WebRTC` does not reference a DTLS implementation or Opus; `HPD-RealtimeMedia` adds both. `HPD-RealtimeMedia.Hosting` needs no web server. The architecture tests in the framework repository pin every direct reference in this graph and check that it has no cycles.

## Call And Hosting

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-RealtimeMedia` | `HPD.RealtimeMedia` | One install for calls: `RealtimeMediaDefaults` (`WebRtc` with BouncyCastle DTLS, Opus with the bundled libopus, and G.711 wired in; `Video` with VP8 through the bundled libvpx; `Sip` with G.711; `LiveKit` with Opus), `AudioBridge` for connecting two calls, SIP calls through `HPD-Calls.Sip`, LiveKit calls through `HPD-Calls.LiveKit`, and carrier calls with Twilio. | `HPD-Calls.WebRTC`, `HPD-Calls.LiveKit`, `HPD-Calls.Sip`, `HPD-Calls.Carriers`, `HPD-Calls.Carriers.Twilio`, `HPD-Audio.Bridging`, `HPD-Media.Dtls.BouncyCastle`, `HPD-Audio.Codecs.Opus`, `HPD-Audio.Codecs.Opus.Native`, `HPD-Video.Codecs.Vpx`, `HPD-Video.Codecs.Vpx.Native`; `HPD-Calls` and `HPD-Audio.Rtp` arrive through `HPD-Calls.WebRTC` |
| `HPD-RealtimeMedia.Hosting` | `HPD.RealtimeMedia.Hosting` (extension methods in `Microsoft.Extensions.DependencyInjection`) | Audio calls on the .NET generic host, with no web server: `AddCalls` with a dependency injection scope per call, `AddSip` from configuration with the Twilio and Telnyx trunk presets, `AddLiveKit` for LiveKit rooms, one `ICallDialer` across every route, start and stop with the application, health checks, and logs and metrics through the application's factories. Configuration binds through the source generator. See [Hosting Extensions](/reference/hosting-extensions) and [Generic Host](/guides/generic-host). | `HPD-Calls`, `HPD-Calls.LiveKit`, `HPD-Calls.Sip`, `HPD-RealtimeMedia`; `Microsoft.Extensions.DependencyInjection.Abstractions`, `Hosting.Abstractions`, `Http`, `Options`, `Options.ConfigurationExtensions`, `Configuration.Abstractions`, `Logging.Abstractions`, `Diagnostics.HealthChecks.Abstractions`, and `Diagnostics.HealthChecks` (10.0.13) |
| `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` (extension methods in `Microsoft.Extensions.DependencyInjection` and `Microsoft.AspNetCore.Builder`) | Browser and carrier calls in ASP.NET Core: `AddWebRtc`, `AddTwilio`, and `AddCarriers` on `AddCalls`, and one `MapCalls` that maps `POST`, `PATCH`, and `DELETE /offer` (with `CallProblem` bodies and the OpenAPI document clients are generated from) and the carrier webhooks and media WebSockets under `/phone`. See [ASP.NET Core](/guides/aspnet-core). | `HPD-Calls`, `HPD-Calls.Carriers`, `HPD-Calls.Sip`, `HPD-Calls.WebRTC`, `HPD-RealtimeMedia`, `HPD-RealtimeMedia.Hosting`; the `Microsoft.AspNetCore.App` framework; `Microsoft.AspNetCore.OpenApi` (10.0.15 on `net10.0`, 11.0.0 on `net11.0`) |
| `HPD-Calls` | `HPD.Calls` | The call model every call kind shares: `Call` with its identity (`CallParty`), playback (`AudioPlayback`, `Audio.PlayAsync`), video (`CallVideo`), and DTMF types; `CallHost`, `ICallHandler`, `ICallDialer`, `PhoneNumber`, and the `HPD.RealtimeMedia` meter and activity source (`CallDiagnostics`, `CallMetrics`). See [Call](/reference/call), [CallHost](/reference/call-host), and [ICallDialer](/reference/call-dialer). | `HPD-Audio.Primitives`, `HPD-Audio.Resampling`, `HPD-Video.Primitives`; `Microsoft.Extensions.Logging.Abstractions` |
| `HPD-Calls.Rtp` | `HPD.Calls.Rtp` | The call base for every route that carries audio on RTP: `RtpCall` (one `RtpTransport` and its `AudioPipeline`), `RtpCallOptions`, `RtpAudioCodec` with the Opus, PCMU, PCMA, and L16 presets, and the video of an RTP call (`RtpVideoOptions`, `RtpVideoChannel`). See [WebRtcCall](/reference/webrtc-call#rtpcall). | `HPD-Calls`, `HPD-Audio.Codecs`, `HPD-Audio.Codecs.G711`, `HPD-Audio.Primitives`, `HPD-Audio.Resampling`, `HPD-Audio.Rtp`, `HPD-Media.Rtp`, `HPD-Media.Rtp.Audio`, `HPD-Media.RtpTransport`, `HPD-Media.Sdp`, `HPD-Media.Transport`, `HPD-Video.Codecs`, `HPD-Video.Pipeline`, `HPD-Video.Primitives` |
| `HPD-Audio.Rtp` | `HPD.Audio.Rtp` | The audio of RTP: `AudioPipeline` (decoders, jitter buffer, concealment, DTMF, idle fill, packet-time regrouping, and the send schedule `AudioSendScheduling`) on the `RtpSender` and `RtpReceiver` of an `RtpTransport`, `RtpAudioMediaMap` and `RtpAudioMediaMapSide`, and the DTMF options. See [Audio Pipeline](/guides/audio-pipeline). | `HPD-Calls`, `HPD-Audio.Codecs`, `HPD-Audio.Codecs.G711`, `HPD-Audio.Primitives`, `HPD-Audio.Resampling`, `HPD-Media.Rtcp`, `HPD-Media.Rtp.Audio`, `HPD-Media.Rtp.Audio.Sdp`, `HPD-Media.RtpTransport`, `HPD-Media.Sdp` |
| `HPD-Calls.WebRTC` | `HPD.Calls.WebRTC` | `WebRtcCall` and `WebRtcCallEndpoint`: an RTP call with audio and, when enabled, camera and screen video on a `WebRtcPeerConnection`, and the signaling JSON types. | `HPD-Calls`, `HPD-Calls.Rtp`, `HPD-Audio.Primitives`, `HPD-Audio.Rtp`, `HPD-Media.Rtp.Audio`, `HPD-Media.RtpTransport`, `HPD-Media.Sdp`, `HPD-Media.Srtp`, `HPD-Media.Transport`, `HPD-Media.WebRTC`, `HPD-Media.Rtp.Video.Sdp`, `HPD-Video.Codecs`, `HPD-Video.Pipeline` |

`@hpd/realtime-media-client` is the browser client, an npm package. It is described in [TypeScript Client API](/reference/typescript-client-api).

## Phone Calls And Bridging

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-Calls.Carriers` | `HPD.Calls.Carriers` | Carrier-neutral phone calls: `CarrierCall` over a carrier's media WebSocket, the framework-neutral `CarrierCallEndpoint` with its signed stream tokens, and the `Carrier` base class and `ICarrierProtocol` provider packages implement. See [CarrierCall](/reference/carrier-call) and [CarrierCallEndpoint](/reference/carrier-call-endpoint). | `HPD-Calls`, `HPD-Audio.Codecs`, `HPD-Audio.Codecs.G711`, `HPD-Audio.Primitives`, `HPD-Audio.Resampling` |
| `HPD-Calls.Carriers.Twilio` | `HPD.Calls.Carriers.Twilio` | Twilio: `TwilioCarrier` (webhook signatures, TwiML, the call-status callback, REST hang-up and dialing), `TwilioProtocol` for Media Streams, the `twilio` dialer route, and `CarrierCallsBuilder.AddTwilio`. Does not use the Twilio SDK. See [TwilioCarrier](/reference/twilio-carrier). | `HPD-Calls.Carriers` |
| `HPD-Calls.Sip` | `HPD.Calls.Sip` | SIP calls: `SipEndpoint` (a SIP user agent that answers and places calls through trunks and runs them in a `CallHost`), `SipCall`, the trunk configuration (`SipTrunk` and its parts, matching, numbers, limits, and `SipTrunkPresets` for Twilio Elastic SIP Trunking and Telnyx), and the media beneath them, `SipSdpNegotiator` (the SIP SDP offer/answer profile) and `SipRtpMedia` (the RTP/RTCP port pair, the `RtpTransport`, and the `AudioPipeline`). See [Answer SIP Calls](/guides/sip-calls), [SipEndpoint](/reference/sip-endpoint), and [SIP Media](/guides/sip-media). | `HPD-Calls`, `HPD-Calls.Rtp`, `HPD-Audio.Primitives`, `HPD-Audio.Rtp`, `HPD-Media.Rtp.Audio`, `HPD-Media.RtpTransport`, `HPD-Media.Sdes`, `HPD-Media.Sdp`, `HPD-Media.Sip`, `HPD-Media.Srtp`, `HPD-Media.Transport` |
| `HPD-Calls.LiveKit` | `HPD.Calls.LiveKit` | LiveKit rooms as calls: `LiveKitRooms` (rooms joined at start and on demand), `LiveKitRoom`, `LiveKitCall` (one call per selected participant, each with its own published track), and `LiveKitDialer` for phone calls through LiveKit SIP. See [LiveKit Rooms](/guides/livekit-rooms) and [LiveKit Rooms And Calls](/reference/livekit). | `HPD-Calls`, `HPD-Calls.Rtp`, `HPD-Audio.Codecs`, `HPD-Audio.Primitives`, `HPD-Audio.Rtp`, `HPD-Media.LiveKit`, `HPD-Media.Rtp.Audio`, `HPD-Media.Rtp.Audio.Sdp`, `HPD-Media.RtpTransport`, `HPD-Media.Sdp`, `HPD-Media.Srtp`, `HPD-Media.Transport`, `HPD-Media.WebRTC` |
| `HPD-Audio.Bridging` | `HPD.Audio.Bridging` | `AudioBridge`, which connects two calls of any kind with resampling and channel mixing, forwards DTMF, bounds latency, and ends both legs together. See [AudioBridge](/reference/audio-bridge). | `HPD-Calls`, `HPD-Audio.Primitives`, `HPD-Audio.Resampling` |

## Transport And Protocols

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-Media.WebRTC` | `HPD.Media.WebRTC` | `WebRtcPeerConnection`, the bundled peer connection (transceivers with an `RtpSender` and an `RtpReceiver` each, offers and answers, trickle ICE, DTLS keying of its `RtpTransport`, header extension and codec registries, data channels; see [Peer Connection](/reference/peer-connection)); SDP offer and answer negotiation, ICE with ICE-TCP, STUN, and TURN, including `IceServerOptions`, `IceGatheringPolicy`, and `IceTcpPolicy`. | `HPD-Media.RtpTransport`, `HPD-Media.Sctp`, `HPD-Media.Sdp`, `HPD-Media.Stun`, `HPD-Media.Transport` |
| `HPD-Media.LiveKit` | `HPD.Media.LiveKit` | A LiveKit room client with no LiveKit SDK: the signal protocol 18 over `/rtc/v1`, `LiveKitRoomConnection` (join, publish, subscribe, permissions, participants, data channels and LiveKit SIP DTMF packets, reconnection), `LiveKitAccessToken`, and `LiveKitServerClient` for the server API. No audio types. See [LiveKit Server API](/guides/livekit-server-api). | `HPD-Media.RtpTransport`, `HPD-Media.Sdp`, `HPD-Media.Transport`, `HPD-Media.WebRTC`; `Microsoft.Extensions.Logging.Abstractions` |
| `HPD-Media.Sctp` | `HPD.Media.Sctp` | SCTP over DTLS (RFC 8261) for WebRTC data channels: `SctpAssociation` and negotiated `DataChannel`s. See [Data Channels](/guides/data-channels). | `HPD-Media.Transport`; `Microsoft.Extensions.Logging.Abstractions` |
| `HPD-Media.Sip` | `HPD.Media.Sip` | SIP signaling: `SipStack` over UDP, TCP, and TLS, RFC 3263 DNS, transactions, dialogs, `SipInviteSession` with offer/answer over opaque bodies, digest authentication, `SipRegistration`, and `SipOptionsPinger`. See [SipStack](/reference/sip-stack). | `HPD-Buffers`, `HPD-Media.Diagnostics`, `HPD-Media.Stun` |
| `HPD-Media.Stun` | `HPD.Media.Stun` | The STUN message codec (RFC 5389) ICE, TURN, and SIP share: `StunMessage`, `StunMessageWriter`, `StunBindingMessage`, and `StunSaslPrep`. | None |
| `HPD-Media.Dtls.BouncyCastle` | `HPD.Media.Dtls.BouncyCastle` | The DTLS 1.2 handshake with the `use_srtp` extension (RFC 5764), backed by BouncyCastle. | `HPD-Media.Transport`; `BouncyCastle.Cryptography` 2.6.2 |
| `HPD-Media.Srtp` | `HPD.Media.Srtp` | SRTP and SRTCP packet protection for every AES-CM and AES-GCM profile, with per-direction MKIs and key lifetimes. See [SRTP](/guides/srtp). | `HPD-Media.Diagnostics`, `HPD-Media.Transport` |
| `HPD-Media.Transport` | `HPD.Media.Transport` | Datagram paths and their states (including `UdpDatagramPath` and `ILatchingDatagramPath`), the DTLS and SRTP contracts, and `UdpPortRange` for binding media sockets and RTP/RTCP pairs inside a port range. | `HPD-Buffers` |
| `HPD-Media.Sdes` | `HPD.Media.Sdes` | SDES (RFC 4568): `a=crypto` parse, format, key generation, and SRTP material. See [SDES](/reference/sdes). | `HPD-Media.Sdp`, `HPD-Media.Transport` |
| `HPD-Media.Sdp` | `HPD.Media.Sdp` | SDP parsing (strict, or tolerant for SIP) and writing, `SdpMediaAttributes`, and `SdpMediaNegotiator`, the offer and answer of one RTP section of any media kind that every profile shares, with `SdpFormatRules` for the per-format rules. | None |
| `HPD-Media.Rtp` | `HPD.Media.Rtp` | RTP packet parsing and writing, and `RtpJitterBuffer` with its options, statistics, playout steps, and `MarkSkipped` for non-audio packets of the stream. | `HPD-Buffers`, `HPD-Media.Diagnostics` |
| `HPD-Media.RtpTransport` | `HPD.Media.RtpTransport` | The media-neutral RTP transport: `RtpTransport` with W3C-shaped `RtpSender` and `RtpReceiver`, a header extension registry, a priority pacer that follows the bandwidth estimate, NACK and RTX repair, transport-wide congestion control feedback, one RTCP compound per transport, demultiplexing, and SRTP keying and latching. See [RtpTransport](/reference/rtp-transport). | `HPD-Buffers`, `HPD-Media.Congestion`, `HPD-Media.Diagnostics`, `HPD-Media.Rtcp`, `HPD-Media.Rtcp.Feedback`, `HPD-Media.Rtcp.Twcc`, `HPD-Media.Rtp`, `HPD-Media.Rtp.Repair`, `HPD-Media.Srtp`, `HPD-Media.Transport` |
| `HPD-Media.Congestion` | `HPD.Media.Congestion` | Congestion control as computation over time-stamped events: `CongestionController` (a delay and loss based send-side estimate with probing, fed by transport-wide or RFC 8888 feedback), `BitrateAllocator`, and `RtcpCircuitBreaker` (RFC 8083). It has no timers or threads. See [RtpTransport](/reference/rtp-transport#congestion-control). | `HPD-Media.Diagnostics` |
| `HPD-Media.Rtp.Audio` | `HPD.Media.Rtp.Audio` | RTP audio packetization and depacketization; RFC 4733 telephone events (`RtpTelephoneEvent`, `RtpEventSet`, `RtpTelephoneEventSender`, `RtpTelephoneEventReceiver`) and RFC 3389 comfort noise (`RtpComfortNoisePayload`). | `HPD-Audio.Codecs`, `HPD-Media.Rtp` |
| `HPD-Media.Rtp.Audio.Sdp` | `HPD.Media.Rtp.Audio.Sdp` | Maps SDP payload descriptions to RTP audio formats. | `HPD-Audio.Codecs`, `HPD-Media.Rtp.Audio`, `HPD-Media.Sdp` |
| `HPD-Media.Rtcp` | `HPD.Media.Rtcp` | RTCP packet parsing and writing, including sender and receiver reports and RFC 3611 extended reports (the receiver reference time and DLRR blocks). | `HPD-Media.Diagnostics`, `HPD-Media.Rtp` |
| `HPD-Media.Rtcp.Feedback` | `HPD.Media.Rtcp.Feedback` | RTCP feedback packets: generic NACK, PLI, FIR, REMB, and RTP congestion control feedback (RFC 8888). `RtpTransport` reads and writes them with it. | `HPD-Media.Rtcp`, `HPD-Media.Rtp` |
| `HPD-Media.Rtcp.Twcc` | `HPD.Media.Rtcp.Twcc` | RTCP transport-wide congestion control feedback. `RtpTransport` builds and reads it. | `HPD-Media.Rtcp`, `HPD-Media.Rtp` |
| `HPD-Media.Rtp.Repair` | `HPD.Media.Rtp.Repair` | RTP repair and RTX packet handoff. `RtpTransport` turns NACK entries into resends with it. | `HPD-Media.Rtp`, `HPD-Media.Rtcp.Feedback` |

## Audio And Codecs

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-Audio.Primitives` | `HPD.Audio.Primitives` | Decoded audio: `AudioFrame`, `AudioFormat`, `IAudioSource`, `IAudioSink`, `IClearableAudioSink` (a sink whose queue can be reported and dropped), and audio sources to play: `AudioSources.Tone`, `AudioSources.Silence`, and `WavAudioSource`. | `HPD-Buffers` |
| `HPD-Audio.Codecs` | `HPD.Audio.Codecs` | Codec contracts, such as `IAudioCodecFactory` and `AudioDecoderCapabilities`; the L16 codec (`L16Codec`, `L16Decoder`, `L16Encoder`, `L16CodecFactory`); `PcmLossConcealer`, the loss concealment G.711 and L16 share; and `ComfortNoiseGenerator`, which renders RFC 3389 comfort noise. | `HPD-Audio.Primitives`, `HPD-Buffers` |
| `HPD-Audio.Codecs.G711` | `HPD.Audio.Codecs.G711` | Managed G.711 PCMU and PCMA codecs, with loss concealment. | `HPD-Audio.Codecs`, `HPD-Audio.Primitives`, `HPD-Media.Diagnostics` |
| `HPD-Audio.Codecs.Opus` | `HPD.Audio.Codecs.Opus` | Opus through a libopus loaded at run time: `LibOpusCodecProviderFactory` and `OpusCodecFactory`. | `HPD-Audio.Codecs`, `HPD-Audio.Primitives` |
| `HPD-Audio.Resampling` | `HPD.Audio.Resampling` | Streaming PCM16 resampling between 8, 16, 24, 32, 44.1, and 48 kHz: `AudioResampler` and the `ResamplingAudioSource`, `ResamplingAudioSink`, and `ResamplingFrameViewSink` adapters. Referenced by `HPD-Calls`, so every call kind brings it. See [Audio Resampling](/reference/audio-resampling). | `HPD-Audio.Primitives` |
| `HPD-Audio.Codecs.Opus.Native` | none | libopus 1.5.2 built from the pinned upstream source, one shared library per runtime identifier. It carries native files only, no assembly. See [Native libopus](/reference/native-libopus). | None |

## Video

Browser calls use these packages; see [Video In Browser Calls](/guides/video-in-browser-calls). `HPD-RealtimeMedia` brings them with VP8. To run video on your own RTP path, see [Send And Receive Video](/guides/send-and-receive-video).

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-Video.Primitives` | `HPD.Video.Primitives` | Decoded video frames, a recycling frame pool, sources and sinks, a bounded frame pipe, and scaling and rotation. See [Video Primitives](/reference/video-primitives). | `HPD-Buffers` |
| `HPD-Video.Codecs` | `HPD.Video.Codecs` | Codec contracts, encoded frames, encoder limits, and H.264 bitstream helpers. See [Video Codecs](/reference/video-codecs). | `HPD-Video.Primitives`, `HPD-Buffers` |
| `HPD-Video.Codecs.Vpx` | `HPD.Video.Codecs.Vpx` | VP8 through a libvpx loaded at run time. See [VP8](/reference/vp8). | `HPD-Video.Codecs`, `HPD-Video.Primitives`; `Microsoft.Extensions.Logging.Abstractions` |
| `HPD-Video.Codecs.Vpx.Native` | none | libvpx 1.17.0 built from the pinned source. Native files only. | None |
| `HPD-Video.Codecs.OpenH264` | `HPD.Video.Codecs.OpenH264` | H.264 through an OpenH264 library you supply. See [OpenH264](/reference/openh264). | `HPD-Video.Codecs`, `HPD-Video.Primitives`; `Microsoft.Extensions.Logging.Abstractions` |
| `HPD-Media.Rtp.Video` | `HPD.Media.Rtp.Video` | VP8 and H.264 RTP payload formats. See [RTP Video Payload Formats](/reference/rtp-video). | `HPD-Video.Codecs`, `HPD-Media.Rtp` |
| `HPD-Media.Rtp.Video.Sdp` | `HPD.Media.Rtp.Video.Sdp` | VP8 and H.264 SDP rules. See [Video SDP Rules](/reference/video-sdp). | `HPD-Video.Codecs`, `HPD-Media.Sdp` |
| `HPD-Video.Pipeline` | `HPD.Video.Pipeline` | `VideoPipeline` sends and receives video on an `RtpSender` and `RtpReceiver`, and `RtpVideoMediaMap`. See [Video Pipeline](/reference/video-pipeline). | `HPD-Buffers`, `HPD-Media.Rtp`, `HPD-Media.Rtp.Video`, `HPD-Media.Rtp.Video.Sdp`, `HPD-Media.RtpTransport`, `HPD-Video.Codecs`, `HPD-Video.Primitives` |

## Infrastructure

| Package | Namespace | What it is for | Direct dependencies |
| --- | --- | --- | --- |
| `HPD-Buffers` | `HPD.Buffers` | Ownership contracts for retained byte buffers shared by the media layers. | None |
| `HPD-Media.Diagnostics` | `HPD.Media.Diagnostics` | Struct-event telemetry samples for the media layers and the SIP stack (`SipTelemetry`). | `HPD-Events` |

`HPD-Media.Diagnostics` is the only package that references `HPD-Events`; its struct events are a separate low-level stream. Logs go through `Microsoft.Extensions.Logging.Abstractions`, which `HPD-Calls`, `HPD-Audio.Rtp`, `HPD-Calls.WebRTC`, `HPD-Calls.Sip`, `HPD-Calls.LiveKit`, `HPD-Calls.Carriers`, `HPD-Calls.Carriers.Twilio`, `HPD-Media.Sip`, `HPD-Media.LiveKit`, `HPD-Media.Sctp`, and `HPD-Media.WebRTC` reference; metrics and traces use the in-box `System.Diagnostics` meter and activity source named `HPD.RealtimeMedia`. See [Observability](/guides/observability) and [Metrics And Events](/reference/metrics-and-events).

## Target Frameworks

Every package targets `net10.0` and `net11.0`. You need .NET 10 or later.

## Native AOT

Every package sets `IsAotCompatible`, `EnableTrimAnalyzer`, and `EnableSingleFileAnalyzer`. The architecture tests fail if a package under the source tree leaves any of the three off. The signaling JSON is source-generated, the ASP.NET Core routes use the request delegate generator, and the hosting packages bind configuration through the configuration binding source generator. See [Native AOT](/guides/native-aot) for publishing and for which targets were verified.

## Related

- [How A Call Works](/concepts/how-a-call-works): what each layer does during a call.
- [Call](/reference/call) and [CallHost](/reference/call-host): the call model in `HPD-Calls`.
- [Peer Connection](/reference/peer-connection): `WebRtcPeerConnection`, the bundled connection under every WebRTC call.
- [WebRtcCall](/reference/webrtc-call), [CarrierCall](/reference/carrier-call), and [SipCall](/reference/sip-call): the WebRTC, carrier, and SIP calls.
- [Compatibility](/reference/compatibility): the browsers, platforms, and .NET versions verified.
