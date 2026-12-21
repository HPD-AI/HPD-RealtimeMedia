# Writing guide

Every page in this site follows this guide. Writers read it in full before writing; the
validator checks every page against it.

## Ground rules

1. **Facts come from the seed sources, never memory.** Every type, member, option, default,
   wire name, HTTP status, and RFC you mention must be found in a seed source below. Before
   using an identifier, find it in the source (grep). If you cannot find it, do not write it.
2. **Code compiles.** C# samples compile against the current packages; TypeScript samples
   type-check against `@hpd/realtime-media-client`. Copy shapes from the tests and the
   framework README rather than inventing call patterns.
3. **Present tense, current API.** Describe the API as it is. No "new", "now", "no longer",
   "previously", version history, or roadmap. Only `changelog/` pages describe change.
4. **Standalone.** HPD-RealtimeMedia is documented on its own. Never mention HPD Agent or any
   other HPD framework.
5. **Stay in scope.** Write only the pages assigned to you. Do not edit other pages, the theme,
   the config, the homepage, or this guide.

## Voice

- Second person, plain words, short sentences. One idea per paragraph.
- Say what something does, not how good it is. No hype: no "seamless", "powerful",
  "blazing", "effortless", "simply", "just", "easily", "robust", "cutting-edge".
- Name things exactly as the code does: `Call`, `WebRtcCall`, `Audio.Inbound`, `pc_id`,
  `unknown_call`. Put identifiers, paths, commands, and wire values in backticks.
- Spell out what is not supported when a reader would reasonably expect it.
- US spelling. "Opus", "G.711", "PCMU", "PCMA", "ICE", "STUN", "TURN", "DTLS", "SRTP", "RTP",
  "RTCP", "SDP", "NAT", "Native AOT", ".NET 10".
- Browsers: say Chrome where behavior was verified in Chrome. Do not claim other browsers were
  tested.

## Page format

- File names: kebab-case `.md`. No frontmatter.
- One `#` heading: the page title in Title Case, matching the sidebar text exactly.
- First paragraph, one or two sentences: what the page does or explains, and who it is for.
- `##` and `###` headings in Title Case ("Run The Server", "You Succeeded If").
- Code fences always carry a language: `csharp`, `ts`, `html`, `xml`, `dockerfile`, `yaml`, `bash`, `json`, `http`, `text`.
  Use `text` for diagrams and expected output.
- Diagrams and expected output use `text:no-line-numbers` fences; diagrams are plain ASCII boxes
  and arrows, under 80 columns.
- Tables for options, members, reasons, and comparisons: one row per item.
- Callouts sparingly, at most two per page: `::: tip`, `::: warning`, `::: info`, closed by `:::`.
- Links: root-absolute without `.md`, for example `/concepts/securing` or
  `/guides/turn-and-relay#relay-only-calls`. Link only to pages that exist; the
  sidebar structure in `.vitepress/config.js` lists them, and the build fails on a dead link. Link the first mention of a concept on each page, not every mention.
- End every page with `## Next` (or `## Related` on reference pages): two to four links with a
  few words on why to go there.
- Length: Start Here pages 400 to 900 words; concepts 600 to 1,200; guides 500 to 1,100;
  reference as long as the facts require.

## Templates

### Start Here page (a tutorial)

```text
# Title
One-sentence purpose.

## Prerequisites        what is needed, and what is not
## <Steps>              one ## per step, commands then complete code
## Run It
## You Succeeded If     the exact output or behavior to see
## What Happens         the code explained in order, one short paragraph per piece
## Troubleshooting      three to five likely failures, each a ### with the fix
## Next
```

### Concept page

```text
# Title
One-sentence purpose.

## What Needs Solving               the problem, without HPD names
## How HPD-RealtimeMedia Solves It  the mechanism, the types involved, a text diagram
## <optional deeper sections>
## Where To Learn More              RFCs and specs as links, one line each
## Next
```

### Guide page

```text
# Title
One-sentence purpose: the task this page accomplishes.

## When To Use This
## <Steps or scenarios>   working code for each
## Options                table: option, type, default, effect (if the guide has options)
## Pitfalls               what goes wrong and how to tell
## Next
```

### Reference page

```text
# Title
One sentence on what is listed.

<the main table first>

## <one section per item or group, as needed>
## Related
```

## Known pitfalls to respect in samples

- Host calls with `AddCalls` and add every route to the builder it returns:
  `builder.Services.AddCalls(async (Call call, CancellationToken ct) => ...)` (or
  `AddCalls<THandler>()` with an `ICallHandler` resolved from a scope per call), then `.AddWebRtc()`,
  `.AddTwilio(builder.Configuration.GetSection("Twilio"))`, `.AddSip(builder.Configuration.GetSection("Sip"))`, and in
  ASP.NET Core `app.MapCalls()` once. Call `AddCalls` once. The methods are in
  `Microsoft.Extensions.DependencyInjection` and `Microsoft.AspNetCore.Builder`; `WebRtcRouteOptions` and `CallRoutes`
  are in `HPD.RealtimeMedia.AspNetCore`, `SipSettings` and `ICallsBuilder` in `HPD.RealtimeMedia.Hosting`. A SIP-only
  service uses `Host.CreateApplicationBuilder` and `HPD-RealtimeMedia.Hosting`, with no web server. Type the handler's call
  as `Call`; cast to a call kind only for its own members. Never write `AddSipEndpoint` or `MapCarrierCalls`, nor any
  name from the old column of the tables in `guides/migrating-to-3`, outside `changelog/` and that page.
- Every `configure` callback is `Func<T, T>` over an immutable options record: `options => options with { MaxCalls = 20 }`.
  `CallHostOptions`, `TwilioCarrierOptions`, `SipEndpointOptions`, and `WebRtcRouteOptions` are records.
- Samples that build calls without hosting (`new CallHost(...)`, `new WebRtcCallEndpoint(...)`,
  `new SipEndpoint(...)`) are for other web frameworks and custom front ends only; name the host `calls` there.
- The handler starts once the call connects (`CallHandlerStart.Connected`, the default), so a handler does not wait
  with `WaitForConnectedAsync` and reads `Audio.Inbound` and `Audio.Outbound` without `!`: both are non-null. Read audio with
  `await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))`. A call that fails or is hung up before connecting never
  runs the handler; it is logged, counted, and passed to `CallHostOptions.CallEnded`. Ringing a SIP call
  (`SipCallDecision.Ring`), early media, and bridging before the second leg answers need
  `HandlerStart = CallHandlerStart.Admitted`; under `Connected` a `Ring` decision gets 500
  `Ringing Needs HandlerStart Admitted` and an Error log (event 3060).
- In a read loop that detects the end of a call by `HasFrame` being false, do not pass the
  handler's token to `Audio.Inbound.ReadAsync`: the host cancels the token when the call ends, so
  the read throws instead of returning the end.
- Read packet counts as `call.Audio.Statistics` (`ReceivedPackets`, `DroppedPackets`, `LostPackets`) and the round-trip
  time as `call.Statistics.RoundTripTime`; the peer's report is on the pipeline, through `RtpCall.Pipeline`, and
  the RTCP and SRTP counters on the transport, through `RtpCall.Transport`.
- `MapCalls` maps three WebRTC operations on one path per `AddWebRtc` (default `/offer`): `POST`, `PATCH`, and
  `DELETE`. Never write "POST and PATCH" as the whole surface, "both operations", or "two operations". It returns the
  conventions of the WebRTC routes only; the carrier routes are a separate anonymous group.
- `UdpPortRange` is in `HPD.Media.Transport`; add `using HPD.Media.Transport;` to any sample that
  sets `Ports`. `Ports` with an `IceDatagramPathOptions.BindEndPoint` port other than 0 throws.
- The ICE options have no server-reflexive gatherer and no `Trickle` member. Never mention
  `ServerReflexiveCandidateGatherer`, `IIceServerReflexiveCandidateGatherer`,
  `UdpStunServerReflexiveCandidateGatherer`, or `IceDatagramPathOptions.Trickle` outside
  `changelog/`.
- Never write `c=` through `SdpAttribute`; set `Connection`. SDP output samples from a WebRTC call
  carry `c=IN IP4 0.0.0.0` right after the `m=` line.
- A sample that builds a description from `RtpAudioCodec`s filters with `codec.IsAvailable()`, as
  the call does.
- The signaling contract version is `3.1.0`, with 29 conformance fixtures (6 requests and 23 refusals: one
  for each of the twenty-one reasons, from `offer_rejected` through `media_timeout`, the seven call outcomes
  `remote_busy`, `no_answer`, `declined`, `not_found`, `unreachable`, `authentication_failed`, `not_acceptable`,
  `connection_lost`, `media_not_supported`, and `media_congested`, plus two unexpected responses). The TypeScript client is `0.2.1`. `busy` is "this host is full"; `remote_busy`
  is "the party called is busy".
- Never write `AudioEncoding.Pcm16` outside `changelog/`; the network-order encoding is
  `AudioEncoding.L16`, the little-endian one `AudioEncoding.L16LittleEndian`.
  (`AudioSampleFormat.Pcm16`, the frame sample format, is a different, current name.)
- Never write that `Audio.Outbound.WriteAsync` throws on a full queue, that it completes at once,
  or that a call sends each frame as written. Calls schedule by default; say "with `Scheduling` null" for
  the unscheduled case. A raw `AudioPipeline` is unscheduled unless `Scheduling` is set.
- Say the inbound sink runs on "the call's media loop" (the receive loop, or the playout loop with
  `JitterBuffer`), not "the receive loop" alone.
- DTMF: every call kind receives and sends digits. RTP calls (`WebRtcCall`) use RFC 4733
  (`DtmfSource.Rfc4733`, published once at the end with a duration; WebRTC offers
  `telephone-event/48000` on 110 beside Opus and `/8000` on 126 beside G.711, fmtp `0-15`).
  `CarrierCall` receives `DtmfSource.Carrier` (no `Duration`) and sends Q.23 tones queued behind
  the audio (`SendDtmfAsTones`, default true). `DetectInBandDtmf` (default false) adds `DtmfSource.InBand`,
  delivered 200 ms after the tone, deduplicated within 200 ms. `Dtmf.CanSend` on an RTP call is the
  pipeline's (false before connect). Never write that a call kind cannot send digits.
- `ResamplingAudioSink` needs the target's channel count; the resampler changes rate, not
  channels. A sample that resamples into an Opus call's `Audio.Outbound` (2 channels) must make
  stereo input. Use `outputFrameDuration: TimeSpan.FromMilliseconds(20)` when input chunks are not
  20 ms. Never call its `CompleteAsync` on a call's `Audio.Outbound` mid-call: it completes the call's
  sink.
- `HPD-Audio.Resampling` arrives through `HPD-RealtimeMedia` (via `HPD-Audio.Bridging`) and through
  `HPD-Calls.Carriers` (so through `HPD-RealtimeMedia.AspNetCore`). Never write that nothing references
  it. Only a project with neither adds it with `dotnet add package HPD-Audio.Resampling`.
- Phone calls through a carrier: `.AddTwilio(builder.Configuration.GetSection("Twilio"))` (keys `AccountSid`, `AuthToken`,
  `PublicBaseUrl`, `TokenKey`, `CallerId`, `Calls`) or `.AddTwilio(services => new TwilioCarrierOptions { ... })` with
  `.AddCarriers(c => ...)` for the endpoint settings, then `app.UseWebSockets()` before `app.MapCalls()`. Without the
  WebSocket middleware each media socket gets a 400 problem naming `UseWebSockets`, logged once at Error (event 6100).
  Phone samples need only `HPD-RealtimeMedia.AspNetCore`: it brings `HPD-RealtimeMedia`, which references
  `HPD-Calls.Carriers.Twilio`. Twilio types are in `HPD.Calls.Carriers.Twilio`.
- `MapCalls` maps per carrier `POST {carrierPattern}/{carrier}`, `GET {carrierPattern}/{carrier}/media/{token}`, and
  `POST {carrierPattern}/{carrier}/{path}` per `ExtraWebhookPaths` (Twilio: `status`), default pattern `/phone`. The routes
  are tagged `CarrierCalls`, allow anonymous callers, and are excluded from the OpenAPI document; conventions such as
  `RequireAuthorization` never reach them.
- An answered `CarrierCall` is `Connected` when created; its `Id` is the carrier's call id (Twilio's `CallSid`). A
  dialed one is admitted `Connecting` with no stream and connects when its stream starts. Frames are PCM16 mono at
  8000 Hz unless `CarrierCallOptions.SampleRate` is set. Cast to `CarrierCall` only for `Info` or
  `CarrierStatistics`; read the caller from `call.From`.
- `PublicBaseUrl` replaces only the scheme and host (a base path is prepended); the received path and
  query stay. Signature and token failures are 403 with an empty body; non-form webhooks and
  non-upgrade media requests are 400 `invalid_request` problems in ASP.NET Core.
- Do not claim a real Twilio call was made. Say "a real Twilio call is not verified"; everything was
  run against a fake Twilio in the test suite. Do not name the examples folder.
- SIP samples: `.AddSip(builder.Configuration.GetSection("Sip"))` or `.AddSip(services => new SipEndpointOptions { ... })`;
  each endpoint needs a distinct `Name` (default `sip`), resolvable with `GetServices<SipEndpoint>()` or
  `GetRequiredKeyedService<SipEndpoint>(name)`. Set `PublicAddress` once for signaling and media; `SipListenerOptions.Many`
  builds one listener per transport. Cast to `SipCall` only for SIP members (`Info`, `Progress`, hold, transfer,
  `AnswerAsync` after a `Ring` decision under `Admitted`). Trunk types, `SipEndpoint`, and `SipTrunkPresets` are in
  `HPD.Calls.Sip`; `SipListenerOptions`, `SipTransportProtocol`, `SipCredentials`, `SipUri`, and `SipNameAddress` are in
  `HPD.Media.Sip`; `PhoneNumber` and `PhoneNumberFormat` are in `HPD.Calls` (never write `SipPhoneNumber` or
  `SipNumberFormat` outside `changelog/`).
- Identity: every call has `From` and `To` (`CallParty?`: `Number` in E.164 with `+`, `Uri`, `DisplayName`, `UserId`)
  and `Route` (`webrtc`, `twilio`, `sip:{trunk}`, or `sip`). A browser call's parties are null unless `IdentifyCaller` sets
  `From`. Log `Route` and `Id` freely; a party is personal data.
- Placing calls: resolve `ICallDialer` and call `DialAsync(new CallDialRequest { To = ..., Route = ... })`. It
  returns the call admitted and `Connecting`; the host's handler runs on answer; busy and unanswered calls fail with
  `RemoteBusy` and `NoAnswer` on every route. Put numbers in request bodies, not URLs.
- Playback: `PlayAsync` returns `AudioPlaybackResult` (`Played`, `Outcome`: `Completed`, `Cleared`, `CallEnded`,
  `Canceled`) and keeps at most 200 ms queued; `Audio.ClearAsync` returns `AudioPlaybackClear`. `Playback.Accuracy`
  is `CarrierConfirmed` on Twilio (marks, lagging at most about 200 ms) and `Sent` on RTP routes (send time, not the far
  end's playout). Sources: `AudioSources.Tone`, `AudioSources.Silence`, `WavAudioSource` (PCM16 only).
- `AudioBridge` needs `Audio.Inbound` on both legs (no `InboundAudioSink`). A handler that runs a
  bridge awaits `RunAsync` or `Completion`; returning hangs up its own leg. `StopAsync` hangs up
  nobody.

## Verified facts

The validator confirmed these by running code in Chrome, unless an entry says it was confirmed
from the code and tests. Use them as stated, and keep pages consistent with them.

- **Default addressing.** With default options a call binds `IPAddress.Any` on an ephemeral UDP
  port and advertises one host candidate at `127.0.0.1`. Chrome on the same machine connects to
  it. Any other browser needs `AdvertisedAddress`, a `stun:` entry behind a NAT that allows it,
  or TURN.
- **Server-side STUN** (code and tests). Each `stun:` entry in `IceServers` is queried with a
  Binding request from the call's ICE socket itself, so the `typ srflx` candidate carries the ICE
  socket's mapped port. Gathered only with `IcePolicy` `All`; left out when the mapped address and
  port equal the host candidate's; retransmitted from 250 ms for up to 3 s, after which a silent
  server adds nothing; `stuns:` is skipped. Not verified behind a real NAT or in Chrome.
- **Port ranges** (code and tests). `Ports` (`UdpPortRange`, on `RtpCallOptions` and
  `IceDatagramPathOptions`) binds the first free port in the range. Exhaustion fails call creation
  with `IceFailed` and a message naming the range (`POST` returns 500 `ice_failed`); the ICE
  factory throws `IOException`. Without `Ports`, the port is ephemeral.
- **macOS firewall.** A newly built app run with `dotnet run` can trigger "accept incoming network
  connections?"; until allowed, Chrome's connectivity checks get no response.
- **Frame formats.** Opus calls carry 48000 Hz, 2 channels (confirmed in Chrome); PCMU and PCMA
  carry 8000 Hz, 1 channel (confirmed from the code and loopback tests, not in Chrome); always
  16-bit little-endian PCM. Outbound frames are 20 ms (`SampleRate / 50`).
- **Hanging up** (code and tests). `DELETE {pattern}` with `{"pc_id"}` (operation `HangUp`) ends
  the call with `CallEnd.RemoteHungUp` and answers 204 once the host removed it; 400
  `invalid_request`, 404 `unknown_call`. The TypeScript client's `close()` sends it with
  `keepalive` first, waits at most 2 s, ignores `unknown_call` and `network`, never rejects, then
  closes. Not run in Chrome. A client that sends no `DELETE` (pipecat's clients, a plain
  `RTCPeerConnection` page, a crashed tab) still ends through consent expiry, as `Failed` with
  `ice_failed` (confirmed in Chrome).
- **End-of-candidates** (code and tests). After the peer's end-of-candidates (an empty trickled
  candidate, or `a=end-of-candidates` in its description), a call fails with `IceFailed` as soon as
  every candidate pair has failed; with no pair at all it still waits `FailedTimeout` (16 s). A
  restart opens a new generation.
- **Mid-call failure in a handler.** The host closes a call as soon as it fails, so the inbound
  read loop finishes, then `call.Failure` holds the reason. The handler's token is canceled too.
- **State is a broadcast.** `Call.ReadStateChangesAsync` can be read by any number of readers
  at once; each starts with the current state, sees every later change, and ends after `Closed`.
  A handler may read it; nothing else competes for it.
- **Consent timing.** A connected call shows `Disconnected` about 8 s after consent stops and
  fails with `ice_failed` about 16 s after; these defaults are not configurable through
  `WebRtcCallOptions`.
- **Relay candidates.** Every relay candidate is written with `raddr 0.0.0.0 rport 0`; relay-only
  additionally drops the host candidate.
- **TURN transports and URLs** (code and tests). `IceServerUri` parses RFC 7064 and RFC 7065 URLs: `stun:host[:port]`,
  `turn:host[:port]` with optional `?transport=udp|tcp`, `turns:host[:port]` with optional `?transport=tcp`; IPv6 in
  brackets; default ports 3478 and 5349. Any other form (`turn://...`, user information, a path, `turns:` over UDP)
  is refused at options validation with the reason; `stuns:` is accepted and skipped. The TURN client reaches the
  server over UDP, TCP, or TLS (SNI and platform certificate validation, or `IceServerOptions.Tls`
  `TurnTlsOptions.RemoteCertificateValidation`); the relayed transport is always UDP; no TURN over DTLS, no RFC 6062,
  no Send or Data indications. One relay per client-to-server transport, ranked UDP over TCP over TLS. Relay-only
  (`IceGatheringPolicy.RelayOnly`, setting `WebRtc:IcePolicy`) gathers and pairs only relays and never answers or
  learns from direct checks, even with no relay. Never write that TURN is UDP only or that `turns:` or `?transport=`
  is unsupported outside `changelog/`. Media through coturn over TCP or TLS, and Chrome in relay mode, are not verified.
- **Remote ICE-lite** (code and tests). A peer with session-level `a=ice-lite` makes the call controlling whatever
  its offer/answer role (`IIceDatagramPathFactory.SetRemoteIceLiteAsync`, `WebRtcMediaGeneration.RemoteIceLite`);
  pairs become valid from its own checks. Verified only against the test suite's ICE-lite agent.
- **Handler exceptions** (code and tests). A handler that throws before its call ends is reported through
  `CallHostOptions.HandlerFailed`, or logged at Error by the host (event 1004) when it is unset, and the call ends
  with `CallEnd.HandlerFaulted`. An exception after the call already ended is not reported.
- **Observability** (code and tests). Every component logs through `ILogger` with `[LoggerMessage]` events: Calls
  1000-1199, Media.Sip 2000-2999, Audio.Sip 3000-3299, Carriers 4000-4199, Twilio 4200-4399, WebRTC 5000-5199, RTP
  5200-5399, `HPD-Media.WebRTC` 5700-5799 (TURN relays over TCP and TLS and relay removal 5700-5709 in
  `HPD.Media.WebRTC.FullIceDatagramPathFactory`, the peer connection 5710-5799 in `HPD.Media.WebRTC.WebRtcPeerConnection`),
  Hosting 6000-6099, AspNetCore 6100-6199, `HPD-Media.Congestion` 7000-7049; categories are type names such as `HPD.Calls.CallHost`.
  The host's call scope is `CallId`, `Route`, `Direction`. Numbers and URIs only at Debug unless `LogCallerIdentity`;
  secrets never. One meter and one activity source, both `HPD.RealtimeMedia`: `hpd.calls.active`, `.admitted`,
  `.refused`, `.ended`, `hpd.call.setup.duration`, `hpd.call.duration`, `hpd.call.audio.packets.lost`,
  `hpd.sip.trunk.registered`, `hpd.sip.authentication.refused`, `hpd.carrier.webhooks.rejected`,
  `hpd.rtp.unknown_ssrc.dropped` (Counter, `{packet}`, no tags), and the `hpd.rtp.*` instruments of the RTP transport (bandwidth, rtt, nack, rtx, padding, probes, feedback, circuit breaker; no observable gauges); one span per call,
  `call.setup`. Health checks `calls-host` and `sip-{name}`. Startup warnings: 3050-3054 (SIP) and 4001/4002
  (carriers). Hosting fills the logger and meter factories from DI; without hosting pass `LoggerFactory` on each options
  record. Never write that the library has no logs or metrics, or mention `Trace.TraceError` outside `changelog/`.
- **Configuration** (code and tests). `AddSip(section)`, `AddTwilio(section)`, and `AddWebRtc(section)` bind
  `SipSettings`, `TwilioSettings`, and `WebRtcSettings` through the binding source generator; every scalar is text
  (durations `hh:mm:ss`, enumerations by name). Sip and Twilio are validated at start (`OptionsValidationException`), WebRtc
  when `AddWebRtc` runs; messages start with the key, such as `Sip:Trunks:0:AllowedSources:1: '10.0.0.300/24' is not an
  address range.`, and never contain secrets. Presets: `"Preset": "Twilio"` (needs `TerminationName`, `Numbers`) or
  `"Telnyx"` (needs `UserName`, `Password`); explicit keys override the preset. Telnyx numbers are `+E.164`, per the
  provider page fetched 2026-11-29; facts not refetched then are marked "not reconfirmed". No call through either preset
  is verified.
- **RTCP needs sending.** `Statistics.RoundTripTime` and `Pipeline.RemoteReceptionReport` stay null
  until the call has sent RTP (a Sender Report carries them).
- **Lazy libopus** (code and tests). `RealtimeMediaDefaults.Codecs` is always Opus then PCMU.
  Reading `WebRtc` or `Codecs` loads nothing; the Opus entry's `IsAvailable` loads libopus when a
  call first writes its description, and `OpusVersion` loads it. Where libopus does not load,
  calls offer and accept PCMU alone. Never write that reading the defaults loads libopus.
- **Frame sizes.** Recommend 20 ms outbound frames; the Opus encoder also accepts 2.5 to 60 ms.
  Do not say Opus accepts only 20 ms.
- **Pipecat.** Say the JSON follows pipecat's SmallWebRTC shape; do not claim a pipecat client
  was run.
- **One sink for all calls.** `WebRtcCallEndpoint` gives every call it admits the same
  options, so one `Audio.InboundAudioSink` instance receives frames from every call on that endpoint.
- **Host and endpoint lifetime.** The host ends a call when its handler returns and removes it when
  it ends. `MaxCalls = 1` refuses a further new call with `busy` (409). Disposing an endpoint ends
  the calls it admitted with `HostStopped`; the host keeps running. Disposing the host ends every
  call with `HostStopped`.
- **Pacing** (code and tests). `RtpCallOptions.Scheduling` is `new AudioSendScheduling()` (on), so
  WebRTC calls are paced; `AudioPipelineOptions.Scheduling` is null (off). A frame written on time
  with nothing queued goes out at once; frames written ahead wait and go out one frame duration
  apart; more than 60 ms behind, the schedule moves up instead of bursting. `MaxQueuedDuration`
  (default 2 s, must be positive): beyond it `TryWrite` returns false and `WriteAsync` waits; one
  frame always fits an empty queue. A queue empty for more than 30 ms makes the next packet a
  talkspurt start (marker bit, timestamp skips the pause). `FlushAsync` waits until the queue is
  sent; `ClearAsync` drops it and the next frame starts a talkspurt. `WriteAsync` throws
  `InvalidOperationException` only for a frame the encoder refuses or after the call ended.
  `Call.Audio.Outbound` is typed `IAudioSink` and implements `IClearableAudioSink`;
  `AudioPipeline.OutboundAudio` is typed `IClearableAudioSink`. A loopback burst of 50 frames
  printed 980 ms queued and was sent after about 980 ms. Not verified in Chrome by these docs.
- **Jitter buffer** (code and tests). `JitterBuffer` (`RtpJitterBufferOptions?`, in
  `HPD.Media.Rtp`) is null (off) on both call and session options. Defaults: `MinDelay` 20 ms,
  `MaxDelay` 200 ms, `InitialDelay` 60 ms, `Adaptive` true, `IdleTimeout` 500 ms; valid when
  0 < Min <= Initial <= Max <= 1 s and IdleTimeout > 0. Validation runs in
  `AudioPipeline.StartAsync` (`ArgumentOutOfRangeException`); a `WebRtcCall` turns that into
  a connect failure with `DtlsFailed`. Playout loop every 10 ms. Lost packet: Opus FEC from the
  next buffered packet when `useinbandfec=1` was negotiated, else decoder concealment, else silence;
  gap (`Silence` step): decoder concealment (fades to silence), else silence. Frames carry
  `RecoveryKind` `PacketLossConcealment`/`ForwardErrorCorrection`, and `AudioFrameFlags.Discontinuity`
  after the remote stream changes or restarts (only with the jitter buffer). `ReceivedRtpPackets`
  counts on arrival; duplicates and late packets add to `DroppedRtpPackets`.
  `AudioPipeline.JitterBufferStatistics` is null without a buffer.
- **Resampler** (code, tests, and a probe run). Rates 8, 16, 24, 32, 44.1, 48 kHz; 1 or 2 channels;
  20 ms in gives 20 ms out. `Latency` depends on quality and the lower rate: Standard 10.8 / 5.4 /
  3.6 / 2.7 / 2.0 ms and LowLatency 2.3 / 1.1 / 0.8 / 0.6 / 0.4 ms for a lower rate of 8 / 16 / 24
  / 32 / 44.1 kHz. A `Discontinuity` frame restarts the filter in every adapter.
- **L16** (code and tests). `RtpAudioCodec.L16(sampleRate = 16000, channelCount = 1,
  payloadType = null)`: PT 96, or static 10 (44.1 kHz stereo) / 11 (44.1 kHz mono). Frames over
  1200 bytes split into equal packets (48 kHz 20 ms: 2 packets mono, 4 stereo). Not in
  `RealtimeMediaDefaults.Codecs`. Static PTs 0, 8, 9, 10, 11 resolve without an rtpmap.
- **DTMF** (code and tests). `Dtmf.SendAsync` checks, in order: null (`ArgumentNullException`),
  empty or bad character (`ArgumentException`), tone outside 40 ms to 5 s, default 100 ms
  (`ArgumentOutOfRangeException`), `Dtmf.CanSend` false (`NotSupportedException`), not `Connected`
  (`CallException` with `InvalidState`). `Dtmf.ReadAsync` readers hold 64 digits, drop oldest.
- **Carrier calls** (code, tests, and a fake-Twilio smoke run of the `HttpListener` and ASP.NET Core
  samples). Webhook: 404 unknown carrier, 400 not a valid form (a repeated key included), 403 empty
  for a bad signature, busy reject at `MaxCalls`, then `Answer` (default connects, query fields become
  stream parameters). The stream URL is `wss://{public host}{webhook path}/media/{token}` (`ws` for an
  `http` base). Tokens: single use per process, `TokenLifetime` 60 s, bound to the call id, per-carrier
  HMAC-SHA256 key from `TokenKey` (random 32 bytes per endpoint when empty; at least 32 bytes when set).
  Start checks: same call id, `Matches` (account), else close 1008 (`CallMismatch`); no start in
  `StartTimeout` (10 s) close 1008 (`NoStart`); host full at the socket close 1013 plus a REST hang-up.
  `Rejected` reports `InvalidSignature`, `InvalidToken`, `InvalidMediaSignature`, `CallMismatch`,
  `NoStart`, `Busy`, `Rejected`; 404 and 400 are not reported. Hosting stops the endpoint with the app, then
  disposes the disposable carriers. Twilio signatures:
  HMAC-SHA1 with `AuthToken`, or with `X-Twilio-Webhooks-Signature-Settings` the header's algorithm
  (`HMAC_SHA256` or `HMAC_SHA1`) keyed with `WebhookSharedKeySecret` (refused when unset); one port
  variant tried; media upgrade signed over the `wss` URL with no parameters, `MediaSocketSignature`
  `Required` by default. Twilio's stop ends a call as `RemoteHungUp` with no REST request; a dropped
  socket or a local hang-up makes one REST hang-up (`Status=completed`, `canceled` for an unanswered
  dialed call; 20404 counts as ended; one retry after 500 ms on 5xx or network failure). Defaults:
  `FrameDuration` 20 ms, `PlayoutLead` 100 ms, `MaxQueuedDuration` 2 s, `MaxConcealedGap` 1 s,
  `MaxMessageBytes` 65536, `InboundPlayout` null (playout defaults 60 / 20 / 300 ms). Marks every
  second during output. Not verified with a real Twilio call: the upgrade signature, mark echoes
  after a clear, and timestamp semantics.
- **AudioBridge** (code and tests). `Start` validates, returns, then waits for both legs to connect,
  clears both outbound queues, and forwards. Defaults: `Quality` `LowLatency`, `MaxQueuedLatency`
  200 ms (above a carrier's 100 ms playout lead plus a frame), `Dtmf` `ForwardWhenSupported`, `HangUpTogether` true. Stereo to mono averages; mono to
  stereo copies; output regrouped into 20 ms. The guard drops when the receiving leg's
  `IClearableAudioSink.QueuedDuration` exceeds the limit; a carrier call's queue includes its estimate
  of the carrier's buffer. Either leg ending sets `EndedBy` and hangs up the other with `HungUp`.
- **DTMF in Chrome.** Chromium 156, Opus call: `call.sendDtmf('1234#', 100, 70)` arrived as `1234#`, each
  `Rfc4733` with a 120 ms duration (Chrome rounds to 20 ms packets); server `Dtmf.SendAsync("9")` on PT 110
  `telephone-event/48000` played by Chrome; 0 lost both ways. DTMF on PCMU not run in Chrome.
- **DTMF timing** (code and tests). Call tones 40 ms to 5 s, default 100 ms; session tones 10 ms to 60 s.
  `RtpDtmfOptions`: `Mode` `Auto`, `Volume` 10, `InterDigitGap` 50 ms, `EndPacketCount` 3 (1-5),
  `SuppressAudioDuringEvents` true, `ReceiveEndTimeout` null = max(5 remote ptime, 250 ms). Generator
  -9/-7 dBm0, 2 ms ramps, 50 ms gap; detector `MinLevelDbm0` -30, twist 8/4 dB, `MinTone`/`MinPause` 40 ms.
  TypeScript `sendDtmf(tones, 100, 70)`, 40-6000 ms, gap >= 30, throws `dtmf_unavailable` synchronously.
- **SIP media** (code, tests, and PBX interop). `SipSdpNegotiator` and `SipRtpMedia` in `HPD-Calls.Sip` handle SDP and media
  only and send no SIP messages; `SipCall` runs them behind its session (see **SIP calls**). `SipMediaOptions` defaults: PCMU then PCMA, telephone-event on 101, 20 ms ptime, single-codec
  answers, separate RTCP on RTP + 1 (mux answered, not offered), `Sdes` `SdesMode.Off`, latching `Follow`,
  inactivity 30 s / 15 s, idle fill `Silence`, pacing on. `SipRtpMedia.Bind` binds an even/odd pair.
  Interop with Asterisk 22.11.0 (`andrius/asterisk:22.11.0_debian-trixie`) and FreeSWITCH 1.11.3
  (`safarov/freeswitch:1.11.3`) through a test-only SIP peer: PCMU echo 39.5 dB, RFC 4733 `1234#` both
  ways, SDES 128_80/_32 on both, FreeSWITCH also AES-256-CM and AEAD-AES-128/256-GCM, Asterisk refuses
  AES-192/256/GCM (488), FreeSWITCH AES-192 not interoperable, best-effort SDES 488 on FreeSWITCH,
  latching through Docker NAT, rtcp-mux RTT on both, separate RTCP RTT on Asterisk only, hold, rekey,
  offer-less, early media, CN PT 13. Those runs used a test-only SIP peer; the `HPD-Media.Sip` and `SipEndpoint`
  runs are listed below. Never claim a SIP trunk from a carrier was tested.
- **SIP signaling** (code and tests). `HPD-Media.Sip` (namespace `HPD.Media.Sip`) is a SIP user agent: `SipStack`
  over UDP, TCP, and TLS, RFC 3263 DNS (`SipDnsResolver`), transactions, dialogs, `SipInviteSession` with
  offer/answer over opaque bodies through `ISipSessionDescriptionHandler` (which includes `AnswerDiscarded`),
  100rel, UPDATE, session timers, REFER, digest client and server (`SipCredentials`, `SipDigestServer`),
  `SipRegistration`, and `SipOptionsPinger`. It references `HPD-Buffers`, `HPD-Media.Diagnostics`, and
  `HPD-Media.Stun`, and no audio package. TLS, digest authentication, registration, NAPTR/SRV, and calls over
  UDP, TCP, and TLS ran between two stacks on loopback and in the Native AOT smoke app. `SipEndpoint` (in
  `HPD-Calls.Sip`) attaches SIP sessions to `CallHost` as `SipCall`s; an application that brings its own
  signaling writes a description handler over `SipSdpNegotiator` instead. Proxy, registrar, B2BUA, WebSocket, and
  SCTP are not implemented.
- **SIP calls** (code and tests). `HPD-Calls.Sip` (namespace `HPD.Calls.Sip`) holds `SipEndpoint`, `SipCall`, and the
  trunk types; `HPD-RealtimeMedia` brings it, and `HPD-RealtimeMedia.Hosting` adds `AddSip`. Without hosting, `new SipEndpoint(calls, new SipEndpointOptions { Listeners =
  [...], Trunks = [...], Calls = RealtimeMediaDefaults.Sip })`, then `StartAsync`; name the endpoint `sip`. There is no
  public `SipCall` constructor. `RealtimeMediaDefaults.Sip` is PCMU then PCMA (no Opus, no G.722: the library has no
  G.722 codec). Incoming: 503 when stopping; 32 s replay of final refusals (Call-ID and From tag); trunk match (403 unknown
  source, 404 number not accepted, 403 caller not allowed; `AcceptCallsWithoutTrunk` admits the first two); digest 401
  (`stale=true`), 400 malformed, 403 wrong, `AuthenticationLimits` 32 failures per 30 s per source then 403 without a
  challenge (at most 10/s, then dropped); capacity 503 `Retry-After: 5` (host `MaxCalls`, trunk `MaxConcurrentCalls`, no
  RTP pair); Replaces (481/400/486/603); offer check 488 with `Warning`; `IncomingCall` (default `Answer`;
  `DecisionTimeout` 10 s, max 30 s, then 500 `Decision Failed`); admission; then `Ring` (180, refreshed every 150 s,
  `RingingTimeout` 60 s then 480 and `no_answer`) or `Answer` (200 sent without waiting; under `Admitted` the handler
  may see the call before `Connected`). An incoming call is `New` until it rings, starts early media, or is answered. `RejectAsync` default
  486, `RedirectAsync` default 302, both end `Rejected`; `HangUpAsync` on an unanswered incoming call sends 603 (503 for
  `HostStopped`). Outbound: `PlaceCallAsync` takes the limiter slot, binds media, admits, sends the INVITE, returns the
  call; `Progress` `Trying`/`Ringing`/`EarlyMedia`; outbound audio gated until connected; ringing timeout CANCEL and
  `no_answer`; up to 3 `sip:`/`sips:` redirects; one 488 retry without crypto for `BestEffort`. Failure mapping: 486/600
  or Q.850 17 `remote_busy`; 408/480 or 18/19/20/31 `no_answer`; 603/403/other 6xx or 21 `declined`; 404/410/484/485/604 or
  1/2/3/22/28 `not_found`; 401/407 `authentication_failed`; 488/606/415/406 or 65/79/88 `not_acceptable`; everything else
  `unreachable`; a Q.850 cause other than 16 wins; 503 and 486/403 with a Twilio or Telnyx capacity marker are
  `unreachable`. A peer BYE (any Reason) or CANCEL ends `RemoteHungUp`. Hold: `HoldAsync`/`ResumeAsync` (re-INVITE;
  UPDATE in an early dialog), `SipHoldStyle` `SendOnly`/`Inactive`/`LegacyZeroAddress`, refused re-INVITE throws
  `RenegotiationRejected` and leaves the call unchanged. Transfer: `TransferAsync(string)` (REFER, `Timeout` 30 s,
  `HangUpWait` 2 s) and `TransferAsync(SipCall)` (Replaces); outcomes `Succeeded`, `Failed`, `Rejected`, `TimedOut`,
  `NoSubscription`, `CallEnded`, `Unknown`; incoming REFER via `TransferRequested` (default 603; 500 late; 491 during a
  transfer); incoming Replaces answered without the hook. INFO DTMF (`dtmf-relay`, `dtmf`) published as `SipInfo`,
  deduplicated with RFC 4733 within 150 ms. `Encryption` `Off` by default; keys only over TLS unless
  `AllowKeysOverInsecureSignaling`. Verified against Asterisk 22.11.0, FreeSWITCH 1.11.3, and Kamailio 6.1.6 in Docker
  through trunk configuration (IP and registration trunks, every failure outcome, ring and answer, early media both
  ways, hold, blind and attended transfer, REFER from the PBX, SRTP over TLS, the 488 retry, INFO DTMF, capacity), echo
  39.5 dB; a Chrome call bridged to Asterisk with `AudioBridge` measured 36.0 dB and 36.8 dB with RFC 4733 crossing.
  No call through a carrier's SIP trunk is verified: never claim one.
- **STUN codec** (code and tests). `HPD-Media.Stun` (namespace `HPD.Media.Stun`) holds `StunMessage`,
  `StunMessageWriter`, `StunBindingMessage`, `StunSaslPrep`, and `StunTransactionId`; `HPD-Media.WebRTC` and
  `HPD-Media.Sip` reference it. Outside `changelog/`, never place those types in `HPD.Media.WebRTC` or write
  `IceStunMessageClass`.
- **SDES** (code and tests). Eight suites; offered by default (when on) 128_80, 256_80, 128_32; all eight
  accepted. Keys travel in SDP: `Required` is meaningful only over SIP TLS. Lifetime absent = 2^48 SRTP /
  2^31 SRTCP; `KeyExpired` status and `RtpTransportAlert.KeyExpired`. Rekey grace 2 s.
- **Media timeout.** `SipCall` sets `Inactivity` by default (30 s, 15 s, suspended while either side holds)
  and fails with `media_timeout` after BYE `Reason: Q.850;cause=102`. `WebRtcCall` sets none and relies on ICE
  consent, and so does `LiveKitCall`; RTP silence is a normal state on those routes. A raw `RtpTransport` and `SipRtpMedia` report
  `RtpTransportAlert.MediaTimeout` through `Alert` without failing anything.
- **Keying.** `AudioPipeline.Start` never returns null, and a keying failure surfaces on the transport.
  `RtpTransportOptions.Keying` is `RtpKeying.None`, `RtpKeying.Sdes(material)`, or `RtpKeying.Srtp(factory)` (or null
  while keys are pending). A `WebRtcCall`'s pipeline runs on its transceiver's `Sender` and `Receiver`; the
  connection keys its transport with `Srtp(factory)` once DTLS completes; what DTLS negotiated is
  `call.PeerConnection.Handshake` (`SecureHandshakeResult?`: `LocalRole`, `NegotiatedSrtpProfile`). Never write
  `DtlsSrtpKeying` outside `changelog/`.
- **Peer connection** (code and tests). `WebRtcPeerConnection` (`HPD.Media.WebRTC`) is the bundled connection every
  `WebRtcCall` runs on (`call.PeerConnection`): one ICE path, one DTLS association, SRTP per SSRC, audio
  transceivers with mids `"0"`, `"1"`, ... never reused, Unified Plan with BUNDLE, rtcp-mux, trickle, `a=msid`,
  `a=ssrc` cname, `ssrc-audio-level` (id 1) and `sdes:mid` (id 4) extensions registered once for the connection,
  session-level `a=extmap-allow-mixed` in an offer, generic NACK (the transport keeps the last 512 audio packets in plaintext and
  protects each again at resend, at most once per 100 ms). Offers are numbered (`OfferId`); stale answers are ignored. Glare follows
  `Polite` (default true). Unknown SSRCs are held `Transport.UnknownSsrc.HoldTime` 1 s, at most 64 packets, then dropped and
  counted. Trickle end to end: checks start as soon as pairs exist; candidates found after ICE connected are still
  trickled. ICE restart: `CreateOfferAsync(iceRestart: true)` or a remote restart offer; media stays on the old pair
  until the new one is selected; `SetIceServers` applies at the next restart. Unusable remote candidates (not UDP, such as ICE-TCP
  `tcp`, or unparsable) are ignored in descriptions (`IgnoredCandidateCount`, event 5737) and in
  `AddRemoteCandidateAsync` (event 5735), never thrown or refused. The transport writes the connection's CNAME into the RTCP of
  every sender. Video is refused with `NotSupportedException("video media is not supported")`; write that video is not yet
  supported, and never that it is. Verified between HPD peers in the test suite; the peer connection on its own is not verified against a browser or a media server by these docs.

## Pages already written

Link to these and stay consistent with them. Read the ones your pages build on before writing.

- Start Here: `getting-started/index`, `answer-a-browser-call` (the 25-line echo server with a
  plain RTCPeerConnection page), `call-from-the-browser`, `work-with-audio`, `answer-a-phone-call`
  (the Twilio echo server with DTMF), `answer-a-sip-trunk` (generic host, a Telnyx preset), `place-a-phone-call`
  (`ICallDialer`), `troubleshooting`.
- Concepts: `how-a-call-works`, `call-model`, `signaling`, `connecting`, `securing`, `realtime-networking`,
  `audio-frames`, `glossary`.
- Guides: `choose-a-route` (carrier media streams, SIP trunks, a PBX), `play-audio` (`PlayAsync`, sources, barge-in),
  `playback-progress` (`Playback`, marks, the clear cut), `call-identity` (`From`, `To`, `Route`, `IdentifyCaller`),
  `aspnet-core` (`AddCalls`, `MapCalls`, identity, lifetime), `aspnet-core-routes` (OpenAPI, authorization, rate
  limits, HTTPS, CORS), `generic-host` (SIP without a web server), `configuration` (sections, values, secrets,
  validation), `observability` (logs, metrics, traces, health checks, OpenTelemetry), `deploy-a-phone-service` (public
  address, ports, TLS, several instances, startup warnings), `sip-ring-and-answer`, `sip-other-providers`,
  `bridge-audio-and-latency`, `dtmf-tones-and-rtp`, `sip-calls` (`SipEndpoint`, trunks, the decision hook, early media),
  `sip-outbound-calls` (`PlaceCallAsync`, caller ID, outcomes), `sip-transfer-and-hold`, `sip-trunk-providers` (provider
  facts with links; anything else marked unconfirmed), `call-options` (the three option levels, and pacing), `place-a-call`, `restart-and-recovery`,
  `failures-and-errors`, `multiple-endpoints` (one host, several front ends), `bridge-calls`
  (phone to browser with `AudioBridge`), `outbound-phone-calls` (`DialAsync` and the status callback),
  `carrier-security` (signatures, `PublicBaseUrl`, stream tokens, `TokenKey`),
  `network-scenarios`, `firewalls-and-ports`, `turn-and-relay`, `containers`, `native-aot`,
  `codecs` (including L16 and decoder loss recovery), `call-quality` (including smooth playout), `feedback-and-congestion-control` (what each route negotiates, the circuit breaker, the Opus rate),
  `resample-audio` (voice agent and barge-in), `allocation-free-audio`, `other-web-frameworks`,
  `debugging-a-call`, `audio-pipeline`, `ice-agent`, `sdp-negotiation`, `srtp`,
  `rtp-and-rtcp`, `dtmf`, `sip-media`, `srtp-sdes`, `migrating-to-3`.
- Clients: `clients/index`, `clients/typescript/index`, `clients/generate-a-client`,
  `clients/pipecat`.
- Reference: `index` (packages), `call` (including `call.Audio`, `call.Dtmf`, identity, `Audio.PlayAsync`, and playback), `call-host`,
  `call-dialer`, `hosting-extensions` (every hosting method), `configuration-schema` (every key),
  `metrics-and-events` (every instrument, log event, and health check), `peer-connection` (`WebRtcPeerConnection`),
  `rtp-transport` (`RtpTransport`), `webrtc-call`,
  `webrtc-call-endpoint`, `carrier-call`, `carrier-call-endpoint` (including `Carrier`,
  `ICarrierProtocol`, and dialing), `twilio-carrier`, `audio-bridge`, `audio-resampling`, `failure-reasons`, `signaling-api`, `typescript-client-api`,
  `standards`, `native-libopus`, `compatibility`, `sip-sdp-negotiator`, `sdes`, `sip-stack`, `sip-invite-session`,
  `sip-registration`, `sip-dns`, `sip-digest`, `sip-call`, `sip-endpoint` (including `AddSip` and
  `RealtimeMediaDefaults.Sip`), `sip-trunks` (including the presets).
- Development: `development/index`.
- Changelog: `changelog/index`, `changelog/2026-12-20-feedback-and-congestion-control`, `changelog/2026-12-20-realtime-media-3`, `changelog/2026-11-29-developer-experience`, `changelog/2026-11-29-sip-calls`, `changelog/2026-11-29-sip-signaling`, `changelog/2026-11-28-dtmf-sip-media-and-sdes`, `changelog/2026-11-28-carrier-calls`, `changelog/2026-11-28-media-foundations`,
  `changelog/2026-11-28-hang-up-and-network-fixes`, `changelog/2026-11-27-call-model`. Only these
  pages describe change.

## Install commands and package names

Use these exactly:

```bash
dotnet add package HPD-RealtimeMedia
dotnet add package HPD-RealtimeMedia.AspNetCore
dotnet add package HPD-RealtimeMedia.Hosting
npm install @hpd/realtime-media-client
```

`HPD-RealtimeMedia` brings every call kind, including carriers and Twilio (`HPD-Calls.Carriers.Twilio`).
`HPD-RealtimeMedia.Hosting` (generic host, `AddCalls`, `AddSip`) brings `HPD-RealtimeMedia`, and
`HPD-RealtimeMedia.AspNetCore` (`AddWebRtc`, `AddTwilio`, `MapCalls`) brings both. Never tell readers to add
`HPD-Calls.Carriers.Twilio` beside either of them.

SIP calls, SIP media, and SIP signaling arrive through `HPD-RealtimeMedia`: it references `HPD-Calls.Sip`, which
brings `HPD-Media.Sip` (with `HPD-Media.Stun`) and `HPD-Media.Sdes`. A project without `HPD-RealtimeMedia` adds the
layer it uses:

```bash
dotnet add package HPD-Calls.Sip
dotnet add package HPD-Media.Sip
```

Resampling arrives through `HPD-Calls`, so every package with calls brings it; a project that uses the resampler
without any of them adds it:

```bash
dotnet add package HPD-Audio.Resampling
```

Namespaces: `HPD.RealtimeMedia`, `HPD.RealtimeMedia.AspNetCore`, `HPD.RealtimeMedia.Hosting`, `HPD.Calls`,
`HPD.Audio.Rtp`, `HPD.Calls.Rtp`, `HPD.Calls.WebRTC`, `HPD.Audio.Primitives`, `HPD.Audio.Codecs`,
`HPD.Audio.Codecs.Opus`, `HPD.Audio.Resampling`, `HPD.Calls.Carriers`, `HPD.Calls.Carriers.Twilio`,
`HPD.Audio.Bridging`, `HPD.Media.Rtp`, `HPD.Media.WebRTC`,
`HPD.Media.Transport`, `HPD.Media.RtpTransport`, `HPD.Media.Sdp`, `HPD.Calls.Sip`, `HPD.Media.Sdes`, `HPD.Media.Srtp`, `HPD.Media.Sip`,
`HPD.Media.Stun`.

Requirements to state: .NET 10 or later. A browser with WebRTC (verified with Chrome). For phone
calls, a carrier account (Twilio) and a public HTTPS address.

Opus: libopus 1.5.2 is bundled by `HPD-Audio.Codecs.Opus.Native` for `osx-arm64`, `osx-x64`,
`linux-x64`, `linux-arm64`, and `win-x64`. On any other platform calls with the defaults offer
and accept PCMU alone, and `RealtimeMediaDefaults.OpusVersion` is null.

## Seed directory

Paths below are absolute. `FW` is
`/Users/localdmluser/Desktop/HPD-Agent/vendor/HPD-AI-Framework`, and `RM` is
`FW/dotnet/shared/src/HPD-RealtimeMedia`.

| Topic | Read |
| --- | --- |
| Overview, getting started, signaling, clients, libopus | `RM/README.md` |
| The call model: states, failures, ends, statistics, shared options | `RM/src/HPD-Calls/Call.cs` |
| The host, handler, and host options | `RM/src/HPD-Calls/CallHost.cs` |
| RTP calls, RTP options, codec presets | `RM/src/HPD-Calls.Rtp/RtpCall.cs` |
| The RTP transport: senders, receivers, parameters, pacer, RTCP, keying | `RM/src/HPD-Media.RtpTransport/` (`RtpTransport.cs`, `RtpSender.cs`, `RtpReceiver.cs`, `RtpParameters.cs`, `RtpTransportOptions.cs`, `RtpTransportTypes.cs`, `RtpKeying.cs`, `RtpPacer.cs`, `RtpHeaderExtensions.cs`, `README.md`) |
| The audio pipeline (lower level) and its media map | `RM/src/HPD-Audio.Rtp/AudioPipeline.cs`, `RM/src/HPD-Audio.Rtp/AudioPipelineOptions.cs`, `RM/src/HPD-Audio.Rtp/RtpAudioMediaMap.cs`, `RM/src/HPD-Audio.Rtp/RtpAudioMediaMapSide.cs`, `RM/src/HPD-Audio.Rtp/README.md` |
| The WebRTC call and its options | `RM/src/HPD-Calls.WebRTC/WebRtcCall.cs` |
| The bundled peer connection | `RM/src/HPD-Media.WebRTC/PeerConnection/` (`WebRtcPeerConnection.cs`, `.Negotiation.cs`, `WebRtcPeerConnectionTypes.cs`, `WebRtcCapabilities.cs`, `WebRtcNegotiatedMedia.cs`, `WebRtcPeerConnectionLog.cs`), `RM/src/HPD-Media.RtpTransport/RtpKeying.cs` |
| The endpoint and its JSON types | `RM/src/HPD-Calls.WebRTC/WebRtcCallEndpoint.cs` |
| Defaults (DTLS, codecs, Opus version) | `RM/src/HPD-RealtimeMedia/RealtimeMediaDefaults.cs` |
| SDP offer/answer of one RTP section | `RM/src/HPD-Media.Sdp/SdpMediaNegotiator.cs`, `RM/src/HPD-Media.Sdp/SdpFormatRules.cs`, `RM/src/HPD-Media.Rtp.Audio.Sdp/AudioSdpFormatRules.cs` |
| DTLS for calls | `RM/src/HPD-Media.Dtls.BouncyCastle/BouncyCastleDtlsSrtpHandshake.cs` (`ForCalls`) |
| ASP.NET Core builder, mapping, problem JSON, OpenAPI, Twilio and WebRTC settings | `RM/src/HPD-RealtimeMedia.AspNetCore/*.cs`, `Configuration/` |
| Generic host: `AddCalls`, `AddSip`, SIP settings, health checks, front ends | `RM/src/HPD-RealtimeMedia.Hosting/` (`CallsServiceCollectionExtensions.cs`, `SipCallsBuilderExtensions.cs`, `CallsHealthChecks.cs`, `ICallsBuilder.cs`, `Configuration/`) |
| Identity, dialing, handlers, audio helpers, playback | `RM/src/HPD-Calls/` (`CallIdentity.cs`, `ICallDialer.cs`, `ICallHandler.cs`, `CallAudio.cs`, `CallDtmf.cs`, `AudioPlayback.cs`, `PhoneNumber.cs`), `RM/src/HPD-Audio.Primitives/` (`AudioSources.cs`, `WavAudioSource.cs`) |
| Metrics, traces, logs | `RM/src/HPD-Calls/CallDiagnostics.cs`, each package's `[LoggerMessage]` classes (`SipEndpointLog.cs`, `HPD-Media.Sip/Diagnostics/Logging/`, `CarrierDiagnostics.cs`, `WebRtcLog.cs`, `AudioPipelineLog.cs`, `HPD-Media.RtpTransport/RtpTransportLog.cs`) |
| Hosting proven by tests | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.RealtimeMedia.Hosting.Tests/`, `.../HPD.RealtimeMedia.AspNetCore.Tests/` |
| The signaling contract | `RM/contracts/hpd-realtime-media-v3.json` |
| Carrier calls, the endpoint, tokens, the `Carrier` base | `RM/src/HPD-Calls.Carriers/` (`CarrierCall.cs`, `CarrierCallEndpoint.cs`, `Carrier.cs`, `CarrierProtocol.cs`, `CarrierCallOptions.cs`, `CarrierStreamToken.cs`) |
| Twilio | `RM/src/HPD-Calls.Carriers.Twilio/` (`TwilioCarrier.cs`, `TwilioCarrierOptions.cs`, `TwilioProtocol.cs`, `TwilioSignature.cs`) |
| Bridging | `RM/src/HPD-Audio.Bridging/AudioBridge.cs` |
| Carrier mapping in ASP.NET Core | `RM/src/HPD-RealtimeMedia.AspNetCore/CarrierCallsBuilderExtensions.cs`, `CarrierRoutes.cs`, `CarrierFrontEnd.cs` |
| Twilio conformance fixtures | `RM/contracts/conformance/carriers/twilio.json` |
| SIP media: negotiator, media binding, options | `RM/src/HPD-Calls.Sip/` (`SipSdpNegotiator.cs`, `SipRtpMedia.cs`, `SipMediaOptions.cs`, `SipMediaTypes.cs`, `SipMediaEnums.cs`, `README.md`) |
| SIP calls: the call, the endpoint, trunks | `RM/src/HPD-Calls.Sip/Calls/`, `RM/src/HPD-Calls.Sip/Endpoint/`, `RM/src/HPD-Calls.Sip/Trunks/` (including `SipTrunkPresets.cs`), `RM/src/HPD-RealtimeMedia.Hosting/SipCallsBuilderExtensions.cs` |
| SIP calls proven by tests | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Calls.Sip.Tests/` (`Calls/`, `Endpoint/`, `Trunks/`), `.../HPD.RealtimeMedia.Hosting.Tests/` |
| SIP signaling: stack, sessions, registration, DNS, digest | `RM/src/HPD-Media.Sip/` (`Ua/`, `Sessions/`, `Dns/`, `Auth/`, `Transport/`, `Diagnostics/`, `README.md`); SIP telemetry in `RM/src/HPD-Media.Diagnostics/SipTelemetry.cs` |
| STUN codec | `RM/src/HPD-Media.Stun/` (`StunMessage.cs`, `StunBindingMessage.cs`, `StunSaslPrep.cs`, `README.md`) |
| SIP signaling proven by tests | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.Sip.Tests/`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.AotSmoke.App/SipSignalingSmoke.cs` |
| SDES | `RM/src/HPD-Media.Sdes/` (`SdesCrypto.cs`, `SdesCryptoSuites.cs`), `RM/src/HPD-Media.RtpTransport/RtpKeying.cs` |
| Options for SIP media, DTMF, latching | `RM/src/HPD-Audio.Rtp/AudioPipelineOptions.cs`, `RM/src/HPD-Media.RtpTransport/RtpTransportOptions.cs`, `RtpLatchingTypes.cs`, `RM/src/HPD-Audio.Rtp/RtpAudioMediaMap.cs` |
| DTMF tones and dedup | `RM/src/HPD-Calls/DtmfToneGenerator.cs`, `DtmfToneDetector.cs`, `DtmfDeduplicator.cs` |
| PBX interop results | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Calls.Sip.Tests/Interop/README.md` |
| Carrier and bridge behavior proven by tests | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Calls.Carriers.Tests/`, `.../HPD.Calls.Carriers.Twilio.Tests/`, `.../HPD.Audio.Bridging.Tests/`, `.../HPD.RealtimeMedia.AspNetCore.Tests/CarrierCallHttpTests.cs` |
| Carrier design and known limits (internal; do not quote section or slice names) | `/Users/localdmluser/Desktop/HPD-Agent-InternalDocs/HPD-AI-Framework/HPD.Audio/investigation - telephony/T-S3-carrier-calls-design.md` |
| Signaling examples (bodies, refusals) | `RM/contracts/conformance/signaling.json` |
| Audio frames and formats | `RM/src/HPD-Audio.Primitives/` (grep `AudioFrame`, `AudioFormat`, `IAudioSource`, `IAudioSink`, `AudioReadResult`) |
| Opus and libopus | `RM/src/HPD-Audio.Codecs.Opus/`, `RM/src/HPD-Audio.Codecs.Opus.Native/README.md`, `.../pack/prepare-libopus.cs` |
| G.711 | `RM/src/HPD-Audio.Codecs.G711/` |
| L16, decoder capabilities, loss concealment | `RM/src/HPD-Audio.Codecs/L16Codec.cs`, `RM/src/HPD-Audio.Codecs/PcmLossConcealer.cs`, `RM/src/HPD-Audio.Codecs/AudioCodecs.cs` |
| Resampling | `RM/src/HPD-Audio.Resampling/` |
| The jitter buffer core | `RM/src/HPD-Media.Rtp/RtpJitterBuffer.cs` |
| Send scheduling, the jitter buffer in a pipeline | `RM/src/HPD-Audio.Rtp/AudioPipelineOptions.cs` (`AudioSendScheduling`), `AudioPipeline.Outbound.cs`, `RM/src/HPD-Audio.Rtp/RtpAudioInboundPump.cs` (`Conceal`, `PlayGap`) |
| The pacer | `RM/src/HPD-Media.RtpTransport/RtpPacer.cs` |
| DTMF and `Audio.ClearAsync` | `RM/src/HPD-Calls/Dtmf.cs`, `RM/src/HPD-Calls/CallDtmf.cs`, `RM/src/HPD-Calls/CallAudio.cs` |
| ICE, STUN, TURN options | `RM/src/HPD-Media.WebRTC/WebRtcContracts.cs` (large; grep `IceServerOptions`, `IceGatheringPolicy`, `IceDatagramPathOptions`) |
| Behavior proven by tests | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.Dtls.BouncyCastle.Tests/WebRtcCallTests.cs`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.RealtimeMedia.AspNetCore.Tests/WebRtcCallHttpTests.cs`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Calls.Tests/`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.RtpTransport.Tests/`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.Dtls.BouncyCastle.Tests/MediaSessionTests.cs`, `.../MediaSessionSchedulingTests.cs`, `.../MediaSessionJitterBufferTests.cs`, `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.Rtp.Tests.Vectors/RtpJitterBufferTests.cs` |
| A complete server and page used against Chrome | `FW/dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.WebRTC.BrowserHarness/Program.cs` and `index.html` |
| The TypeScript client | `FW/typescript/hpd-realtime-media-client/src/call.ts`, `src/http.ts`, `src/generated/models.ts`, `src/generated/services.ts`, `README.md`, `test/call.test.mjs` |
| Design reasons and known limits (internal; do not quote section or slice names) | `/Users/localdmluser/Desktop/HPD-Agent-InternalDocs/HPD-AI-Framework/HPD.Audio/investigation - webrtc/L4-remaining-implementation-proposal.md` |
| The page list and where each page fits | `/Users/localdmluser/Desktop/HPD-RealtimeMedia/.vitepress/config.js` (the sidebar structure) |

## Your report

When you finish, report:

1. The files you wrote.
2. Every C# and TypeScript sample, with the source file you copied its shape from.
3. Every factual claim you were not able to confirm in a seed source (ideally none).
4. Anything in the sources that contradicts the plan or this guide.
