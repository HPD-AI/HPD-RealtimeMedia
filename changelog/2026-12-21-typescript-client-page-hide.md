# TypeScript Client Hangs Up On Page Hide

On 2026-12-21 `@hpd/realtime-media-client` 0.2.2 started hanging up when its page goes away. Before, a call whose tab closed stayed up on the server until ICE consent lapsed, five to seven seconds later in Chrome, and then ended as a failure rather than a hang-up.

## Why It Changed

**A closed tab is a hang-up.** Chrome does not close a peer connection when it destroys a page, so no DTLS close reaches the server: the automated Chrome interop check measured 4.8 to 6.8 s from closing the tab to the server noticing, by consent, with no end reason. `RealtimeCall.close()` already sent its `DELETE` with `keepalive` so that it survives a page unload, but nothing called it when the page went away. The client now does, on `pagehide`, and the server ends the call within about 100 ms as `RemoteHungUp`.

## Changed Behaviour

| Before | After |
| --- | --- |
| Closing the tab, navigating, or reloading left the call to ICE consent: the server's call ended seconds later as `Failed` (`ice_failed`) | The client hangs up on `pagehide`: it sends `DELETE` with `keepalive` and closes the peer connection without waiting for the reply. The server's call ends as `RemoteHungUp` |
| No option | `RealtimeCallOptions.closeOnPageHide`, default `true` |

## Move Code Across

1. **Nothing to do** for a page that ends its call when it goes away.
2. **A page that keeps a call across `pagehide`** (for example one restored from the back/forward cache with the call still meant to run) sets `closeOnPageHide: false` and manages the page lifecycle itself.
3. **A page that hung up on `pagehide` itself** can drop its handler; keeping it is harmless, since `close()` returns the same promise.

See [`RealtimeCallOptions`](/reference/typescript-client-api#realtimecalloptions).
