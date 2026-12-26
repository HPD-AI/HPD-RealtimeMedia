# Failure Reasons

Every `CallFailure` value, with its wire name, the HTTP status a problem body gives it, where it surfaces, what usually causes it, and how to handle it. This page is for server and client authors who need to branch on a reason.

| C# name | Wire name | HTTP status | Meaning |
| --- | --- | --- | --- |
| `OfferRejected` | `offer_rejected` | 400 | The remote offer could not be parsed or applied. |
| `AnswerRejected` | `answer_rejected` | 400 | The remote answer could not be parsed or applied. |
| `NoCommonCodec` | `no_common_codec` | 400 | The peer offered no audio or video that this call accepts. |
| `IceFailed` | `ice_failed` | 500 | ICE found no working candidate pair. |
| `DtlsFailed` | `dtls_failed` | 500 | The DTLS-SRTP handshake or the certificate fingerprint check failed. |
| `RenegotiationRejected` | `renegotiation_rejected` | 400 | A renegotiation asked for something a running call cannot change, such as the sending codec. |
| `InvalidState` | `invalid_state` | 409 | The operation does not fit the call's current state. |
| `UnknownCall` | `unknown_call` | 404 | A request named a call the host does not have. |
| `Busy` | `busy` | 409 | The host already runs as many calls as it allows. |
| `InvalidRequest` | `invalid_request` | 400 | A signaling request was not valid JSON or lacked a required member. |
| `MediaTimeout` | `media_timeout` | 400 | No media arrived from the peer for the call's media timeout; the peer is presumably gone. |
| `RemoteBusy` | `remote_busy` | 409 | The called party is busy (SIP 486 or 600, Q.850 cause 17). |
| `NoAnswer` | `no_answer` | 408 | Nobody answered before the ringing timeout, or the far end reported no answer (SIP 408 or 480, Q.850 cause 18 or 19). |
| `Declined` | `declined` | 403 | The called party or its network refused the call (SIP 603, 403, or a 6xx other than 600 and 604; Q.850 cause 21). |
| `NotFound` | `not_found` | 404 | The number or address does not exist (SIP 404, 410, 484, 485, or 604; Q.850 cause 1, 22, or 28). |
| `Unreachable` | `unreachable` | 502 | The call could not be delivered: DNS, transport, a timeout without a response, a 5xx, or a redirect that could not be followed (Q.850 cause 27, 34, 38, 41, 42, 47, or 102). |
| `AuthenticationFailed` | `authentication_failed` | 401 | The peer refused this side's credentials, or asked for credentials it does not have (SIP 401 or 407 after the retry). |
| `NotAcceptable` | `not_acceptable` | 400 | The two sides share no media they both accept, including the media encryption (SIP 488, 606, 415, or 406, or a description this side cannot use). |
| `ConnectionLost` | `connection_lost` | 400 | The connection to the service that carries the call was lost and could not be recovered, such as a LiveKit room membership that ended. The far end may still be there. |
| `MediaNotSupported` | `media_not_supported` | 400 | The route does not carry a kind of media the call asked for, such as a dial request for video on a dialing route. |
| `MediaCongested` | `media_congested` | 400 | The RFC 8083 circuit breaker stopped the call's media: the peer's RTCP stopped, the peer received nothing, or the reported loss said the send rate was far beyond what a TCP flow would get. |

The enum lives in `HPD.Calls`. The HTTP status comes from `CallProblem.StatusCodeFor`: `unknown_call` and `not_found` are 404, `busy`, `invalid_state`, and `remote_busy` are 409, `ice_failed` and `dtls_failed` are 500, `no_answer` is 408, `declined` is 403, `unreachable` is 502, `authentication_failed` is 401, and every other reason is 400.

`busy` and `remote_busy` are different conditions: `busy` means this host is full, `remote_busy` that the party called is busy. The precise outcome of a SIP call (status code, `Reason` header, Q.850 cause) stays on [`SipCall.Termination`](/reference/sip-call#termination); the enum keeps one wire-stable reason per kind of outcome.

## Where Each Reason Appears

A reason reaches you in one of three ways:

- **An exception.** A `WebRtcCall`, `WebRtcCallEndpoint`, `CallHost`, or dialer method throws `CallException`, whose `Reason` property holds the value.
- **A failed call.** A call that fails after it started connecting sets `call.Failure`, moves `call.State` to `Failed`, and makes `WaitForConnectedAsync` throw a `CallException` with the same reason. `End` becomes `CallEnd.Failed`. `ice_failed`, `dtls_failed`, and `media_timeout` arrive this way on a running call, and the seven outcome reasons from `remote_busy` to `not_acceptable` on a placed call that does not connect (SIP, or through a carrier), or a SIP call whose media can no longer be negotiated; `connection_lost` on a LiveKit call whose room membership ended. A call that fails before it connects never runs the host's handler under the default `CallHandlerStart.Connected`; it reaches `CallHostOptions.CallEnded`, the logs, and the metrics.
- **An HTTP refusal.** The WebRTC routes `MapCalls` maps turn an exception from `HandleOfferAsync`, `HandleCandidatesAsync`, or `HandleHangUpAsync` into an `application/problem+json` response, described in [The Problem Body](#the-problem-body).

| Wire name | HTTP refusal from the WebRTC routes | On a running call (`call.Failure`) |
| --- | --- | --- |
| `offer_rejected` | `POST` | No |
| `answer_rejected` | Never | No |
| `no_common_codec` | `POST` | No |
| `ice_failed` | `POST`, when every port in `Ports` is in use or no local candidate is gathered | Yes |
| `dtls_failed` | Never | Yes |
| `renegotiation_rejected` | `POST` that renegotiates | No |
| `invalid_state` | `POST` that renegotiates a call not yet connected, that restarts an id another endpoint runs, or that reaches a stopped endpoint | No |
| `unknown_call` | `POST`, `PATCH`, and `DELETE` | No |
| `busy` | `POST` | No |
| `invalid_request` | `POST`, `PATCH`, and `DELETE` | No |
| `media_timeout` | Never | Yes, on a call kind that sets a media timeout |
| `remote_busy` | Never | Yes, on a call placed through SIP or a carrier |
| `no_answer` | Never | Yes, on a call placed through SIP or a carrier |
| `declined` | Never | Yes, on a call placed through SIP or a carrier |
| `not_found` | Never | Yes, on an outgoing SIP call |
| `unreachable` | Never | Yes, on a call placed through SIP or a carrier |
| `authentication_failed` | Never | Yes, on an outgoing SIP call |
| `not_acceptable` | Never | Yes, on an outgoing SIP call, or a SIP call whose renegotiation removes or cannot carry its audio |
| `connection_lost` | Never | Yes, on a LiveKit call |
| `media_not_supported` | Never | Yes, from a dialer or the host's dial, for a media kind the route does not carry |
| `media_congested` | Never | Yes, on a `SipCall` and a `WebRtcCall` |

`answer_rejected` belongs to the offering side, which the endpoint never is. `dtls_failed` happens in the background after the answer is sent, so the `POST` that started the call has already returned 200. The OpenAPI contract still lists 500 for `POST` and the problem schema still accepts every reason, so a client can treat all twenty-one the same way. The seven outcome reasons, `connection_lost`, `media_not_supported`, and `media_congested` are never HTTP refusals from the WebRTC routes; the contract lists them so every client knows every reason.

## offer_rejected

The offer could not be used.

**Where it surfaces.** `WebRtcCall.AnswerAsync` and `WebRtcCall.RenegotiateAsync` throw it. Through the endpoint, `POST /offer` returns 400.

**Causes.**

- The `type` member of the `POST` body is something other than `offer` (compared without case).
- The `sdp` member is not SDP the call can parse or apply. The tests send `"not sdp"` and get this reason.
- The offer could not be answered for a reason other than codecs.
- A renegotiation offer carries no ICE credentials.

**Fix.** Send the browser's offer unchanged, from `RTCPeerConnection.createOffer()` and `setLocalDescription()`, with `type` set to `offer` or left out. Log `detail` from the problem body; it holds the exception message, such as `Expected an offer, got 'answer'.`

## answer_rejected

The answer to an offer this side made could not be used.

**Where it surfaces.** Only `WebRtcCall.AcceptAnswerAsync` throws it, when you place the call with `WebRtcCall.OfferAsync`. The endpoint never returns it.

**Causes.** The answer is not SDP the call can parse, or it does not match the pending offer. The tests pass `"not sdp"` and get this reason.

**Fix.** Pass the peer's answer SDP exactly as your signaling delivered it. See [Place A Call](/guides/place-a-call).

## no_common_codec

The two sides share no media and codec.

**Where it surfaces.** `WebRtcCall.AnswerAsync` and `RenegotiateAsync` throw it when the offer has no audio or video section the call can take. `AcceptAnswerAsync` throws it when the negotiated audio has no usable codec. Through the endpoint, `POST /offer` returns 400.

**Causes.** The options list codecs the peer does not offer. For example, `Codecs` holds only PCMA while the peer offers only Opus. Or a video-only page calls a server without video: `WebRtcCallOptions.Video` is null, or libvpx did not load.

**Fix.** Keep a codec both sides support in `Codecs`. For a video-only page, turn video on ([Video In Browser Calls](/guides/video-in-browser-calls#turn-video-on)). `RealtimeMediaDefaults.WebRtc` offers Opus, then PCMU; on a platform without the bundled libopus it falls back to PCMU, which browsers offer. See [Codecs](/guides/codecs).

## ice_failed

ICE could not find, or lost, a working path between the peers.

**Where it surfaces.** In two places:

- **Before the answer.** `AnswerAsync` and `OfferAsync` throw it when every port in `Ports` is in use, with a message that names the range, such as `No free UDP port in 50000-50099 on 0.0.0.0.`; and when gathering finds no local candidate within `GatheringTimeout`, with the message `No local ICE candidate was gathered; with relay-only, check the TURN server.` Through the endpoint, `POST /offer` returns 500.
- **On a running call.** When connectivity checks find no working candidate pair, within 16 seconds or as soon as every pair has failed after the peer ended its candidates, or ICE consent on the connected path expires, the call sets `Failure` to `IceFailed` and moves to `Failed`. `WaitForConnectedAsync` throws if the call had not yet connected. The host ends the failed call with `CallEnd.Failed`, cancels the handler's token, and removes the call.

**Causes.**

- `Ports` is too small for the calls running at once, or other programs hold its ports.
- With `IcePolicy = IceGatheringPolicy.RelayOnly`, the TURN server is unreachable or refuses the credentials, so no relay candidate exists.
- The server advertises an address the browser cannot reach, such as a private address behind NAT or inside a container.
- UDP between the peers is blocked.
- After connecting, the browser closed the tab without hanging up, or lost its network, and consent expired.

**Fix.** Set `AdvertisedAddress` to the address the browser can reach, add a STUN or TURN server in `IceServers` (a `stun:` entry helps only behind a NAT that keeps one mapping per socket), or open the UDP ports. Widen `Ports`, or lower `MaxCalls` so extra callers get `busy` instead. See [Network Scenarios](/guides/network-scenarios) and [TURN And Relay](/guides/turn-and-relay). On a running call, the browser can recover with an ICE restart; see [Restart And Recovery](/guides/restart-and-recovery).

## dtls_failed

The secure channel could not be set up.

**Where it surfaces.** On a running call. After ICE connects, a failed DTLS-SRTP handshake or certificate fingerprint check sets `Failure` to `DtlsFailed`, moves the call to `Failed`, and makes `WaitForConnectedAsync` throw. The endpoint never returns it over HTTP; the `POST` that started the call has already answered 200. On a [`WebRtcPeerConnection`](/reference/peer-connection) of your own, the same causes fail the connection with `WebRtcPeerConnectionFailure.DtlsFailed`, and `WaitForConnectedAsync` throws a `WebRtcPeerConnectionException` carrying it.

**Causes.** The peer's certificate does not match the `a=fingerprint` in its SDP. The tests reach this reason by replacing the fingerprint in an answer with one from another certificate. Anything that rewrites the SDP between the peers can do the same.

**Fix.** Carry SDP between the peers byte for byte. If you set `WebRtcCallOptions.Certificate`, use the same certificate the description was written with. See [Securing](/concepts/securing).

## renegotiation_rejected

A later offer asked a running call to change something it cannot.

**Where it surfaces.** `WebRtcCall.RenegotiateAsync` throws it. Through the endpoint, a `POST /offer` whose `pc_id` names a live call returns 400. The call keeps running as before.

**Causes.** The offer changes the audio codec being sent, after the call connected. The message reads `The offer changes the sending codec, which needs a new call.`

**Fix.** Start a fresh call instead: post the offer from a new `RTCPeerConnection` with `restart_pc: true` and the same `pc_id`, or with no `pc_id`. See [Signaling API](/reference/signaling-api#how-the-endpoint-routes-a-post).

## invalid_state

The operation does not fit the call's current state.

**Where it surfaces.**

- `RenegotiateAsync` throws it before the first exchange of descriptions, or when the call has ended. Through the endpoint, a `POST /offer` that renegotiates such a call returns 409.
- `AcceptAnswerAsync` throws it when no offer is waiting for an answer, for example on a second answer.
- `WaitForConnectedAsync` throws it when the call was disposed before it connected. `State` is `Closed` and `Failure` stays null.
- `OfferAsync` and `AnswerAsync` throw it if the local description could not be written or applied.
- `WebRtcCallEndpoint.HandleOfferAsync` throws it once the endpoint or its host is stopped; through the endpoint, a `POST /offer` then returns 409.
- `CallHost.AdmitAsync` throws it for an id the host already runs. Through the endpoint, a `POST /offer` with `restart_pc: true` whose `pc_id` names a call another endpoint on the same host runs returns 409.

**Causes.** A renegotiation or ICE restart sent before the first offer was answered, a duplicate answer, a call ended while something still waited on it, or two signaling front ends using the same call id.

**Fix.** Renegotiate only after the first exchange of descriptions. Accept one answer per offer. When `WaitForConnectedAsync` throws `invalid_state` because the call was hung up or disposed, treat it as a normal end. Give each front end ids that do not collide; `WebRtcCall.NewId()` returns a fresh `pc_` id.

## unknown_call

The request named a call the endpoint does not have.

**Where it surfaces.** `WebRtcCallEndpoint.HandleOfferAsync` throws it for a `pc_id` it does not know without `restart_pc: true`. An endpoint knows only the calls it admitted, not calls another endpoint on the same host runs. `HandleCandidatesAsync` and `HandleHangUpAsync` throw it for any unknown `pc_id`. Through the endpoint, `POST`, `PATCH`, and `DELETE /offer` return 404.

**Causes.** The call ended: its handler returned, it failed, it closed, or the server restarted. The host removes such calls. A typo in `pc_id`, or a request sent to a different endpoint mapping, gives the same result.

**Fix.** Post a fresh offer with `restart_pc: true` and the same `pc_id`, which answers a new call under that id. The TypeScript client does this on its own when an ICE restart gets `unknown_call`. For a `DELETE`, treat `unknown_call` as success: the call is already over, and the TypeScript client's `close()` ignores it.

## busy

The host already runs as many calls as it allows.

**Where it surfaces.** `CallHost.AdmitAsync` throws it for a new call when `CallHostOptions.MaxCalls` is set and that many calls are running. It refuses before the call is created, so no ports are opened for the refused offer. Through the endpoint, `POST /offer` returns 409. The message reads `A call is already in progress.` when `MaxCalls` is 1, and `The host already runs {max} calls.` otherwise, with the limit in place of `{max}`. A renegotiation of a running call is never `busy`, and neither is a `restart_pc` offer that replaces it. The limit counts every call on the host, whichever endpoint admitted it. `ICallDialer.DialAsync`, `SipEndpoint.PlaceCallAsync`, and `TwilioCarrier.DialAsync` throw it before anything is sent when the host is full.

**Causes.** A second browser, or a second tab, calls while the host is full. A call whose handler has not returned still counts.

**Fix.** Tell the caller to try later, or raise or remove `MaxCalls`. See [CallHost](/reference/call-host).

## invalid_request

The body is not signaling JSON.

**Where it surfaces.** From the WebRTC routes `MapCalls` maps, before the endpoint sees the request, and from `HandleHangUpAsync` for an empty `pc_id`. `POST`, `PATCH`, and `DELETE /offer` return 400 when the body is not valid JSON, is empty, or lacks a required member: `sdp` for a `POST`, `pc_id` or `candidates` for a `PATCH`, `pc_id` for a `DELETE`. A `DELETE` whose `pc_id` is empty gets it too. The `detail` starts with `The request body is not valid signaling JSON:`.

**Causes.** A hand-written client that sends a different shape, form data instead of JSON, or an empty body. The tests send `{not json`, `{"type":"offer"}`, and an empty string, and get this reason.

**Fix.** Send the shapes in the [Signaling API](/reference/signaling-api) as JSON.

## media_timeout

No media arrived from the peer for the call's media timeout.

**Where it surfaces.** On a running call, as `call.Failure`, from a call kind derived from `RtpCall` whose transport has `RtpTransportOptions.Inactivity` and passes `TransportAlertHandler` as `Alert`. A [`SipCall`](/reference/sip-call) has a media timeout by default (30 s for the first packet, 15 s between packets, suspended while either side holds) and ends with BYE `Reason: Q.850;cause=102`. `WebRtcCall` and `LiveKitCall` set no media timeout: RTP silence is normal there, and a gone browser ends through ICE consent with `ice_failed` instead. An `RtpTransport` or [SIP media](/guides/sip-media) reports the same condition as `RtpTransportAlert.MediaTimeout` through `Alert`, without failing anything. Never an HTTP refusal; the contract lists it so a client knows every reason.

**Causes.** The peer hung up without signaling it, crashed, or lost its network; a NAT or firewall dropped the media path; or the peer sends to an address that does not reach this side.

**Fix.** End the call and its signaling. If it happens on calls that should be alive, check that the peer's media reaches the advertised address and port, and see [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat).

## remote_busy

The party called is busy.

**Where it surfaces.** On a placed call that does not connect, through SIP or a carrier, as `call.Failure`; `WaitForConnectedAsync` throws it. Never an HTTP refusal.

**Causes.** The far end answered SIP 486 Busy Here or 600 Busy Everywhere, a gateway reported Q.850 cause 17 (user busy), or Twilio's status callback reported `busy`. Some trunks also answer 486 when an account's channel limit is reached.

**Fix.** Tell the application's user the line is busy, or retry later. Do not confuse it with `busy`, which means this host refused a call because it is full.

## no_answer

Nobody answered.

**Where it surfaces.** On a placed call that does not connect, through SIP or a carrier, as `call.Failure`. Never an HTTP refusal.

**Causes.** The ringing timeout passed with no answer, or the far end answered SIP 408 Request Timeout or 480 Temporarily Unavailable, or a gateway reported Q.850 cause 18 (no user responding) or 19 (no answer from user). Through a carrier: Twilio's status callback reported `no-answer`, or a dialed call saw neither its media stream nor a final status within its ringing timeout plus 30 seconds.

**Fix.** Retry later or try another number. A longer ringing timeout helps when the called party needs more time to pick up.

## declined

The called party or its network refused the call.

**Where it surfaces.** On a placed call that does not connect, through SIP or a carrier, as `call.Failure`. Never an HTTP refusal.

**Causes.** Twilio's status callback reported `canceled`, or the far end answered SIP 603 Decline, 403 Forbidden, or a 6xx other than 600 and 604, or a gateway reported Q.850 cause 21 (call rejected). Trunks answer 403 when the caller ID is not one the account owns or has verified, or when the account may not call the destination.

**Fix.** Check the caller ID and the trunk's permissions for the destination. When the person called declined, do not retry at once.

## not_found

The number or address does not exist.

**Where it surfaces.** On an outgoing SIP call that does not connect, as `call.Failure`. Never an HTTP refusal.

**Causes.** The far end answered SIP 404 Not Found, 410 Gone, 484 Address Incomplete, 485 Ambiguous, or 604 Does Not Exist Anywhere, or a gateway reported Q.850 cause 1 (unallocated number), 22 (number changed), or 28 (invalid number format). A number in the wrong format for the trunk, such as one without the `+` a trunk requires, gives the same result.

**Fix.** Check the number and the format the trunk expects, such as E.164 with a leading `+`.

## unreachable

The call could not be delivered.

**Where it surfaces.** On a placed call that does not connect, through SIP or a carrier, as `call.Failure`. Never an HTTP refusal.

**Causes.** Twilio's status callback reported `failed`; or the destination's host name did not resolve, the transport could not connect, the request timed out with no response at all, the far end answered with a 5xx such as 503 Service Unavailable, or it redirected the call somewhere this side could not follow; or a gateway reported Q.850 cause 27, 34, 38, 41, 42, 47, or 102 (destination out of order, no circuit, network out of order, temporary failure, congestion, resource unavailable, recovery on timer expiry). Trunks also answer 503 when the calls-per-second limit is exceeded.

**Fix.** Check the trunk's address, port, and transport, and that the network reaches it. For a 503, slow the rate of new calls or retry after the `Retry-After` the far end gave.

## authentication_failed

The far end refused this side's credentials.

**Where it surfaces.** On an outgoing SIP call that does not connect, as `call.Failure`. Never an HTTP refusal.

**Causes.** The far end answered SIP 401 Unauthorized or 407 Proxy Authentication Required again after this side answered the challenge with its credentials, or it challenged a call for which this side has no credentials for that realm.

**Fix.** Check the user name, password, and realm configured for the trunk. A trunk that authorizes by source address instead needs this side's public address on its access list.

## not_acceptable

The two sides share no media they both accept.

**Where it surfaces.** On an outgoing SIP call that does not connect, as `call.Failure`, and on a SIP call whose renegotiation removes its audio or offers media it cannot carry. Never an HTTP refusal.

**Causes.** The far end answered SIP 488 Not Acceptable Here, 606 Not Acceptable, 415 Unsupported Media Type, or 406 Not Acceptable, or this side could not use the far end's description: no common codec, or an encryption policy the other side does not meet, such as SRTP required on one side and refused on the other.

**Fix.** Offer a codec the far end supports (PCMU and PCMA work with every trunk), and make the media encryption policy match the far end's.

## connection_lost

The connection to the service that carries the call was lost and could not be recovered. The far end may still be there; the call cannot continue on this side.

**Where it surfaces.** On a LiveKit call, as `call.Failure`. Never an HTTP refusal.

**Causes.**

- The room membership ended without this side leaving it and without the room being deleted or closed: another client joined with the same identity (`DUPLICATE_IDENTITY`), the server disconnected this side for another reason, or a lost session was not recovered within `ReconnectTimeout` (one minute by default). Every call of the room fails this way.
- A call's track could not be published because the server did not answer in time (`PublishTimeout`).
- A call placed through LiveKit SIP could not be bound to its room because the room was left while the call was placed.

**Fix.** Give each instance of the application its own identity (leave `Identity` unset, so each membership gets a generated one), check that the LiveKit server stays reachable, and raise `ReconnectTimeout` when network outages last longer. [LiveKit Rooms](/guides/livekit-rooms#reconnection) describes recovery.

## media_not_supported

The route does not carry a kind of media the call asked for. No dialing route carries video, so a dial request for video fails this way. Browser calls do carry video; see [Video In Browser Calls](/guides/video-in-browser-calls).

**Where it surfaces.** As a `CallException` from `ICallDialer.DialAsync`, from `CallHost` admission, and from each route's dialer, before anything is sent: `CallDialRequest.Media` names a kind that `ICallDialer.Media` does not hold. Never an HTTP refusal from the WebRTC routes; the contract lists it so a client knows every reason.

**Causes.** The request asks for `CallMediaKinds.Video` (or a combination that includes it), or names no media at all (`ArgumentException`, not this reason).

**Fix.** Ask for `CallMediaKinds.Audio`, the default. Check `ICallDialer.Media` or `Call.Media` for what a route carries. See [Call Model](/concepts/call-model#media-kinds).

## media_congested

The RFC 8083 circuit breaker stopped the call's media.

**Where it surfaces.** On a running call, as `call.Failure`, from a call kind derived from `RtpCall` whose transport passes `TransportAlertHandler` as `Alert` (a `SipCall`), where the base `OnTransportAlert` fails the call with this reason when the transport raises `RtpTransportAlert.CircuitBreaker`, and from a `WebRtcCall`, through its peer connection. A [`SipCall`](/reference/sip-call) ends with BYE `Reason: Q.850;cause=42` (switching equipment congestion), also while either side holds the call. A [`WebRtcCall`](/reference/webrtc-call) fails with it when its peer connection raises `CircuitBreakerStopped`, unless the call is already closing. A `LiveKitCall` does not fail with it: the room rejoins on a new peer connection instead. See [Feedback And Congestion Control](/guides/feedback-and-congestion-control#the-circuit-breaker). Never an HTTP refusal.

**Causes.** The breaker trips for one of three reasons (RFC 8083): no RTCP of any kind from the peer for three report intervals, consecutive reports showing the peer received nothing, or a send rate more than ten times what the reported loss and round trip time allow a TCP flow. A transport that cannot cut its rate tenfold (audio at its minimum) stops at once.

**Fix.** Restart on another path, not on the same 5-tuple: a new call on it waits at least the breaker's triggering interval (`RtpCircuitBreakerTrip.TriggeringInterval`). If calls end with it on a healthy network, check that the peer's RTCP reaches this side, because a firewall that drops RTCP trips the first breaker.

## Handle Failures On The Server

Under the default `CallHandlerStart.Connected`, the host's handler runs only for calls that connect. A call that fails before it connects, such as with `ice_failed` or `no_answer`, reaches `CallHostOptions.CallEnded` instead, with `End` and `Failure` set. A call that fails later ends its inbound audio, so the read loop finishes, `End` is `CallEnd.Failed`, and `Failure` holds the reason:

```csharp
using HPD.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(
    async (Call call, CancellationToken ct) =>
    {
        await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))
            call.Audio.Outbound.TryWrite(frame);

        if (call.End == CallEnd.Failed && call.Failure is { } reason)
            Console.WriteLine($"Failed: {reason}");
    },
    options => options with
    {
        CallEnded = call =>
        {
            if (call.Failure is { } reason)
                Console.WriteLine($"Call {call.Id} on {call.Route} ended: {call.End} ({reason})");
        }
    })
.AddWebRtc();

var app = builder.Build();
app.MapCalls();
app.Run();
```

`CallEnded` runs once for every admitted call after it has closed, whether or not its handler ran. The host also logs each end at Information and counts it on `hpd.calls.ended`, tagged with the failure; see [Observability](/guides/observability). Code that places a call learns the outcome from the returned call: `WaitForConnectedAsync` throws a `CallException` with the reason. To watch states as they change, read `ReadStateChangesAsync`; any number of readers can read it at once, and each starts with the current state.

## The Problem Body

A refused request gets an `application/problem+json` body (RFC 9457), the `CallProblem` type:

| Member | Type | Value |
| --- | --- | --- |
| `type` | string | `urn:hpd:realtime-media:` followed by the reason, such as `urn:hpd:realtime-media:unknown_call`. |
| `title` | string | The reason with underscores replaced by spaces, such as `unknown call`. |
| `status` | integer | The HTTP status, from `StatusCodeFor`. |
| `detail` | string or null | The exception message: what went wrong with this request. |
| `reason` | string | The wire name of the `CallFailure`. |

`type`, `title`, `status`, and `reason` are always present. Branch on `reason`; the other members are for people.

This example is the `unknown_call` refusal from the conformance fixtures in `contracts/conformance/signaling.json`:

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{"type": "urn:hpd:realtime-media:unknown_call", "title": "unknown call", "status": 404, "detail": "Refused.", "reason": "unknown_call"}
```

The fixture uses `Refused.` as a placeholder `detail`. The endpoint writes the exception message, such as `No call 'pc_missing'.`

Outside ASP.NET Core, `CallProblem.From(exception)` builds the same body from a `CallException`. See [Other Web Frameworks](/guides/other-web-frameworks).

## In The Browser Client

`@hpd/realtime-media-client` throws, or emits as an `error` event, a `RealtimeMediaError`:

| Member | Type | Value |
| --- | --- | --- |
| `reason` | `CallFailure` or `RealtimeMediaClientReason` | The server's `reason`, or a client-side reason. |
| `status` | `number` or `undefined` | The HTTP status, when a response arrived. |
| `problem` | `unknown` | The parsed problem body, or the raw response text. |
| `message` | `string` | The problem's `detail`, else its `title`, else a sentence naming the HTTP status. |

When the response is a problem body whose `reason` is one of the twenty-one wire names, `reason` is that name. The client also raises these itself:

| Reason | When |
| --- | --- |
| `network` | No `fetch` is available, or the request could not be sent. Errors during reconnection and candidate trickle that are not a `RealtimeMediaError` are also reported as `network`. |
| `unexpected_response` | The refusal is not a problem body, such as a proxy's HTML error page, or its `reason` is one the client does not know. Also when a success response is not JSON, or the browser produced no local description. |
| `media_unavailable` | A microphone, camera, or screen could not be opened (for example, the user denied permission), no capture API exists, or `connect` would offer nothing. |
| `media_not_supported` | The server answered but does not take the audio or video the client asked for. This is also a server reason; the client raises it itself from the answer. |
| `dtmf_unavailable` | `sendDtmf` was called on a call that is closed, sends no audio, or negotiated no telephone-event. |

The client also raises `invalid_state` itself, with no `status`, when you call `restart()` on a closed call.

`RealtimeCall.connect` throws its error. Errors during automatic reconnection and candidate trickle arrive on the `error` event:

```ts
import { RealtimeCall, RealtimeMediaError } from '@hpd/realtime-media-client';

try {
  const call = await RealtimeCall.connect({ endpoint: '/offer' });
  call.on('error', error => console.warn(error.reason, error.status, error.message));
} catch (error) {
  if (error instanceof RealtimeMediaError && error.reason === 'busy') {
    // The server already runs as many calls as it allows.
  } else if (error instanceof RealtimeMediaError && error.reason === 'media_unavailable') {
    // Ask the user to allow the microphone or camera.
  }
}
```

## Related

- [Signaling API](/reference/signaling-api): the requests that produce these refusals.
- [Failures And Errors](/guides/failures-and-errors): responding to each reason in an application.
- [TypeScript Client API](/reference/typescript-client-api): `RealtimeMediaError` and the call's events.
- [ASP.NET Core](/guides/aspnet-core): mapping the endpoint and its problem bodies.
