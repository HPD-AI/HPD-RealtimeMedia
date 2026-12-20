# Work With Audio

This page shows what your call handler receives and sends, and replaces the echo with audio of your own: a 440 Hz tone out, and a level meter on what comes in. It is for app developers who finished [Answer A Browser Call](/getting-started/answer-a-browser-call).

## Prerequisites

- The server from [Answer A Browser Call](/getting-started/answer-a-browser-call).
- A page that places a call, from that page or from [Call From The Browser](/getting-started/call-from-the-browser).

## Read Frames

The handler gets a `Call`. `Audio.ReadAsync` yields the peer's decoded audio, one `AudioFrame` at a time, and ends when the call ends:

```csharp
await foreach (AudioFrame frame in call.Audio.ReadAsync())
{
    // frame.Data, frame.Format, frame.SamplesPerChannel
}
```

Each frame is valid until the loop asks for the next one; copy what you need to keep. The call buffers up to `Audio.InboundFrameCapacity` frames (default 50); frames that arrive while the buffer is full are dropped, so read without long pauses.

## Inspect The Format

Each `AudioFrame` carries its samples and their format:

| Member | Type | Meaning |
| --- | --- | --- |
| `Data` | `ReadOnlyMemory<byte>` | Interleaved samples. |
| `Format` | `AudioFormat` | `SampleRate`, `ChannelCount`, and `SampleFormat`. |
| `SamplesPerChannel` | `int` | Samples per channel in this frame. |

`SampleFormat` is always `AudioSampleFormat.Pcm16`: signed 16-bit little-endian PCM, so each sample is 2 bytes and `Data.Length` is `SamplesPerChannel * ChannelCount * 2`.

The sample rate and channel count come from the negotiated codec:

| Codec | `SampleRate` | `ChannelCount` |
| --- | --- | --- |
| Opus | 48000 | 2 |
| PCMU, PCMA | 8000 | 1 |

Read the format from the frame, or from `Audio.Inbound.Format`, instead of assuming one.

## Send Audio

`Audio.Outbound` is an `IAudioSink`. Its `PreferredFormat` is the format to send, the same negotiated format as above. There are two ways to send.

**`Audio.PlayAsync`** plays an `IAudioSource` in real time. It converts any PCM16 source at 8 to 48 kHz, mono or stereo, to the call's format, writes 20 ms frames on the call's clock, and returns how much played. `AudioSources.Tone`, `AudioSources.Silence`, and `WavAudioSource` are sources you can pass. See [Play Audio](/guides/play-audio).

**`TryWrite` and `WriteAsync`** take frames you build yourself, in `PreferredFormat`, 20 ms each (`SampleRate / 50` samples per channel):

```csharp
AudioFormat format = call.Audio.Outbound.PreferredFormat!.Value;
int samples = format.SampleRate / 50; // 20 ms
byte[] pcm = new byte[samples * format.ChannelCount * 2]; // 20 ms of silence
bool sent = call.Audio.Outbound.TryWrite(new AudioFrame { Data = pcm, Format = format, SamplesPerChannel = samples });
```

`TryWrite` returns false when a frame does not match the format or a size the codec accepts, when the send queue is full, or once the call is closed. A call paces what you write: a frame written on time goes out at once, and frames written ahead wait in a queue of up to 2 s and go out one frame duration apart. A source that produces audio faster than real time, such as speech synthesis, writes with `WriteAsync`, which waits while the queue is full. See [Call Options](/guides/call-options#scheduling).

## Replace The Echo

This `Program.cs` replaces the echo server's. It keeps serving `wwwroot/index.html`, plays a 440 Hz tone, and prints the level of the browser's audio once a second:

```csharp
using System.Buffers.Binary;
using HPD.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    // A 440 Hz tone in the call's own format, until the source is disposed.
    AudioFormat format = call.Audio.Outbound.PreferredFormat!.Value;
    await using IAudioSource tone = AudioSources.Tone(440, format);
    Task<AudioPlaybackResult> playing = call.Audio.PlayAsync(tone, ct);

    await MeasureLevelAsync(call); // returns when the call ends
    AudioPlaybackResult result = await playing;
    Console.WriteLine($"Tone played {result.Played.TotalSeconds:F1} s ({result.Outcome})");
})
.AddWebRtc(options => options with { OpenApi = true });

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapCalls();
app.MapOpenApi();
app.Run();

static async Task MeasureLevelAsync(Call call)
{
    double sumOfSquares = 0;
    long count = 0;
    int samplesThisSecond = 0;
    await foreach (AudioFrame frame in call.Audio.ReadAsync())
    {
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

You hear a steady 440 Hz tone instead of your own voice, and the server prints one line a second. On an Opus call the lines look like this; the level rises when you speak:

```text:no-line-numbers
48000 Hz, 2 ch, level -52.3 dBFS
48000 Hz, 2 ch, level -21.7 dBFS
```

A PCMU call prints `8000 Hz, 1 ch`. When the call ends, the server prints how long the tone played, with the outcome `CallEnded`.

## What Happens

The handler starts once the call is connected, so audio written from the first line on is sent.

`AudioSources.Tone(440, format)` makes a sine tone in the call's own format, with no duration, so it plays until it is disposed. `Audio.PlayAsync` reads it and writes one 20 ms frame per tick. It does not complete or dispose the source; the `await using` disposes it when the handler returns.

`MeasureLevelAsync` reads every frame, converts each 16-bit sample to the range -1 to 1, and prints the RMS level in dBFS after a second of audio. The loop ends when the call ends.

`Audio.PlayAsync` then completes with `AudioPlaybackOutcome.CallEnded` and the duration it played. When the handler returns, the host ends the call.

For hot paths, `WebRtcCallOptions.Audio.InboundAudioSink` takes an `IAudioFrameViewSink` that receives each decoded frame on the call's media loop, with no copy and no queue. `Audio.Inbound` is then a completed source, and `Audio.ReadAsync` throws `InvalidOperationException`. See [Allocation-Free Audio](/guides/allocation-free-audio).

## Troubleshooting

### No Tone

A source in a format `Audio.PlayAsync` cannot convert throws `NotSupportedException` naming the format: it takes PCM16 at 8, 16, 24, 32, 44.1, or 48 kHz. Frames you write yourself must be 20 ms in `Audio.Outbound.PreferredFormat`, or `TryWrite` returns false.

### Choppy Audio

The call sends what you write one frame duration apart, so audio written slower than real time plays with gaps. Write one 20 ms frame at least every 20 ms, or use `Audio.PlayAsync`, which keeps the pace for you.

### Gaps In Inbound Audio

The inbound buffer was full and frames were dropped. Keep slow work out of the read loop, or raise `Audio.InboundFrameCapacity`.

## Next

- [Play Audio](/guides/play-audio): WAV files, barge-in, and what the caller actually heard.
- [Audio Frames](/concepts/audio-frames): how frames, codecs, and the direct sink fit together.
- [Codecs](/guides/codecs): choosing Opus or G.711 and their order.
