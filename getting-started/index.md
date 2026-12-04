# Getting Started

This section is for .NET developers who want browser or phone voice calls in their app. It says what HPD-RealtimeMedia is, what it needs, and the order to read the Start Here pages.

## What HPD-RealtimeMedia Is

HPD-RealtimeMedia is a WebRTC audio stack for .NET. It answers and places browser-compatible audio calls and gives your code PCM frames in and out.

It has no native WebRTC library and needs no media server. Your ASP.NET Core app is the far end of the call: the browser connects to it directly.

The stack covers what a browser call needs: SDP offer and answer, ICE with STUN and TURN, ICE restart, DTLS-SRTP, RTP and RTCP, and the Opus and G.711 codecs. Each layer below the call is a separate package you can use on its own. Everything is Native AOT-compatible.

It also answers and places phone calls through a carrier such as Twilio, which carries the call's audio to your server over a WebSocket, and it connects any two calls with `AudioBridge`.

It joins LiveKit rooms as a participant too, so a voice agent can talk to everyone in a room, one call per person.

Your code sees one object per call, an `AudioCall`, passed to the handler you give an `AudioCallHost`. You read the caller's audio from `InboundAudio` and write your audio to `OutboundAudio`. Browser calls and phone calls reach the same handler.

## What You Need

- .NET 10 or later.
- A browser with WebRTC. Behavior is verified with Chrome.

## What You Do Not Need

- No account or API key for browser calls. Phone calls need an account with a carrier, such as Twilio.
- No media server or hosted WebRTC service.
- No native WebRTC library. Opus comes from a libopus 1.5.2 build that the packages bundle for `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64`, and `win-x64`. On any other platform the defaults fall back to PCMU.

## The Packages

| Package | Install | What it is for |
| --- | --- | --- |
| `HPD-RealtimeMedia` | `dotnet add package HPD-RealtimeMedia` | The call API with DTLS, Opus (bundled libopus), and G.711 wired in. `RealtimeMediaDefaults.WebRtc` gives ready-made call settings. |
| `HPD-RealtimeMedia.AspNetCore` | `dotnet add package HPD-RealtimeMedia.AspNetCore` | Maps calls into ASP.NET Core: `POST`, `PATCH`, and `DELETE /offer`, refusals as `application/problem+json` with a `reason`, the OpenAPI document clients are generated from, and carrier webhooks and media sockets for phone calls. |
| `HPD-Audio.Carriers.Twilio` | `dotnet add package HPD-Audio.Carriers.Twilio` | Phone calls through Twilio. Only for phone calls. |
| `@hpd/realtime-media-client` | `npm install @hpd/realtime-media-client` | The browser client. It keeps the call id, trickles late candidates, restarts ICE, hangs up on the server, opens the microphone, plays the remote audio, reads stats, and reports refusals as typed errors. |

The server packages are all you need to answer a call. The browser client is optional: any page that speaks the signaling JSON can call the server, including one built on plain `RTCPeerConnection`.

## The Path Through Start Here

1. [Answer A Browser Call](/getting-started/answer-a-browser-call): a server of about 25 lines that answers a call from Chrome and echoes your voice back. Ten minutes.
2. [Call From The Browser](/getting-started/call-from-the-browser): the same call from the browser client, with call states, the microphone, playback, and hanging up.
3. [Work With Audio](/getting-started/work-with-audio): the PCM frames your code reads and writes, their format and timing, and sending your own audio.
4. [Answer A Phone Call](/getting-started/answer-a-phone-call): a server of about 30 lines that answers calls to a Twilio number, echoes the caller, and reads the keys they press.
5. [Join A LiveKit Room](/getting-started/join-a-livekit-room): a worker service that joins a LiveKit room as an agent and echoes each person who joins.
6. [Troubleshooting](/getting-started/troubleshooting): what to check when the browser asks for the microphone and nothing else happens, the call never connects, it connects and stays silent, or a phone webhook gets 403.

## Next

- [Answer A Browser Call](/getting-started/answer-a-browser-call): start here and have a working call in ten minutes.
- [Answer A Phone Call](/getting-started/answer-a-phone-call): if your calls come from phones.
- [How A Call Works](/concepts/how-a-call-works): the layers, packages, and call states on one page, if you want the picture first.
