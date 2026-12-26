# Call Model

This page explains the call that every route hands your code: one `Call` type that says who the call is between, what state it is in, and what media it carries, whether it came from a browser, a phone carrier, a SIP trunk, or a LiveKit room. It is for developers who write handlers that should work on any route.

## What Needs Solving

A call has more to it than its audio. It has parties and a route, a state that moves from connecting to closed, a reason it ended, and digits the caller presses. Those facts do not depend on how the call arrived, so a handler that greets a caller, reads a PIN, and hangs up should not change when the call comes from Chrome instead of a phone.

Two things pull against that. The media differs by route: a browser sends Opus over WebRTC, a carrier sends G.711 over a WebSocket, a SIP trunk sends RTP. And the set of media will grow beyond audio. If audio members sit directly on the call, a call that carries no audio, or one that carries audio and video, has no clean place to put its members.

## How HPD-RealtimeMedia Solves It

Every route creates a `Call` (`HPD.Calls`). The call holds what is the same everywhere, and hands the media to two members that group the rest:

```text:no-line-numbers
Call
 +-- Id, Direction, From, To, Route      who and how
 +-- State, Failure, End                 where the call is
 +-- Media            CallMediaKinds     what the call carries
 +-- Audio            CallAudio          frames in, frames out, playback
 +-- Video, Screen    CallVideo          camera and screen frames
 +-- Dtmf             CallDtmf           digits in, digits out
 +-- HangUpAsync, WaitForEndAsync        ending it
```

`Audio`, `Video`, `Screen`, and `Dtmf` are never null. Their endpoints stay open until the call ends, also while the call does not carry that direction: a reader waits, and writes are not sent.

```csharp
using HPD.Audio.Primitives;
using HPD.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Console.WriteLine($"{call.Route} call {call.Id} carries {call.Media}");

    // Digits belong to the call, whatever the route sends them as.
    Task digits = Task.Run(async () =>
    {
        await foreach (DtmfEvent key in call.Dtmf.ReadAsync(ct))
        {
            Console.WriteLine($"key {DtmfDigits.ToChar(key.Digit)} from {key.Source}");
        }
    }, ct);

    // Audio is the call's inbound and outbound frames.
    await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))
    {
        call.Audio.Outbound.TryWrite(frame);
    }

    await digits;
})
.AddWebRtc();

var app = builder.Build();
app.MapCalls();
app.Run();
```

### What Stays On The Call

| Member | Meaning |
| --- | --- |
| `Id`, `Direction`, `From`, `To`, `Route` | Who the call is between and how it arrived. `From` and `To` are `CallParty?`; see [Call Identity](/guides/call-identity). |
| `State`, `Failure`, `End`, `ReadStateChangesAsync`, `WaitForConnectedAsync`, `WaitForEndAsync` | The state, why the call failed or ended, and ways to wait. |
| `HangUpAsync`, `DisposeAsync` | End the call. |
| `Statistics` | `CallStatistics`: the round-trip time, the path's bit rates, and refused packets. |
| `Media` | `CallMediaKinds`: what the call carries. |
| `PlayAsync(audio, video)` | Plays a voice and a picture in step. See [Avatars](/guides/avatars). |
| `Audio`, `Video`, `Screen`, `Dtmf` | The members below. |

### What Is On call.Audio

`CallAudio` holds everything about the call's audio:

| Member | Meaning |
| --- | --- |
| `Inbound`, `Outbound` | The decoded audio from the peer, and the sink for audio to send. |
| `State`, `ReadStatesAsync(ct)` | `CallAudioState`: whether the call can receive and send now, and each change. |
| `ReadAsync(ct)` | Reads the inbound frames until the call ends. |
| `PlayAsync(source)`, `PlayAsync(samples, format)` | Plays audio in real time, resampled to the call's format. |
| `Playback` | What the listener has heard: `Played`, `Queued`, marks, and events. |
| `ClearAsync`, `PauseAsync`, `Resume` | Drop queued audio and report where the cut fell; pause and resume playback. |
| `Statistics` | `AudioStatistics`: `ReceivedPackets`, `DroppedPackets`, and `LostPackets`. |

The call-wide options of the audio are on `CallOptions.Audio` (`CallAudioOptions`): `InboundAudioSink`, `InboundFrameCapacity`, and `DetectInBandDtmf`. [Call Options](/guides/call-options) lists them.

### What Is On call.Video And call.Screen

`Video` is the camera, or your avatar. `Screen` is a screen share. Each is a `CallVideo`:

| Member | Meaning |
| --- | --- |
| `IsSupported` | Whether the route and your options allow video. It does not change during a call. |
| `State`, `ReadStatesAsync(ct)` | `CallVideoState`: what the call can receive and send now, and each change. |
| `ReadAsync(ct)`, `Inbound` | The peer's frames. |
| `Outbound` | The sink for frames to send. |
| `RequestKeyFrame()` | Asks the peer for a keyframe. |
| `Statistics` | `VideoStatistics`: frames, sizes, rates, and what limits the video sent. |

[Video In Browser Calls](/guides/video-in-browser-calls) shows them at work.

### What Is On call.Dtmf

`CallDtmf` holds the call's digits: `ReadAsync` yields the digits the peer presses, `SendAsync` sends digits, and `CanSend` says whether sending works now. DTMF travels as RFC 4733 events, in-band tones, SIP INFO, or LiveKit data, so it is a signal of the call and not a feature of its audio. [DTMF](/guides/dtmf) covers each route.

## Media Kinds

`call.Media` is a `CallMediaKinds` flags value with `None`, `Audio`, and `Video`. A WebRTC call reports the kinds it negotiated, or offers. `SipCall`, `CarrierCall`, and `LiveKitCall` carry `Audio`.

Only browser calls (WebRTC) carry video, and only when the route has video options. See [Video In Browser Calls](/guides/video-in-browser-calls). LiveKit calls and phone calls carry no video: `call.Video.IsSupported` is false.

- `ICallFrontEnd` and `ICallDialer` each have a `Media` property that says what the route's calls carry. The WebRTC route says `Audio | Video` when its calls have video options.
- A `CallDialRequest` has a `Media` property, `Audio` by default. When a request names a kind the route does not carry, `DialAsync` throws a `CallException` with `CallFailure.MediaNotSupported`, and nothing is sent. On the wire the reason is `media_not_supported` (see [Failure Reasons](/reference/failure-reasons)). A request that names no media throws `ArgumentException`.

## Routes

A route is how a call arrives. Each one builds its own `Call` subtype and keeps `Route` as the name:

| Route | Call type | Media path |
| --- | --- | --- |
| `webrtc` | `WebRtcCall` | RTP over an [`RtpTransport`](/reference/rtp-transport) on a peer connection. |
| a carrier name, such as `twilio` | `CarrierCall` | A WebSocket media stream; no RTP. |
| `sip:{trunk}` or `sip` | `SipCall` | RTP over an `RtpTransport` negotiated with SIP. |
| a LiveKit route name | `LiveKitCall` | RTP over an `RtpTransport` on a room's peer connection. |

The three RTP routes derive from `RtpCall`, which holds one `RtpTransport` and the `AudioPipeline` that runs audio on it. Cast to a call kind only for its own members, such as `SipCall.Info` or `CarrierCall.CarrierStatistics`. Code that reads `Audio`, `Dtmf`, `State`, and `HangUpAsync` runs on all of them. Code that reads `Video` also runs on all of them, and waits where there is none. `HPD-Calls` references no RTP or WebRTC package, so a handler library written against `Call` carries none of them.

## Where To Learn More

- [RFC 4733](https://www.rfc-editor.org/rfc/rfc4733): RTP payload for DTMF digits, the way WebRTC and SIP calls carry keys.
- [W3C WebRTC](https://www.w3.org/TR/webrtc/): the transceiver, sender, and receiver model the RTP transport follows.

## Next

- [Call](/reference/call): every member of `Call`, `CallAudio`, and `CallDtmf`.
- [Call Host](/reference/call-host): how handlers start and calls are admitted.
- [Audio Frames](/concepts/audio-frames): the frames `call.Audio` reads and writes.
- [Migrating To 3.0](/guides/migrating-to-3): the old names and where each moved.
