# Call From The Browser

This page replaces the hand-written browser code from
[Answer A Browser Call](/getting-started/answer-a-browser-call) with the
`@hpd/realtime-media-client` package, for app developers building the page that places calls.

## Prerequisites

- The server from [Answer A Browser Call](/getting-started/answer-a-browser-call), running. It
  needs no changes.
- npm, and a bundler that resolves npm packages. To skip the bundler, see
  [Without A Bundler](#without-a-bundler).
- Chrome and a microphone.

## Install The Client

```bash
npm install @hpd/realtime-media-client
```

The package is ES modules only. It exports `RealtimeCall`, `RealtimeMediaError`, and the
generated signaling types.

## Write The Page

The page has two buttons and a status line:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Call</title>
</head>
<body>
  <button id="start">Call</button>
  <button id="hang-up" disabled>Hang up</button>
  <p id="status">idle</p>
  <script type="module" src="call.js"></script>
</body>
</html>
```

`call.js` is what your bundler builds from this `call.ts`:

```ts
import { RealtimeCall, RealtimeMediaError } from '@hpd/realtime-media-client';
import type { RealtimeCallState } from '@hpd/realtime-media-client';

const startButton = document.querySelector<HTMLButtonElement>('#start')!;
const hangUpButton = document.querySelector<HTMLButtonElement>('#hang-up')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;

let call: RealtimeCall | null = null;

function show(state: RealtimeCallState): void {
  status.textContent = state;
  if (state === 'failed' || state === 'closed') {
    startButton.disabled = false;
    hangUpButton.disabled = true;
  }
}

startButton.addEventListener('click', async () => {
  startButton.disabled = true;
  try {
    call = await RealtimeCall.connect({ endpoint: '/offer' });
    show(call.state);
    call.on('state', show);
    call.on('error', error => console.warn(error.reason, error.message));
    console.log('call id', call.pcId);
    hangUpButton.disabled = false;
  } catch (error) {
    startButton.disabled = false;
    if (!(error instanceof RealtimeMediaError)) {
      throw error;
    }
    switch (error.reason) {
      case 'busy':
        status.textContent = 'The server is already on a call.';
        break;
      case 'media_unavailable':
        status.textContent = 'The microphone could not be opened.';
        break;
      default:
        status.textContent = `${error.reason}: ${error.message}`;
    }
  }
});

hangUpButton.addEventListener('click', async () => {
  await call?.close();
  call = null;
});
```

### Without A Bundler

The package's `dist` folder is plain ES modules, so the browser can load it directly. Serve it
from the server, as the test harness does:

```csharp
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(
        Path.Combine(app.Environment.ContentRootPath, "node_modules", "@hpd", "realtime-media-client", "dist")),
    RequestPath = "/client"
});
```

`PhysicalFileProvider` is in `Microsoft.Extensions.FileProviders`. Then write the same code as
plain JavaScript, without the type annotations, inside the page:

```html
<script type="module">
  import { RealtimeCall, RealtimeMediaError } from '/client/index.js';
  // the code from call.ts, without types
</script>
```

## Run It

Start the server with `dotnet run`, open the page on the server's address in Chrome, and click
**Call**. Allow the microphone when Chrome asks.

## You Succeeded If

- The status line shows `connecting`, then `connected`.
- The console logs `call id pc_` followed by 16 hex digits.
- You hear yourself through the server's echo handler.
- **Hang up** moves the status to `closed` and the microphone indicator goes off.

## What Happens

`RealtimeCall.connect` opens the microphone, creates the peer connection, sends the offer
to `POST /offer`, and applies the answer. It resolves once the answer is applied, so the state is
usually `connecting` at that point. That is why the page shows `call.state` before subscribing.

`call.on('state', ...)` reports every change. The names match the server's
`CallState`:

| State | Meaning |
| --- | --- |
| `new` | Not yet negotiated. |
| `connecting` | Negotiating, or restarting ICE after a drop. |
| `connected` | The connection is up and media can flow. |
| `disconnected` | The connection dropped; the client waits before restarting. |
| `failed` | The connection failed and every restart attempt is used up. |
| `closed` | `close()` was called. |

`call.pcId` is the call id the server returned. The client sends it with every later request.

Playback is automatic. When the server's voice arrives, the client attaches it to a hidden
`<audio>` element and plays it. Pass `playback: someAudioElement` to use your own element, or
`playback: false` to handle `call.remoteAudio` (or the `track` event, which gives `{ kind, stream }`) yourself. For camera and screen,
see [Video In Browser Calls](/guides/video-in-browser-calls). Pass
`microphone: false` to receive only.

`close()` hangs up. It first sends `DELETE /offer` with the call id, so the server ends its call
at once with `CallEnd.RemoteHungUp` and the handler's `Audio.Inbound` reports no more frames.
Then it closes the peer connection, stops a microphone the call opened, and removes the audio
element it created. The hang-up is best effort: `close()` waits at most two seconds for the reply
and never rejects because of it.

Refusals throw a `RealtimeMediaError`. Its `reason` is the server's
[failure reason](/reference/failure-reasons), such as `busy` or `unknown_call`, or one of the
client's own: `network`, `unexpected_response`, or `media_unavailable`. `status` holds the HTTP
status and `problem` the parsed problem body. Errors after `connect` resolves, such as a failed
candidate request, arrive on the `error` event.

Compared with the hand-written page, the client also:

- Keeps the call id and sends it with each offer and candidate request.
- Gathers candidates into the offer for up to `gatheringTimeoutMs` (default 1000 ms), then
  trickles later ones through `PATCH /offer`.
- Restarts ICE with the same call id after a drop. `disconnected` counts as a drop after
  `reconnect.disconnectedGraceMs` (default 2000 ms). It makes up to `reconnect.attempts`
  (default 3) restarts per drop, waiting `reconnect.delayMs` (default 500 ms, doubled each
  attempt). `reconnect: false` turns this off. See
  [Restart And Recovery](/guides/restart-and-recovery).
- Reads round-trip time, loss, jitter, packet counts, and the codec with `call.stats()`.

## Troubleshooting

### `media_unavailable` On Connect

The microphone could not be opened: permission was denied, no device exists, or the page has no
microphone API. Allow the microphone in Chrome's site settings and reload, or pass
`microphone: false` to receive only.

### `busy`

The server's `CallHost` was created with `MaxCalls = 1` and a call is already running. The
response is HTTP 409. Hang up the other call, or wait for it to end.

### `unknown_call`

The server does not have the call id: the handler returned, the call failed, or the server
restarted. During an ICE restart the client recovers on its own by replacing the call under the
same id. A trickled candidate for an ended call reports `unknown_call` (HTTP 404) on the `error`
event; start a new call.

### No Sound From The Server

The client calls `play()` on its audio element and ignores a refusal. Start the call from a
click, as the page does, or pass your own `<audio>` element through `playback` and play it
yourself.

## Next

- [Work With Audio](/getting-started/work-with-audio): replace the echo with your own audio.
- [Clients](/clients/): how the client and the endpoint fit together, and other clients.
- [Restart And Recovery](/guides/restart-and-recovery): ICE restart and the reconnect policy in
  detail.
