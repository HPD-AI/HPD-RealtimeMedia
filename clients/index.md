# Clients

This page shows how a browser client and the server's signaling endpoint fit together, and helps
you choose a client. It is for app developers picking a client and for client authors.

## When To Use This

Read this page before you write the code that places calls. The server side is the same for
every client: a WebRTC route added with `AddWebRtc` and mapped with `MapAudioCalls`, whose
`WebRtcAudioCallEndpoint` admits calls into an `AudioCallHost` that runs your handler. Only the
browser side changes.

## How The Pieces Fit

A client and the server exchange three kinds of HTTP request on one path. Audio never passes
through them:

```text:no-line-numbers
 Browser                              Your ASP.NET Core server
+----------------------+  POST /offer  +----------------------------+
| client               | ------------> | MapAudioCalls              |
|  RealtimeAudioCall,  | <-- answer -- |   |                        |
|  pipecat SmallWebRTC,| PATCH /offer  |   v                        |
|  or your own page    | ------------> | WebRtcAudioCallEndpoint    |
+----------------------+ <--- 204 ---  |   |  one WebRtcAudioCall   |
           ^             DELETE /offer |   v  per new call          |
           |                           | AudioCallHost              |
           |                           |   |                        |
           |                           |   v                        |
           |                           | your handler               |
           |                           +----------------------------+
           |   audio: ICE, DTLS-SRTP, RTP over UDP, peer to peer   ^
           +-------------------------------------------------------+
```

1. The client creates an `RTCPeerConnection`, makes an offer, and posts it to `POST /offer`.
2. The route `MapAudioCalls` mapped reads the JSON and hands it to `WebRtcAudioCallEndpoint`.
3. The endpoint answers with a new `WebRtcAudioCall`, admits it into the `AudioCallHost`, and
   returns the answer SDP and a `pc_id`. The host runs your handler once for the call.
4. The client sends later candidates with `PATCH /offer` and later offers, such as an ICE
   restart, with `POST /offer`. Both carry the `pc_id`.
5. To hang up, the client sends `DELETE /offer` with the `pc_id`. The endpoint ends the call with
   `AudioCallEnd.RemoteHungUp` and answers 204.
6. Audio flows directly between the browser and your server's process, or through a TURN relay
   when one is configured. There is no media server in between.

The exact requests, responses, and refusals are in the [Signaling API](/reference/signaling-api).
Every refusal is an `application/problem+json` body whose `reason` is a
[failure reason](/reference/failure-reasons).

## Choose A Client

| Client | Use it when | Page |
| --- | --- | --- |
| `@hpd/realtime-media-client` | You build a browser page in TypeScript or JavaScript. | [TypeScript Client](/clients/typescript/) |
| pipecat's SmallWebRTC clients | You already use them; the endpoint takes the same JSON shape. | [Pipecat Clients](/clients/pipecat) |
| A plain `RTCPeerConnection` page | You want no dependency, or want to see every step. | [Answer A Browser Call](/getting-started/answer-a-browser-call) |
| A generated client | You need the signaling types in another language. | [Generate A Client](/clients/generate-a-client) |

### The TypeScript Client

`@hpd/realtime-media-client` is the client this repository builds and tests. Besides the offer and
answer, it keeps the `pc_id`, trickles late candidates, restarts ICE with the same call when the
connection drops, replaces a call the server lost, plays the remote audio, reads stats, and turns
refusals into a typed `RealtimeMediaError`. Start with
[Call From The Browser](/getting-started/call-from-the-browser), then read the
[TypeScript Client](/clients/typescript/) page.

### Pipecat's SmallWebRTC Clients

The endpoint's JSON uses pipecat's SmallWebRTC names: `sdp`, `type`, `pc_id`, and `restart_pc`
for offers, and `sdp_mid` and `sdp_mline_index` for candidates. The repository's tests check that
shape, not a pipecat client itself. See [Pipecat Clients](/clients/pipecat).

### A Plain RTCPeerConnection Page

The page in [Answer A Browser Call](/getting-started/answer-a-browser-call) posts one offer and
applies the answer. It does not trickle candidates, restart ICE, or keep the `pc_id` for later
requests. Use it to learn the exchange or as a starting point for your own client.

### A Generated Client

The TypeScript signaling models and operations are generated from the committed OpenAPI contract,
and the same generator is the starting point for other languages. TypeScript is the only target
it implements. It recognizes `python`, `go`, and `csharp` as targets but stops with a message that
those clients are planned. See [Generate A Client](/clients/generate-a-client).

## What Every Client Does

Whatever you choose, a working client:

- Posts the offer SDP as JSON to the endpoint's path, `/offer` unless you mapped another one.
- Keeps the `pc_id` from the answer and sends it with every later offer and candidate request.
- Ends trickled candidates with an empty `candidate` string.
- Sends `DELETE /offer` with the `pc_id` when it hangs up, so the server's call ends at once.
- Branches on the `reason` of a refusal, not on its `title` or `detail`.
- Posts a fresh offer with `restart_pc: true` and the same `pc_id` when the server answers
  `unknown_call` to a call it lost.

## Pitfalls

- **A client that does not hang up.** A client that closes without `DELETE /offer`, such as a
  pipecat client or a tab that was killed, leaves the server's call running until ICE consent
  expires. It then ends as `Failed` with `ice_failed`, and its `End` is `AudioCallEnd.Failed`.
- **One path for every operation.** `POST`, `PATCH`, and `DELETE` always share one path. If you
  map the route at `/calls/offer`, point the client there for all three.
- **The network decides whether audio flows.** Signaling can succeed while ICE finds no path. See
  [Network Scenarios](/guides/network-scenarios).

## Next

- [TypeScript Client](/clients/typescript/): every option, state, and event of the browser client.
- [Signaling API](/reference/signaling-api): the requests every client sends.
- [Generate A Client](/clients/generate-a-client): the contract, the generator, and the
  conformance fixtures.
