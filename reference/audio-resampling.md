# Audio Resampling

Every public type and member of `HPD-Audio.Resampling`: the streaming resampler and the adapters that resample sources, sinks, and frame views.

| Type | Kind | Summary |
| --- | --- | --- |
| `AudioResampler` | sealed class | Converts interleaved PCM16 between 8, 16, 24, 32, 44.1, and 48 kHz, keeping filter state between calls. |
| `AudioResamplerQuality` | enum | Selects the filter: `Standard` or `LowLatency`. |
| `ResamplingAudioSource` | sealed class | An `IAudioSource` that resamples another source's frames to one output rate. |
| `ResamplingAudioSink` | sealed class | An `IClearableAudioSink` that resamples frames to its target's preferred rate. |
| `ResamplingFrameViewSink` | sealed class | An `IAudioFrameViewSink` that resamples frame views and passes them to another view sink. |

Everything is in the namespace `HPD.Audio.Resampling`. The package depends only on `HPD-Audio.Primitives`, sets the Native AOT and trim analyzers, and targets `net10.0` and `net11.0`. `HPD-Audio.Bridging` and `HPD-Audio.Carriers` reference it, so `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` bring it. A project with neither adds it:

```bash
dotnet add package HPD-Audio.Resampling
```

## AudioResampler

```csharp
public sealed class AudioResampler
{
    public AudioResampler(int inputSampleRate, int outputSampleRate, int channelCount,
        AudioResamplerQuality quality = AudioResamplerQuality.Standard);

    public int InputSampleRate { get; }
    public int OutputSampleRate { get; }
    public int ChannelCount { get; }
    public AudioResamplerQuality Quality { get; }
    public TimeSpan Latency { get; }

    public static bool IsSupported(int inputSampleRate, int outputSampleRate, int channelCount);
    public int GetMaxOutputLength(int inputLength);
    public int Process(ReadOnlySpan<short> input, Span<short> output);
    public int Process(ReadOnlySpan<byte> pcm16LittleEndian, Span<byte> output);
    public int Flush(Span<short> output);
    public void Reset();
}
```

A windowed-sinc polyphase resampler: a Kaiser-windowed sinc at the rational ratio of the two rates. Coefficient tables are computed once per rate pair and quality and shared by every instance. 20 ms of input always gives exactly 20 ms of output. Output samples are rounded to nearest and clamped, without dither. Equal rates copy. Processing does not allocate after construction, and an instance is not thread-safe.

| Member | Description |
| --- | --- |
| constructor | `inputSampleRate` and `outputSampleRate` are each 8000, 16000, 24000, 32000, 44100, or 48000; `channelCount` is 1 or 2. Anything else, or an unknown `quality`, throws `ArgumentOutOfRangeException`. |
| `InputSampleRate`, `OutputSampleRate`, `ChannelCount`, `Quality` | The values given to the constructor. |
| `Latency` | The filter's group delay: how far output lags input. Zero for equal rates. |
| `IsSupported` | Whether a rate pair and channel count can be resampled. |
| `GetMaxOutputLength(inputLength)` | The largest number of interleaved samples `Process` writes for `inputLength` interleaved input samples. Throws `ArgumentOutOfRangeException` for a negative length. |
| `Process(input, output)` | Resamples interleaved samples and returns how many it wrote, keeping filter state for the next call. Throws `ArgumentException` when `input` is not whole sample frames or `output` is too small; `GetMaxOutputLength` of the input length always suffices. |
| `Process(pcm16LittleEndian, output)` | The same over little-endian PCM16 bytes, the layout of `AudioFrame.Data`. Returns bytes written; twice `GetMaxOutputLength` of the input sample count always suffices. Throws `ArgumentException` for an odd byte count. |
| `Flush(output)` | Writes the output still held in the filter, as if silence followed the input, then resets. A destination of `GetMaxOutputLength` for 20 ms of input always suffices. Writes nothing for equal rates. |
| `Reset()` | Discards the filter state, so the next input starts a new stream. |

## AudioResamplerQuality

```csharp
public enum AudioResamplerQuality
{
    Standard = 0,
    LowLatency = 1
}
```

| Value | Passband, upsampling | Passband, downsampling | Stopband attenuation |
| --- | --- | --- | --- |
| `Standard` | Flat to 97.5% of the lower Nyquist frequency | Flat to 95% | 70 dB |
| `LowLatency` | Flat to 90% | Flat to 80% | 60 dB |

`LowLatency` passes 3.4 kHz telephone speech at 8 kHz. `Latency` depends on the quality and the lower of the two rates, whatever the other rate is:

| Lower rate | `Standard` | `LowLatency` |
| --- | --- | --- |
| 8 kHz | 10.8 ms | 2.3 ms |
| 16 kHz | 5.4 ms | 1.1 ms |
| 24 kHz | 3.6 ms | 0.8 ms |
| 32 kHz | 2.7 ms | 0.6 ms |
| 44.1 kHz | 2.0 ms | 0.4 ms |

## ResamplingAudioSource

```csharp
public sealed class ResamplingAudioSource : IAudioSource
{
    public ResamplingAudioSource(IAudioSource source, int outputSampleRate,
        AudioResamplerQuality quality = AudioResamplerQuality.Standard);

    public AudioFormat Format { get; }
    public bool CanChangeFormat { get; }
    public AudioSourceState State { get; }
    public bool TryRead(out AudioFrame frame);
    public ValueTask<AudioReadResult> ReadAsync(CancellationToken cancellationToken = default);
    public ValueTask DisposeAsync();
}
```

Reads `source` and resamples each frame to `outputSampleRate`. The input format is `source.Format`, which must be PCM16 at a supported rate with one or two channels; otherwise, or for an unsupported output rate, the constructor throws `ArgumentException`.

- `Format` is the source's format with `SampleRate` set to `outputSampleRate`. `CanChangeFormat` is false. `State` is the source's state until the adapter is disposed.
- Each output frame owns new memory and keeps the input frame's sequence number, times, recovery kind, and flags.
- A frame in a format other than `source.Format` fails the read with `AudioSourceException`, kind `FormatMismatch`.
- A frame flagged `AudioFrameFlags.Discontinuity` restarts the filter.
- When the source completes, `ReadAsync` returns the output still in the filter as one last frame, then the completed result.
- One reader at a time. Disposing the adapter leaves the source open.

## ResamplingAudioSink

```csharp
public sealed class ResamplingAudioSink : IClearableAudioSink
{
    public ResamplingAudioSink(IAudioSink target, AudioFormat inputFormat,
        AudioResamplerQuality quality = AudioResamplerQuality.Standard,
        TimeSpan? outputFrameDuration = null,
        bool reuseOutputBuffer = false);

    public AudioFormat? PreferredFormat { get; }
    public AudioSinkState State { get; }
    public TimeSpan QueuedDuration { get; }
    public bool TryWrite(in AudioFrame frame);
    public ValueTask WriteAsync(AudioFrame frame, CancellationToken cancellationToken = default);
    public ValueTask FlushAsync(CancellationToken cancellationToken = default);
    public ValueTask CompleteAsync(CancellationToken cancellationToken = default);
    public ValueTask ClearAsync(CancellationToken cancellationToken = default);
    public ValueTask DisposeAsync();
}
```

Resamples frames in `inputFormat` to the rate of `target.PreferredFormat` and writes them to `target`.

| Parameter | Description |
| --- | --- |
| `target` | The sink to write to. It must declare `PreferredFormat`, PCM16 with the input's channel count, at a supported rate; otherwise the constructor throws `ArgumentException`. |
| `inputFormat` | The format of every frame written to this sink: PCM16 at a supported rate. |
| `quality` | The filter quality. |
| `outputFrameDuration` | Regroups output into frames of this duration; the remainder waits for the next write, and `CompleteAsync` pads the last frame with silence. Null gives one output frame per input frame. A duration shorter than one output sample throws `ArgumentOutOfRangeException`. |
| `reuseOutputBuffer` | Output frames share one buffer that the next write overwrites, so the steady state does not allocate. Use it only with a target that copies a frame before `TryWrite` or `WriteAsync` returns: a call's or an `RtpAudioSession`'s `OutboundAudio` does; a `BoundedAudioFramePipe` keeps the frame and does not. |

| Member | Description |
| --- | --- |
| `PreferredFormat` | `inputFormat`. |
| `State` | The target's state until the sink is disposed. |
| `QueuedDuration` | The output waiting for a whole frame, plus the target's `QueuedDuration` when the target is an `IClearableAudioSink`. |
| `TryWrite` | Returns false when the frame is not in the input format or the target refuses output; refused audio is dropped. |
| `WriteAsync` | Writes each output frame with the target's `WriteAsync`, so it waits when the target does. Throws `AudioSinkException` with `FormatMismatch` for a frame in another format, and with `AlreadyCompleted` after `CompleteAsync`. |
| `FlushAsync` | The target's `FlushAsync`. |
| `CompleteAsync` | Writes the output still in the filter, pads a partial frame with silence, then completes the target. |
| `ClearAsync` | Drops the output waiting for a whole frame, restarts the filter, and clears the target when it is an `IClearableAudioSink`. The sink stays open. |
| `DisposeAsync` | Marks the sink disposed. The target stays open. |

A frame flagged `AudioFrameFlags.Discontinuity` restarts the filter. Regrouped frames carry no sequence number or capture time. One writer at a time; `ClearAsync` may run concurrently with it.

## ResamplingFrameViewSink

```csharp
public sealed class ResamplingFrameViewSink : IAudioFrameViewSink
{
    public ResamplingFrameViewSink(IAudioFrameViewSink target, int outputSampleRate,
        AudioResamplerQuality quality = AudioResamplerQuality.Standard);

    public int OutputSampleRate { get; }
    public AudioResamplerQuality Quality { get; }
    public bool TryWrite(in AudioFrameView frame);
    public void Reset();
}
```

Resamples decoded frame views to `outputSampleRate` and passes them to `target`. An unsupported output rate throws `ArgumentOutOfRangeException`. Use it as a call's `InboundAudioSink` to resample without a copy.

- The first frame fixes the input rate and channel count. A first frame at an unsupported rate, or a later frame in another format, is refused: `TryWrite` returns false.
- Frames already at the output rate pass through unchanged.
- A frame flagged `AudioFrameFlags.Discontinuity` restarts the filter.
- The output view is valid only during the target's `TryWrite`, and the steady state does not allocate.
- `Reset` discards the filter state and the stream's format; the next frame starts a new stream.
- An instance is not thread-safe and holds one stream's state.

## Related

- [Resample Audio](/guides/resample-audio): a voice agent that resamples both directions, and barge-in.
- [Audio Frames](/concepts/audio-frames): the formats calls produce and accept.
- [Packages](/reference/): where `HPD-Audio.Resampling` sits.
- [AudioCall](/reference/audio-call): `OutboundAudio`, pacing, and `ClearOutboundAudioAsync`.
