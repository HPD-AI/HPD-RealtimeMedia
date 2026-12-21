# How A Call Works

This page follows one call from the browser's offer to the first audio frame, shows how phone calls reach the same handler, and explains when the handler starts and how a placed call arrives. It is for anyone who wants the whole picture first.

## What Needs Solving

A browser and a server want to exchange live audio. First they must agree on a codec, find a network path through NATs and firewalls, prove who they are, and agree on encryption keys. Then audio flows in small timed packets, and each side reports what it receives.

WebRTC splits that work into protocols run in order: offer and answer, ICE for a path, DTLS for identity and keys, SRTP to protect media, RTP to carry it, and RTCP to report on it.

## How HPD-RealtimeMedia Solves It

`WebRtcCall` runs every one of those steps for one call. `WebRtcCallEndpoint` turns HTTP signaling into calls, and the `CallHost` it admits them to runs your handler once per call, once the call connects. Here is a call the browser places:

```text:no-line-numbers
Browser                                     Server (HPD)
-------                                     ------------
createOffer, gather candidates
POST /offer {sdp, type, pc_id} ---------->  WebRtcCall.AnswerAsync:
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
                                            handler starts

           RTP audio, protected by SRTP, both ways
<========================================================================>
                     decoded PCM frames -> Audio.Inbound
                     Audio.Outbound -> encoded RTP

           RTCP reports (SRTCP) and ICE consent checks, ongoing
<========================================================================>

DELETE /offer {pc_id} ------------------->  call ends: RemoteHungUp
                           <-------------- 204                 [Closed]
```

ICE checks, DTLS, RTP, and RTCP all go through the one UDP socket the call bound. See [Network Scenarios](/guides/network-scenarios#which-ports-does-a-call-use).

`AnswerAsync` binds a UDP socket, gathers candidates for up to `GatheringTimeout`, and answers with the codecs, its ICE credentials, the certificate's fingerprint, and every candidate ([Signaling](/concepts/signaling)). Both sides send STUN checks until one candidate pair works ([Connecting](/concepts/connecting)). On that path a DTLS handshake checks each certificate against its fingerprint and exports the SRTP keys ([Securing](/concepts/securing)). The call is then `Connected`: RTP carries the audio as 16-bit PCM frames on `Audio.Inbound` and `Audio.Outbound`, and RTCP reports give `Statistics.RoundTripTime` ([Realtime Networking](/concepts/realtime-networking), [Audio Frames](/concepts/audio-frames)).

## Phone Calls

A phone call through a carrier reaches the same `CallHost`. The carrier, such as Twilio, answers the call on the phone network and carries its audio over a WebSocket, so your server runs no SDP, ICE, DTLS, or RTP. `CarrierCallEndpoint` turns its requests into a `CarrierCall`:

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
                                            CarrierCall      [Connected]
                                            handler starts
media (G.711, base64) both ways
<========================================================================>
                     decoded PCM frames -> Audio.Inbound
                     Audio.Outbound -> encoded, paced media
dtmf ------------------------------------>  Dtmf.ReadAsync
stop (caller hung up) ------------------->  call ends: RemoteHungUp [Closed]
```

An answered call is `Connected` from the start; a dialed one is `Connecting` until its stream starts. It ends `RemoteHungUp` when the carrier stops the stream or the socket drops, and `HungUp` when your handler returns, which also ends it through the carrier's REST API. Its frames are 16-bit PCM, mono, at 8000 Hz unless its options set another rate.

A SIP call through a trunk or PBX is a third kind, `SipCall`, admitted by `SipEndpoint` from an INVITE, with RTP media but no ICE or DTLS. Every kind is a `Call` in one host, so one handler serves them all, `From`, `To`, and `Route` say who called and how, and `AudioBridge` can connect a phone call to a browser call. See [Choose A Route](/guides/choose-a-route) and [Bridge Calls](/guides/bridge-calls).

## When The Handler Starts

The host admits a call as soon as its route creates it, then starts the handler once the call connects. This is `CallHostOptions.HandlerStart` at its default, `CallHandlerStart.Connected`, so a handler uses the audio at once, with no wait and no try/catch.

A call that fails or is hung up before it connects never runs the handler. The host still logs it, counts it in `hpd.calls.ended` with its failure, and passes it to `CallHostOptions.CallEnded`, which runs once for every admitted call after it closed.

`CallHandlerStart.Admitted` starts the handler right after admission instead, for code that acts on a call before it connects: ringing an incoming SIP call and answering it later (a `Ring` decision needs it), early media, or a bridge that starts before the second leg answers. Such a handler waits with `WaitForConnectedAsync` before relying on audio.

## Placing A Call

`ICallDialer.DialAsync` places a call the same way on every route that can dial, a SIP trunk or Twilio. It returns the call admitted and still `Connecting`, so you can hold it, bridge it, or attach early media. The handler runs once the far end answers:

```text:no-line-numbers
Your code                 Host and route              Far end
---------                 --------------              -------
DialAsync(To, Route) -->  admit the call  [Connecting]
                          send the INVITE, or ask
                          the carrier's API ------->  rings
                <-------- the call
                                          <---------  answers
                          media starts    [Connected]
                          handler starts
```

A busy or unanswered call fails with `CallFailure.RemoteBusy` or `NoAnswer` on every route, never runs a `Connected` handler, and reaches `CallEnded`. A refusal before anything is sent, such as a full host, throws `CallException` from `DialAsync`. See [Place A Phone Call](/getting-started/place-a-phone-call) and [ICallDialer](/reference/call-dialer).

## The Call States

`Call.State` is a `CallState`, named as the browser's `RTCPeerConnectionState` names its states.

The states are `New`, `Connecting`, `Connected`, `Disconnected`, `Failed`, and `Closed` ([CallState](/reference/call#callstate)). These are the moves between them for a WebRTC call:

| From | To | What moves the call |
| --- | --- | --- |
| `New` | `Connecting` | `AnswerAsync` applies the offer and starts connecting before it returns. On the offering side, `AcceptAnswerAsync` does it. |
| `Connecting` | `Connected` | ICE selects a pair, then the DTLS handshake and fingerprint check succeed. |
| `Connecting` | `Failed` | ICE finds no working pair within 16 seconds, or sooner once the peer has ended its candidates and every pair has failed (`IceFailed`); or the handshake or fingerprint check fails (`DtlsFailed`). |
| `Connected` | `Disconnected` | No consent response for the ICE layer's degraded timeout, 8 seconds. |
| `Disconnected` | `Connected` | Consent is refreshed. |
| `Connected` or `Disconnected` | `Failed` | Consent expires after the failed timeout, 16 seconds (`IceFailed`). |
| `Connected` | `Connecting`, then `Connected` | `RenegotiateAsync` receives new ICE credentials and restarts ICE. A failed restart leaves the call on the old path, still `Connected`. |
| Any | `Closed` | `HangUpAsync` or `DisposeAsync`, from your code or from the host, including when the client hangs up with `DELETE /offer` or the peer closes its DTLS association (`close_notify` or a fatal alert). |

`Failed` moves only to `Closed`, and `Closed` is final. No `WebRtcCallOptions` member changes the consent timeouts. `WaitForConnectedAsync` completes on `Connected` and throws a `CallException` if the call fails or closes first.

`CallHost` ends a call when its handler returns or the call fails, and cancels the handler's token when the call ends first, so every call it runs ends `Closed`. `Call.End` says why ([CallEnd](/reference/call#callend)). `ReadStateChangesAsync` is a broadcast: any number of readers each start with the current state and see every later change until `Closed`. See [Failure Reasons](/reference/failure-reasons).

## The Layers And Their Packages

Each layer is a separate package: `HPD-Calls` holds the call model ([Call Model](/concepts/call-model)) and host, `HPD-Calls.WebRTC`, `HPD-Calls.Carriers`, `HPD-Calls.Sip`, and `HPD-Calls.LiveKit` the call kinds, and `HPD-RealtimeMedia` brings them all with DTLS and Opus wired in. `HPD-RealtimeMedia.Hosting` and `HPD-RealtimeMedia.AspNetCore` add hosting. To bring your own datagram path or keying, create an `RtpTransport` and run an `AudioPipeline` on it; `Pipeline` and `Transport` on an `RtpCall` expose the ones a call runs ([Audio Pipeline](/guides/audio-pipeline), [RtpTransport](/reference/rtp-transport)). A WebRTC call runs on a `WebRtcPeerConnection` in `HPD-Media.WebRTC`, which you can also drive yourself for several audio streams on one connection ([Peer Connection](/reference/peer-connection)). The [package map](/reference/) shows the whole graph.

## Where To Learn More

- [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445): ICE, the connectivity checks, roles, and restart.
- [RFC 7675](https://www.rfc-editor.org/rfc/rfc7675): ICE consent freshness, which drives `Disconnected` and `Failed`.
- [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763): DTLS-SRTP signaling, `a=setup` roles, and fingerprints.
- [RFC 5764](https://www.rfc-editor.org/rfc/rfc5764): the DTLS extension that negotiates SRTP profiles and exports keys.
- [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550): RTP and RTCP, including the report interval.
- [RFC 9429](https://www.rfc-editor.org/rfc/rfc9429): JSEP, the offer and answer model browsers use.

## Next

- [Signaling](/concepts/signaling): what the offer and answer carry, and how renegotiation works.
- [Connecting](/concepts/connecting): ICE, candidates, STUN, TURN, and consent.
- [Securing](/concepts/securing): DTLS roles, fingerprints, and SRTP profiles.
- [Answer A Browser Call](/getting-started/answer-a-browser-call): run a call end to end.
- [CallHost](/reference/call-host): `HandlerStart`, `CallEnded`, and the host's other options.
