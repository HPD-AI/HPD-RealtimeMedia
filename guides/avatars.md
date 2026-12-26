# Avatars

How to send a voice with a picture that moves in step with it, using `call.PlayAsync(audio, video)`. This guide is for developers who render an avatar, or any video that belongs to a sound.

## When To Use This

Use it when a picture must match the audio: a talking head, a lip-synced character, or a slide that changes with a narration. For video that stands alone, write to `call.Video.Outbound` as [Video In Browser Calls](/guides/video-in-browser-calls) shows.

## Say Something With A Face

You give `PlayAsync` two sources: the audio, and the frames. The complete program below plays a two-second tone and a grey picture that pulses. Replace the tone with your voice and `PulsingAvatar` with your renderer.

Create it with `dotnet new web`, add the `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` packages, use this as `Program.cs`, run it, open the address, and click Call:

```csharp
using HPD.Audio.Primitives;
using HPD.Calls;
using HPD.RealtimeMedia;
using HPD.Video.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5226");

// Your renderer goes here.
IAvatarRenderer renderer = new PulsingAvatar();

builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Console.WriteLine("Call connected");
    while (!ct.IsCancellationRequested)
    {
        await SayAsync(call, TimeSpan.FromSeconds(2), ct);
        await Task.Delay(TimeSpan.FromSeconds(1), ct);
    }
})
    .AddWebRtc(webrtc => webrtc with { Calls = webrtc.Calls with { Video = RealtimeMediaDefaults.Video } });

var app = builder.Build();
app.MapGet("/", () => Results.Content(Page, "text/html"));
app.MapCalls();
app.Run();

async Task SayAsync(Call call, TimeSpan length, CancellationToken ct)
{
    // A tone stands in for your text-to-speech voice.
    AudioFormat format = call.Audio.Outbound.PreferredFormat
        ?? new AudioFormat { SampleRate = 48000, ChannelCount = 2, SampleFormat = AudioSampleFormat.Pcm16 };
    await using IAudioSource voice = AudioSources.Tone(330, format, length);

    // The renderer writes here. WriteAsync waits for room, so a fast renderer drops nothing.
    var picture = new BoundedVideoFramePipe(8);
    using var rendering = CancellationTokenSource.CreateLinkedTokenSource(ct);
    Task render = renderer.RenderAsync(length, picture, rendering.Token);
    try
    {
        AudioPlaybackResult result = await call.PlayAsync(voice, picture, ct);
        Console.WriteLine($"played {result.Played.TotalSeconds:F1} s: {result.Outcome}");
    }
    finally
    {
        // The playback does not dispose its sources. Stop the renderer, then free what it left in the pipe.
        rendering.Cancel();
        await picture.DisposeAsync();
        try
        {
            await render;
        }
        catch (OperationCanceledException)
        {
        }
    }
}

// What your renderer needs to do: write frames into the pipe, then complete it.
interface IAvatarRenderer
{
    Task RenderAsync(TimeSpan length, BoundedVideoFramePipe picture, CancellationToken cancellationToken);
}

// A stand-in that runs: a grey picture that gets brighter and darker. Replace it with your renderer.
sealed class PulsingAvatar : IAvatarRenderer
{
    private const int FramesPerSecond = 25;
    private readonly RecyclingVideoFramePool pool = new();

    public async Task RenderAsync(TimeSpan length, BoundedVideoFramePipe picture, CancellationToken cancellationToken)
    {
        var format = new VideoFrameFormat { PixelFormat = VideoPixelFormat.I420, Width = 320, Height = 240 };
        try
        {
            for (int n = 0; n < length.TotalSeconds * FramesPerSecond; n++)
            {
                OwnedVideoFrame rented = pool.Rent(format);
                rented.Frame.Y.Data.Span.Fill((byte)(64 + (n * 8 % 128)));
                rented.Frame.U.Data.Span.Fill(128);
                rented.Frame.V.Data.Span.Fill(128);

                // CaptureTime counts from the first audio sample of this PlayAsync call.
                var frame = new OwnedVideoFrame
                {
                    Frame = rented.Frame with { CaptureTime = TimeSpan.FromSeconds((double)n / FramesPerSecond) },
                    Lease = rented.Lease
                };

                bool taken = false;
                try
                {
                    taken = await picture.WriteAsync(frame, cancellationToken);
                }
                finally
                {
                    if (!taken)
                    {
                        frame.Dispose(); // a frame the pipe did not take is still yours
                    }
                }

                if (!taken)
                {
                    return;
                }
            }
        }
        finally
        {
            picture.Complete();
        }
    }
}

partial class Program
{
    const string Page = """
        <!doctype html>
        <meta charset="utf-8">
        <title>Avatar</title>
        <button id="call">Call</button>
        <video id="remote" autoplay playsinline></video>
        <pre id="log"></pre>
        <script type="module">
        const log = text => document.getElementById('log').textContent += text + '\n';

        document.getElementById('call').onclick = async () => {
          const pc = new RTCPeerConnection();
          pc.onconnectionstatechange = () => log('connection: ' + pc.connectionState);
          // The voice and the camera share one stream, so one element keeps them in step.
          pc.ontrack = event => { document.getElementById('remote').srcObject = event.streams[0]; };

          pc.addTransceiver('audio', { direction: 'recvonly' });
          pc.addTransceiver('video', { direction: 'recvonly' });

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
        };
        </script>
        """;
}
```

The page receives the voice and the camera as one media stream, so one `<video>` element plays both in step.

## Capture Times

Each frame's `CaptureTime` says where in the audio it belongs, counted from the first audio sample of this `PlayAsync` call. At 25 frames per second, frame 50 has 2 s. It is not a clock time, and each `PlayAsync` call starts again at zero.

| Frame | What happens |
| --- | --- |
| On time | It leaves when its audio sample leaves, and both carry matching times. |
| Several are due at once | Only the newest is sent. |
| The first has no `CaptureTime` | `PlayAsync` throws `ArgumentException`: at once when the frame is ready at the start, otherwise after the voice has played. |
| A later one has no `CaptureTime` | It is skipped. |

The audio never waits for the picture. A renderer that is late shows the last picture while the voice goes on.

## How A Playback Ends

| Event | Result |
| --- | --- |
| The video source ends first | The last picture stays until the audio ends. |
| The audio source ends first | The playback ends. |
| `Audio.ClearAsync`, your token, or the call ending | Both stop. |
| `Audio.PauseAsync` | Both pause, and `Audio.Resume` goes on with both. |
| The video source fails | The audio plays out, then `PlayAsync` throws the source's exception. |

The result is the same `AudioPlaybackResult` as for audio alone. Only one `PlayAsync` runs at a time on a call. While it runs, frames you write to `call.Video.Outbound` are taken and dropped.

`PlayAsync` disposes each frame it reads. It does not dispose your sources. At the end it cancels the pending video read and waits up to 100 ms for it. So stop your renderer and dispose your pipe in a `finally`, as the program does.

## A Renderer That Runs Ahead

A renderer usually produces frames faster than they play. `BoundedVideoFramePipe.WriteAsync` waits for room, so nothing is dropped and memory stays bounded. It returns false when the pipe is completed or disposed, and then the frame is still yours. `TryWrite` does not wait: it drops the oldest frame.

`ReadAsync` of your own `IVideoSource` must not block the calling thread.

## When The Call Cannot Carry One Side

| The call sends | What happens |
| --- | --- |
| Audio and video | Both play. |
| Audio only | The audio plays, and frames are read and disposed. |
| Video only | The picture runs by the machine's clock, and the result reports nothing played. |
| Neither | `PlayAsync` throws `CallException` with `InvalidState`. |

So the same code serves a page that asked for video and a page that did not.

## Options

| Setting | Default | Effect |
| --- | --- | --- |
| `RtpVideoOptions.Send.MaxFrameRate` | 30 | Frames beyond it are dropped before the encoder. |
| `RtpVideoOptions.MaxBitrate` | null | A ceiling on the video sent. |
| The pipe's capacity | you choose | How far the renderer runs ahead. |

`RtpVideoOptions.Send.PlayoutDelay`, the camera's, must be null: setting it throws `ArgumentException`.

## Accuracy

Over RTP, a frame is sent when the packet of its audio sample is sent. A browser plays the voice and the camera of one stream in step. Lip sync is verified in Chromium only.

## Pitfalls

### The Picture Starts Late

The first frame should be ready when you call `PlayAsync`. A renderer that needs a second to start leaves the voice talking to a blank picture for that second.

### The Frames Are Disposed Twice

A frame the pipe accepted is the pipe's. Dispose only a frame that `WriteAsync` or `TryWrite` refused.

## Next

- [Video In Browser Calls](/guides/video-in-browser-calls): the camera, the screen, and a bad network.
- [Play Audio](/guides/play-audio): playback without a picture.
- [Video Primitives](/reference/video-primitives): frames, pools, and pipes.
