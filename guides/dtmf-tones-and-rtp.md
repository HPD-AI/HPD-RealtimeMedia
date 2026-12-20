# DTMF Tones And RTP Events

This guide covers how DTMF travels below the call: digits found as tones in the audio, the tone generator and detector on their own, telephone events on a raw RTP pipeline, and every DTMF option. It is for developers who tune DTMF or work with the lower layers; [DTMF](/guides/dtmf) covers reading and sending digits on a call.

## When To Use This

Read it when a peer sends digits only as tones, when you build tones or detect them outside a call, when you use an `AudioPipeline` directly, or when you change DTMF timing.

## How Tones Sound

A `CarrierCall`, and an RTP call that falls back to in-band tones, renders each digit as an ITU-T Q.23 dual tone: -9 dBm0 for the low tone and -7 dBm0 for the high one, with 2 ms raised-cosine ramps and 50 ms of silence after each.

## Detect Digits In The Audio

Some peers send digits only as tones in the audio, such as a PBX trunk set to in-band DTMF. Set `CallOptions.Audio.DetectInBandDtmf` to true and the call runs a `DtmfToneDetector` on its decoded inbound audio; its digits arrive with `DtmfSource.InBand`, a start time, and a duration. The setting is on every call kind's options record, false by default, and costs CPU on every inbound frame.

Many peers send a digit both ways, as tones and as an RFC 4733 or carrier event. A `DtmfDeduplicator` merges the two: when the same key arrives out-of-band within 200 ms of the in-band one, the out-of-band digit is delivered and the in-band one dropped. To give the out-of-band event that chance, an in-band digit is delivered 200 ms after its tone ends. A key pressed twice in quick succession is still delivered twice.

The detector cuts the audio into 10 ms blocks and accepts a digit when both tones win their groups, hold steady, sit within 2.5% of the Q.23 frequencies, reach `MinLevelDbm0`, keep within the twist limits, carry most of the block's power, and show none of the harmonic structure of speech or music. A digit needs at least `MinTone` (40 ms) of tone and ends after `MinPause` (40 ms) without it. It works at any sample rate from 8 kHz that is a multiple of 100 Hz.

`DtmfToneGenerator` and `DtmfToneDetector` also work on their own, on 16-bit mono PCM:

```csharp
using HPD.Calls;

var generator = new DtmfToneGenerator(sampleRate: 8000);
foreach (char key in "159#")
{
    DtmfDigits.TryParse(key, out DtmfDigit digit);
    generator.Enqueue(digit, TimeSpan.FromMilliseconds(100)); // 100 ms tone, then 50 ms of silence
}

var detector = new DtmfToneDetector(sampleRate: 8000);
Action<DtmfEvent> print = dtmf =>
    Console.WriteLine($"{DtmfDigits.ToChar(dtmf.Digit)} {dtmf.Source} {dtmf.Duration?.TotalMilliseconds} ms");

short[] block = new short[160]; // 20 ms at 8 kHz
DateTimeOffset at = DateTimeOffset.UnixEpoch;
int samples;
while ((samples = generator.Render(block)) > 0)
{
    detector.Process(block.AsSpan(0, samples), at, print);
    at += TimeSpan.FromSeconds(samples / 8000.0);
}

detector.Flush(print);
```

It prints:

```text:no-line-numbers
1 InBand 90 ms
5 InBand 90 ms
9 InBand 100 ms
# InBand 100 ms
```

A detected duration can read up to 20 ms short, because blocks only partly covered by a tone do not count. `Render` returns 0 once the queue is empty and allocates nothing; neither does `Process`.

## Send Digits From An RTP Pipeline

`AudioPipeline.SendDtmfAsync(ReadOnlyMemory<DtmfDigit> digits, TimeSpan tone, CancellationToken)` is what an RTP call's `Dtmf.SendAsync` runs. It takes tones from 10 ms to 60 s. Received events go to `AudioPipelineOptions.TelephoneEventReceived` as one `RtpTelephoneEventObservation` per key press, with `Code`, `StartedAt`, `Duration`, and `EndSeen`:

```csharp
using HPD.Calls;
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.RtpTransport;

public static class PipelineDigits
{
    // The sender and receiver come from an RtpTransport you created; see Audio Pipeline.
    public static AudioPipelineOptions Create(RtpSender sender, RtpReceiver receiver, RtpAudioMediaMap map, IAudioCodecFactory codecs) => new()
    {
        Sender = sender,
        Receivers = [receiver],
        MediaMap = map,
        Codecs = codecs,
        Dtmf = new RtpDtmfOptions { Mode = RtpDtmfMode.Rfc4733 },
        TelephoneEventReceived = key =>
            Console.WriteLine($"event {key.Code}, {key.Duration.TotalMilliseconds} ms, end seen {key.EndSeen}")
    };

    public static async Task SendPinAsync(AudioPipeline pipeline, CancellationToken cancellationToken)
    {
        if (pipeline.CanSendDtmf)
        {
            DtmfDigit[] pin = [DtmfDigit.Four, DtmfDigit.Two, DtmfDigit.Pound];
            await pipeline.SendDtmfAsync(pin, TimeSpan.FromMilliseconds(100), cancellationToken);
        }
    }
}
```

Events share the audio stream's SSRC and sequence numbers. Each digit sends a start packet with the marker bit, packets with growing durations one packet time apart, then `EndPacketCount` end packets one packet time apart. A tone longer than a 16-bit duration splits into segments. With the jitter buffer on, event packets take their sequence numbers out of playout without counting as loss.

While a digit plays, it owns the packet-time slots when `SuppressAudioDuringEvents` is true (the default), always for in-band tones, and always when the telephone-event clock differs from the codec's. With send scheduling, the audio queue waits, so nothing is lost and its latency grows by the digit's length; without scheduling, frames written meanwhile are dropped and counted in `SuppressedOutboundFrames`. `ClearAsync` does not cancel digits. Calls run one at a time in order; cancellation lets the digit in progress finish and drops the rest; disposing the session ends the digit in progress at once, sending its end packets back to back.

## Options

`RtpDtmfOptions` (in `HPD.Audio.Rtp`) is on `RtpCallOptions.Dtmf`, `AudioPipelineOptions.Dtmf`, and `SipMediaOptions.Dtmf`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Mode` | `RtpDtmfMode` | `Auto` | `Auto`: RFC 4733 when negotiated, else in-band tones on G.711 or L16. `Rfc4733`, `InBand`, or `Off`. |
| `Volume` | `byte` | 10 | The RFC 4733 volume of sent events, in -dBm0, 0 to 63. |
| `InterDigitGap` | `TimeSpan` | 50 ms | The pause between sent digits, 0 to 5 s. |
| `EndPacketCount` | `int` | 3 | End packets per event, one packet time apart, 1 to 5. |
| `SuppressAudioDuringEvents` | `bool` | true | Digits own the packet-time slots; false interleaves audio and events when the clock rates match. |
| `ReceiveEndTimeout` | `TimeSpan?` | null | How long a received event may go without a packet before it completes; null is five remote packet times, at least 250 ms. At most one minute. |

The other DTMF options:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `CallOptions.Audio.DetectInBandDtmf` | `bool` | false | Runs the in-band detector on decoded inbound audio. |
| `RtpCallOptions.TelephoneEvents` | `bool` | true | Offers and accepts RFC 4733 telephone events on an RTP call. |
| `CarrierCallOptions.SendDtmfAsTones` | `bool` | true | Sends a carrier call's digits as tones; false makes `CanSendDtmf` false. |
| `DtmfToneOptions.LowGroupDbm0`, `HighGroupDbm0` | `double` | -9, -7 | The generator's tone levels. |
| `DtmfToneOptions.Ramp`, `Gap` | `TimeSpan` | 2 ms, 50 ms | The generator's rise and fall time, and the silence after each tone. |
| `DtmfDetectorOptions.MinLevelDbm0` | `double` | -30 | The weakest tone accepted. |
| `DtmfDetectorOptions.MaxTwistDb`, `MaxReverseTwistDb` | `double` | 8, 4 | How far the high tone may be below, or above, the low tone. |
| `DtmfDetectorOptions.MinTone`, `MinPause` | `TimeSpan` | 40 ms, 40 ms | The shortest digit, and the shortest pause between digits. |

`Call.SendDtmfAsync` takes a tone length from 40 ms to 5 s, 100 ms when null. A received RFC 4733 event shorter than 10 ms with no end packet is dropped.

Disposing the pipeline, or a renegotiation that stops sending, ends a digit in progress at once: its end packets go out back to back, and `SendDtmfAsync` throws `InvalidOperationException` for the digits left.

## Pitfalls

### In-Band Digits Arrive 200 ms After The Tone

That is the deduplication hold. Out-of-band digits are not held.

### Audio Latency Grows While Digits Play

With scheduling, the audio queue waits while a digit owns the packet-time slots. Send digits between utterances, or set `SuppressAudioDuringEvents` to false when the telephone-event clock matches the codec's.

## Next

- [DTMF](/guides/dtmf): digits on every call kind.
- [SIP Media](/guides/sip-media): telephone events on SIP calls, payload type 101.
- [Audio Pipeline](/guides/audio-pipeline): the pipeline these options apply to.
