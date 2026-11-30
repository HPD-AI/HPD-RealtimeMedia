# Play Audio

This guide plays audio to the other party of a call: a WAV file, a tone, silence, or samples in memory, paced in real time and converted to the call's format, and stops it when the caller interrupts. It is for developers building greetings, IVR prompts, and voice agents.

## When To Use This

Use `AudioCall.PlayAsync` whenever the audio already exists or is produced faster than real time. It works the same on every route: a browser call, a Twilio call, or a SIP call. It returns once the audio has played, with an `AudioPlaybackResult` that says how it ended and how much played. To write frames you build yourself, use `OutboundAudio` directly, as [Work With Audio](/getting-started/work-with-audio#send-audio) shows.

## Play A File, Silence, And A Tone

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // A greeting from a file, half a second of silence, then a 1 kHz beep.
    await using (var greeting = new WavAudioSource("greeting.wav"))
    {
        AudioPlaybackResult result = await call.PlayAsync(greeting, ct);
        Console.WriteLine($"Greeting: {result.Outcome} after {result.Played.TotalSeconds:F1} s of {greeting.Duration?.TotalSeconds:F1} s");
    }

    var format = new AudioFormat { SampleRate = 8000, ChannelCount = 1, SampleFormat = AudioSampleFormat.Pcm16 };
    await using (IAudioSource pause = AudioSources.Silence(format, TimeSpan.FromMilliseconds(500)))
    {
        await call.PlayAsync(pause, ct);
    }

    await using (IAudioSource beep = AudioSources.Tone(1000, format, TimeSpan.FromMilliseconds(300), levelDbfs: -6))
    {
        await call.PlayAsync(beep, ct);
    }

    await call.WaitForEndAsync(ct);
})
.AddSip(builder.Configuration.GetSection("Sip"));
builder.Build().Run();
```

**`WavAudioSource`** reads a RIFF/WAVE file or stream: 16-bit PCM, or `WAVE_FORMAT_EXTENSIBLE` with the PCM subformat, at any sample rate and channel count. Any other encoding, such as 8-bit, 24-bit, or 32-bit PCM, IEEE float, A-law, µ-law, or ADPCM, throws `NotSupportedException` naming it, and a malformed header throws `InvalidDataException`. Chunks other than `fmt ` and `data` are skipped. The file is read one frame at a time, never loaded whole. A truncated file plays the audio that is there. `Duration` is the length, or null for a file written as a stream that cannot seek. `new WavAudioSource(stream, leaveOpen)` reads from a stream, such as an embedded resource.

**`AudioSources.Tone(frequencyHz, format, duration, levelDbfs)`** makes a sine tone, -12 dBFS by default; with no duration it plays until disposed. **`AudioSources.Silence(format, duration)`** makes silence. Both produce 20 ms frames in the format you give.

`PlayAsync` neither completes nor disposes a source, so dispose it yourself, as the `await using` blocks do.

## Play Samples From Memory

The second overload plays interleaved PCM16 samples, such as speech synthesized into a buffer:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

public static class Samples
{
    public static Task<AudioPlaybackResult> PlayBufferAsync(AudioCall call, short[] pcm16kMono, CancellationToken ct) =>
        call.PlayAsync(pcm16kMono, new AudioFormat { SampleRate = 16000, ChannelCount = 1, SampleFormat = AudioSampleFormat.Pcm16 }, ct);
}
```

Do not change the samples while they play.

## How PlayAsync Plays

- **Conversion.** The source's frames must be PCM16 at 8, 16, 24, 32, 44.1, or 48 kHz; other rates throw `NotSupportedException` naming the rate. They are resampled to the call's rate and mixed to its channel count: stereo becomes mono by averaging, mono becomes stereo by copying, and more channels are averaged into mono first. A Twilio or G.711 SIP call plays at 8000 Hz mono; an Opus browser call at 48000 Hz stereo.
- **Pacing.** It writes 20 ms frames on the call's clock and stays 100 ms ahead of real time: the first five frames go out at once, then one every 20 ms. The lead gives a carrier or a network a margin against jitter without delaying the first audio. It keeps at most 200 ms queued in the outbound path, and a clear drops the lead with the rest of the queue, so barge-in takes effect at once.
- **Timing.** Audio written before the call opens its outbound path (on connect, or for SIP early media) is dropped, as any outbound audio is. With the default handler start, the call is connected when the handler runs.
- **One at a time.** Run one playback per call at once.
- **Allocation.** It rents its buffers and allocates nothing per frame once it runs.

| `AudioPlaybackOutcome` | When | `Played` |
| --- | --- | --- |
| `Completed` | The whole source played. | All of it. |
| `Cleared` | `ClearOutboundAudioAsync` cut it off, such as a barge-in. | Up to the cut. |
| `CallEnded` | The call ended while it played. | What played by then. |
| `Canceled` | Your token stopped it. What was queued still plays unless cleared. | What played by then. |

`PlayAsync` throws `AudioCallException` with `InvalidState` when the call ended before the playback started, or when the call does not send audio (`CanSendAudio` is false). `Played` is measured as the call measures playback; see [Playback Progress](/guides/playback-progress) for how exact that is on each route.

## Stop When The Caller Speaks

A voice agent stops talking when the caller talks over it. `ClearOutboundAudioAsync` drops the audio queued in the call, and on a carrier call tells the carrier to drop what it buffered too. A running `PlayAsync` stops at once and returns `Cleared`:

```csharp
using System.Buffers.Binary;
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

public static class Prompts
{
    // Plays a prompt and stops it as soon as the caller starts speaking.
    public static async Task<AudioPlaybackResult> PlayInterruptibleAsync(AudioCall call, IAudioSource prompt, CancellationToken ct)
    {
        using var listening = CancellationTokenSource.CreateLinkedTokenSource(ct);
        Task<AudioPlaybackResult> playing = call.PlayAsync(prompt, ct);
        Task bargeIn = ClearOnSpeechAsync(call, listening.Token);

        AudioPlaybackResult result = await playing; // Cleared when the caller barged in
        listening.Cancel();
        try
        {
            await bargeIn;
        }
        catch (OperationCanceledException)
        {
        }

        return result;
    }

    private static async Task ClearOnSpeechAsync(AudioCall call, CancellationToken ct)
    {
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            if (LevelDbfs(frame) > -35)
            {
                AudioPlaybackClear cut = await call.ClearOutboundAudioAsync(ct);
                Console.WriteLine($"Barge-in at {cut.PlayedAt}; {cut.Discarded} was never heard");
                return;
            }
        }
    }

    private static double LevelDbfs(AudioFrame frame)
    {
        ReadOnlySpan<byte> data = frame.Data.Span;
        double sum = 0;
        for (int offset = 0; offset + 1 < data.Length; offset += 2)
        {
            double sample = BinaryPrimitives.ReadInt16LittleEndian(data[offset..]) / 32768.0;
            sum += sample * sample;
        }

        return 10 * Math.Log10((sum / Math.Max(1, data.Length / 2)) + 1e-12);
    }
}
```

`ClearOutboundAudioAsync` returns an `AudioPlaybackClear`: `PlayedAt` is where the caller stopped hearing the audio, on the call's playback timeline, and `Discarded` is the audio that was written but never heard. A voice agent uses the cut to truncate its own transcript at what the caller actually heard; [Playback Progress](/guides/playback-progress) shows marks for that.

The level check here is a stand-in for a voice activity detector.

## Pitfalls

### The Prompt Starts Late Or Is Cut At The Start

With `HandlerStart` set to `Admitted`, the handler runs before the call connects, and audio written before then is dropped. Await `WaitForConnectedAsync` first.

### NotSupportedException From WavAudioSource

The file is not 16-bit PCM. Convert it once, offline, to 16-bit PCM WAV; any sample rate works.

### A Second Playback Overlaps

Two `PlayAsync` calls at once on one call are not supported. Await one before starting the next, or clear first.

## Next

- [Playback Progress](/guides/playback-progress): what the caller heard, marks, and events.
- [Work With Audio](/getting-started/work-with-audio): frames, formats, and writing audio yourself.
- [Resample Audio](/guides/resample-audio): convert audio outside a playback.
