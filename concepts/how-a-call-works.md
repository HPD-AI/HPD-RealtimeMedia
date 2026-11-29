# How A Call Works

This page follows one call from the browser's offer to the first audio frame, names the layer and package behind each step, and shows how a phone call from a carrier reaches the same handler. It is for anyone who wants the whole picture before reading the chapters on each layer.

## What Needs Solving

A browser and a server want to exchange live audio. Before the first sample moves, they must agree on a codec, find a network path between them through NATs and firewalls, prove to each other who they are, and agree on keys to encrypt the audio. Then audio must flow in small timed packets, and each side must report what it receives.

WebRTC splits that work into protocols that run in order: an offer and answer to agree on the call, ICE to find a path, DTLS to authenticate and derive keys, SRTP to protect the media, RTP to carry it, and RTCP to report on it.

## How HPD-RealtimeMedia Solves It

`WebRtcAudioCall` runs every one of those steps for one call. `WebRtcAudioCallEndpoint` turns HTTP signaling into calls, and the `AudioCallHost` it admits them to runs your handler once per call. Here is a call the browser places:

```text:no-line-numbers
Browser                                     Server (HPD)
-------                                     ------------
createOffer, gather candidates
POST /offer {sdp, type, pc_id} ---------->  WebRtcAudioCall.AnswerAsync:
                                            bind UDP, gather candidates,
                                            write answer          [New]
                                            start connecting [Connecting]
                           <-------------- 200 {sdp, type, pc_id}
setRemoteDescription
PATCH /offer (late candidates) ---------->  added to ICE

           ICE connectivity checks (STUN) on candidate pairs
<========================================================================>
                     one pair selected: the path

           DTLS handshake on the path, fingerprints checked
<========================================================================>
                SRTP keys exported from DTLS        [Connected]

           RTP audio, protected by SRTP, both ways
<========================================================================>
                     decoded PCM frames -> InboundAudio
                     OutboundAudio -> encoded RTP

           RTCP reports (SRTCP) and ICE consent checks, ongoing
<========================================================================>

DELETE /offer {pc_id} ------------------->  call ends: RemoteHungUp
                           <-------------- 204                 [Closed]
```

ICE checks, DTLS, RTP, and RTCP all go through the one UDP socket the call bound. See [Network Scenarios](/guides/network-scenarios#which-ports-does-a-call-use).

### The Offer And Answer

The browser posts its offer. `AnswerAsync` binds a UDP socket, gathers its local candidates for up to `GatheringTimeout`, and creates a self-signed ECDSA P-256 certificate for the call unless `Certificate` is set. It then writes an answer that carries the codecs, its ICE credentials, the certificate's fingerprint, and every local candidate. [Signaling](/concepts/signaling) covers what the answer holds.

### ICE

The browser offered, so it is the controlling ICE agent and HPD is controlled. Both sides send STUN connectivity checks between their candidates until one pair works. HPD often learns the browser's address from those checks, as a peer-reflexive candidate. [Connecting](/concepts/connecting) explains candidates, STUN, and TURN.

### DTLS And SRTP

On the selected path, the two sides run a DTLS handshake. The roles follow `a=setup` in the SDP: when HPD answers a browser's `actpass`, it answers `active` and is the DTLS client. Each side checks that the other's certificate matches the fingerprint in its SDP. The handshake agrees an SRTP profile, which the DTLS server picks from the profiles in `SrtpProfiles` that both sides support, and exports the SRTP keys. See [Securing](/concepts/securing).

### RTP And RTCP

With keys in place, the call is `Connected`. Encoded audio travels in RTP packets protected by SRTP. The call decodes them into 16-bit PCM frames on `InboundAudio`, and encodes the frames you write to `OutboundAudio`. RTCP shares the same path and sends a report every `RtcpInterval` on average (5 seconds), which gives `Statistics.RoundTripTime`. See [Realtime Networking](/concepts/realtime-networking) and [Audio Frames](/concepts/audio-frames).

## Phone Calls

A phone call is a second kind of call that reaches the same `AudioCallHost`. A carrier, such as Twilio, has already answered the call on the phone network and carries its audio over a WebSocket, so there is no SDP, ICE, DTLS, or RTP on your server's side. `CarrierCallEndpoint` turns the carrier's requests into a `CarrierAudioCall`:

```text:no-line-numbers
Carrier (Twilio)                            Server (HPD)
----------------                            ------------
caller dials your number
POST /phone/twilio (signed form) -------->  check the signature, ask Answer,
                                            mint a token for the CallSid
                    <-------------------- 200 TwiML: stream to
                                            wss://.../media/{token}
GET .../media/{token} (WebSocket) ------->  check the token and signature
start {callSid, accountSid} ------------->  check the call, admit a
                                            CarrierAudioCall      [Connected]
media (G.711, base64) both ways
<========================================================================>
                     decoded PCM frames -> InboundAudio
                     OutboundAudio -> encoded, paced media
dtmf ------------------------------------>  ReadDtmfAsync
stop (caller hung up) ------------------->  call ends: RemoteHungUp [Closed]
```

The call is `Connected` from the start and never `Connecting` or `Disconnected`. It ends `Closed`: `RemoteHungUp` when the carrier stops the stream or the socket drops, `HungUp` when your handler returns or hangs up, which also ends the call through the carrier's REST API. Its frames are 16-bit PCM, mono, at 8000 Hz unless its options set another rate.

Because both kinds are `AudioCall`s in one host, one handler can serve both, and `AudioBridge` can connect a phone call to a browser call. See [Answer A Phone Call](/getting-started/answer-a-phone-call) and [Bridge Calls](/guides/bridge-calls).

## The Call States

`AudioCall.State` is an `AudioCallState`, named as the browser's `RTCPeerConnectionState` names its states.

| State | Meaning |
| --- | --- |
| `New` | The call exists and is negotiating. A call from `OfferAsync` stays here until `AcceptAnswerAsync`. |
| `Connecting` | ICE and DTLS are running, or an ICE restart is moving the call to a new path. |
| `Connected` | Media can flow. |
| `Disconnected` | ICE consent on the path has not been refreshed recently. |
| `Failed` | The call failed; `Failure` says why. |
| `Closed` | The call ended: it was hung up or disposed, or its host ended it. `End` says why. |

These are the moves between them:

| From | To | What moves the call |
| --- | --- | --- |
| `New` | `Connecting` | `AnswerAsync` applies the offer and starts connecting before it returns. On the offering side, `AcceptAnswerAsync` does it. |
| `Connecting` | `Connected` | ICE selects a pair, then the DTLS handshake and fingerprint check succeed. |
| `Connecting` | `Failed` | ICE finds no working pair within 16 seconds, or sooner once the peer has ended its candidates and every pair has failed (`IceFailed`); or the handshake or fingerprint check fails (`DtlsFailed`). |
| `Connected` | `Disconnected` | No consent response for the ICE layer's degraded timeout, 8 seconds. |
| `Disconnected` | `Connected` | Consent is refreshed. |
| `Connected` or `Disconnected` | `Failed` | Consent expires after the failed timeout, 16 seconds (`IceFailed`). |
| `Connected` | `Connecting`, then `Connected` | `RenegotiateAsync` receives new ICE credentials and restarts ICE. The call returns to `Connected` whether or not the new path is found, since a failed restart leaves it on the old path. |
| Any | `Closed` | `HangUpAsync` or `DisposeAsync`, from your code or from the host, including when the client hangs up with `DELETE /offer`. |

`Failed` moves only to `Closed`, and `Closed` is final. No `WebRtcAudioCallOptions` member changes the two consent timeouts.

`WaitForConnectedAsync` completes on `Connected`. It throws an `AudioCallException` with the reason if the call fails first, and with `InvalidState` if the call closes before it connects. `WaitForEndAsync` completes when the call has failed or closed.

`AudioCallHost` ends a call when its handler returns or when the call reaches `Failed`, and cancels the handler's token when the call ends first, so every call it runs ends in `Closed`. A failed call keeps its `Failure`. `AudioCall.End` says why the call ended:

| `End` | Meaning |
| --- | --- |
| `HungUp` | This side hung up: the handler returned, or your code called `HangUpAsync` or disposed the call. |
| `RemoteHungUp` | The peer hung up: the client sent `DELETE /offer`, or replaced the call with `restart_pc: true`; or a carrier stopped a phone call's stream or its socket closed. |
| `Failed` | The call failed; `Failure` says why. |
| `HandlerFaulted` | The handler threw before the call ended. The host reports the exception through `AudioCallHostOptions.HandlerFailed`, which by default writes it with `Trace.TraceError`. |
| `HostStopped` | The host or the endpoint that admitted the call was disposed. |
| `Rejected` | This side refused an incoming call before answering it. |
| `Transferred` | The call left this side through a transfer. |

`ReadStateChangesAsync` is a broadcast. Any number of readers can read it at once, each starts with the current state and sees every later change, and each ends after `Closed`. A handler may read it freely. See [Failure Reasons](/reference/failure-reasons).

## The Layers And Their Packages

Each layer is a separate package. `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` bring the rest, except a carrier's provider package, such as `HPD-Audio.Carriers.Twilio`.

| Layer | Package | What it holds |
| --- | --- | --- |
| HTTP signaling | `HPD-RealtimeMedia.AspNetCore` | `MapWebRtcAudioCalls`, `MapCarrierCalls`, problem JSON, the OpenAPI contract |
| Defaults | `HPD-RealtimeMedia` | `RealtimeMediaDefaults`; references BouncyCastle DTLS, Opus, and `HPD-Audio.Bridging` |
| Phone calls | `HPD-Audio.Carriers` | `CarrierAudioCall`, `CarrierCallEndpoint`, the `Carrier` base for providers |
| Twilio | `HPD-Audio.Carriers.Twilio` | `TwilioCarrier`, `TwilioProtocol` |
| Bridging | `HPD-Audio.Bridging` | `AudioBridge`, which connects two calls of any kind |
| WebRTC call and endpoint | `HPD-Audio.WebRTC` | `WebRtcAudioCall`, `WebRtcAudioCallEndpoint`, `DtlsSrtpKeying` |
| RTP call and media session | `HPD-Audio.Rtp` | `RtpAudioCall`, `RtpAudioSession`, `RtpAudioCodec` |
| Call model and host | `HPD-Audio.Calls` | `AudioCall`, `AudioCallHost`, `AudioCallState`, `AudioCallFailure` |
| SDP negotiation, ICE, STUN, TURN | `HPD-Media.WebRTC` | The answer and offer builder, the ICE agent |
| SDP | `HPD-Media.Sdp` | SDP parsing and writing |
| DTLS | `HPD-Media.Dtls.BouncyCastle` | The DTLS-SRTP handshake |
| SRTP | `HPD-Media.Srtp` | Packet protection |
| RTP | `HPD-Media.Rtp`, `HPD-Media.Rtp.Audio`, `HPD-Media.Rtp.Audio.Sdp` | Packets, audio pumps, SDP-to-RTP payload mapping |
| RTCP | `HPD-Media.Rtcp` | Sender and receiver reports |
| Datagrams | `HPD-Media.Transport` | Datagram paths and path states, DTLS and SRTP contracts |
| Codecs | `HPD-Audio.Codecs`, `HPD-Audio.Codecs.G711`, `HPD-Audio.Codecs.Opus`, `HPD-Audio.Codecs.Opus.Native` | Codec contracts, G.711, Opus, the bundled libopus |
| Frames | `HPD-Audio.Primitives` | `AudioFrame`, `AudioFormat`, `IAudioSource`, `IAudioSink` |
| Resampling | `HPD-Audio.Resampling` | `AudioResampler` and its adapters |

`HPD-Audio.WebRTC` does not reference a DTLS implementation. Reference it without `HPD-RealtimeMedia` to supply your own through `WebRtcAudioCallOptions.Dtls`. `HPD-Media.Rtcp.Feedback`, `HPD-Media.Rtcp.Twcc`, and `HPD-Media.Rtp.Repair` are separate packages a call does not use. `HPD-Buffers` and `HPD-Media.Diagnostics` support the others. The [package map](/reference/) shows the whole graph.

## When To Go Below WebRtcAudioCall

`WebRtcAudioCall` makes fixed choices: one audio stream, its own ICE agent on one UDP socket, and the DTLS handshake `WebRtcAudioCallOptions.Dtls` creates. Once connected, `Session` on the `RtpAudioCall` exposes the running `RtpAudioSession` for anything the call does not surface.

Use `RtpAudioSession` directly when you bring your own datagram path or keying. See [RTP Audio Session](/guides/rtp-audio-session).

## Where To Learn More

- [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445): ICE, the connectivity checks, roles, and restart.
- [RFC 7675](https://www.rfc-editor.org/rfc/rfc7675): ICE consent freshness, which drives `Disconnected` and `Failed`.
- [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763): DTLS-SRTP signaling, `a=setup` roles, and fingerprints.
- [RFC 5764](https://www.rfc-editor.org/rfc/rfc5764): the DTLS extension that negotiates SRTP profiles and exports keys.
- [RFC 3711](https://www.rfc-editor.org/rfc/rfc3711): SRTP and SRTCP.
- [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550): RTP and RTCP, including the report interval.
- [RFC 9429](https://www.rfc-editor.org/rfc/rfc9429): JSEP, the offer and answer model browsers use.

## Next

- [Signaling](/concepts/signaling): what the offer and answer carry, and how renegotiation works.
- [Connecting](/concepts/connecting): ICE, candidates, STUN, TURN, and consent.
- [Securing](/concepts/securing): DTLS roles, fingerprints, and SRTP profiles.
- [Answer A Browser Call](/getting-started/answer-a-browser-call): run a call end to end.
