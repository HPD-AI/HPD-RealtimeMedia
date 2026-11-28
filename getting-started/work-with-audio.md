# Work With Audio

This page shows what your call handler receives and sends, and replaces the echo with your own
audio: a 440 Hz tone out, and a level meter on what comes in. It is for app developers who
finished [Answer A Browser Call](/getting-started/answer-a-browser-call).

## Prerequisites

- The server from [Answer A Browser Call](/getting-started/answer-a-browser-call).
- A page that places a call, from that page or from
  [Call From The Browser](/getting-started/call-from-the-browser).

## Read Frames

The handler gets an `AudioCall`. Its `InboundAudio` is an `IAudioSource` of decoded audio
from the browser. `ReadAsync` returns an `AudioReadResult`:

```csharp
AudioReadResult result = await call.InboundAudio!.ReadAsync();
if (!result.HasFrame)
{
    return; // The call ended.
}

AudioFrame frame = result.Frame;
```

`HasFrame` is false once the call has ended and every buffered frame is read. The call buffers
up to `InboundFrameCapacity` frames (default 50); frames that arrive while the buffer is full
are dropped, so read without long pauses.

## Inspect The Format

Each `AudioFrame` carries its samples and their format:

| Member | Type | Meaning |
| --- | --- | --- |
| `Data` | `ReadOnlyMemory<byte>` | Interleaved samples. |
| `Format` | `AudioFormat` | `SampleRate`, `ChannelCount`, and `SampleFormat`. |
| `SamplesPerChannel` | `int` | Samples per channel in this frame. |

`SampleFormat` is always `AudioSampleFormat.Pcm16`: signed 16-bit little-endian PCM, so each
sample is 2 bytes and `Data.Length` is `SamplesPerChannel * ChannelCount * 2`.

The sample rate and channel count come from the negotiated codec:

| Codec | `SampleRate` | `ChannelCount` |
| --- | --- | --- |
| Opus | 48000 | 2 |
| PCMU, PCMA | 8000 | 1 |

Read the format from the frame, or from `InboundAudio.Format`, instead of assuming one. The frame
length follows the packets the browser sends.

## Write Your Own Audio

`OutboundAudio` is an `IAudioSink`. Its `PreferredFormat` is the format to send, the same
negotiated format as above. Write frames of 20 ms, which is `SampleRate / 50` samples per channel,
the size browsers send and the one used throughout these docs. `TryWrite` returns false when a
frame does not match the format or a size the codec accepts, when the call's send queue is full,
or once the call is closed.

Frames written before the call connects are dropped, not queued. Await
`WaitForConnectedAsync` first.

A call paces what you write. A frame written on time goes out at once; frames written ahead of
time wait in a queue of up to 2 s and go out one frame duration apart, and `WriteAsync` waits
while that queue is full. A source that produces audio in real time, like the tone below, writes on
a `PeriodicTimer`. A source that produces audio faster, such as speech synthesis, can write with
`WriteAsync` as fast as it produces. See [Call Options](/guides/call-options#pacing).

## Replace The Echo

This `Program.cs` replaces the echo server's. It keeps serving `wwwroot/index.html`, sends a 440 Hz tone, and prints the level of the browser's audio once a second:

```csharp
using System.Buffers.Binary;
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    using var stop = new CancellationTokenSource();
    Task tone = SendToneAsync(call.OutboundAudio!, 440, stop.Token);
    try
    {
        await MeasureLevelAsync(call.InboundAudio!);
    }
    finally
    {
        stop.Cancel();
        await tone;
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc);
app.MapOpenApi();
app.Run();

static async Task SendToneAsync(IAudioSink sink, double frequency, CancellationToken cancellationToken)
{
    AudioFormat format = sink.PreferredFormat!.Value;
    int samples = format.SampleRate / 50; // 20 ms
    byte[] pcm = new byte[samples * format.ChannelCount * 2];
    long sample = 0;
    using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(20));
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            for (int i = 0; i < samples; i++, sample++)
            {
                short value = (short)(Math.Sin(2 * Math.PI * frequency * sample / format.SampleRate) * 8000);
                for (int channel = 0; channel < format.ChannelCount; channel++)
                {
                    BinaryPrimitives.WriteInt16LittleEndian(pcm.AsSpan(((i * format.ChannelCount) + channel) * 2), value);
                }
            }

            if (!sink.TryWrite(new AudioFrame { Data = pcm, Format = format, SamplesPerChannel = samples }))
            {
                return;
            }
        }
    }
    catch (OperationCanceledException)
    {
    }
}

static async Task MeasureLevelAsync(IAudioSource inbound)
{
    double sumOfSquares = 0;
    long count = 0;
    int samplesThisSecond = 0;
    while (true)
    {
        AudioReadResult result = await inbound.ReadAsync();
        if (!result.HasFrame)
        {
            return; // The call ended.
        }

        AudioFrame frame = result.Frame;
        ReadOnlySpan<byte> data = frame.Data.Span;
        for (int offset = 0; offset < data.Length; offset += 2)
        {
            double value = BinaryPrimitives.ReadInt16LittleEndian(data[offset..]) / 32768.0;
            sumOfSquares += value * value;
            count++;
        }

        samplesThisSecond += frame.SamplesPerChannel;
        if (samplesThisSecond >= frame.Format.SampleRate)
        {
            double dbfs = 20 * Math.Log10(Math.Sqrt(sumOfSquares / count) + 1e-9);
            Console.WriteLine($"{frame.Format.SampleRate} Hz, {frame.Format.ChannelCount} ch, level {dbfs:F1} dBFS");
            sumOfSquares = 0;
            count = 0;
            samplesThisSecond = 0;
        }
    }
}
```

## Run It

```bash
dotnet run
```

Open your page in Chrome and start a call.

## You Succeeded If

You hear a steady 440 Hz tone instead of your own voice, and the server prints one line a second.
On an Opus call the lines look like this; the level rises when you speak:

```text:no-line-numbers
48000 Hz, 2 ch, level -52.3 dBFS
48000 Hz, 2 ch, level -21.7 dBFS
```

A PCMU call prints `8000 Hz, 1 ch`.

## What Happens

`WaitForConnectedAsync` returns once ICE and DTLS complete, or throws a
`AudioCallException` with the failure reason. Before that, `OutboundAudio` accepts frames
and drops them.

`SendToneAsync` reads `PreferredFormat`, fills one 20 ms buffer per timer tick, and writes the
same sample to every channel. A running sample counter keeps the sine continuous across frames.
The buffer is reused: the frame is encoded during `TryWrite`.

`MeasureLevelAsync` reads every frame, converts each 16-bit sample to the range -1 to 1, and
prints the RMS level in dBFS after a second of audio. It returns when `HasFrame` is false.

The handler's `finally` stops the tone when the call ends. When the handler returns, the
`AudioCallHost` ends the call.

For hot paths, `WebRtcAudioCallOptions.InboundAudioSink` takes an `IAudioFrameViewSink` that
receives each decoded frame on the call's media loop, with no copy and no queue; `InboundAudio` is then
null. See [Allocation-Free Audio](/guides/allocation-free-audio).

## Troubleshooting

### Silence At The Start Of The Call

Frames written before the call connects are dropped. Await `WaitForConnectedAsync` before you
start writing, as the sample does.

### No Tone, And The Tone Task Ends At Once

`TryWrite` returned false. Build each frame from `OutboundAudio.PreferredFormat` and make it
20 ms: `SampleRate / 50` samples per channel, `ChannelCount` channels, 2 bytes per sample.

### Choppy Audio

The call sends what you write one frame duration apart, so audio written slower than real time
plays with gaps. Write one 20 ms frame at least every 20 ms. A call whose `Pacing` option is null
sends each frame as it is written, so frames written faster than real time play fast.

### Gaps In Inbound Audio

The inbound buffer was full and frames were dropped. Keep slow work out of the read loop, or
raise `InboundFrameCapacity`.

## Next

- [Audio Frames](/concepts/audio-frames): how frames, codecs, and the direct sink fit together.
- [Codecs](/guides/codecs): choosing Opus or G.711 and their order.
- [Call Quality](/guides/call-quality): round-trip time, loss, and jitter for a running call.
