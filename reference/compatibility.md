# Compatibility

What HPD-RealtimeMedia has been verified against: browsers, carriers, SIP equipment, LiveKit, TURN servers, .NET versions, operating systems, Native AOT targets, and the bundled libopus. This page is for developers deciding whether their platform is covered. Anything not listed here is not verified.

| Area | Verified | Not verified |
| --- | --- | --- |
| Browsers | Chrome | Firefox, Safari, Edge, mobile browsers |
| Carriers | Twilio's webhook, signature, TwiML, Media Streams, and REST formats, against a fake Twilio in the test suite | A call through Twilio's network; any other carrier |
| SIP equipment | Asterisk 22.11.0, FreeSWITCH 1.11.3, and Kamailio 6.1.6 in Docker, driven by `HPD-Media.Sip` and by `SipEndpoint` with trunk configuration, over UDP, TCP, and TLS | Any SIP trunk from a carrier, SIP phone, SBC, or other PBX or proxy |
| LiveKit | LiveKit server 1.13.11 (`livekit/livekit-server:v1.13.11 --dev`) in Docker: rooms, calls, data channels, ICE-TCP, recovery, the server API, and Chrome in a room; LiveKit SIP v1.26.0 with Asterisk 22 as the phone network. Re-verification at the pinned versions is pending; see [LiveKit Verification](#livekit-verification) | LiveKit Cloud, other server versions, LiveKit SIP with a carrier's trunk, browsers other than Chrome in a room |
| TURN servers | coturn; the test suite's TURN server | Any other TURN server |
| .NET | `net10.0`, `net11.0` | Earlier versions; the packages do not target them |
| Operating systems | macOS arm64; Linux arm64 for some tests; Linux x64 for the video examples | macOS x64, Windows |
| Native AOT | `osx-arm64`; `linux-arm64` for earlier layers only | `osx-x64`, `linux-x64`, `win-x64` |
| Bundled libopus | Loaded on `osx-arm64` | Loading on the other four runtime identifiers |
| Video | VP8 between two `VideoPipeline`s over an `RtpTransport`, on loopback; browser calls with headless Chrome, see [Video In Chrome](#video-in-chrome) | Video with other browsers, a real camera, LiveKit, or other implementations |
| Bundled libvpx | Loaded on `linux-x64` | Loading on the other four runtime identifiers |

The browser runs below that are not about video were manual.

## Browsers

Chrome was run against a server on the same Mac, with the Chrome 156 engine, both through `@hpd/realtime-media-client` against the ASP.NET Core signaling routes and through a page that drives a plain `RTCPeerConnection`. Chrome hides its own host candidates behind mDNS names, so the server reached it by learning its address from the connectivity checks.

| Scenario | Result |
| --- | --- |
| Browser offers, server answers | Audio both ways, 0 packets lost |
| Server offers, browser answers | Chrome answered `active`, so the server was the DTLS server; 0 lost |
| ICE restart with the same `pc_id`, by `restart()` in the client and `pc.restartIce()` on the plain page | New credentials and candidate pair; the server followed; 0 lost |
| SRTP `AES_CM_128_HMAC_SHA1_80` | Works; Chrome chose it when Chrome offered |
| SRTP `AEAD_AES_128_GCM` | Works, including across an ICE restart |
| Opus with the bundled libopus 1.5.2 | 48 kHz audio both ways |
| RTCP | Round-trip time on both sides; Chrome built `remote-inbound-rtp` from the server's reports |
| Trickled candidates through the client | `PATCH` answered 204 |
| Refusals through the client | `unknown_call` (404) and `offer_rejected` (400) raised as `RealtimeMediaError` |
| Paced outbound audio (the WebRTC default) | Opus and both SRTP profiles, ICE restart, and both offer directions with 0 packets lost |
| Hang-up through the client | `close()` sent `DELETE /offer`; the server's call was `Closed` with `RemoteHungUp` about 0.1 s later |
| Descriptions with `c=IN IP4 0.0.0.0` in each media section | Chrome applied the server's offers and answers |
| DTMF, browser to server (Opus call, browser offers) | `call.sendDtmf('1234#', 100, 70)` arrived as `1234#`, each digit `Rfc4733` with a reported duration of 120 ms (Chrome rounds a 100 ms tone up to whole 20 ms packets); 0 lost during the digits |
| DTMF, server to browser | `Dtmf.SendAsync("9")` went out on payload type 110, `telephone-event/48000`; Chrome played it (852 Hz and 1477 Hz rose from about -78 and -92 dB to -33 and -30 dB); 0 lost |

Not verified in Chrome:

- A call through a TURN relay, in either direction.
- Automatic recovery after a real network failure. Restart ran by an explicit `restart()`.
- Replacing a lost call with `restart_pc`. It was tested only against a fake peer connection and server.
- DTMF on a PCMU or PCMA call (`telephone-event/8000` on 126), and in-band tones.
- PCMU and PCMA. Their 8 kHz mono frame format is confirmed from the code and loopback tests between two servers, not in Chrome.
- Server-reflexive candidates from a `stun:` entry, behind a real NAT. They were tested against a STUN server in the test suite.
- The jitter buffer. It is tested between two audio pipelines on loopback, including with added delay and loss.
- A `Ports` range. It was tested with loopback calls between two servers.

No other browser has been run against HPD-RealtimeMedia.

A remote ICE-lite peer (`a=ice-lite` in its description), against which the call is controlling, is verified in the test suite only, with the test suite's own ICE-lite agent and descriptions. No other ICE-lite implementation has been run.

## Video In Chrome

The example programs of the video guides ran on Linux x64 against headless Google Chrome 158 on the same machine, with Chrome's fake camera and screen, using a plain `RTCPeerConnection`.

| Scenario | Result |
| --- | --- |
| [Camera to the server](/guides/agent-that-sees) | 640 x 480 frames read from `call.Video` |
| [Screen share to the server](/guides/agent-that-sees) | 1280 x 720 frames read from `call.Screen` |
| [Avatar from the server](/guides/avatars) | 320 x 240 video and audio decoded by Chrome, 0 packets lost |
| [Recording](/guides/record-video-calls) | Audio and video written to files of the same length |

Not verified: a real camera or screen, a constrained or lossy network, and how well an avatar's lips match its voice as seen in the browser. No other browser has been run.

## Carriers

`HPD-Calls.Carriers.Twilio` is built from Twilio's documented wire formats and the request-validation tests of Twilio's own SDK. The test suite runs it against a fake Twilio: an in-process peer that speaks Media Streams over a loopback WebSocket, plays out what it receives in real time, echoes marks, drops its buffer on a clear, and records REST requests. The package's tests also run 63 Twilio conformance fixtures: media-stream messages in each direction, webhook and media-socket signatures, and TwiML answers.

| Area | What ran against the fake | Result |
| --- | --- | --- |
| Webhook signatures | Twilio's SDK test vectors for HMAC-SHA1, port variants, and HMAC-SHA256, plus a `wss` upgrade with no parameters | Passed |
| Webhooks through the ASP.NET Core carrier routes | TwiML with a `wss` stream URL; 403 with an empty body for a missing or bad signature; `PublicBaseUrl`, and forwarded headers with `UseForwardedHeaders`; the busy reject at `MaxCalls` | Passed |
| Stream tokens | Expired, reused, tampered, and other-carrier tokens refused with 403 and no upgrade; a stream for another call closed with 1008 and nothing admitted | Passed |
| Audio | A tone each way at level, outbound as 160-byte µ-law frames 20 ms apart, a 16 kHz `SampleRate`, stalls and bursts with and without paced playout, timestamp gaps concealed | Passed |
| Control | Every DTMF key received as `Carrier` digits, clear reaching the fake before any more media, flush completing on a mark echo | Passed |
| DTMF to the caller | `Dtmf.SendAsync("123")` decoded by the fake as the right tones in order; in-band detection deduplicated against the carrier's events | Passed |
| Hanging up | Twilio's stop ends the call as `RemoteHungUp` with no REST request; a dropped socket and a local hang-up each make one REST hang-up | Passed |
| REST | Hang-up and dialing requests, with authentication, retries, and errors, against a fake HTTP handler | Passed |
| Dialing | A dialed call admitted connecting with its CallSid, connected by the answered call's webhook and stream; `busy`, `no-answer`, `failed`, and `canceled` status callbacks failing it as `RemoteBusy`, `NoAnswer`, `Unreachable`, and `Declined`; the ringing timeout plus 30 seconds failing it with `NoAnswer` and a REST cancel; a second stream for it closed with 1008; a stream for an unknown call admitted as a new one | Passed |
| Bridging | A 48 kHz stereo and an 8 kHz mono leg in both directions, the latency guard, DTMF, and hang-up together, with fake calls; RFC 4733 digits reaching a carrier leg as tones with their durations, and carrier digits relayed phone to phone as tones | Passed |

A real Twilio call is not verified. The test suite has tests that place real calls through a Twilio account; they are skipped unless the account's credentials, numbers, and a tunnel are configured. Three details in particular rest on Twilio's documentation, not on a real call:

- whether Twilio signs the media socket's upgrade, which `MediaSocketSignature = Required` expects;
- whether Twilio echoes marks after a clear;
- what Twilio's media timestamps count, which timestamp-gap concealment relies on.

No other carrier has a provider package.

## SIP Equipment

These results cover `HPD-Calls.Sip`, which handles SDP and media. The SIP signaling of these runs came from a test-only user agent, not from `HPD-Media.Sip`. In the test suite, without a PBX:

| Area | What ran | Result |
| --- | --- | --- |
| Offer/answer, without a PBX | `SipSdpNegotiator` against Asterisk-style, Bria, and Cisco-style offers, RFC 3264 and RFC 4317 examples, every hold form, offer-less INVITEs, early media, and the captured Asterisk and FreeSWITCH offers | Passed |
| Media | Two `SipRtpMedia` bindings on loopback: PCMU with telephone-event and SDES, audio both ways, an RFC 4733 digit, a `sendonly` hold, and resume | Passed |
| SDES | Session pairs for all eight suites, with an MKI in one direction | Passed |
| Latching | A session following a peer behind a UDP relay with another source port | Passed |

The PBX runs used Docker images on macOS arm64: `andrius/asterisk:22.11.0_debian-trixie` (Asterisk 22.11.0 LTS, pjsip, res_srtp with libsrtp 2.7.0) and `safarov/freeswitch:1.11.3` (FreeSWITCH 1.11.3, emulated amd64). A test-only SIP user agent over UDP, with no authentication or registration, drove the calls; it is not part of the library. Media came from `SipSdpNegotiator` and `SipRtpMedia`.

| Scenario | Asterisk 22.11.0 | FreeSWITCH 1.11.3 |
| --- | --- | --- |
| PCMU through the PBX's echo, median SNR | 39.5 dB | 39.5 dB |
| RFC 4733 both ways: `1234#` sent, read by the dialplan, and sent back | `1234#` | `1234#` |
| SDES `Required` with `AES_CM_128_HMAC_SHA1_80` and `_32` | Both, 39.5 dB | Both, 39.5 dB |
| SDES AES-256-CM `_80` and `_32`, `AEAD_AES_128_GCM`, `AEAD_AES_256_GCM` | Refused with 488: not built into the image's res_srtp | All four |
| SDES AES-192-CM | Refused with 488 | Not interoperable: FreeSWITCH's bundled libsrtp derives AES-192 keys differently from RFC 6188 |
| SDES `BestEffort` (`RTP/AVP` with `a=crypto`) | SRTP with `media_encryption_optimistic`; plain RTP from a plain endpoint | 488 |
| Latching: the PBX advertises its container address, media flows only through the Docker NAT source | Latched | Latched |
| rtcp-mux, round-trip time | Measured | Measured |
| Separate RTCP, round-trip time | Measured | Reports reach FreeSWITCH; no round-trip time, because its RTCP auto-adjust latches onto its own datagrams |
| Hold (`sendonly` re-INVITE, PBX answers `recvonly`) and resume | Yes | Yes |
| SDES rekey through a re-INVITE | Yes | Yes |
| Offer-less INVITE (offer in the 200, answer in the ACK) | Yes | Yes |
| Early media: 183 with SDP and a tone, then 200 | Yes | Yes |
| Comfort noise offered | Answered on payload type 13 | Answered on payload type 13 |
| PBX-originated calls (plain, SRTP, SRTP `_32`, all suites, rtcp-mux): offer answered, echo | Yes | Yes |

The offers both PBXs sent are kept in the test suite as vectors.

### SIP Signaling

These runs drove `HPD-Media.Sip` against the same Asterisk and FreeSWITCH images and against Kamailio 6.1.6 (`ghcr.io/kamailio/kamailio-ci:6.1.6-alpine`, native arm64) as registrar and proxy, with CoreDNS 1.12.2 serving NAPTR and SRV records for both PBXs. Media came from `SipSdpNegotiator` and `SipRtpMedia` behind the session's offer/answer handler.

| Scenario | Asterisk 22.11.0 | FreeSWITCH 1.11.3 | Kamailio 6.1.6 |
| --- | --- | --- | --- |
| REGISTER with digest over UDP, TCP, and TLS; refresh; unregister removes the contact | Yes | Yes | Yes |
| Too-short expiry | Raised to the minimum without a 423 | Raised to the minimum without a 423 | 423, retried with Min-Expires |
| Contact rewrite through the Docker NAT (`received`/`rport`) | Yes, also with `rewrite_contact=yes` | Yes | Yes |
| RFC 5626 outbound: `Require: outbound`, `Flow-Timer`, keep-alives on the registration connection | n/a | n/a | Yes |
| Outbound call with a 401 or 407 challenge, echo median SNR, BYE from either side | 39.5 dB | 39.5 dB | Through Asterisk, 39.5 dB |
| Inbound call to the registered contact over UDP and TCP, through the registration connection | Yes | Yes (with `tcp-always-nat`) | Forked to two registrations; the first answer wins and the other is cancelled |
| SIP over TLS with SDES `Required` (`AES_CM_128_HMAC_SHA1_80`), echo | 39.5 dB | 39.5 dB | n/a |
| CANCEL while ringing (487); CANCEL racing the answer | Yes | Yes | Yes |
| 100rel: reliable 183 with early media, PRACK, 200 | Yes | Yes | n/a |
| Session timers at 90 s, the PBX or the stack refreshing | Yes | Yes | n/a |
| PBX-initiated hold re-INVITE (`sendonly`) and resume | n/a | Yes | n/a |
| REFER from the PBX to the stack, and from the stack to the PBX, with NOTIFY progress | Yes | Yes | n/a |
| OPTIONS: the PBX's qualify answered; the pinger marks the peer down while its container is paused, then up | Yes | Yes | Yes |
| Re-INVITE over 1,300 bytes switches to TCP | Yes | Yes | n/a |
| NAPTR/SRV failover when one PBX stops | 6.4 s | Shared | Shared |
| Digest algorithm in the challenge | MD5, `qop=auth`, `stale=true` after 32 s | MD5, `qop=auth` | MD5 and SHA-512-256, `qop=auth` |

Call setup took 12 ms against Asterisk, 35 ms against FreeSWITCH (emulated), and 8 ms through Kamailio.

### SIP Calls

`SipEndpoint` and `SipCall` are verified in the test suite, between endpoints over loopback UDP, TCP, and TLS and against a scripted SIP peer: incoming calls answered, rung, refused, redirected, and timed out; trunk matching, digest challenges, and capacity refusals; outbound calls with every failure outcome, redirects, and the 488 retry without crypto; early media with forking; hold and resume both ways; blind and attended transfer both ways; incoming REFER and Replaces; SIP INFO digits; the media timeout, rekeying, and the longest call; and a soak of 1,000 calls through two endpoints with 5% loss on the signaling links.

The same calls ran against the Docker images above, configured only as trunks, with media from `SipCall`:

| Scenario | Asterisk 22.11.0 | FreeSWITCH 1.11.3 | Kamailio 6.1.6 |
| --- | --- | --- | --- |
| IP trunk: inbound and outbound calls, echo median SNR, DTMF both ways | 39.5 dB | 39.5 dB | Through Asterisk, 39.5 dB |
| Registration trunk: inbound to the registered contact, outbound through the registrar | Yes | Yes | Yes |
| Outcomes from the dialplan: `remote_busy` (486), `no_answer`, `declined` (603), `not_found` (404), `unreachable` (peer stopped) | Yes | Yes | Yes |
| Ring, then answer from the handler; early media from us (183) | Yes | Yes | n/a |
| Early media from the PBX before the answer | Yes | Yes | n/a |
| Hold and resume both ways (music on hold from the PBX) | Yes | Yes | n/a |
| Blind transfer and attended transfer from us; REFER from the PBX accepted | Yes | Yes | n/a |
| SRTP `Required` over TLS; `BestEffort` retried without crypto after 488 | Yes | Yes | n/a |
| SIP INFO digits | n/a | Yes | n/a |
| Capacity: 503 with `Retry-After`, then a successful retry | Yes | Yes | Yes |

Call setup took 45 to 62 ms against Asterisk and through Kamailio, and 80 to 85 ms against FreeSWITCH (emulated).

A Chrome 156 call over WebRTC, bridged with `AudioBridge` to a SIP call into Asterisk (Opus 48 kHz to PCMU 8 kHz), carried a tone at 36.0 dB from the browser to the PBX and 36.8 dB back, and RFC 4733 digits from Chrome reached the PBX's dialplan and returned.

Not verified: SIP trunks from a carrier, SBCs, SIP phones, any other PBX or proxy, and SIP over WebSocket or SCTP.

## LiveKit

`HPD-Media.LiveKit` speaks the LiveKit signal protocol 18 over `/rtc/v1`, with client protocol 0 and SDK `DOTNET`, from the protocol definitions at livekit/protocol commit `74479d5d92ba`. Its protobuf codec is checked against golden vectors written by `@livekit/protocol` 1.56.0, LiveKit's JavaScript codec. LiveKit server 1.14.1 accepts protocol 18; the features LiveKit gates above it are not used. The server's SCTP is pion/sctp v1.12.1.

### LiveKit Verification

The interop results and measured numbers on this page and on the pages that link here were measured at LiveKit server 1.13.11 and LiveKit SIP 1.26.0. The library pins LiveKit server v1.14.1 and LiveKit SIP v1.29.0; re-verification at those versions is pending.

The interop tests ran the room client, calls, and the server API against `livekit/livekit-server:v1.13.11` started with `--dev` in Docker Desktop on macOS arm64, with the server advertising `127.0.0.1`. Audio was measured as the signal-to-noise ratio of a tone; every audio check passed at 30 dB or more.

| Scenario | Result |
| --- | --- |
| Two room clients join, publish Opus, and subscribe to each other through the server's media-section requests | Audio both ways at 30 dB or more |
| Three participants; one leaves | Every client sees the others, and the leave |
| Subscription permissions | A track kept private is not available to another participant |
| The room deleted through the server API | Every membership ends |
| Relay-only through the server's built-in TURN | Audio at 30 dB or more |
| A hosted app (`AddCalls` and `AddLiveKit`) in a configured room: a user hears their own echo on a private track; a second user gets their own call and cannot hear the first | Echo at 30 dB or more |
| A recorder (egress participant) subscribes to every private track | Yes |
| The room deleted; the host stopped; a host at `MaxCalls` | Calls end `RemoteHungUp` and `HostStopped`; the second user is refused |
| ICE-TCP: a second server whose UDP ports are not published and whose TURN is off, so only `rtc.tcp_port` reaches it | Two clients join over TCP to the server's `tcp passive` candidates and hear each other at 30 dB or more |
| The signal connection cut | Resumed; the call stays, echo at 30 dB or more after |
| Media dropped until ICE consent fails | Resumed with an ICE restart; echo at 30 dB or more after |
| A full rejoin, forced by injecting the server's `RECONNECT` leave with `STATE_MISMATCH` through a test hook | The call is kept by identity; echo at 30 dB or more on the republished track |
| The server killed | The call fails with `connection_lost` once `ReconnectTimeout` passes |
| Server API: rooms created, listed, updated, and deleted; participants listed, read, updated, muted, subscribed, sent data, and removed | Yes |
| Server API: a wrong API secret | `unauthenticated` |
| Dialing through the route, against a server without Redis | The room is created and joined, the call admitted, then failed as the server answers (`internal`, SIP not connected), and the room deleted |
| Data: two room clients exchange 1000 reliable messages, 60 KiB ones among them, and 200 lossy ones | Reliable ones arrive once and in order; at least 90 % of the lossy ones arrive |
| Data: a message addressed to one identity; a message sent through the server API's `SendData` | Only the addressee receives it; the server API's message has no sender |
| Data: a hosted app's call sends to its participant and reads theirs; the room reads the rest | Yes |
| Data: reliable messages sent across a resume, and after a full rejoin | Each arrives once, in order; after the rejoin on fresh channels |
| Chrome with `livekit-client` 2.25.0 joins a hosted app's configured room through the server's TURN relay and publishes a 440 Hz tone as its microphone; the page leaves | The echo arrives at 40 dB with no packets lost; the call ends `RemoteHungUp` |

### LiveKit SIP

Phone calls through LiveKit SIP ran against `livekit/livekit-server:v1.13.11` with Redis 7 (`redis:7`), `livekit/sip:v1.26.0`, and Asterisk 22 (`andrius/asterisk:22.11.0_debian-trixie`) as the phone network, all four on one Docker network in Docker Desktop on macOS arm64. `livekit/sip:v1.26.0` is the published image nearest the bridge source this library was written against, commit `c071285`; it is six commits later, with analytics, `tel:` URI parsing, an error message, and dependency updates. The trunks were an outbound trunk to Asterisk and an inbound trunk from it with a dispatch rule into a room.

| Scenario | Result |
| --- | --- |
| A call dialed through the route to an extension that answers and echoes | Connected when answered; audio both ways and the echo at 36 to 37 dB |
| A busy extension | The call fails with `RemoteBusy`; the room created for it is deleted |
| An extension that rings and never answers | The call fails with `NoAnswer` after the ringing timeout |
| The call hung up on this side | The phone leg is removed; Asterisk receives the BYE |
| `TransferAsync` to another extension | Asterisk receives the REFER; the call ends `Transferred` |
| A call from Asterisk into the inbound trunk | An inbound call of kind `Sip`, with `From.Number` the caller's number and `To.Number` the trunk's; hanging it up sends a BYE |
| Keys sent by Asterisk as RFC 4733 events (`159#A`) | Read on the call once each, as `DtmfSource.DataChannel` |
| `Dtmf.SendAsync("1937*")` | Read by the Asterisk dialplan as `1937*` |

Not verified:

- LiveKit SIP with a carrier's trunk or a phone network other than Asterisk.
- Browsers other than Chrome in a LiveKit room, and Chrome with a real microphone (the run above publishes a generated tone as the microphone track).
- LiveKit Cloud, and LiveKit server versions other than 1.13.11.
- Data channels with a browser.
- ICE-TCP through a real network that blocks UDP. The run above blocked UDP by not publishing the server's UDP ports.

Not supported: video (video receive sections are answered with none, and no video track is subscribed), end-to-end encrypted tracks (refused, never subscribed), the agent dispatch protocol, and LiveKit's RPC and data streams.

## TURN Servers

The server's TURN client uses long-term credentials and reaches the TURN server over UDP (`turn:`), TCP (`turn:host?transport=tcp`), or TLS (`turns:`, with SNI and certificate validation); the relayed transport is UDP. TURN over DTLS (`turns:` with `?transport=udp`), TCP relayed transport (RFC 6062), and Send and Data indications are not supported.

| Server | Where it ran | What passed |
| --- | --- | --- |
| coturn (`coturn/coturn:latest`) | A Docker network on Linux arm64, with every peer inside it | Allocate, refresh, CreatePermission, ChannelBind, ChannelData both ways (coturn sends it unpadded), the stale-nonce retry, a refused wrong password, a DTLS-SRTP PCMU call through a relay, and a relay-only call between two HPD peers in which each relay permitted only the other relay |
| coturn over TCP and TLS | Docker Desktop on macOS, through published ports | Allocate, CreatePermission, ChannelBind, refresh, and delete over each stream, and a refused wrong password |
| The test suite's TURN server | In process, in the test suite | A relay-only `WebRtcCall` with no `typ host` in either SDP, audio both ways, and every packet the relay saw coming from the other relay; over TCP and TLS, relay-only connections through each, padded ChannelData both ways, an ICE restart through a TCP relay, the UDP relay chosen when all three transports allocate, a refused untrusted certificate, and the relay removed when its connection drops |

Not verified: Chrome through either server, media through coturn over TCP or TLS, an ICE restart over a UDP or TLS relay, and any TURN server other than these two. Docker Desktop on macOS puts NAT between the host and its containers, which breaks TURN permissions; see [TURN And Relay](/guides/turn-and-relay).

## .NET

Every package targets `net10.0` and `net11.0`.

| Target | What ran | Result |
| --- | --- | --- |
| `net10.0` | The full test suite on macOS arm64 | Passed |
| `net11.0` | The full test suite on macOS arm64 | Passed |
| `net11.0` | The real-coturn tests on Linux arm64 (.NET 11.0.100, Ubuntu 26.04 container) | Passed |

The Linux container had no .NET 10 runtime, so `net10.0` did not run on Linux. The test suite covers the call, the endpoint over HTTP, the committed contract, and the layers below.

## Operating Systems

| Platform | What ran | Result |
| --- | --- | --- |
| macOS arm64 | The full test suite, the Chrome runs, and the Native AOT smoke app | Passed |
| Linux arm64 | The real-coturn tests, and Native AOT publish of an earlier smoke app, in a container | Passed |
| macOS x64 | Nothing | Not verified |
| Linux x64 | The [video examples](#video-in-chrome) against Chrome; the test suite did not run for this page | Partly verified |
| Windows | Nothing | Not verified |

## Native AOT

Every package is marked `IsAotCompatible`.

| Target | What ran | Result |
| --- | --- | --- |
| `osx-arm64` | The repository's AOT smoke app: a full `WebRtcCall` over loopback, with a frame carried, the endpoint JSON round-tripped, and the bundled libopus loaded; RFC 4733 digits between two calls; an SDES-keyed session pair for each of the 8 suites; latching through a relay; SIP offer/answer, audio, a digit, and hold through `SipSdpNegotiator` and `SipRtpMedia`; SIP signaling over UDP, TCP, and TLS with a digest REGISTER; SIP calls between `SipEndpoint`s on loopback (an incoming and an outbound call with audio both ways, hold and resume, a blind transfer to a third endpoint, and a busy outcome); the tone generator and detector for all 16 keys; comfort noise; carrier DTMF tones | Published and ran with 0 IL warnings |
| `osx-arm64` | A minimal ASP.NET Core app serving the signaling routes and `MapOpenApi` | Published with 0 warnings; served the OpenAPI document and a typed refusal |
| `linux-arm64` | An earlier version of the smoke app, covering the layers below `WebRtcCall`, published in a Linux container | Published and ran |
| `osx-x64`, `linux-x64`, `win-x64` | Nothing | Not verified |

A full call and the bundled libopus under Native AOT are verified only on `osx-arm64`. See [Native AOT](/guides/native-aot).

## Bundled libopus

`HPD-Audio.Codecs.Opus.Native` carries libopus 1.5.2 for five runtime identifiers.

| Runtime identifier | File | Loading verified |
| --- | --- | --- |
| `osx-arm64` | `libopus.dylib` | Yes: the test suite, the Native AOT smoke app, an app consuming the package, and the Chrome runs loaded `libopus 1.5.2` |
| `osx-x64` | `libopus.dylib` | Not verified |
| `linux-x64` | `libopus.so` | Not verified |
| `linux-arm64` | `libopus.so` | Not verified |
| `win-x64` | `opus.dll` | Not verified |

On any other platform the defaults offer PCMU alone. See [Native libopus](/reference/native-libopus).

## Related

- [Native AOT](/guides/native-aot): publishing, and the AOT results in detail.
- [TURN And Relay](/guides/turn-and-relay): running coturn and relay-only calls.
- [Native libopus](/reference/native-libopus): the bundled builds and how they are found.
- [Carrier Security](/guides/carrier-security#media-socket-signatures): what to change if Twilio does not sign the upgrade.
