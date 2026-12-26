# TypeScript Client API

Every export of `@hpd/realtime-media-client`, with its signature as declared in the package's
TypeScript sources.

| Export | Kind | Source | Summary |
| --- | --- | --- | --- |
| `RealtimeCall` | class | hand-written | One call to a `WebRtcCallEndpoint`: voice, camera, and screen. |
| `MediaKind`, `MediaRequest`, `MediaEvent` | types | hand-written | The kinds of media, how to ask for one, and a change of one. |
| `PlaybackState`, `RealtimeCallEvents`, `RealtimeCallHandlers` | types | hand-written | The playback state and the events of a call. |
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
`src/generated/models.ts` and `src/generated/services.ts`, produced from contract version `3.1.0`. The package is version `0.2.2`; the changes listed in the [Changelog](/changelog/2026-12-25-browser-video) are not in a release yet.
See [Generate A Client](/clients/generate-a-client).

## RealtimeCall

```ts
export class RealtimeCall {
  static async connect(options: RealtimeCallOptions = {}): Promise<RealtimeCall>;
  get pcId(): string | null;
  get state(): RealtimeCallState;
  get remoteAudio(): MediaStream | null;
  get remoteVideo(): MediaStream | null;
  get remoteScreen(): MediaStream | null;
  get localCamera(): MediaStream | null;
  get localScreen(): MediaStream | null;
  get audioRefused(): boolean;
  get videoRefused(): boolean;
  get peerConnection(): RTCPeerConnection;
  on<K extends keyof RealtimeCallEvents>(event: K, handler: (value: RealtimeCallEvents[K]) => void): () => void;
  setCamera(value: MediaRequest): Promise<void>;
  setMicrophone(value: MediaRequest): Promise<void>;
  shareScreen(): Promise<void>;
  stopScreenShare(): Promise<void>;
  startPlayback(): Promise<void>;
  async restart(): Promise<void>;
  async stats(): Promise<RealtimeCallStats>;
  sendDtmf(tones: string, durationMs?: number, gapMs?: number): Promise<void>;
  close(): Promise<void>;
}
```

The constructor is private; create a call with `connect`.

| Member | Description |
| --- | --- |
| `connect(options)` | Opens what was asked for, sends the offer, and applies the answer. Resolves with the call, usually in state `connecting`. On failure, closes the call and rejects. It rejects at once with `media_unavailable` when nothing would be offered. |
| `pcId` | The call id from the server. `null` only before the first answer. |
| `state` | The current `RealtimeCallState`. |
| `remoteAudio`, `remoteVideo`, `remoteScreen` | The server's voice, camera or avatar, and screen, while it sends them; otherwise `null`. |
| `localCamera`, `localScreen` | What this side captures, for a self view. |
| `audioRefused`, `videoRefused` | True when the server rejected that kind. |
| `peerConnection` | The underlying `RTCPeerConnection`; the new one after the client replaced a lost call. |
| `on(event, handler)` | Subscribes and returns the unsubscribe function. Exceptions from `handler` are caught and ignored. |
| `setCamera(value)`, `setMicrophone(value)` | Turn capture on or off. They take what the option takes. `true` opens what was used last. Off stops the track; a stream you passed in is detached, never stopped. The promise resolves when the server has the newest state; if turning on fails, the track is stopped and it rejects. |
| `shareScreen()`, `stopScreenShare()` | Start and end a screen share. Call `shareScreen` from a click. The browser's own "Stop sharing" ends it too. |
| `startPlayback()` | Plays after the browser refused to, from a click. |
| `restart()` | Restarts ICE and renegotiates the same call. Throws `invalid_state` on a closed call. If the server answers `unknown_call`, replaces the call under the same id with `restart_pc: true`. |
| `stats()` | Reads the call's statistics from `getStats()`. |
| `sendDtmf(tones, durationMs = 100, gapMs = 70)` | Plays DTMF digits through the audio sender as RFC 4733 telephone events. `tones` takes `0` to `9`, `*`, `#`, `A` to `D`, and `,` for a two-second pause; `durationMs` is 40 to 6000 and `gapMs` at least 30, or it throws `RangeError`. Throws `dtmf_unavailable` when the call is closed, sends no audio, or negotiated no telephone-event. See [DTMF](/guides/dtmf#send-digits-from-the-browser). |
| `close()` | Sends `DELETE` with the call id (with `keepalive`), closes the connection, stops what the call opened, and removes elements it created. Best effort, at most two seconds, never rejects. A second call returns the same promise. |

A page with its own `RTCPeerConnection`, instead of this client, must add the camera section before the screen section and turn a camera off by changing `direction`; see [Video In Browser Calls](/guides/video-in-browser-calls#turning-video-on-and-off).

### Events

```ts
export interface RealtimeCallEvents {
  state: RealtimeCallState;
  track: MediaEvent;
  local: MediaEvent;
  playback: PlaybackState;
  error: RealtimeMediaError;
}

export interface MediaEvent {
  kind: MediaKind;            // 'audio' | 'video' | 'screen'
  stream: MediaStream | null;
}
```

| Event | Fires when |
| --- | --- |
| `state` | The state changes. |
| `track` | The server's media of a kind first arrives, and with `stream: null` when the server stops sending on it. A server that only stops writing changes nothing: the last picture stays. |
| `local` | What this side captures changes, also when a camera is unplugged. |
| `playback` | The browser refuses to play without a click (`'blocked'`), or plays (`'playing'`). |
| `error` | A trickled-candidate request or an automatic recovery attempt fails, a hang-up is refused, or the server refuses a kind of media. |

`RealtimeCallHandlers` is the `on` option: an optional handler for each event, subscribed before `connect` does anything.

Every transition is described in
[The Call Lifecycle](/clients/typescript/#the-call-lifecycle).

## RealtimeCallOptions

```ts
export interface RealtimeCallOptions extends SignalingOptions {
  microphone?: MediaRequest;          // boolean | MediaTrackConstraints | MediaStream
  camera?: MediaRequest;
  receiveAudio?: boolean;
  receiveVideo?: boolean;
  videoElement?: HTMLVideoElement;
  screenElement?: HTMLVideoElement;
  playback?: boolean | HTMLAudioElement;
  on?: RealtimeCallHandlers;
  iceServers?: RTCIceServer[];
  gatheringTimeoutMs?: number;
  reconnect?: ReconnectPolicy | false;
  closeOnPageHide?: boolean;
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  getDisplayMedia?: (options?: DisplayMediaStreamOptions) => Promise<MediaStream>;
}
```

| Member | Default | Description |
| --- | --- | --- |
| `microphone` | `true` | `true`, `getUserMedia` constraints, a stream, or `false`. A stream sends its first audio track. |
| `camera` | `false` | The same, for the camera. |
| `receiveAudio` | `true` | `false`: no audio section unless there is a microphone, and elements play muted. Set at `connect`. |
| `receiveVideo` | `false` | Receive the server's camera or avatar, and its screen. Set at `connect`. |
| `videoElement` | none | Plays the voice and the camera. No audio element is made. |
| `screenElement` | none | Plays the server's screen. |
| `playback` | `true` | A hidden audio element, or your own; `false`: the client plays nothing. |
| `on` | none | Event handlers. |
| `iceServers` | `[]` | STUN and TURN servers for the browser side. |
| `gatheringTimeoutMs` | `1000` | How long to gather candidates into the offer; later ones trickle. |
| `reconnect` | the `ReconnectPolicy` defaults | Automatic ICE restart after a drop; `false` turns it off. |
| `closeOnPageHide` | `true` | Hangs up when the page goes away (`pagehide`). |
| `createPeerConnection` | `new RTCPeerConnection(configuration)` | For tests and non-browser runtimes. It must provide transceivers. |
| `getUserMedia`, `getDisplayMedia` | the browser's | For tests and non-browser runtimes. |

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
  roundTripTime?: number;          // seconds
  audio: RealtimeAudioStats;
  video: RealtimeVideoStats;       // the camera, or the server's avatar
  screen: RealtimeVideoStats;
}
```

| Type | Members |
| --- | --- |
| `RealtimeAudioStats` | `receivedPackets`, `lostPackets`, `droppedPackets`, `sentPackets`, `jitter?`, `codec?` |
| `RealtimeVideoStats` | `inbound` (`RealtimeVideoInboundStats`) and `outbound`, with `source` (`RealtimeVideoSourceStats`) and `encodings`, a list of one `RealtimeVideoEncodingStats` |
| `RealtimeVideoInboundStats` | `frames`, `droppedFrames`, `keyFrames`, `freezes`, `totalFreezesDuration`, `width?`, `height?`, `frameRate?`, `bitrate?`, `codec?` |
| `RealtimeVideoSourceStats` | `frames`, `width?`, `height?`, `frameRate?` |
| `RealtimeVideoEncodingStats` | `rid?`, `ssrc?`, `active`, `codec?`, `scalabilityMode?`, `frames`, `keyFrames`, `width?`, `height?`, `bitrate?`, `limitation?` |

Times are in seconds. Counters are totals for the call and never go back. `bitrate` is measured between two `stats()` calls.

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
| `media_unavailable` | A microphone, camera, or screen could not be opened, no capture API exists, or `connect` would offer nothing. |
| `dtmf_unavailable` | The call cannot send DTMF now: it is closed, sends no audio, or negotiated no telephone-event. |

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
