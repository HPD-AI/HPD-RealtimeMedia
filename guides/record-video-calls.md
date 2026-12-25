# Record Video Calls

How to write a call's audio and video to files that line up. This guide is for developers who keep a copy of a call for review.

## When To Use This

Use it to record what a browser caller says and shows. The library does not write a media container. It gives you frames and their times, and this guide shows how to place them.

## The Program

The program writes the voice to a WAV file and the camera to a Y4M file. Both start when the call connects. Y4M is uncompressed and large. It shows that recording works; for real use, hand the frames to your encoder.

Create it with `dotnet new web`, add the `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` packages, use this as `Program.cs`, run it, open the address, and click Call. Close the tab to end the call. This plain page does not say goodbye, so the server notices some 15 seconds later and the call ends `Failed` with `IceFailed`. To end it at once, send the `DELETE` request for the call, as the [TypeScript client](/clients/typescript/) does.

```csharp
using System.Buffers.Binary;
using System.Text;
using HPD.Audio.Primitives;
using HPD.Calls;
using HPD.RealtimeMedia;
using HPD.Video.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5227");
string folder = Path.GetFullPath("recordings");

builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Directory.CreateDirectory(folder);
    string name = Path.Combine(folder, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}");
    Console.WriteLine("Call connected");

    // Both files start when the call connected, so they line up.
    DateTimeOffset connected = DateTimeOffset.UtcNow;
    await Task.WhenAll(
        RecordAudioAsync(call, connected, name + ".wav"),
        RecordVideoAsync(call, connected, name));

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
})
    .AddWebRtc(webrtc => webrtc with { Calls = webrtc.Calls with { Video = RealtimeMediaDefaults.Video } });

var app = builder.Build();
app.MapGet("/", () => Results.Content(Page, "text/html"));
app.MapCalls();
app.Run();

// Where a frame belongs, in time since the call connected. CaptureTime is the sender's own clock, and is
// the same timeline for audio and video. It is null until the browser's first RTCP report, a few seconds
// in; until then the arrival time places the frame.
static TimeSpan Position(TimeSpan? captureTime, DateTimeOffset? observedAt, DateTimeOffset connected)
{
    TimeSpan at = captureTime ?? (observedAt ?? DateTimeOffset.UtcNow) - connected;
    return at < TimeSpan.Zero ? TimeSpan.Zero : at;
}

// A WAV file of the caller's voice, with silence where nothing arrived.
static async Task RecordAudioAsync(Call call, DateTimeOffset connected, string path)
{
    await using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
    file.Write(new byte[44]); // the header, patched at the end

    AudioFormat format = call.Audio.Inbound.Format;
    int blockAlign = format.ChannelCount * 2;
    long samples = 0;
    await foreach (AudioFrame frame in call.Audio.ReadAsync())
    {
        if (frame.Format.SampleRate != format.SampleRate || frame.Format.ChannelCount != format.ChannelCount)
        {
            continue; // a WAV file has one format
        }

        TimeSpan at = Position(frame.CaptureTime, frame.ObservedAt, connected);
        long gap = (long)(at.TotalSeconds * format.SampleRate) - samples;
        if (gap > format.SampleRate / 10) // more than 100 ms is missing
        {
            file.Write(new byte[gap * blockAlign]);
            samples += gap;
        }

        file.Write(frame.Data.Span);
        samples += frame.SamplesPerChannel;
    }

    byte[] header = new byte[44];
    Span<byte> h = header;
    long dataBytes = samples * blockAlign;
    "RIFF"u8.CopyTo(h);
    BinaryPrimitives.WriteUInt32LittleEndian(h[4..], (uint)(36 + dataBytes));
    "WAVEfmt "u8.CopyTo(h[8..]);
    BinaryPrimitives.WriteUInt32LittleEndian(h[16..], 16);
    BinaryPrimitives.WriteUInt16LittleEndian(h[20..], 1); // PCM
    BinaryPrimitives.WriteUInt16LittleEndian(h[22..], (ushort)format.ChannelCount);
    BinaryPrimitives.WriteUInt32LittleEndian(h[24..], (uint)format.SampleRate);
    BinaryPrimitives.WriteUInt32LittleEndian(h[28..], (uint)(format.SampleRate * blockAlign));
    BinaryPrimitives.WriteUInt16LittleEndian(h[32..], (ushort)blockAlign);
    BinaryPrimitives.WriteUInt16LittleEndian(h[34..], 16);
    "data"u8.CopyTo(h[36..]);
    BinaryPrimitives.WriteUInt32LittleEndian(h[40..], (uint)dataBytes);
    file.Position = 0;
    file.Write(header);
    Console.WriteLine($"audio {(double)samples / format.SampleRate:F1} s to {path}");
}

// Y4M is uncompressed video that ffplay and VLC read. It is large: use it to see that recording works,
// and hand the frames to your encoder for real use.
static async Task RecordVideoAsync(Call call, DateTimeOffset connected, string name)
{
    const int FramesPerSecond = 10;
    FileStream? file = null;
    VideoFrameFormat format = default;
    long written = 0;
    int part = 0;
    try
    {
        await foreach (OwnedVideoFrame owned in call.Video.ReadAsync())
        {
            using (owned)
            {
                VideoFrame frame = owned.Frame;
                if (frame.Format.PixelFormat != VideoPixelFormat.I420)
                {
                    continue;
                }

                // Y4M has a constant frame rate: a frame goes into the slot of its time.
                long slot = (long)(Position(frame.CaptureTime, frame.ObservedAt, connected).TotalSeconds * FramesPerSecond);

                // A Y4M file has one size, and a browser changes its size during a call.
                if (file is null || frame.Format != format)
                {
                    file?.Dispose();
                    format = frame.Format;
                    string path = $"{name}-{++part}.y4m";
                    file = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
                    file.Write(Encoding.ASCII.GetBytes(
                        $"YUV4MPEG2 W{format.Width} H{format.Height} F{FramesPerSecond}:1 Ip A1:1 C420jpeg\n"));
                    written = part == 1 ? 0 : slot; // the first file starts at the connect
                    Console.WriteLine($"video {format.Width}x{format.Height} to {path}");
                }

                // Repeat this picture up to its slot; skip a frame whose slot is taken.
                while (written <= slot)
                {
                    file.Write("FRAME\n"u8);
                    WritePlane(file, frame.Y, format.Width, format.Height);
                    WritePlane(file, frame.U, format.ChromaWidth, format.ChromaHeight);
                    WritePlane(file, frame.V, format.ChromaWidth, format.ChromaHeight);
                    written++;
                }
            }
        }
    }
    finally
    {
        file?.Dispose();
    }

    static void WritePlane(Stream file, VideoPlane plane, int width, int height)
    {
        for (int row = 0; row < height; row++)
        {
            file.Write(plane.Data.Span.Slice(row * plane.Stride, width));
        }
    }
}

partial class Program
{
    const string Page = """
        <!doctype html>
        <meta charset="utf-8">
        <title>Record a video call</title>
        <button id="call">Call</button>
        <pre id="log"></pre>
        <script type="module">
        const log = text => document.getElementById('log').textContent += text + '\n';

        document.getElementById('call').onclick = async () => {
          const pc = new RTCPeerConnection();
          pc.onconnectionstatechange = () => log('connection: ' + pc.connectionState);

          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          stream.getTracks().forEach(track => pc.addTrack(track, stream));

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

The console prints something like:

```text:no-line-numbers
Call connected
video 640x480 to /home/you/app/recordings/20261225-125539-569-1.y4m
audio 14.3 s to /home/you/app/recordings/20261225-125539-569.wav
Call ended: Failed IceFailed
```

To watch the result, play the Y4M file with `ffplay`, or join the two with `ffmpeg -i NAME-1.y4m -i NAME.wav NAME.mp4`, where `NAME` is the date and time in the file names.

## Placing Frames In Time

`CaptureTime` is when the sender captured a frame: the time since the call connected, by the sender's clock. Audio and video use the same scale, so a sound and a picture captured together have times close together.

Two things to handle:

- It is null until the browser's first RTCP sender report for that stream, a few seconds into the call. Until then, place the frame by `ObservedAt`, the time it arrived.
- It can be slightly negative for the first frames. Clamp it to zero.

The `Position` function in the program does both.

## Audio Gaps

A microphone that is off, or a lost stretch, leaves a hole in the audio. A WAV file has no times, so the program writes silence to keep its place. It does this when more than 100 ms is missing.

## Video Sizes And Rates

A browser changes its video size during a call, and its frame rate is not constant. A Y4M file has one size and one rate, so the program:

- starts a new file when the size changes, and
- repeats a picture up to the time of the next one, at 10 frames per second.

A real recorder does the same with a container that stores a time per frame, without the repeats.

## Slow Disks

The call keeps only the newest few video frames for a slow reader, and drops the rest. `call.Video.Statistics.Inbound.DroppedFrames` counts them. Raise `RtpVideoOptions.InboundFrameCapacity` to ride out a short stall.

## Ending

`call.Audio.ReadAsync` and `call.Video.ReadAsync` end when the call ends, without an exception. The program reads them without the handler's token, so both read what already arrived and then close their files.

## Recording What You Send

The calls above read the caller. The audio and video your server sends are in your own code: write them to the files where you produce them.

## Pitfalls

### The Files Drift Apart

Place frames by `CaptureTime`, not by counting them. Counting drifts when frames are lost.

### The Video File Is Huge

Y4M stores every pixel: 640 x 480 at 10 frames per second is about 4.6 MB a second.

## Next

- [Video In Browser Calls](/guides/video-in-browser-calls): reading video and its state.
- [Audio Frames](/concepts/audio-frames): what an audio frame carries.
- [Video Codecs](/reference/video-codecs): encode frames yourself.
