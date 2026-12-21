# TypeScript Client API

Every export of `@hpd/realtime-media-client`, with its signature as declared in the package's
TypeScript sources.

| Export | Kind | Source | Summary |
| --- | --- | --- | --- |
| `RealtimeCall` | class | hand-written | One audio call to a `WebRtcCallEndpoint`. |
| `RealtimeCallOptions` | interface | hand-written | Options for `RealtimeCall.connect`. |
| `ReconnectPolicy` | interface | hand-written | When and how often to restart ICE after a drop. |
| `RealtimeCallStats` | interface | hand-written | Call quality from `getStats()`. |
| `RealtimeCallState` | type | hand-written | The call's state. |
| `defaultEndpoint` | constant | hand-written | The endpoint path the server maps by default. |
| `RealtimeMediaError` | class | hand-written | A refused or failed signaling request, or a client-side failure. |
| `RealtimeMediaClientReason` | type | hand-written | The client's own failure reasons. |
| `SignalingOptions` | interface | hand-written | Where and how to reach the signaling endpoint. |
| `FetchLike` | type | hand-written | A `fetch`-compatible function. |
| `errorFromResponse` | function | hand-written | Turns a non-success response into a `RealtimeMediaError`. |
| `sendSignaling` | function | hand-written | Sends one signaling request; used by the generated operations. |
| `sendOffer` | function | generated | `POST` an offer. |
| `sendCandidates` | function | generated | `PATCH` trickled candidates. |
| `hangUp` | function | generated | `DELETE` a call by its id. |
| `signalingPath` | constant | generated | The path every operation shares. |
| `WebRtcOfferRequest` | interface | generated | The `POST` body. |
| `WebRtcOfferResponse` | interface | generated | The `POST` answer. |
| `WebRtcCandidateRequest` | interface | generated | The `PATCH` body. |
| `WebRtcHangUpRequest` | interface | generated | The `DELETE` body. |
| `WebRtcCandidate` | interface | generated | One trickled candidate. |
| `CallProblem` | interface | generated | The `application/problem+json` refusal body. |
| `CallFailure` | type | generated | The server's failure reasons. |
| `CallFailureValues` | constant | generated | Every `CallFailure` value, in contract order. |

The hand-written runtime is `src/call.ts` and `src/http.ts`. The generated code is
`src/generated/models.ts` and `src/generated/services.ts`, produced from contract version `3.1.0`. The package is version `0.2.2`.
See [Generate A Client](/clients/generate-a-client).

## RealtimeCall

```ts
export class RealtimeCall {
  static async connect(options: RealtimeCallOptions = {}): Promise<RealtimeCall>;
  get pcId(): string | null;
  get state(): RealtimeCallState;
  get remoteAudio(): MediaStream | null;
  get peerConnection(): RTCPeerConnection;
  on<K extends keyof Events>(event: K, handler: (value: Events[K]) => void): () => void;
  async restart(): Promise<void>;
  async stats(): Promise<RealtimeCallStats>;
  sendDtmf(tones: string, durationMs?: number, gapMs?: number): Promise<void>;
  close(): Promise<void>;
}
```

The constructor is private; create a call with `connect`.

| Member | Description |
| --- | --- |
| `connect(options)` | Opens the microphone (unless `microphone` is `false`), sends the offer, and applies the answer. Resolves with the call, usually in state `connecting`. On failure, closes the call and rejects with the error. |
| `pcId` | The call id from the server, sent with every later request. `null` only before the first answer, which `connect` waits for. |
| `state` | The current `RealtimeCallState`. |
| `remoteAudio` | The remote audio stream, once it arrives; otherwise `null`. |
| `peerConnection` | The underlying `RTCPeerConnection`. After the server lost the call and the client replaced it, this is the new one. |
| `on(event, handler)` | Subscribes to an event and returns the unsubscribe function. Exceptions from `handler` are caught and ignored. |
| `restart()` | Restarts ICE at once and renegotiates the same call. Throws `RealtimeMediaError` with reason `invalid_state` if the call is closed. If the server answers `unknown_call`, replaces the call under the same id with `restart_pc: true`. |
| `stats()` | Reads round-trip time, loss, jitter, packet counts, and the codec from `getStats()`. |
| `sendDtmf(tones, durationMs = 100, gapMs = 70)` | Plays DTMF digits through the audio sender's `RTCDTMFSender` (`insertDTMF`) as RFC 4733 telephone events, which the server reads with `Dtmf.ReadAsync`. Resolves when the browser has played the last tone (or after the expected time plus 2 s). `tones` takes `0` to `9`, `*`, `#`, `A` to `D`, and `,` for a two-second pause; `durationMs` is 40 to 6000 and `gapMs` at least 30. Throws `RangeError` for anything else, and `RealtimeMediaError` with reason `dtmf_unavailable` when the call is closed, has no audio sender with DTMF, or cannot insert DTMF because telephone-event was not negotiated or the call is not sending. These errors are thrown when called, before a promise is returned. See [DTMF](/guides/dtmf#send-digits-from-the-browser). |
| `close()` | Hangs up: sends `DELETE` with the call id (with `keepalive`), then closes the connection, stops a microphone this call opened, and removes the audio element it created. The hang-up is best effort: `unknown_call` and `network` errors are ignored, another refusal is emitted as `error`, at most two seconds are spent waiting for the reply, and the promise never rejects. A call without a `pc_id` sends no hang-up. A second call returns the same promise. Unless `closeOnPageHide` is `false`, the page going away closes the call the same way, without waiting for the reply. |

### Events

`Events` is the call's internal event map; it is not exported.

```ts
type Events = {
  state: RealtimeCallState;
  track: MediaStream;
  error: RealtimeMediaError;
};
```

| Event | Value | Fires when |
| --- | --- | --- |
| `state` | `RealtimeCallState` | The state changes. |
| `track` | `MediaStream` | A remote track arrives. |
| `error` | `RealtimeMediaError` | A trickled-candidate request or an automatic recovery attempt fails. |

Every transition is described in
[The Call Lifecycle](/clients/typescript/#the-call-lifecycle).

## RealtimeCallOptions

```ts
export interface RealtimeCallOptions extends SignalingOptions {
  microphone?: boolean | MediaTrackConstraints | MediaStream;
  iceServers?: RTCIceServer[];
  playback?: boolean | HTMLAudioElement;
  gatheringTimeoutMs?: number;
  reconnect?: ReconnectPolicy | false;
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  closeOnPageHide?: boolean;
}
```

| Member | Default | Description |
| --- | --- | --- |
| `microphone` | `true` | `true` asks for the microphone; constraints or a stream are used as given; `false` only receives. |
| `iceServers` | `[]` | STUN and TURN servers for the browser side. |
| `playback` | `true` | `true` plays the remote audio through a hidden audio element; or pass your own element; `false` leaves it to you. |
| `gatheringTimeoutMs` | `1000` | How long to gather candidates into the offer before sending it; later ones trickle. |
| `reconnect` | the `ReconnectPolicy` defaults | Automatic ICE restart after a drop; `false` turns it off. |
| `closeOnPageHide` | `true` | Hangs up when the page goes away (`pagehide`: the tab closes, the page navigates or reloads), so the server ends the call at once as `RemoteHungUp` instead of when ICE consent lapses seconds later. The hang-up is sent with `keepalive` and the connection closes without waiting for the reply. `false` leaves the page lifecycle to you. |
| `createPeerConnection` | `new RTCPeerConnection(configuration)` | Creates the peer connection; for tests and non-browser runtimes. |
| `getUserMedia` | `navigator.mediaDevices.getUserMedia` | Opens the microphone; for tests and non-browser runtimes. |

It also takes every member of `SignalingOptions`: `endpoint`, `headers`, and `fetch`.

## ReconnectPolicy

```ts
export interface ReconnectPolicy {
  attempts?: number;
  delayMs?: number;
  disconnectedGraceMs?: number;
}
```

| Member | Default | Description |
| --- | --- | --- |
| `attempts` | `3` | Restarts to try per drop before the call fails. |
| `delayMs` | `500` | Wait before each attempt, doubled each time. |
| `disconnectedGraceMs` | `2000` | How long `disconnected` may last before it counts as a drop. |

Members you leave out keep their defaults.

## RealtimeCallStats

```ts
export interface RealtimeCallStats {
  roundTripTime?: number;
  packetsLost?: number;
  jitter?: number;
  packetsReceived?: number;
  packetsSent?: number;
  codec?: string;
}
```

| Member | Read from |
| --- | --- |
| `roundTripTime` | `roundTripTime` of the `remote-inbound-rtp` report |
| `packetsLost` | `packetsLost` of the `inbound-rtp` report |
| `jitter` | `jitter` of the `inbound-rtp` report |
| `packetsReceived` | `packetsReceived` of the `inbound-rtp` report |
| `packetsSent` | `packetsSent` of the `outbound-rtp` report |
| `codec` | `mimeType` of the codec report named by the `inbound-rtp` report's `codecId` |

Reports whose `kind` is not `audio` are skipped. A member is absent when the browser does not
report it.

## RealtimeCallState

```ts
export type RealtimeCallState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';
```

The same names as the server's `CallState`.

| Value | Meaning |
| --- | --- |
| `new` | Not yet negotiated. |
| `connecting` | Negotiating, or restarting ICE after a drop. |
| `connected` | The browser's connection is connected. |
| `disconnected` | The connection dropped; with a reconnect policy, the grace period is running. |
| `failed` | The connection failed and no restart attempts are left, or it failed with `reconnect: false`. |
| `closed` | `close()` was called, or the page went away (`closeOnPageHide`). |

## defaultEndpoint

```ts
export const defaultEndpoint = signalingPath;
```

The endpoint path the server maps by default: `'/offer'`.

## RealtimeMediaError

```ts
export class RealtimeMediaError extends Error {
  readonly reason: CallFailure | RealtimeMediaClientReason;
  readonly status: number | undefined;
  readonly problem: unknown;

  constructor(reason: CallFailure | RealtimeMediaClientReason, message: string, status?: number, problem?: unknown);
}
```

| Member | Description |
| --- | --- |
| `name` | `'RealtimeMediaError'`. |
| `reason` | The server's reason from its problem body, or a client-side reason. |
| `status` | The HTTP status, when a response arrived. |
| `problem` | The parsed problem body, or the raw response text. |
| `message` | The problem's `detail`, else its `title`, else a sentence naming the HTTP status. |

Each reason, and when the client raises its own, is in
[Failure Reasons](/reference/failure-reasons#in-the-browser-client).

## RealtimeMediaClientReason

```ts
export type RealtimeMediaClientReason = 'network' | 'unexpected_response' | 'media_unavailable' | 'dtmf_unavailable';
```

| Value | Meaning |
| --- | --- |
| `network` | No `fetch` is available, or the request could not be sent. |
| `unexpected_response` | The response is not a problem body with a known reason, a success body is not JSON, or the browser produced no local description. |
| `media_unavailable` | No microphone API is available, or the microphone could not be opened. |
| `dtmf_unavailable` | The call cannot send DTMF now: it is closed, only receives, or negotiated no telephone-event. |

## SignalingOptions

```ts
export interface SignalingOptions {
  endpoint?: string;
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  fetch?: FetchLike;
  keepalive?: boolean;
}
```

| Member | Default | Description |
| --- | --- | --- |
| `endpoint` | the operation's path, `'/offer'` | The endpoint URL that takes `POST` offers, `PATCH` candidates, and `DELETE` hang-ups. |
| `headers` | none | Headers for every request, such as authorization; a function is called per request. |
| `fetch` | the global `fetch` | The fetch implementation. |
| `keepalive` | none | When true, passed to `fetch` as `keepalive`, so the request outlives the page. `RealtimeCall.close()` sets it for the hang-up. |

## FetchLike

```ts
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
```

A `fetch`-compatible function. The client passes the endpoint URL and a `RequestInit` with
`method`, `headers`, `body`, and, when given, `signal` and `keepalive`.

## sendOffer

```ts
export function sendOffer(options: SignalingOptions, body: WebRtcOfferRequest, signal?: AbortSignal): Promise<WebRtcOfferResponse>;
```

Answers a new call, or renegotiates the call named by `pc_id`. Sends `POST` to `options.endpoint`
(default `signalingPath`) and resolves with the answer on 200. Any other status throws
`RealtimeMediaError`; the contract lists refusals 400, 404, 409, and 500.

## sendCandidates

```ts
export function sendCandidates(options: SignalingOptions, body: WebRtcCandidateRequest, signal?: AbortSignal): Promise<void>;
```

Adds trickled ICE candidates to the call named by `pc_id`. Sends `PATCH` and resolves on 204. Any
other status throws `RealtimeMediaError`; the contract lists refusals 400 and 404.

## hangUp

```ts
export function hangUp(options: SignalingOptions, body: WebRtcHangUpRequest, signal?: AbortSignal): Promise<void>;
```

Ends the call named by `pc_id`. Sends `DELETE` and resolves on 204, once the server has ended and
removed the call. Any other status throws `RealtimeMediaError`; the contract lists refusals 400
and 404 (`unknown_call` for an id the endpoint does not run). Pass `keepalive: true` in `options`
to send it while the page unloads.

## sendSignaling

```ts
export async function sendSignaling<T>(
  options: SignalingOptions,
  defaultEndpoint: string,
  method: string,
  body: unknown,
  successStatus: number,
  signal?: AbortSignal,
): Promise<T>
```

Sends one request to `options.endpoint ?? defaultEndpoint`, with `body` as JSON and the headers
`Content-Type: application/json` and `Accept: application/json, application/problem+json`,
followed by `options.headers`.

| Outcome | Result |
| --- | --- |
| No `fetch` available | Throws `RealtimeMediaError` with reason `network`. |
| The request cannot be sent | Throws `RealtimeMediaError` with reason `network`; if `signal` is aborted, rethrows the original error. |
| Status is not `successStatus` | Throws the result of `errorFromResponse`. |
| Empty body | Resolves with `undefined`. |
| Body is not JSON | Throws `RealtimeMediaError` with reason `unexpected_response`. |
| Otherwise | Resolves with the parsed body. |

## errorFromResponse

```ts
export function errorFromResponse(status: number, contentType: string | null, body: string): RealtimeMediaError;
```

Turns a non-success response into a typed error. It is pure, so the conformance fixtures can drive
it.

- When `contentType` starts with `application/problem+json` or `application/json` (ignoring
  case), it parses `body` as JSON; if parsing fails, `problem` is the raw text.
- `reason` is the body's `reason` when it is one of `CallFailureValues`; otherwise
  `unexpected_response`.
- `message` is the body's `detail`, else its `title`, else
  `The signaling request failed with HTTP <status>.`

## signalingPath

```ts
export const signalingPath = '/offer';
```

The path every operation shares; the default endpoint.

## WebRtcOfferRequest

```ts
export interface WebRtcOfferRequest {
  sdp: string;
  type?: string;
  pc_id?: string | null;
  restart_pc?: boolean | null;
}
```

| Member | Description |
| --- | --- |
| `sdp` | The offer SDP. |
| `type` | The description type; `offer`. |
| `pc_id` | The call this offer renegotiates, or null for a new call. |
| `restart_pc` | Whether to replace the call with a new one under the same id. |

## WebRtcOfferResponse

```ts
export interface WebRtcOfferResponse {
  sdp: string;
  type?: string;
  pc_id: string;
}
```

| Member | Description |
| --- | --- |
| `sdp` | The answer SDP. |
| `type` | The description type; `answer`. |
| `pc_id` | The call id to send with later offers and candidates. |

## WebRtcCandidateRequest

```ts
export interface WebRtcCandidateRequest {
  pc_id: string;
  candidates: WebRtcCandidate[];
}
```

| Member | Description |
| --- | --- |
| `pc_id` | The call id. |
| `candidates` | The candidates. |

## WebRtcHangUpRequest

```ts
export interface WebRtcHangUpRequest {
  pc_id: string;
}
```

| Member | Description |
| --- | --- |
| `pc_id` | The id of the call to end. |

## WebRtcCandidate

```ts
export interface WebRtcCandidate {
  candidate: string;
  sdp_mid?: string | null;
  sdp_mline_index?: number | null;
}
```

One trickled candidate, as `RTCIceCandidate.toJSON()` gives it in snake case.

| Member | Description |
| --- | --- |
| `candidate` | The `candidate:` line; empty marks the end of candidates. |
| `sdp_mid` | The media id. |
| `sdp_mline_index` | The m-line index. |

## CallProblem

```ts
export interface CallProblem {
  type: string;
  title: string;
  status: number;
  detail?: string | null;
  reason: CallFailure;
}
```

The `application/problem+json` body (RFC 9457) for a refused signaling request. Branch on
`reason`; the other members are for people. Each member's value is described in
[The Problem Body](/reference/failure-reasons#the-problem-body).

## CallFailure

```ts
export type CallFailure =
  | 'offer_rejected'
  | 'answer_rejected'
  | 'no_common_codec'
  | 'ice_failed'
  | 'dtls_failed'
  | 'renegotiation_rejected'
  | 'invalid_state'
  | 'unknown_call'
  | 'busy'
  | 'invalid_request'
  | 'media_timeout'
  | 'remote_busy'
  | 'no_answer'
  | 'declined'
  | 'not_found'
  | 'unreachable'
  | 'authentication_failed'
  | 'not_acceptable'
  | 'connection_lost'
  | 'media_not_supported'
  | 'media_congested';
```

Why a call operation failed: the twenty-one reasons of contract version `3.1.0`. `connection_lost` is a server-side outcome of calls that run through a media service, such as LiveKit rooms, `media_not_supported` of a dial request for a kind of media a route does not carry, and `media_congested` of a call whose media the RFC 8083 circuit breaker stopped; the WebRTC routes never refuse a request with any of them. Each value is described in [Failure Reasons](/reference/failure-reasons).

## CallFailureValues

```ts
export const CallFailureValues = [
  'offer_rejected',
  'answer_rejected',
  'no_common_codec',
  'ice_failed',
  'dtls_failed',
  'renegotiation_rejected',
  'invalid_state',
  'unknown_call',
  'busy',
  'invalid_request',
  'media_timeout',
  'remote_busy',
  'no_answer',
  'declined',
  'not_found',
  'unreachable',
  'authentication_failed',
  'not_acceptable',
  'connection_lost',
  'media_not_supported',
  'media_congested',
] as const;
```

Every `CallFailure` value, in contract order. `errorFromResponse` uses it to decide
whether a problem's `reason` is known.

## Related

- [TypeScript Client](/clients/typescript/): how these pieces behave together, with examples.
- [Failure Reasons](/reference/failure-reasons): every `reason` and how to respond.
- [Signaling API](/reference/signaling-api): the HTTP requests behind `sendOffer` and
  `sendCandidates`.
- [Generate A Client](/clients/generate-a-client): how the generated exports are produced.
