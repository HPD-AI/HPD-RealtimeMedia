# Resample Audio

This guide converts call audio between sample rates with `HPD-Audio.Resampling`: the caller's audio down to the rate a speech recognizer takes, and synthesized speech up to the rate the call sends. It also shows how to stop a reply the moment the caller speaks over it. It is for developers who connect calls to speech models, recorders, or other calls.

## When To Use This

A call's frames carry the negotiated codec's rate: 48000 Hz, 2 channels for Opus, and 8000 Hz, 1 channel for PCMU and PCMA (see [Audio Frames](/concepts/audio-frames)). Speech models rarely match. A recognizer may take 16 kHz and a synthesizer may produce 24 kHz. Resample at the boundary, and keep the rest of your code at the rate each side wants. To connect two calls to each other, use `AudioBridge`, which resamples and mixes channels for you; see [Bridge Calls](/guides/bridge-calls). A phone call can also resample at its own edge, through `CarrierCallOptions.SampleRate`.

`HPD-RealtimeMedia` brings the package, through `HPD-Audio.Bridging`, and so does `HPD-Calls.Carriers`. A project with neither adds it:

```bash
dotnet add package HPD-Audio.Resampling
```

Its namespace is `HPD.Audio.Resampling`. It converts 16-bit PCM between 8, 16, 24, 32, 44.1, and 48 kHz, mono or stereo, and 20 ms in always gives exactly 20 ms out. It changes the rate, not the channel count.

| Type | Use it to |
| --- | --- |
| `ResamplingAudioSource` | Read another `IAudioSource`, such as `call.Audio.Inbound`, at a different rate. |
| `ResamplingAudioSink` | Write to another `IAudioSink`, such as `call.Audio.Outbound`, from a different rate. |
| `ResamplingFrameViewSink` | Resample the views an `Audio.InboundAudioSink` receives, with no allocation. |
| `AudioResampler` | Resample buffers yourself. |

[Audio Resampling](/reference/audio-resampling) lists every member.

## A Voice Agent

This `Program.cs` replaces the echo server's from [Answer A Browser Call](/getting-started/answer-a-browser-call). It feeds the caller's audio to a recognizer at 16 kHz and plays a synthesized greeting produced at 24 kHz. The recognizer and synthesizer are stand-ins: the recognizer counts what it gets, and the synthesizer returns a tone in 200 ms chunks, faster than real time, as a speech service streams.

```csharp
using System.Buffers.Binary;
using System.Runtime.CompilerServices;
using HPD.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.Resampling;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Task speaking = SpeakAsync(call, ct);
    await ListenAsync(call);
    try
    {
        await speaking;
    }
    catch (Exception error) when (error is OperationCanceledException or InvalidOperationException)
    {
        // The call ended while the greeting was still playing.
    }
})
.AddWebRtc();

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapCalls();
app.Run();

// The caller's audio, at 48 kHz (Opus) or 8 kHz (PCMU), goes to the recognizer at 16 kHz.
static async Task ListenAsync(Call call)
{
    await using var toRecognizer = new ResamplingAudioSource(call.Audio.Inbound, 16000);
    long samples = 0;
    while (await toRecognizer.ReadAsync() is { HasFrame: true } read)
    {
        samples += read.Frame.SamplesPerChannel; // Hand read.Frame to your recognizer here.
    }

    AudioFormat format = toRecognizer.Format;
    Console.WriteLine($"Recognizer got {(double)samples / format.SampleRate:F1} s at {format.SampleRate} Hz, {format.ChannelCount} ch");
}

// The synthesizer's 24 kHz speech goes to the call at the call's rate.
static async Task SpeakAsync(Call call, CancellationToken cancellationToken)
{
    IAudioSink outbound = call.Audio.Outbound;
    int channels = outbound.PreferredFormat!.Value.ChannelCount;
    var speech = new AudioFormat { SampleRate = 24000, ChannelCount = channels, SampleFormat = AudioSampleFormat.Pcm16 };
    await using var speaker = new ResamplingAudioSink(
        outbound, speech, outputFrameDuration: TimeSpan.FromMilliseconds(20), reuseOutputBuffer: true);

    await foreach (byte[] mono in SynthesizeAsync(cancellationToken))
    {
        byte[] pcm = ToChannels(mono, channels);
        await speaker.WriteAsync(new AudioFrame { Data = pcm, Format = speech, SamplesPerChannel = mono.Length / 2 }, cancellationToken);
    }

    await speaker.FlushAsync(cancellationToken); // Waits until the call has sent the last frame.
}

// A stand-in synthesizer: two seconds of a 440 Hz tone, 24 kHz mono, in 200 ms chunks.
static async IAsyncEnumerable<byte[]> SynthesizeAsync([EnumeratorCancellation] CancellationToken cancellationToken)
{
    const int rate = 24000, chunk = rate / 5;
    for (int start = 0; start < 2 * rate; start += chunk)
    {
        byte[] pcm = new byte[chunk * 2];
        for (int i = 0; i < chunk; i++)
        {
            BinaryPrimitives.WriteInt16LittleEndian(pcm.AsSpan(i * 2), (short)(Math.Sin(2 * Math.PI * 440 * (start + i) / rate) * 8000));
        }

        await Task.Yield();
        cancellationToken.ThrowIfCancellationRequested();
        yield return pcm;
    }
}

// The resampler keeps the channel count, so mono speech is copied to every channel of the call.
static byte[] ToChannels(byte[] mono, int channels)
{
    if (channels == 1)
    {
        return mono;
    }

    byte[] interleaved = new byte[mono.Length * channels];
    for (int sample = 0; sample < mono.Length / 2; sample++)
    {
        for (int channel = 0; channel < channels; channel++)
        {
            mono.AsSpan(sample * 2, 2).CopyTo(interleaved.AsSpan(((sample * channels) + channel) * 2));
        }
    }

    return interleaved;
}
```

Run it with `dotnet run`, open the page in Chrome, and start a call. You hear two seconds of tone, and when you hang up the server prints a line like `Recognizer got 6.4 s at 16000 Hz, 2 ch` on an Opus call, or `1 ch` on a PCMU call.

### What Happens

**Listening.** `ResamplingAudioSource` takes its input format from `Audio.Inbound.Format` and declares the same format at 16 kHz. Each read returns one resampled frame per inbound frame, in new memory you can keep. When the call ends, the output still in the filter arrives as one last frame, then `HasFrame` is false. The loop reads without the handler's token, so the end of the call ends the loop instead of throwing.

**Speaking.** `ResamplingAudioSink` takes its output rate from the target's `PreferredFormat`, so the same code serves an Opus call and a PCMU call. The target must have the input's channel count, which is why `ToChannels` copies the mono speech to every channel. `outputFrameDuration` regroups the output into 20 ms frames, the size the call's encoder takes, whatever chunk size the synthesizer returns.

**Pacing.** The synthesizer returns two seconds of speech almost at once. The call paces it: the first frame goes out at once and the rest leave one frame duration apart, so `WriteAsync` returns as fast as frames are queued, and waits only when 2 s are already queued. `FlushAsync` waits until the last frame is sent. See [Call Options](/guides/call-options#scheduling).

**Reusing the buffer.** With `reuseOutputBuffer: true`, every output frame shares one buffer that the next write overwrites, and the sink does not allocate. That is safe here because a call's `Audio.Outbound` encodes or copies each frame before `WriteAsync` returns. Leave it false for a target that keeps frames, such as `BoundedAudioFramePipe`.

## Stop Speaking When The Caller Interrupts

A paced call can hold up to two seconds of speech that has been written but not sent. When the caller starts speaking over a reply, stop writing and drop that queue with `Audio.ClearAsync`, so the caller hears silence at once instead of the rest of the sentence:

```csharp
using HPD.Calls;
using HPD.Audio.Primitives;

public static class Replies
{
    // Streams a reply to the call. Cancel bargeIn when the caller starts speaking.
    // Returns true when the reply played to the end, false when it was cut off.
    public static async Task<bool> SpeakAsync(Call call, IAsyncEnumerable<AudioFrame> reply, CancellationToken bargeIn)
    {
        IAudioSink outbound = call.Audio.Outbound;
        try
        {
            await foreach (AudioFrame frame in reply.WithCancellation(bargeIn))
            {
                await outbound.WriteAsync(frame, bargeIn);
            }

            await outbound.FlushAsync(bargeIn);
            return true;
        }
        catch (OperationCanceledException) when (bargeIn.IsCancellationRequested)
        {
            await call.Audio.ClearAsync();
            return false;
        }
    }
}
```

Cancel `bargeIn` from your listening loop when your voice activity detector or recognizer hears the caller. Canceling ends a `WriteAsync` that waits for room or a `FlushAsync` that waits for the queue. `Audio.ClearAsync` then drops every queued frame and returns an `AudioPlaybackClear`: `PlayedAt`, where the cut fell on the call's playback timeline, and `Discarded`, how much audio it dropped. Use them to trim your transcript to what the caller heard; see [Playback Progress](/guides/playback-progress). The call's `Audio.Outbound` stays open, and the next frame you write starts a new talkspurt.

`reply` here yields frames in the call's format. When a `ResamplingAudioSink` sits in between, call its `ClearAsync` instead: it drops the partial frame it holds, restarts the filter, and clears the call's queue in the same step.

## Resample Without A Copy

`Audio.InboundAudioSink` hands each decoded frame to an `IAudioFrameViewSink` as a view, with no copy. Wrap your sink in a `ResamplingFrameViewSink` to receive those views at another rate, still without allocating in the steady state:

```csharp
using HPD.Audio.Primitives;
using HPD.Audio.Resampling;
using HPD.Calls;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

var recognizer = new CountingSink();
WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Audio = new CallAudioOptions
    {
        InboundAudioSink = new ResamplingFrameViewSink(recognizer, 16000, AudioResamplerQuality.LowLatency)
    }
};

sealed class CountingSink : IAudioFrameViewSink
{
    private long samples;

    public long Samples => Interlocked.Read(ref samples);

    public bool TryWrite(in AudioFrameView frame)
    {
        // frame.Format.SampleRate is 16000; the view is valid only during this call.
        Interlocked.Add(ref samples, frame.SamplesPerChannel);
        return true;
    }
}
```

The first frame fixes the input rate and channel count; a later frame in another format is refused until `Reset`. A `ResamplingFrameViewSink` keeps filter state for one stream and is not thread-safe, so it suits one call. An endpoint gives every call the same options, and with them the same sink instance, so for a shared endpoint read `Audio.Inbound` through a `ResamplingAudioSource` per call instead, as the voice agent does.

## Resample Buffers

`AudioResampler` works on spans of interleaved samples and keeps its filter state between calls, so a stream can arrive in any chunking:

```csharp
using HPD.Audio.Resampling;

var resampler = new AudioResampler(inputSampleRate: 8000, outputSampleRate: 16000, channelCount: 1);
short[] input = new short[160];                                    // 20 ms at 8 kHz
short[] output = new short[resampler.GetMaxOutputLength(input.Length)];

int written = resampler.Process(input, output);                    // 320 samples: 20 ms at 16 kHz
int tail = resampler.Flush(output);                                // what the filter still holds
Console.WriteLine($"{written} samples, {tail} more from the filter, {resampler.Latency.TotalMilliseconds:F1} ms latency");
```

It prints `320 samples, 174 more from the filter, 10.8 ms latency`. `Process` also takes little-endian PCM16 bytes, the layout of `AudioFrame.Data`. `Flush` writes the output still in the filter, as if silence followed, and resets. `Reset` drops the state without output, for a new stream.

## Options

| Choice | Where | Default | Effect |
| --- | --- | --- | --- |
| `quality` | every type | `AudioResamplerQuality.Standard` | `Standard` is flat to 97.5% of the lower Nyquist frequency when upsampling (95% when downsampling) with 70 dB stopband attenuation. `LowLatency` is flat to 90% (80%) with 60 dB, enough for 3.4 kHz telephone speech. |
| `outputFrameDuration` | `ResamplingAudioSink` | null | Regroups output into frames of this duration; the remainder waits for the next write. Null gives one output frame per input frame. |
| `reuseOutputBuffer` | `ResamplingAudioSink` | false | Output frames share one buffer. Only for targets that copy a frame before `TryWrite` or `WriteAsync` returns. |

The filter delays the audio by `Latency`, which depends on the lower of the two rates:

| Lower rate | `Standard` | `LowLatency` |
| --- | --- | --- |
| 8 kHz | 10.8 ms | 2.3 ms |
| 16 kHz | 5.4 ms | 1.1 ms |
| 24 kHz | 3.6 ms | 0.8 ms |
| 32 kHz | 2.7 ms | 0.6 ms |
| 44.1 kHz | 2.0 ms | 0.4 ms |

## Pitfalls

### Channel Count Mismatch

The resampler changes the rate only. `ResamplingAudioSink` throws `ArgumentException` when the target's `PreferredFormat` has a different channel count from the input format, and a `ResamplingAudioSource` over an Opus call gives 16 kHz stereo. Mix or copy channels yourself.

### Completing The Call's Outbound Audio

`ResamplingAudioSink.CompleteAsync` flushes the filter, pads the last frame with silence, and then completes the target. On `call.Audio.Outbound` that stops the call from sending for the rest of the call. Between replies, call `FlushAsync`; complete only at the end.

### Unsupported Rates

`AudioResampler` throws `ArgumentOutOfRangeException`, and `ResamplingAudioSource` and `ResamplingAudioSink` throw `ArgumentException`, for a rate outside 8, 16, 24, 32, 44.1, and 48 kHz or for more than two channels. `ResamplingFrameViewSink` checks the output rate when it is created and the input format at the first frame, which it refuses by returning false; the call then counts the packet in `DroppedPackets`. `AudioResampler.IsSupported` checks a pair first.

### Breaks In The Stream

A frame flagged `AudioFrameFlags.Discontinuity`, which a call with a jitter buffer sets after the remote stream restarts, restarts the filter in every adapter, so audio from before the break does not bleed into audio after it.

## Next

- [Audio Resampling](/reference/audio-resampling): every member of the resampler and the adapters.
- [Audio Frames](/concepts/audio-frames): call formats, pacing, and the direct sink.
- [Call Options](/guides/call-options#scheduling): pacing and its queue.
- [Allocation-Free Audio](/guides/allocation-free-audio): the direct sink on a hot path.
