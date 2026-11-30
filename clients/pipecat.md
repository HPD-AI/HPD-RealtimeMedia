# Pipecat Clients

This page explains how pipecat's SmallWebRTC clients relate to the WebRTC routes `MapAudioCalls` maps, and what the
repository does and does not check. It is for developers who already use those clients.

## When To Use This

You have a front end built on pipecat's SmallWebRTC clients and want it to call a .NET server
instead. If you are starting fresh, the [TypeScript Client](/clients/typescript/) is the client
this repository builds and tests.

## The Same JSON Shape

The endpoint's offer and candidate JSON uses the property names of pipecat's SmallWebRTC. The
OpenAPI contract describes its offers and candidates as using "the JSON shape of pipecat's
SmallWebRTC". The hang-up, `DELETE /offer` with `{"pc_id"}`, is the endpoint's own and has no
SmallWebRTC counterpart.

An offer posted to `POST /offer` (the SDP in these examples is shortened):

```json
{"sdp": "v=0\r\n", "type": "offer", "pc_id": null}
```

The answer:

```json
{"sdp": "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n", "type": "answer", "pc_id": "pc_0123456789abcdef"}
```

Trickled candidates sent to `PATCH /offer`, answered with 204 and no body:

```json
{
  "pc_id": "pc_0123456789abcdef",
  "candidates": [
    {"candidate": "candidate:1 1 udp 2122260223 192.0.2.10 50000 typ host", "sdp_mid": "0", "sdp_mline_index": 0},
    {"candidate": "", "sdp_mid": null, "sdp_mline_index": null}
  ]
}
```

So a client that posts this JSON to `/offer` and patches candidates there can reach the endpoint.
Point the client's offer URL at the path you mapped: `/offer` by default, or the route's `Pattern`
or the `webRtcPattern` you passed to `MapAudioCalls`. Every operation always shares that one path.

Every field, the routing of `pc_id` and `restart_pc`, and each refusal are in the
[Signaling API](/reference/signaling-api).

## What Is Tested

The compatibility is by JSON shape. The repository's tests exercise the shape, not a pipecat
client:

- `EndpointJson_UsesPipecatsPropertyNames` reads an offer and a candidate request written with
  pipecat's names into the server's types, and checks the answer serializes as
  `{"sdp":"v=0","type":"answer","pc_id":"pc_1"}`.
- The conformance fixtures in `contracts/conformance/signaling.json` hold the offer, renegotiation,
  `restart_pc`, and candidate bodies. The server's tests read them into its JSON types, and the
  TypeScript client's `sendOffer` and `sendCandidates` send exactly those bodies. See
  [Generate A Client](/clients/generate-a-client#the-conformance-fixtures).

No test runs a pipecat client against the endpoint.

## Pitfalls

- **Refusals.** A refused request gets an `application/problem+json` body whose `reason` is a
  [failure reason](/reference/failure-reasons). How a pipecat client surfaces a non-200 response
  is up to that client; check its behavior for `busy` (409, when the server's `AudioCallHost`
  already runs its `MaxCalls`) and `unknown_call` (404).
- **Audio only.** The endpoint answers each new offer with a `WebRtcAudioCall`. The repository's
  tests do not cover offers that also carry video or data channels.
- **Anything beyond offer, answer, candidates, and hang-up.** `MapAudioCalls` maps only
  `POST`, `PATCH`, and `DELETE` on each WebRTC route's path. A client feature that needs another request is not
  served.
- **Hanging up.** pipecat's clients do not send `DELETE /offer`, so closing one tells the server
  nothing. The server's call ends when ICE consent expires, about 16 seconds later, as `Failed`
  with `ice_failed`. To end it at once, send `DELETE /offer` with the `pc_id` yourself when the
  client closes. See [Signaling API](/reference/signaling-api#delete-offer).

## Next

- [Signaling API](/reference/signaling-api): every field, status, and refusal.
- [Clients](/clients/): how the clients and the endpoint fit together.
- [TypeScript Client](/clients/typescript/): the client this repository builds and tests.
