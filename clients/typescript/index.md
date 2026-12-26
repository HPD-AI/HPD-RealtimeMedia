# TypeScript Client

This page covers everything in `@hpd/realtime-media-client` beyond
[Call From The Browser](/getting-started/call-from-the-browser): every option, camera and screen, the call's states
and events, trickle, recovery, stats, errors, the low-level signaling functions, and testing. It
is for app developers who build the calling page.

## Install

```bash
npm install @hpd/realtime-media-client
```

The package is ES modules only. Its entry point exports the hand-written runtime
(`RealtimeCall`, `RealtimeMediaError`, `sendSignaling`, `errorFromResponse`) and the code
generated from the signaling contract (`sendOffer`, `sendCandidates`, `signalingPath`, and the
models). Every export is listed in the [TypeScript Client API](/reference/typescript-client-api). This page describes version 0.2.2, which speaks signaling contract 3.1.0 and knows its twenty-one failure reasons, `media_congested` among them.

## Connect

`RealtimeCall.connect` opens the microphone, and the camera if you ask for it, creates the peer connection, sends the offer,
and applies the answer:

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect({
  endpoint: '/offer',
  iceServers: [{ urls: 'stun:stun.example.com' }],
  reconnect: { attempts: 5, delayMs: 250 },
});
console.log(call.pcId, call.state);
call.on('state', state => console.log('state', state));
```

The promise resolves once the answer is applied, usually while the state is still `connecting`.
If anything fails before that, `connect` closes what it opened (the peer connection, and a
microphone or camera it opened) and rejects with a `RealtimeMediaError`.

## Options

`RealtimeCallOptions` extends `SignalingOptions`. Every option is optional.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `endpoint` | `string` | `'/offer'` | The URL that takes `POST` offers, `PATCH` candidates, and `DELETE` hang-ups. |
| `headers` | `Record<string, string>` or a function returning one, or a promise of one | none | Headers added to every request, such as authorization. A function is called once per request. |
| `fetch` | `FetchLike` | the global `fetch` | The function that sends each request. |
| `keepalive` | `boolean` | none | Passed to `fetch` as `keepalive` on every request. `close()` sets it for the hang-up whatever you pass. |
| `microphone` | `boolean`, `MediaTrackConstraints`, or `MediaStream` | `true` | `true` asks for the microphone; constraints are passed as `audio`; a stream is sent as given; `false` only receives. |
| `camera` | the same types | `false` | The camera, as `microphone`. |
| `receiveAudio` | `boolean` | `true` | `false` offers no audio section unless there is a microphone, and elements play muted. |
| `receiveVideo` | `boolean` | `false` | Receive the server's camera or avatar, and its screen. |
| `videoElement` | `HTMLVideoElement` | none | Plays the voice and the camera. No audio element is made. |
| `screenElement` | `HTMLVideoElement` | none | Plays the server's screen. |
| `on` | `RealtimeCallHandlers` | none | Handlers subscribed before `connect` does anything. |
| `getDisplayMedia` | `(options?: DisplayMediaStreamOptions) => Promise<MediaStream>` | the browser's | Opens a screen share. |
| `closeOnPageHide` | `boolean` | `true` | Hangs up when the page goes away. |
| `iceServers` | `RTCIceServer[]` | `[]` | STUN and TURN servers for the browser's peer connection. |
| `playback` | `boolean` or `HTMLAudioElement` | `true` | `true` plays remote audio through a hidden `<audio>` element the call creates; an element is used instead; `false` leaves playback to you. |
| `gatheringTimeoutMs` | `number` | `1000` | How long to gather candidates into the offer before sending it. Later candidates trickle. |
| `reconnect` | `ReconnectPolicy` or `false` | `{ attempts: 3, delayMs: 500, disconnectedGraceMs: 2000 }` | Automatic ICE restart after a drop. `false` turns it off. |
| `reconnect.attempts` | `number` | `3` | Restarts to try per drop before the call fails. |
| `reconnect.delayMs` | `number` | `500` | Wait before each attempt, doubled each time: 500, 1000, then 2000 ms by default. |
| `reconnect.disconnectedGraceMs` | `number` | `2000` | How long `disconnected` may last before it counts as a drop. |
| `createPeerConnection` | `(configuration: RTCConfiguration) => RTCPeerConnection` | `new RTCPeerConnection(configuration)` | Creates each peer connection. For tests and non-browser runtimes. |
| `getUserMedia` | `(constraints: MediaStreamConstraints) => Promise<MediaStream>` | `navigator.mediaDevices.getUserMedia` | Opens the microphone and camera. For tests and non-browser runtimes. |

A `reconnect` object you pass is merged over the defaults, so `{ attempts: 5 }` keeps the default
`delayMs` and `disconnectedGraceMs`.

### Headers

Pass a function when the value changes, such as a token that expires. It is awaited before each
`POST`, `PATCH`, and `DELETE`:

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

async function currentToken(): Promise<string> {
  return 'token-from-your-auth-code';
}

const call = await RealtimeCall.connect({
  endpoint: '/offer',
  headers: async () => ({ Authorization: `Bearer ${await currentToken()}` }),
});
```

Every request also carries `Content-Type: application/json` and
`Accept: application/json, application/problem+json`. Your headers are applied after these, so a
header with the same name replaces them.

### Microphone

- `true`: the call opens the microphone with `{ audio: true }` and stops its tracks on `close()`.
- `MediaTrackConstraints`: the call opens it with `{ audio: constraints }` and stops it on
  `close()`.
- A `MediaStream`: the call sends its audio tracks and never stops them. You own the stream.
- `false`: the call sends no voice. It offers a receive-only audio section unless `receiveAudio` is `false` too.

If no microphone API exists, or opening the microphone fails (for example, the user denies
permission), `connect` rejects with reason `media_unavailable`.

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const microphone = await navigator.mediaDevices.getUserMedia({
  audio: { echoCancellation: true, noiseSuppression: true },
});
const call = await RealtimeCall.connect({ microphone });
// The call never stops this stream; stop it yourself after close().
await call.close();
microphone.getTracks().forEach(track => track.stop());
```

### Camera And Screen

The server accepts video only when it enables it; see [Video In Browser Calls](/guides/video-in-browser-calls).

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const videoElement = document.querySelector<HTMLVideoElement>('#remote')!;
const selfView = document.querySelector<HTMLVideoElement>('#self')!;
const call = await RealtimeCall.connect({
  camera: true,
  receiveVideo: true,
  videoElement,
  on: {
    local: ({ kind, stream }) => {
      if (kind === 'video') selfView.srcObject = stream;
    },
  },
});
document.querySelector('#camera')!.addEventListener('click', () => void call.setCamera(!call.localCamera));
document.querySelector('#share')!.addEventListener('click', () =>
  void (call.localScreen ? call.stopScreenShare() : call.shareScreen()));
```

- `setCamera(value)` and `setMicrophone(value)` take what the options take. Off stops the track, so the camera light goes out. A stream you passed in is detached, never stopped. `true` opens what was used last.
- `shareScreen()` must be called from a click. `stopScreenShare()` ends it, as does the browser's "Stop sharing".
- Capture starts in the call that asks for it. Each promise resolves when the server has the newest state. If turning something on fails, its track is stopped and the promise rejects.
- When the server rejects video, the call goes on as audio: the camera or screen is stopped, `videoRefused` is true, `error` raises `media_not_supported`, and `setCamera(true)` and `shareScreen()` reject with it. `audioRefused` is the same for audio. When the answer rejects everything, `connect` rejects.

### Playback

When the server's voice arrives, the call sets it as the `srcObject` of an audio element and calls
`play()`, ignoring a refusal. With `playback: true` it creates a hidden, `autoplay` element and
appends it to `document.body`. With your own element, it uses that one. Playback is skipped when
`playback` is `false` or no `document` exists.

With `videoElement` or `screenElement`, those elements play. A browser may refuse to play without a click: the `playback` event says `'blocked'`; call `startPlayback()` from a click, and it says `'playing'`.

`close()` removes an element the call created, and clears `srcObject` on either kind. The source
notes that Chrome feeds remote WebRTC audio into Web Audio only while a media element plays it, so
keep an element playing if you route the stream through an `AudioContext`.

## The Call Lifecycle

`call.state` is a `RealtimeCallState`, with the same names as the server's
`CallState`: `new`, `connecting`, `connected`, `disconnected`, `failed`, and `closed`.
The `state` event fires once per change; setting the same state twice fires nothing.

With the default reconnect policy:

```text:no-line-numbers
              connect()               browser: connected
  new ----------------------> connecting ------------------> connected
                                ^    ^                          |   ^
                  browser:      |    |                 browser: |   | browser:
                  failed        |    | grace expires   disconn. |   | connected
                                |    |                          v   |
                                |    +------------------- disconnected
                                +--- from connected or disconnected

  no attempt left at a drop ---> failed
  close() from any state ------> closed
```

### Every Transition

| Trigger | New state | Notes |
| --- | --- | --- |
| `connect()` creates the peer connection | `connecting` | Before the offer is sent. Listeners cannot see this change, because `on` is available only after `connect` resolves; read `call.state`. |
| The browser's `connectionState` becomes `connected` | `connected` | Resets the attempt count to `reconnect.attempts` and cancels a pending grace timer. |
| `connectionState` becomes `disconnected` | `disconnected` | Starts the grace timer (`disconnectedGraceMs`). If the browser reports `connected` first, the timer is cancelled and nothing restarts. |
| The grace timer expires | `connecting`, or `failed` | Starts a recovery attempt; `failed` if no attempts are left. |
| `connectionState` becomes `failed` | `connecting`, or `failed` | Cancels the grace timer and starts a recovery attempt at once. The browser's own `failed` is not reported while attempts remain. |
| `connectionState` becomes `new` or `connecting` | the same name | Usually no event, since the call is already `connecting`. |
| A recovery attempt's offer is refused or cannot be sent | `failed` when none are left | Emits `error`, then starts the next attempt. |
| `restart()` | unchanged | The browser's `connectionState` drives later changes. If the server lost the call, the replacement peer connection sets `connecting`. |
| `close()` | `closed` | From any state, after the hang-up request is answered or two seconds pass. Also happens inside a `connect` that fails, before it rejects. |

Changes from a peer connection the call has replaced, or after `close()`, are ignored.

With `reconnect: false`, the state follows the browser's `connectionState` directly: `disconnected`
and `failed` are reported as they are, no timer runs, and nothing restarts. A browser can move from
`disconnected` back to `connected` on its own.

A `failed` call is not closed. It still holds what it opened and its audio element. Call
`close()` to release them.

## Events

`on(event, handler)` subscribes and returns a function that unsubscribes. An exception thrown by a
handler is caught and ignored, so it cannot break the call.

| Event | Value | Fires when |
| --- | --- | --- |
| `state` | `RealtimeCallState` | The state changes. Never twice in a row with the same value. |
| `track` | `{ kind, stream \| null }` | The server's `audio`, `video`, or `screen` media first arrives, and with `null` when the server stops sending on it. The stream is also in `remoteAudio`, `remoteVideo`, or `remoteScreen`. |
| `local` | `{ kind, stream \| null }` | What this side captures changes. |
| `playback` | `'blocked'` or `'playing'` | The browser refused to play, or plays. |
| `error` | `RealtimeMediaError` | A `PATCH` with trickled candidates fails, an automatic recovery attempt fails, or the server refuses the hang-up with a reason other than `unknown_call`. Not for errors that `connect` or `restart` throw. |

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect({ playback: false });
const stopWatching = call.on('track', ({ kind, stream }) => {
  if (kind !== 'audio') return;
  const element = document.querySelector<HTMLAudioElement>('#remote')!;
  element.srcObject = stream;
  void element.play();
});
call.on('error', error => console.warn(error.reason, error.status, error.message));
// later
stopWatching();
```

Errors that are not a `RealtimeMediaError` are wrapped in one with reason `network` before they
reach the `error` event.

## Candidates And Trickle

The client sends as many candidates as it can inside the offer, then trickles the rest:

1. After creating the offer, it waits until ICE gathering completes or `gatheringTimeoutMs` passes,
   whichever comes first.
2. It reads the offer SDP. Candidates gathered up to this point are in that SDP and are never trickled.
3. Candidates found while the offer is in flight are queued.
4. Once the answer is applied and the `pc_id` is known, the queue goes out in one `PATCH /offer`.
   Each later candidate is sent as it arrives. Requests are sent one at a time, in order.
5. When gathering ends, the browser's final null candidate is sent as the end marker:
   `{ "candidate": "", "sdp_mid": null, "sdp_mline_index": null }`.

Each candidate is sent as `candidate`, `sdp_mid`, and `sdp_mline_index`. A failed `PATCH` emits
`error`, and its candidates are not resent. Each new offer, such as an ICE restart, starts a fresh
queue.

## Restart And Recovery

### Restart By Hand

`restart()` restarts ICE on the same peer connection and posts a new offer with the same `pc_id`.
It resolves once the answer is applied:

```ts
import { RealtimeCall, RealtimeMediaError } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect();
window.addEventListener('online', async () => {
  try {
    await call.restart();
  } catch (error) {
    if (error instanceof RealtimeMediaError) {
      console.warn('restart refused', error.reason);
    }
  }
});
```

On a closed call, `restart()` throws a `RealtimeMediaError` with reason `invalid_state` and no
`status`. While another negotiation is running, it returns that negotiation's promise instead of
starting a second one.

### Automatic Recovery

When a drop is detected (a `disconnected` state that outlasts the grace period, or `failed`), the
client:

1. Sets `connecting`, then waits `delayMs * 2^n`, where `n` counts the attempts already made for
   this drop.
2. Restarts ICE and posts a new offer with the same `pc_id`.
3. If that offer is refused or cannot be sent, emits `error` and goes back to step 1 with the next
   attempt.
4. When no attempts are left, sets `failed` and stops.

A successful offer leaves the state at `connecting` until the browser reports `connected`, which
resets the attempt count. A drop after that gets the full number of attempts again. A drop while a
recovery is still connecting uses the attempts that are left.

### When The Server Lost The Call

If the call has ended on the server, a restart's offer is refused with `unknown_call`. The client
then starts over under the same id:

1. It creates a new peer connection with the same sections and live tracks, and closes the old one. A camera or microphone it opened that ended meanwhile is opened again; a screen is not, since sharing needs a click. The
   old DTLS session ended with the server's call, so an ICE restart cannot reuse it.
2. It sets `connecting` and posts a fresh offer with the same `pc_id` and `restart_pc: true`.
3. The endpoint answers a new call under that id, so your server handler runs for a new call.

This happens for `restart()` and for automatic recovery alike. `unknown_call` on a trickled
candidate does not trigger it; it arrives on the `error` event. See
[Restart And Recovery](/guides/restart-and-recovery) for the server side.

## Stats

`stats()` reads the peer connection's `getStats()` and returns `{ roundTripTime, audio, video, screen }`. `audio` has `receivedPackets`, `lostPackets`, `droppedPackets`, `sentPackets`, `jitter`, and `codec`. `video` and `screen` each have `inbound` (frames, dropped frames, keyframes, freezes, size, frame rate, bitrate, codec) and `outbound`, with the captured `source` and an `encodings` list of one. Times are in seconds, counters never go back during a call, and `bitrate` is measured between two calls. The fields are in [RealtimeCallStats](/reference/typescript-client-api#realtimecallstats).

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect();
const timer = setInterval(async () => {
  const { roundTripTime, audio, video } = await call.stats();
  console.log({ roundTripTime, lost: audio.lostPackets, jitter: audio.jitter, frames: video.inbound.frames });
}, 5000);
call.on('state', state => {
  if (state === 'closed') clearInterval(timer);
});
```

See [Call Quality](/guides/call-quality) for the server's view of the same call.

## Send DTMF

`sendDtmf(tones, durationMs = 100, gapMs = 70)` plays keypad digits through the audio sender's
`RTCDTMFSender` as RFC 4733 telephone events. The server offers telephone-event beside each codec,
so this works whenever the call sends audio, and the server reads the digits with `Dtmf.ReadAsync`:

```ts
import { RealtimeCall, RealtimeMediaError } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect({ endpoint: '/offer' });
try {
  await call.sendDtmf('1234#'); // resolves after the browser played the last tone
} catch (error) {
  if (error instanceof RealtimeMediaError && error.reason === 'dtmf_unavailable') {
    console.log('this call cannot send DTMF now');
  }
}

export {};
```

`tones` takes `0` to `9`, `*`, `#`, `A` to `D`, and `,` for a two-second pause; `durationMs` is
40 to 6000 and `gapMs` at least 30, or the call throws `RangeError`. It throws `RealtimeMediaError`
with reason `dtmf_unavailable` when the call is closed, only receives, or negotiated no
telephone-event. In Chrome, a 100 ms tone reaches the server as a 120 ms digit, because Chrome
rounds tones up to whole 20 ms packets. Digits the server sends with `Dtmf.SendAsync` are played
by the browser into the remote audio. See [DTMF](/guides/dtmf).

## Hang Up

`close()` hangs up in two steps:

1. It tells the server. When the call has a `pc_id`, it sends `DELETE` to the endpoint with
   `{ "pc_id": ... }`, with `keepalive` set so the request outlives the page, as when `close()`
   runs while the tab unloads. The server ends its call with `CallEnd.RemoteHungUp`, and the
   handler's token is canceled.
2. It closes locally: it cancels a pending grace timer, closes the peer connection, stops what
   the call opened, removes an audio element it created, clears `srcObject` on its
   element, and sets `closed`.

The hang-up is best effort. `close()` waits at most two seconds for the server's reply, then
closes anyway while the request carries on alone. An `unknown_call` refusal (the server already
ended the call) and a request that cannot be sent (`network`) are ignored; any other refusal is
reported through the `error` event. `close()` never rejects because of the hang-up. A call that
never received a `pc_id`, such as one whose offer was refused, sends no hang-up.

Calling `close()` again returns the same promise and sends nothing more.

A page that never calls `close()`, such as a tab that crashed, sends no hang-up. The server's call
then ends when ICE consent expires, about 16 seconds later, as `Failed` with `ice_failed`.

## Errors

Every error the client raises is a `RealtimeMediaError` with `reason`, `status`, `problem`, and
`message`. `reason` is typed `CallFailure | RealtimeMediaClientReason`: the server's
[failure reason](/reference/failure-reasons) from the problem body, or one of the client's own: `network`, `unexpected_response`, `media_unavailable`, or `dtmf_unavailable`. That
page lists what each reason means and when the client raises it.

| Where | How it reaches you |
| --- | --- |
| `connect()` | The promise rejects; the call is already closed. |
| `restart()` | The promise rejects, except `unknown_call`, which the client handles. |
| Trickled candidates | `error` event. |
| The hang-up in `close()` | `error` event, except `unknown_call` and `network`, which are ignored. |
| Automatic recovery | `error` event for each failed attempt, then `failed` when none are left. |
| `sendDtmf()` | Thrown when called: `dtmf_unavailable`, or `RangeError` for bad arguments. |

## Low-Level Signaling Functions

The generated functions send one request each and throw `RealtimeMediaError` on a refusal. Use
them with your own `RTCPeerConnection` when `RealtimeCall` does not fit.

| Function | Request | Success |
| --- | --- | --- |
| `sendOffer(options, body, signal?)` | `POST` with a `WebRtcOfferRequest` | 200; resolves to the `WebRtcOfferResponse` |
| `sendCandidates(options, body, signal?)` | `PATCH` with a `WebRtcCandidateRequest` | 204; resolves to `undefined` |
| `hangUp(options, body, signal?)` | `DELETE` with a `WebRtcHangUpRequest` | 204; resolves to `undefined` |

All three take the same `SignalingOptions` as `connect` (`endpoint`, `headers`, `fetch`,
`keepalive`) and default
the endpoint to `signalingPath`, which is `'/offer'`. Any status other than the success status is
a refusal, even another 2xx. Pass an `AbortSignal` to cancel a request; an aborted request rejects
with the abort error as it is, not wrapped.

```ts
import { hangUp, sendCandidates, sendOffer, signalingPath } from '@hpd/realtime-media-client';
import type { SignalingOptions, WebRtcCandidate } from '@hpd/realtime-media-client';

const options: SignalingOptions = { endpoint: signalingPath };
const pc = new RTCPeerConnection();
const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
microphone.getAudioTracks().forEach(track => pc.addTrack(track, microphone));

let pcId: string | null = null;
let offerSent = false;
const queued: WebRtcCandidate[] = [];

async function flush(): Promise<void> {
  if (!pcId || queued.length === 0) return;
  await sendCandidates(options, { pc_id: pcId, candidates: queued.splice(0) });
}

pc.addEventListener('icecandidate', event => {
  if (!offerSent) return; // still gathering: the candidate goes into the offer
  const c = event.candidate;
  queued.push(c
    ? { candidate: c.candidate, sdp_mid: c.sdpMid, sdp_mline_index: c.sdpMLineIndex }
    : { candidate: '', sdp_mid: null, sdp_mline_index: null });
  void flush();
});

await pc.setLocalDescription(await pc.createOffer());
await new Promise<void>(resolve => {
  setTimeout(resolve, 1000);
  pc.addEventListener('icegatheringstatechange', () => {
    if (pc.iceGatheringState === 'complete') resolve();
  });
});
offerSent = true;

const answer = await sendOffer(
  options,
  { sdp: pc.localDescription!.sdp, type: 'offer', pc_id: null },
  AbortSignal.timeout(10_000),
);
pcId = answer.pc_id;
await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
await flush();

// Later, to hang up: tell the server, then close the peer connection.
async function hangUpCall(): Promise<void> {
  if (pcId) {
    await hangUp({ ...options, keepalive: true }, { pc_id: pcId }).catch(() => undefined);
  }
  pc.close();
  microphone.getTracks().forEach(track => track.stop());
}
```

`errorFromResponse(status, contentType, body)` is the function the client uses to turn a refusal
into a `RealtimeMediaError`. It is pure, so you can use it with your own transport. It parses the
body as JSON when the content type starts with `application/problem+json` or `application/json`.
A `reason` outside the twenty-one known names, or a body that is not a problem, gives
`unexpected_response`:

```ts
import { errorFromResponse } from '@hpd/realtime-media-client';

const error = errorFromResponse(502, 'text/html', '<html>Bad Gateway</html>');
console.log(error.reason, error.status, error.message);
// unexpected_response 502 The signaling request failed with HTTP 502.
```

`sendSignaling` is the shared function behind the three operations. It is exported for the
generated code; prefer `sendOffer`, `sendCandidates`, and `hangUp`.

## Without A Bundler

The `dist` folder is plain ES modules whose imports are relative `.js` paths, so a browser can
load `dist/index.js` directly. Serve the folder from your server and import from its URL, as
[Call From The Browser](/getting-started/call-from-the-browser#without-a-bundler) shows.

## Test Your Own Code

The options `fetch`, `createPeerConnection`, and `getUserMedia` let you run `RealtimeCall`
without a browser, against a scripted peer connection and server. The package's own tests do this
in Node. Their fake, `test/fake-webrtc.mjs` in the client's source folder
`typescript/hpd-realtime-media-client`, is an example to copy: `FakePeerConnection`, `FakeStream`,
`fakeServer`, and `answeringServer`. The `test` folder is not part of the npm package.

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';
import type { FetchLike } from '@hpd/realtime-media-client';

// Your own scripted peer connection, such as a copy of the repository's FakePeerConnection.
declare class FakePeerConnection {
  constructor(configuration: RTCConfiguration);
}

const requests: { method?: string; body: unknown }[] = [];
const fetch: FetchLike = async (_url, init) => {
  requests.push({ method: init.method, body: JSON.parse(String(init.body)) });
  return init.method === 'POST'
    ? new Response(JSON.stringify({ sdp: 'v=0\r\n', type: 'answer', pc_id: 'pc_test' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    : new Response(null, { status: 204 });
};

const call = await RealtimeCall.connect({
  fetch,
  microphone: false,
  gatheringTimeoutMs: 50,
  reconnect: false,
  createPeerConnection: configuration =>
    new FakePeerConnection(configuration) as unknown as RTCPeerConnection,
});
console.log(call.pcId, requests.length); // pc_test 1
```

A fake peer connection needs the members the client uses: `addTransceiver`, `restartIce`,
`createOffer`, `setLocalDescription`, `setRemoteDescription`, `localDescription`,
`iceGatheringState`, `connectionState`, `close`, and `addEventListener` and
`removeEventListener` for the `icecandidate`, `icegatheringstatechange`, and
`connectionstatechange` events. The transceivers it returns give their sender and receiver, with
`getStats` for `stats()`. Dispatch the events to drive the call through its states.

In Node, the client skips playback because there is no `document`. It uses the global
`MediaStream` to check a stream passed as `microphone`, and to wrap a remote track that arrives
without a stream. The package's tests set `globalThis.MediaStream` to their fake stream class.

## Next

- [TypeScript Client API](/reference/typescript-client-api): every export and signature.
- [Restart And Recovery](/guides/restart-and-recovery): ICE restart and lost calls on both sides.
- [Failure Reasons](/reference/failure-reasons): what each `reason` means and how to respond.
- [Signaling API](/reference/signaling-api): the requests the client sends.
