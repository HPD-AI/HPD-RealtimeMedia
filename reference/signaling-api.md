# Signaling API

The HTTP contract a client uses to start, renegotiate, trickle candidates into, and hang up a call, rendered from the committed OpenAPI 3.1 document `contracts/hpd-realtime-media-v3.json` (contract version `3.1.0`). This page is for client authors and for anyone calling the endpoint without the TypeScript client.

| Method | Path | Operation | Body | Success | Refusals |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/offer` | `SendOffer` | `WebRtcOfferRequest` | 200, `WebRtcOfferResponse` | 400, 404, 409, 500 |
| `PATCH` | `/offer` | `SendCandidates` | `WebRtcCandidateRequest` | 204, no body | 400, 404 |
| `DELETE` | `/offer` | `HangUp` | `WebRtcHangUpRequest` | 204, no body | 400, 404 |

Every operation takes `application/json`. Every refusal is an `application/problem+json` body whose `reason` is a [failure reason](/reference/failure-reasons). The contract defines no other routes.

The offer and candidate JSON follows the shape of pipecat's SmallWebRTC signaling, so a client written for that shape can post to the endpoint. See [Pipecat Clients](/clients/pipecat).

## The Path

`app.MapCalls()` maps the three operations of a route added with `AddWebRtc` at `/offer`. Pass a pattern to put them elsewhere, or give the route its own `Pattern`:

```csharp
app.MapCalls(webRtcPattern: "/calls/offer"); // POST, PATCH, and DELETE /calls/offer
```

The TypeScript client defaults to `/offer`; set its `endpoint` option to match another path. The operations always share one path. See [ASP.NET Core](/guides/aspnet-core).

## POST /offer

Answers a new call, or renegotiates the call named by `pc_id`. The operation ID is `SendOffer`.

### Request

`WebRtcOfferRequest`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sdp` | string | Yes | The offer SDP. |
| `type` | string | No | The description type: `offer`. Defaults to `offer` when left out. Any other value is refused with `offer_rejected`; the comparison ignores case. |
| `pc_id` | string or null | No | The call this offer renegotiates, or null for a new call. |
| `restart_pc` | boolean or null | No | When `true`, replaces the call with a new one under the same id. `false` and null behave the same. |

### Response

200 with `WebRtcOfferResponse`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sdp` | string | Yes | The answer SDP. |
| `type` | string | No | The description type: always `answer`. |
| `pc_id` | string | Yes | The call id to send with later offers and candidates. |

### Refusals

| Status | Reasons |
| --- | --- |
| 400 | `invalid_request`, `offer_rejected`, `no_common_codec`, `renegotiation_rejected` |
| 404 | `unknown_call` |
| 409 | `busy`, `invalid_state` |
| 500 | `ice_failed` |

The contract types every refusal body as the `CallProblem` schema, whose `reason` is the `CallFailure` schema: any of the twenty-one reasons. The reasons above are the ones `POST` produces; the call outcomes such as `remote_busy` and `not_found` belong to outgoing phone calls, `connection_lost` to calls that run through a media service such as LiveKit, `media_not_supported` to dial requests for a media kind a route does not carry, and `media_congested` to calls whose media the circuit breaker stopped; they never come back from this endpoint (see [Failure Reasons](/reference/failure-reasons)). `ice_failed` here means the server could not set up ICE for the call: every port in `Ports` is in use (the `detail` names the range), or it gathered no local ICE candidate, usually because a relay-only call cannot reach its TURN server. ICE and DTLS failures after the answer is sent never come back on the `POST`; they appear on the server's `call.Failure`.

### Example: A New Call

The browser posts its offer with no call id. The SDP in these fixtures is shortened; a real offer carries a full SDP.

```http
POST /offer HTTP/1.1
Content-Type: application/json

{"sdp": "v=0\r\n", "type": "offer", "pc_id": null}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"sdp": "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n", "type": "answer", "pc_id": "pc_0123456789abcdef"}
```

### Example: A Renegotiation

A later offer, such as one after `pc.restartIce()`, carries the call id it was given. This fixture uses an endpoint mapped at `/calls/offer`:

```http
POST /calls/offer HTTP/1.1
Content-Type: application/json

{"sdp": "v=0\r\n", "type": "offer", "pc_id": "pc_0123456789abcdef"}
```

```json
{"sdp": "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n", "type": "answer", "pc_id": "pc_0123456789abcdef"}
```

### Example: Replacing A Lost Call

`restart_pc` answers a new call under the same id, whether or not the server still has the old one:

```http
POST /offer HTTP/1.1
Content-Type: application/json

{"sdp": "v=0\r\n", "type": "offer", "pc_id": "pc_0123456789abcdef", "restart_pc": true}
```

```json
{"sdp": "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n", "type": "answer", "pc_id": "pc_0123456789abcdef"}
```

## How The Endpoint Routes A POST

`WebRtcCallEndpoint.HandleOfferAsync` decides what an offer means, in this order:

1. If `type` is not `offer`, the request is refused with `offer_rejected`.
2. If `pc_id` names a live call and `restart_pc` is not `true`, the offer renegotiates that call. The call answers with `RenegotiateAsync`, and the response carries the same `pc_id`. An offer with new ICE credentials restarts ICE: the call moves to a new path while audio keeps flowing on the old one. Renegotiation is never refused with `busy`.
3. If `pc_id` names a live call and `restart_pc` is `true`, the endpoint ends that call first with `CallEnd.RemoteHungUp`. Its handler's token is cancelled and its inbound audio completes. Then it answers a new call under the same `pc_id`.
4. If `pc_id` names no live call and `restart_pc` is not `true`, the request is refused with `unknown_call`.
5. If `pc_id` names no live call and `restart_pc` is `true`, the endpoint answers a new call under that `pc_id`.
6. If `pc_id` is null, the endpoint answers a new call with a fresh id.

A live call is one this endpoint admitted and its `CallHost` still runs; a call another endpoint on the same host admitted counts as no live call here. The endpoint answers a new call (steps 3, 5, and 6) through `CallHost.AdmitAsync`, which refuses with `busy` when the host already runs `CallHostOptions.MaxCalls` calls, and with `invalid_state` when the host already runs a call under that `pc_id`.

A renegotiation can be refused with `offer_rejected`, `no_common_codec`, `renegotiation_rejected` (the offer changes the sending codec), or `invalid_state` (the call has not connected). A new call can be refused with `busy`, `invalid_state`, `offer_rejected`, `no_common_codec`, or `ice_failed`.

A call stays live until its handler returns, it fails, it closes, or the client hangs up with `DELETE`. The host then removes it, and its `pc_id` gets `unknown_call`.

### The pc_id Format

The endpoint generates ids as `pc_` followed by 16 lowercase hex digits, such as `pc_0123456789abcdef`. Treat the id as opaque. With `restart_pc: true`, the endpoint keeps the `pc_id` the client sent, as given.

## PATCH /offer

Adds trickled ICE candidates to the call named by `pc_id`. The operation ID is `SendCandidates`.

### Request

`WebRtcCandidateRequest`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `pc_id` | string | Yes | The call id. |
| `candidates` | array of `WebRtcCandidate` | Yes | The candidates. |

`WebRtcCandidate`, as `RTCIceCandidate.toJSON()` gives it in snake case:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `candidate` | string | Yes | The `candidate:` line. An empty string marks the end of candidates. |
| `sdp_mid` | string or null | No | The media id. |
| `sdp_mline_index` | integer or null | No | The m-line index. |

The endpoint passes `candidate` and `sdp_mid` to the call. It accepts `sdp_mline_index` but does not use it.

### Response

204 with no body.

### Refusals

| Status | Reasons |
| --- | --- |
| 400 | `invalid_request` |
| 404 | `unknown_call` |

A candidate the server cannot parse, such as an unresolved mDNS name, is ignored rather than refused. The rest of the batch still applies, and the response is still 204.

### Example: Trickled Candidates

```http
PATCH /offer HTTP/1.1
Content-Type: application/json

{
  "pc_id": "pc_0123456789abcdef",
  "candidates": [
    {"candidate": "candidate:1 1 udp 2122260223 192.0.2.10 50000 typ host", "sdp_mid": "0", "sdp_mline_index": 0},
    {"candidate": "", "sdp_mid": null, "sdp_mline_index": null}
  ]
}
```

```http
HTTP/1.1 204 No Content
```

## DELETE /offer

Hangs up the call named by `pc_id`. The operation ID is `HangUp`.

### Request

`WebRtcHangUpRequest`:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `pc_id` | string | Yes | The id of the call to end. |

### Response

204 with no body. `WebRtcCallEndpoint.HandleHangUpAsync` ends the call through its `CallHost` with `CallEnd.RemoteHungUp`, and the response comes back once the host has removed the call. By then the handler's token is canceled, the call is `Closed`, and its inbound audio has completed.

### Refusals

| Status | Reasons |
| --- | --- |
| 400 | `invalid_request` |
| 404 | `unknown_call` |

`invalid_request` covers a body that is not JSON, is empty, lacks `pc_id`, or has an empty `pc_id`. `unknown_call` covers an id this endpoint does not run, including a call that already ended and a call another endpoint on the same host admitted. A client that hangs up treats `unknown_call` as success: the call is over either way.

### Example: Hanging Up

```http
DELETE /offer HTTP/1.1
Content-Type: application/json

{"pc_id": "pc_0123456789abcdef"}
```

```http
HTTP/1.1 204 No Content
```

A hang-up of an unknown call:

```http
DELETE /offer HTTP/1.1
Content-Type: application/json

{"pc_id": "pc_fedcba9876543210"}
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{"type": "urn:hpd:realtime-media:unknown_call", "title": "unknown call", "status": 404, "detail": "Refused.", "reason": "unknown_call"}
```

## Refusal Bodies

A refusal looks like this `unknown_call` fixture:

```json
{"type": "urn:hpd:realtime-media:unknown_call", "title": "unknown call", "status": 404, "detail": "Refused.", "reason": "unknown_call"}
```

`type`, `title`, `status`, and `reason` are required; `detail` may be null. The fixture's `detail` is a placeholder; the server writes the exception message. Every member is described in [The Problem Body](/reference/failure-reasons#the-problem-body).

## The OpenAPI Document

The committed contract is `contracts/hpd-realtime-media-v3.json`, an OpenAPI 3.1 document titled `HPD Realtime Media signaling`, version `3.1.0`. Its component schemas are `WebRtcOfferRequest`, `WebRtcOfferResponse`, `WebRtcCandidateRequest`, `WebRtcCandidate`, `WebRtcHangUpRequest`, `CallFailure`, and `CallProblem`. It names no server; each deployment serves it at its own address.

A server can serve the same document. Set `OpenApi` on the WebRTC route and map it with `MapOpenApi`:

```csharp
builder.Services.AddCalls(handler).AddWebRtc(options => options with { OpenApi = true });
// ...
app.MapCalls();
app.MapOpenApi(); // /openapi/hpd-realtime-media-v3.json
```

The document is named `hpd-realtime-media-v3` and holds only the signaling operations, tagged `WebRtcCalls`. The server's tests check that the served document equals the committed one. Clients are generated from it, and `contracts/conformance/signaling.json` holds the request and refusal fixtures every client runs. See [Generate A Client](/clients/generate-a-client).

## Related

- [Failure Reasons](/reference/failure-reasons): every reason, its status, cause, and fix.
- [Clients](/clients/): the TypeScript client, pipecat's clients, and generated ones.
- [ASP.NET Core](/guides/aspnet-core): `AddWebRtc` and `MapCalls`.
- [WebRtcCallEndpoint](/reference/webrtc-call-endpoint#in-asp-net-core): the routes, `WebRtcRouteOptions`, and the OpenAPI document.
- [Other Web Frameworks](/guides/other-web-frameworks): `HandleOfferAsync`, `HandleCandidatesAsync`, and `HandleHangUpAsync` without ASP.NET Core.
