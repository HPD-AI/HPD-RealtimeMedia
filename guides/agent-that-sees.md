# An Agent That Sees

How to hand frames of the caller's camera or screen to a vision model. This guide is for developers who have a model and want it to look at a browser call.

## When To Use This

Use it when a server has to look at what the caller shows: an assistant that helps with a shared screen, or an agent that answers questions about an object held to the camera. It does not include a model. You supply it.

## The Program

The server reads the camera and the screen, looks at one frame a second, and prints what the model says. `BrightnessModel` stands in for your model so the program runs.

Create it with `dotnet new web`, add the `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` packages, use this as `Program.cs`, run it, open the address, and click one of the buttons:

```csharp
using HPD.Calls;
using HPD.RealtimeMedia;
using HPD.Video.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5225");

// Your model goes here.
IVisionModel model = new BrightnessModel();

builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Console.WriteLine("Call connected");

    // One reader for each video. A video the page never sends just waits until the call ends.
    await Task.WhenAll(Watch(call.Video, "camera"), Watch(call.Screen, "screen"));

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");

    async Task Watch(CallVideo video, string name)
    {
        DateTimeOffset next = DateTimeOffset.MinValue;
        await foreach (OwnedVideoFrame frame in video.ReadAsync(ct))
        {
            // Each frame is yours: dispose it exactly once.
            using (frame)
            {
                // Look at one frame a second. ObservedAt, the arrival time, is on every received frame.
                DateTimeOffset seen = frame.Frame.ObservedAt ?? DateTimeOffset.UtcNow;
                if (seen < next)
                {
                    continue;
                }

                next = seen.AddSeconds(1);
                string answer = await model.DescribeAsync(frame.Frame, ct);
                Console.WriteLine($"{name}: {frame.Frame.Format.Width}x{frame.Frame.Format.Height}, {answer}");
            }
        }
    }
})
    // Video is off unless the calls of the route have video options.
    .AddWebRtc(webrtc => webrtc with { Calls = webrtc.Calls with { Video = RealtimeMediaDefaults.Video } });

var app = builder.Build();
app.MapGet("/", () => Results.Content(Page, "text/html"));
app.MapCalls();
app.Run();

// What your model needs to do. The frame is valid until the returned task completes.
interface IVisionModel
{
    Task<string> DescribeAsync(VideoFrame frame, CancellationToken cancellationToken);
}

// A stand-in that runs: it reports the average brightness. Replace it with your model.
sealed class BrightnessModel : IVisionModel
{
    public Task<string> DescribeAsync(VideoFrame frame, CancellationToken cancellationToken)
    {
        // The Y plane is the brightness. Its rows are Stride bytes apart.
        ReadOnlySpan<byte> luma = frame.Y.Data.Span;
        long sum = 0;
        for (int row = 0; row < frame.Format.Height; row++)
        {
            foreach (byte sample in luma.Slice(row * frame.Y.Stride, frame.Format.Width))
            {
                sum += sample;
            }
        }

        long average = sum / ((long)frame.Format.Width * frame.Format.Height);
        return Task.FromResult($"brightness {average}");
    }
}

partial class Program
{
    const string Page = """
        <!doctype html>
        <meta charset="utf-8">
        <title>An agent that sees</title>
        <button id="camera">Show my camera</button>
        <button id="screen">Show my screen</button>
        <pre id="log"></pre>
        <script type="module">
        const log = text => document.getElementById('log').textContent += text + '\n';

        async function call(source) {
          const pc = new RTCPeerConnection();
          pc.onconnectionstatechange = () => log('connection: ' + pc.connectionState);

          // The first video section is the camera, the second the screen.
          const stream = source === 'camera'
            ? await navigator.mediaDevices.getUserMedia({ video: true })
            : await navigator.mediaDevices.getDisplayMedia({ video: true });
          const [track] = stream.getVideoTracks();
          if (source === 'screen') pc.addTransceiver('video', { direction: 'inactive' });
          pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] });

          await pc.setLocalDescription(await pc.createOffer());
          await new Promise(resolve => {
            if (pc.iceGatheringState === 'complete') return resolve();
            pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && resolve();
            setTimeout(resolve, 1000);
          });

          const response = await fetch('/offer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sdp: pc.localDescription.sdp, type: 'offer', pc_id: null }),
          });
          const body = await response.json();
          if (!response.ok) return log(`refused (${response.status}): ${body.reason}: ${body.detail}`);
          await pc.setRemoteDescription({ type: body.type, sdp: body.sdp });
        }

        document.getElementById('camera').onclick = () => call('camera');
        document.getElementById('screen').onclick = () => call('screen');
        </script>
        """;
}
```

The console prints a line each second, such as:

```text:no-line-numbers
camera: 640x480, brightness 11
camera: 640x480, brightness 38
camera: 640x480, brightness 28
```

## How It Reads

- `call.Video` is the camera and `call.Screen` is the screen share. Each has its own reader.
- A reader waits while the page sends nothing, so reading both costs nothing for the one that is off.
- Every frame is yours. Dispose it exactly once, also the ones you skip.
- A frame's memory is valid only until you dispose it. Await your model inside the `using`, or copy what you keep.

## Which Frames To Look At

A model is slower than video. The program looks at one frame a second by `ObservedAt`, the arrival time, and disposes the rest.

While the model runs, the reader is not reading. The call keeps the newest `InboundFrameCapacity` (3) frames and drops older ones, so the next frame you read is recent. `call.Video.Statistics.Inbound.DroppedFrames` counts the drops.

## A Smaller Picture

A screen share can be large. Scale it before you send it to a model:

```csharp
using HPD.Video.Primitives;

static void ToSmall(VideoFrame source, byte[] buffer)
{
    var format = new VideoFrameFormat { PixelFormat = VideoPixelFormat.I420, Width = 640, Height = 360 };
    VideoFrame small = VideoFrame.CreateContiguous(format, buffer);
    VideoFrameTransform.Scale(new VideoFrameView(source), small);
}
```

`buffer` holds at least `format.ByteLength` bytes. `Scale` does not keep the shape of the picture, so pick a width and height that fit the source.

## The Page Side

The page offers a video section that it only sends. The first video section is the camera, the second the screen, so the screen button adds an `inactive` section first. With the [TypeScript client](/clients/typescript/), `setCamera(true)` and `shareScreen()` do this for you.

This page sends no audio. To talk and show at once, add the microphone, and read `call.Audio` beside the video.

## Options

| Option | Default | Effect |
| --- | --- | --- |
| `RtpVideoOptions.Playout` | `VideoPlayout.Immediate` | Delivers a frame as soon as it can be decoded. Keep it for a model. |
| `RtpVideoOptions.InboundFrameCapacity` | 3 | Frames that wait for your reader. |

## Pitfalls

### The Model Sees An Old Picture

A browser sends a screen share at a low rate when nothing moves. The last frame you got is still what the screen shows.

### Nothing Arrives

`call.Video.IsSupported` false means the server has no video options, or libvpx did not load. See [Video In Browser Calls](/guides/video-in-browser-calls#turn-video-on).

## Next

- [Video In Browser Calls](/guides/video-in-browser-calls): every way video turns on and off.
- [Video Primitives](/reference/video-primitives): pixel formats, planes, and scaling.
- [Record Video Calls](/guides/record-video-calls): keep what the call carried.
