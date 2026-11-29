# Failure Reasons

Every `AudioCallFailure` value, with its wire name, the HTTP status `MapWebRtcAudioCalls` gives it, where it surfaces, what usually causes it, and how to handle it. This page is for server and client authors who need to branch on a reason.

| C# name | Wire name | HTTP status | Meaning |
| --- | --- | --- | --- |
| `OfferRejected` | `offer_rejected` | 400 | The remote offer could not be parsed or applied. |
| `AnswerRejected` | `answer_rejected` | 400 | The remote answer could not be parsed or applied. |
| `NoCommonCodec` | `no_common_codec` | 400 | The peer offered no audio codec this call accepts. |
| `IceFailed` | `ice_failed` | 500 | ICE found no working candidate pair. |
| `DtlsFailed` | `dtls_failed` | 500 | The DTLS-SRTP handshake or the certificate fingerprint check failed. |
| `RenegotiationRejected` | `renegotiation_rejected` | 400 | A renegotiation asked for something a running call cannot change, such as the sending codec. |
| `InvalidState` | `invalid_state` | 409 | The operation does not fit the call's current state. |
| `UnknownCall` | `unknown_call` | 404 | A request named a call the host does not have. |
| `Busy` | `busy` | 409 | The host already runs as many calls as it allows. |
| `InvalidRequest` | `invalid_request` | 400 | A signaling request was not valid JSON or lacked a required member. |
| `MediaTimeout` | `media_timeout` | 400 | No media arrived from the peer for the call's media timeout; the peer is presumably gone. |

The enum lives in `HPD.Audio.Calls`. The HTTP status comes from `AudioCallProblem.StatusCodeFor`: `unknown_call` is 404, `busy` and `invalid_state` are 409, `ice_failed` and `dtls_failed` are 500, and every other reason is 400.

## Where Each Reason Appears

A reason reaches you in one of three ways:

- **An exception.** A `WebRtcAudioCall`, `WebRtcAudioCallEndpoint`, or `AudioCallHost` method throws `AudioCallException`, whose `Reason` property holds the value.
- **A failed call.** A call that fails after it started connecting sets `call.Failure`, moves `call.State` to `Failed`, and makes `WaitForConnectedAsync` throw an `AudioCallException` with the same reason. `End` becomes `AudioCallEnd.Failed`. Only `ice_failed`, `dtls_failed`, and `media_timeout` arrive this way.
- **An HTTP refusal.** `MapWebRtcAudioCalls` turns an exception from `HandleOfferAsync` or `HandleCandidatesAsync` into an `application/problem+json` response, described in [The Problem Body](#the-problem-body).

| Wire name | HTTP refusal from `MapWebRtcAudioCalls` | On a running call (`call.Failure`) |
| --- | --- | --- |
| `offer_rejected` | `POST` | No |
| `answer_rejected` | Never | No |
| `no_common_codec` | `POST` | No |
| `ice_failed` | `POST`, when every port in `Ports` is in use or no local candidate is gathered | Yes |
| `dtls_failed` | Never | Yes |
| `renegotiation_rejected` | `POST` that renegotiates | No |
| `invalid_state` | `POST` that renegotiates a call not yet connected, or that restarts an id another endpoint runs | No |
| `unknown_call` | `POST`, `PATCH`, and `DELETE` | No |
| `busy` | `POST` | No |
| `invalid_request` | `POST`, `PATCH`, and `DELETE` | No |
| `media_timeout` | Never | Yes, on a call kind that sets a media timeout |

`answer_rejected` belongs to the offering side, which the endpoint never is. `dtls_failed` happens in the background after the answer is sent, so the `POST` that started the call has already returned 200. The OpenAPI contract still lists 500 for `POST` and the problem schema still accepts every reason, so a client can treat all eleven the same way.

## offer_rejected

The offer could not be used.

**Where it surfaces.** `WebRtcAudioCall.AnswerAsync` and `WebRtcAudioCall.RenegotiateAsync` throw it. Through the endpoint, `POST /offer` returns 400.

**Causes.**

- The `type` member of the `POST` body is something other than `offer` (compared without case).
- The `sdp` member is not SDP the call can parse or apply. The tests send `"not sdp"` and get this reason.
- The offer could not be answered for a reason other than codecs.
- A renegotiation offer carries no ICE credentials.

**Fix.** Send the browser's offer unchanged, from `RTCPeerConnection.createOffer()` and `setLocalDescription()`, with `type` set to `offer` or left out. Log `detail` from the problem body; it holds the exception message, such as `Expected an offer, got 'answer'.`

## answer_rejected

The answer to an offer this side made could not be used.

**Where it surfaces.** Only `WebRtcAudioCall.AcceptAnswerAsync` throws it, when you place the call with `WebRtcAudioCall.OfferAsync`. The endpoint never returns it.

**Causes.** The answer is not SDP the call can parse, or it does not match the pending offer. The tests pass `"not sdp"` and get this reason.

**Fix.** Pass the peer's answer SDP exactly as your signaling delivered it. See [Place A Call](/guides/place-a-call).

## no_common_codec

The two sides share no audio codec.

**Where it surfaces.** `WebRtcAudioCall.AnswerAsync` and `RenegotiateAsync` throw it when the offer has no audio section with a codec in `WebRtcAudioCallOptions.Codecs`. `AcceptAnswerAsync` throws it when the negotiated audio has no usable codec. Through the endpoint, `POST /offer` returns 400.

**Causes.** The options list codecs the peer does not offer. For example, `Codecs` holds only PCMA while the peer offers only Opus, or the offer has no audio at all.

**Fix.** Keep a codec both sides support in `Codecs`. `RealtimeMediaDefaults.WebRtc` offers Opus, then PCMU; on a platform without the bundled libopus it falls back to PCMU, which browsers offer. See [Codecs](/guides/codecs).

## ice_failed

ICE could not find, or lost, a working path between the peers.

**Where it surfaces.** In two places:

- **Before the answer.** `AnswerAsync` and `OfferAsync` throw it when every port in `Ports` is in use, with a message that names the range, such as `No free UDP port in 50000-50099 on 0.0.0.0.`; and when gathering finds no local candidate within `GatheringTimeout`, with the message `No local ICE candidate was gathered; with relay-only, check the TURN server.` Through the endpoint, `POST /offer` returns 500.
- **On a running call.** When connectivity checks find no working candidate pair, within 16 seconds or as soon as every pair has failed after the peer ended its candidates, or ICE consent on the connected path expires, the call sets `Failure` to `IceFailed` and moves to `Failed`. `WaitForConnectedAsync` throws if the call had not yet connected. The host ends the failed call with `AudioCallEnd.Failed`, cancels the handler's token, and removes the call.

**Causes.**

- `Ports` is too small for the calls running at once, or other programs hold its ports.
- With `IcePolicy = IceGatheringPolicy.RelayOnly`, the TURN server is unreachable or refuses the credentials, so no relay candidate exists.
- The server advertises an address the browser cannot reach, such as a private address behind NAT or inside a container.
- UDP between the peers is blocked.
- After connecting, the browser closed the tab without hanging up, or lost its network, and consent expired.

**Fix.** Set `AdvertisedAddress` to the address the browser can reach, add a STUN or TURN server in `IceServers` (a `stun:` entry helps only behind a NAT that keeps one mapping per socket), or open the UDP ports. Widen `Ports`, or lower `MaxCalls` so extra callers get `busy` instead. See [Network Scenarios](/guides/network-scenarios) and [TURN And Relay](/guides/turn-and-relay). On a running call, the browser can recover with an ICE restart; see [Restart And Recovery](/guides/restart-and-recovery).

## dtls_failed

The secure channel could not be set up.

**Where it surfaces.** On a running call. After ICE connects, a failed DTLS-SRTP handshake or certificate fingerprint check sets `Failure` to `DtlsFailed`, moves the call to `Failed`, and makes `WaitForConnectedAsync` throw. The endpoint never returns it over HTTP; the `POST` that started the call has already answered 200. If you key an `RtpAudioSession` yourself with `DtlsSrtpKeying`, `RtpAudioSession.StartAsync` throws an `AudioCallException` with this reason.

**Causes.** The peer's certificate does not match the `a=fingerprint` in its SDP. The tests reach this reason by replacing the fingerprint in an answer with one from another certificate. Anything that rewrites the SDP between the peers can do the same.

**Fix.** Carry SDP between the peers byte for byte. If you set `WebRtcAudioCallOptions.Certificate`, use the same certificate the description was written with. See [Securing](/concepts/securing).

## renegotiation_rejected

A later offer asked a connected call to change something it cannot.

**Where it surfaces.** `WebRtcAudioCall.RenegotiateAsync` throws it. Through the endpoint, a `POST /offer` whose `pc_id` names a live call returns 400. The call keeps running as before.

**Causes.** The offer changes the sending codec. The message reads `The offer changes the sending codec, which needs a new call.`

**Fix.** Start a fresh call instead: post the offer from a new `RTCPeerConnection` with `restart_pc: true` and the same `pc_id`, or with no `pc_id`. See [Signaling API](/reference/signaling-api#how-the-endpoint-routes-a-post).

## invalid_state

The operation does not fit the call's current state.

**Where it surfaces.**

- `RenegotiateAsync` throws it when the call has not connected. Through the endpoint, a `POST /offer` that renegotiates such a call returns 409.
- `AcceptAnswerAsync` throws it when no offer is waiting for an answer, for example on a second answer.
- `WaitForConnectedAsync` throws it when the call was disposed before it connected. `State` is `Closed` and `Failure` stays null.
- `OfferAsync` and `AnswerAsync` throw it if the local description could not be written or applied.
- `AudioCallHost.AdmitAsync` throws it for an id the host already runs. Through the endpoint, a `POST /offer` with `restart_pc: true` whose `pc_id` names a call another endpoint on the same host runs returns 409.

**Causes.** A renegotiation or ICE restart sent before the first connection completed, a duplicate answer, a call ended while something still waited on it, or two signaling front ends using the same call id.

**Fix.** Wait for the call to connect before renegotiating. Accept one answer per offer. When `WaitForConnectedAsync` throws `invalid_state` because the call was hung up or disposed, treat it as a normal end. Give each front end ids that do not collide; `WebRtcAudioCall.NewId()` returns a fresh `pc_` id.

## unknown_call

The request named a call the endpoint does not have.

**Where it surfaces.** `WebRtcAudioCallEndpoint.HandleOfferAsync` throws it for a `pc_id` it does not know without `restart_pc: true`. An endpoint knows only the calls it admitted, not calls another endpoint on the same host runs. `HandleCandidatesAsync` and `HandleHangUpAsync` throw it for any unknown `pc_id`. Through the endpoint, `POST`, `PATCH`, and `DELETE /offer` return 404.

**Causes.** The call ended: its handler returned, it failed, it closed, or the server restarted. The host removes such calls. A typo in `pc_id`, or a request sent to a different endpoint mapping, gives the same result.

**Fix.** Post a fresh offer with `restart_pc: true` and the same `pc_id`, which answers a new call under that id. The TypeScript client does this on its own when an ICE restart gets `unknown_call`. For a `DELETE`, treat `unknown_call` as success: the call is already over, and the TypeScript client's `close()` ignores it.

## busy

The host already runs as many calls as it allows.

**Where it surfaces.** `AudioCallHost.AdmitAsync` throws it for a new call when `AudioCallHostOptions.MaxCalls` is set and that many calls are running. It refuses before the call is created, so no ports are opened for the refused offer. Through the endpoint, `POST /offer` returns 409. The message reads `A call is already in progress.` when `MaxCalls` is 1, and `The host already runs {max} calls.` otherwise, with the limit in place of `{max}`. A renegotiation of a running call is never `busy`, and neither is a `restart_pc` offer that replaces it. The limit counts every call on the host, whichever endpoint admitted it.

**Causes.** A second browser, or a second tab, calls while the host is full. A call whose handler has not returned still counts.

**Fix.** Tell the caller to try later, or raise or remove `MaxCalls`. See [AudioCallHost](/reference/audio-call-host).

## invalid_request

The body is not signaling JSON.

**Where it surfaces.** From `MapWebRtcAudioCalls`, before the endpoint sees the request, and from `HandleHangUpAsync` for an empty `pc_id`. `POST`, `PATCH`, and `DELETE /offer` return 400 when the body is not valid JSON, is empty, or lacks a required member: `sdp` for a `POST`, `pc_id` or `candidates` for a `PATCH`, `pc_id` for a `DELETE`. A `DELETE` whose `pc_id` is empty gets it too. The `detail` starts with `The request body is not valid signaling JSON:`.

**Causes.** A hand-written client that sends a different shape, form data instead of JSON, or an empty body. The tests send `{not json`, `{"type":"offer"}`, and an empty string, and get this reason.

**Fix.** Send the shapes in the [Signaling API](/reference/signaling-api) as JSON.

## media_timeout

No media arrived from the peer for the call's media timeout.

**Where it surfaces.** On a running call, as `call.Failure`, from a call kind derived from `RtpAudioCall` that starts its session with `RtpAudioSessionOptions.Inactivity` and passes `SessionAlertHandler` as `Alert`. `WebRtcAudioCall` sets no media timeout; a silent browser ends through ICE consent with `ice_failed` instead. An `RtpAudioSession` or [SIP media](/guides/sip-media) reports the same condition as `RtpSessionAlert.MediaTimeout` through `Alert`, without failing anything. Never an HTTP refusal; the contract lists it so a client knows every reason.

**Causes.** The peer hung up without signaling it, crashed, or lost its network; a NAT or firewall dropped the media path; or the peer sends to an address that does not reach this side.

**Fix.** End the call and its signaling. If it happens on calls that should be alive, check that the peer's media reaches the advertised address and port, and see [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat).

## Handle Failures On The Server

In the host's handler, `WaitForConnectedAsync` throws the reason a call could not connect. A call that fails later ends its inbound audio, so the read loop finishes, `End` is `AudioCallEnd.Failed`, and `Failure` holds the reason:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    try
    {
        await call.WaitForConnectedAsync(ct);
    }
    catch (AudioCallException exception)
    {
        Console.WriteLine($"Not connected: {exception.Reason} ({exception.Message})");
        return;
    }

    while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
    {
        call.OutboundAudio!.TryWrite(read.Frame);
    }

    if (call.End == AudioCallEnd.Failed && call.Failure is { } reason)
    {
        Console.WriteLine($"Failed: {reason}");
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);
```

The read loop does not pass `ct` to `ReadAsync`: the token is cancelled when the call ends, which would throw instead of returning a result with `HasFrame` false. To watch states as they change, read `ReadStateChangesAsync`; any number of readers can read it at once, and each starts with the current state.

## The Problem Body

A refused request gets an `application/problem+json` body (RFC 9457), the `AudioCallProblem` type:

| Member | Type | Value |
| --- | --- | --- |
| `type` | string | `urn:hpd:realtime-media:` followed by the reason, such as `urn:hpd:realtime-media:unknown_call`. |
| `title` | string | The reason with underscores replaced by spaces, such as `unknown call`. |
| `status` | integer | The HTTP status, from `StatusCodeFor`. |
| `detail` | string or null | The exception message: what went wrong with this request. |
| `reason` | string | The wire name of the `AudioCallFailure`. |

`type`, `title`, `status`, and `reason` are always present. Branch on `reason`; the other members are for people.

This example is the `unknown_call` refusal from the conformance fixtures in `contracts/conformance/signaling.json`:

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{"type": "urn:hpd:realtime-media:unknown_call", "title": "unknown call", "status": 404, "detail": "Refused.", "reason": "unknown_call"}
```

The fixture uses `Refused.` as a placeholder `detail`. The endpoint writes the exception message, such as `No call 'pc_missing'.`

Outside ASP.NET Core, `AudioCallProblem.From(exception)` builds the same body from an `AudioCallException`. See [Other Web Frameworks](/guides/other-web-frameworks).

## In The Browser Client

`@hpd/realtime-media-client` throws, or emits as an `error` event, a `RealtimeMediaError`:

| Member | Type | Value |
| --- | --- | --- |
| `reason` | `AudioCallFailure` or `RealtimeMediaClientReason` | The server's `reason`, or a client-side reason. |
| `status` | `number` or `undefined` | The HTTP status, when a response arrived. |
| `problem` | `unknown` | The parsed problem body, or the raw response text. |
| `message` | `string` | The problem's `detail`, else its `title`, else a sentence naming the HTTP status. |

When the response is a problem body whose `reason` is one of the eleven wire names, `reason` is that name. Four reasons come from the client itself:

| Reason | When |
| --- | --- |
| `network` | No `fetch` is available, or the request could not be sent. Errors during reconnection and candidate trickle that are not a `RealtimeMediaError` are also reported as `network`. |
| `unexpected_response` | The refusal is not a problem body, such as a proxy's HTML error page, or its `reason` is one the client does not know. Also when a success response is not JSON, or the browser produced no local description. |
| `media_unavailable` | No microphone API is available, or the microphone could not be opened (for example, the user denied permission). |
| `dtmf_unavailable` | `sendDtmf` was called on a call that is closed, only receives, or negotiated no telephone-event. |

The client also raises `invalid_state` itself, with no `status`, when you call `restart()` on a closed call.

`RealtimeAudioCall.connect` throws its error. Errors during automatic reconnection and candidate trickle arrive on the `error` event:

```ts
import { RealtimeAudioCall, RealtimeMediaError } from '@hpd/realtime-media-client';

try {
  const call = await RealtimeAudioCall.connect({ endpoint: '/offer' });
  call.on('error', error => console.warn(error.reason, error.status, error.message));
} catch (error) {
  if (error instanceof RealtimeMediaError && error.reason === 'busy') {
    // The server already runs as many calls as it allows.
  } else if (error instanceof RealtimeMediaError && error.reason === 'media_unavailable') {
    // Ask the user to allow the microphone.
  }
}
```

## Related

- [Signaling API](/reference/signaling-api): the requests that produce these refusals.
- [Failures And Errors](/guides/failures-and-errors): responding to each reason in an application.
- [TypeScript Client API](/reference/typescript-client-api): `RealtimeMediaError` and the call's events.
- [ASP.NET Core](/guides/aspnet-core): mapping the endpoint and its problem bodies.
