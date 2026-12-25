# Video In Browser Calls

How a browser call carries a camera and a screen share, and how your handler reads and sends video. This guide is for developers who have an audio call working and want to add video.

## When To Use This

Use it when the browser shows you its camera or screen, or when your server sends a picture back. Video is in WebRTC calls from a browser. LiveKit calls and phone calls carry audio only.

For a server that runs its own RTP path, see [Send And Receive Video](/guides/send-and-receive-video).

## Turn Video On

Video is off until the calls of a route have video options. `RealtimeMediaDefaults.Video` uses VP8 through libvpx, which the `HPD-RealtimeMedia` package brings:

```csharp
using HPD.RealtimeMedia;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddCalls(async (call, ct) =>
{
    await call.WaitForEndAsync(ct);
})
    .AddWebRtc(webrtc => webrtc with { Calls = webrtc.Calls with { Video = RealtimeMediaDefaults.Video } });

var app = builder.Build();
app.MapCalls();
app.Run();
```

With configuration instead, set `WebRtc:Video:Enabled` to `true`. If libvpx does not load, the calls have no video, and video sections are rejected.

## Read The Camera And The Screen

`call.Video` is the camera and `call.Screen` is the screen share. Both are never null. Read them as you read audio:

```csharp
using HPD.Calls;
using HPD.Video.Primitives;

static async Task WatchAsync(Call call, CancellationToken ct)
{
    await foreach (OwnedVideoFrame frame in call.Video.ReadAsync(ct))
    {
        using (frame) // the frame is yours: dispose it exactly once
        {
            Console.WriteLine($"{frame.Frame.Format.Width}x{frame.Frame.Format.Height}");
        }
    }
}
```

The loop waits while the page sends no video, and ends when the call ends. One reader at a time: `ReadAsync` and `Video.Inbound` share it, and a second reader throws `InvalidOperationException`. A slow reader loses the oldest frames; `InboundFrameCapacity` (3) sets how many wait.

A received frame is I420 or NV12. `ObservedAt` is its arrival time. `CaptureTime` is when the sender captured it, on the same scale as the audio's: the time since the call connected, by the sender's clock. It is null until the browser's first RTCP report arrives, a few seconds in.

## Send Video

Write frames to `call.Video.Outbound`, or `call.Screen.Outbound`. `TryWrite` never blocks. It takes a borrowed `VideoFrame`, which it copies, or an `OwnedVideoFrame`, which it keeps when it returns true. It returns false when the call has no video or has ended; the frame is then still yours.

While the call cannot send, for example before the page asks for video, only the newest frame is kept. It goes out as a keyframe when sending starts.

To send a voice with a matching picture, use [`call.PlayAsync`](/guides/avatars) instead.

## Turning Video On And Off

The page decides. When it adds, removes, or changes the direction of a video section, the offer is renegotiated, and `call.Video.State` follows:

```csharp
using HPD.Calls;

static async Task ReportAsync(Call call, CancellationToken ct)
{
    await foreach (CallVideoState state in call.Video.ReadStatesAsync(ct))
    {
        Console.WriteLine($"receive: {state.CanReceive}, send: {state.CanSend}, send paused: {state.IsSendPaused}");
    }
}
```

`IsSupported` says whether the route and your options allow video at all, and does not change during a call. Endpoints stay open while video is off. The first frame received after it comes back has `VideoFrameFlags.Discontinuity`.

With the [TypeScript client](/clients/typescript/), use the `camera` option, `setCamera`, and `shareScreen`. The server's video plays in `videoElement` and `screenElement`.

A page with its own `RTCPeerConnection` must follow two rules, because the server tells sections apart by order:

- The first video section is the camera and the second is the screen. A page that shares only its screen adds an `inactive` video transceiver first.
- Turn a camera off by changing the transceiver's `direction`, not with `stop()`.

## A Bad Network

The call splits the bandwidth it finds. The voice has the highest priority, then the screen, then the camera. The [TypeScript client](/clients/typescript/) ranks what the page sends in the same order. A page with its own `RTCPeerConnection` sets it with `sendEncodings: [{ priority: 'medium' }]` for the screen and `'low'` for the camera; without that, Chrome can give the camera more than the screen.

| What happens | Camera | Screen |
| --- | --- | --- |
| The rate drops | The picture gets smaller and keeps its frame rate | The frame rate drops and the picture stays sharp |
| No rate is left | Sending pauses; `State.IsSendPaused` is true | The same |

A paused video needs no new frames from you. `Video.Statistics.Outbound.Encodings[0].QualityLimitation` says what limits the video sent: `None`, `Cpu`, `Bandwidth`, or `Other`.

## Options

`RtpVideoOptions`, set as `WebRtcCallOptions.Video`:

| Option | Default | Effect |
| --- | --- | --- |
| `Codecs` | required | The `IVideoCodecFactory`. |
| `Send`, `ScreenSend` | `new VideoSendOptions()` | How the camera and the screen are sent: `MaxFrameRate` (30), `ContentHint`, `Degradation`, and more. |
| `Playout` | `VideoPlayout.Immediate` | When received frames are delivered. |
| `InboundFrameCapacity` | 3 | Frames that wait for your reader. |
| `MaxBitrate` | null | The most the camera and screen send together, in bit/s. When both are sent, the screen gets two thirds. |

The configuration keys are in the [Configuration Schema](/reference/configuration-schema#webrtc).

`WebRtcCallOptions.OfferAudio` (true) applies when your server makes the offer. False with video options offers video alone.

## What Is Not There

- Video in LiveKit rooms, and video in phone calls.
- Simulcast, and VP9 or AV1. HPD ships VP8. H.264 needs an OpenH264 library you supply.
- Sound from a screen share. A second audio section is answered `inactive`.
- Bridging video between two calls. `AudioBridge` joins audio only.
- Firefox and Safari are not tested. Chromium is.

## Pitfalls

### The Video Loop Never Gets A Frame

Check `call.Video.IsSupported` first: false means the route has no video options or libvpx did not load. Then check `State.CanReceive`: false means the page offers no camera.

### A Page Without Video Options Gets Refused

A video-only page that calls a server without video has nothing the server can take, so the offer is refused with `no_common_codec`.

## Next

- [Avatars](/guides/avatars): send a voice and a picture in step.
- [An Agent That Sees](/guides/agent-that-sees): hand frames to a model.
- [Record Video Calls](/guides/record-video-calls): write audio and video to files.
- [Call](/reference/call#callvideo): every member.
