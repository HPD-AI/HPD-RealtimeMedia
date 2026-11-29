# DTMF

This guide reads and sends telephone keypad digits (DTMF) on every kind of call: browser calls, phone calls through a carrier, RTP sessions, and bridges. It is for developers building menus, PIN entry, or anything else driven by keys.

## When To Use This

Every `AudioCall` has the same three DTMF members: `ReadDtmfAsync` yields the digits the peer sends, `SendDtmfAsync` sends digits, and `CanSendDtmf` says whether sending works now. Code written against them runs on any call kind. What differs is how the digits travel:

| Call kind | Digits received | Digits sent |
| --- | --- | --- |
| [`WebRtcAudioCall`](/reference/webrtc-audio-call) | RFC 4733 telephone events (`DtmfSource.Rfc4733`), with a duration | RFC 4733 telephone events; in-band tones on G.711 when no telephone-event is negotiated |
| [`CarrierAudioCall`](/reference/carrier-audio-call) | The carrier's own digit events (`DtmfSource.Carrier`), without a duration | Dual tones in the outbound audio (`SendDtmfAsTones`, on by default) |
| [`RtpAudioSession`](/guides/rtp-audio-session) and [SIP media](/guides/sip-media) | RFC 4733 events through `TelephoneEventReceived` | `SendDtmfAsync`: RFC 4733 events, or in-band tones on G.711 and L16 |

Any call kind that decodes audio can also find digits sent as tones in the audio, with `DetectInBandDtmf` (`DtmfSource.InBand`). See [In-Band Detection](#in-band-detection).

## Read And Send Digits On A Browser Call

WebRTC calls offer RFC 4733 telephone events with Chrome's payload type numbers: `telephone-event/48000` on 110 beside Opus, and `telephone-event/8000` on 126 beside PCMU and PCMA, each with `a=fmtp:... 0-15`. An answer keeps only the event types whose clock rate matches a chosen codec. Chrome's `RTCDTMFSender` sends on that payload type, and Chrome plays received events.

This server prints every key the browser sends and answers `#` with three digits of its own:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);

    // Ends when the call closes.
    await foreach (DtmfEvent key in call.ReadDtmfAsync())
    {
        Console.WriteLine($"{DtmfDigits.ToChar(key.Digit)} ({key.Source}, {key.Duration?.TotalMilliseconds} ms)");
        if (key.Digit == DtmfDigit.Pound && call.CanSendDtmf)
        {
            await call.SendDtmfAsync("123", TimeSpan.FromMilliseconds(120), ct);
        }
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.MapWebRtcAudioCalls(webrtc);
app.Run();
```

A received RFC 4733 digit is published once, when its end packet arrives or its end timeout passes, with the time the event started and its total duration. `SendDtmfAsync` returns after the last end packet of the last digit is sent.

`CanSendDtmf` is true while the call's session sends and either a telephone-event payload type is negotiated, or `RtpDtmfOptions.Mode` allows in-band tones and the sending codec is G.711 or L16. It is false on an Opus call that negotiated no telephone-event, on a call that only receives, and before the call connects.

## Send Digits From The Browser

The TypeScript client's `sendDtmf(tones, durationMs = 100, gapMs = 70)` plays digits through the browser's `RTCDTMFSender`, and the server reads them with `ReadDtmfAsync`:

```ts
import { RealtimeAudioCall, RealtimeMediaError } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({ endpoint: '/offer' });
try {
  await call.sendDtmf('1234#');      // resolves after the browser played the last tone
  await call.sendDtmf('9', 200, 100); // a 200 ms tone, 100 ms gap
} catch (error) {
  if (error instanceof RealtimeMediaError && error.reason === 'dtmf_unavailable') {
    console.log('this call cannot send DTMF now');
  } else {
    throw error;
  }
}

export {};
```

`tones` takes `0` to `9`, `*`, `#`, `A` to `D`, and `,` for a two-second pause. `durationMs` is 40 to 6000 and `gapMs` at least 30; other values throw `RangeError`. The call throws `RealtimeMediaError` with reason `dtmf_unavailable` when it is closed, only receives, or the browser negotiated no telephone-event. Chrome rounds each tone up to whole 20 ms packets, so the server reports a 100 ms tone as 120 ms.

## Send Digits On A Phone Call

A carrier media stream carries no digit events toward the caller, so a `CarrierAudioCall` sends each digit as an ITU-T Q.23 dual tone in its outbound audio: -9 dBm0 for the low tone and -7 dBm0 for the high one, with 2 ms raised-cosine ramps and 50 ms of silence after each. `CanSendDtmf` is `CarrierAudioCallOptions.SendDtmfAsTones`, true by default.

The tones queue whole behind the audio already written, so they keep its order and its backpressure, and audio written meanwhile goes before or after a digit, never inside it. Call `ClearOutboundAudioAsync` first to send them at once:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await foreach (DtmfEvent key in call.ReadDtmfAsync())
    {
        if (key.Digit == DtmfDigit.Zero)
        {
            await call.ClearOutboundAudioAsync(ct);          // drop queued speech
            await call.SendDtmfAsync("0", cancellationToken: ct); // the caller hears the 0 tone
        }
    }
});

app.UseWebSockets();
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = Environment.GetEnvironmentVariable("PUBLIC_URL");
    carriers.Call = new CarrierAudioCallOptions { DetectInBandDtmf = true };
    carriers.AddTwilio(new()
    {
        AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
        AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!
    });
});
app.Run();
```

Cancellation stops before the next digit, never inside one, so no tone is cut short. Two senders' digits do not interleave. A digit sent while the call ends throws `AudioCallException` with `InvalidState`.

## In-Band Detection

Some peers send digits only as tones in the audio, such as a PBX trunk set to in-band DTMF. Set `AudioCallOptions.DetectInBandDtmf` to true and the call runs a `DtmfToneDetector` on its decoded inbound audio; its digits arrive with `DtmfSource.InBand`, a start time, and a duration. The setting is on every call kind's options record, false by default, and costs CPU on every inbound frame.

Many peers send a digit both ways, as tones and as an RFC 4733 or carrier event. A `DtmfDeduplicator` merges the two: when the same key arrives out-of-band within 200 ms of the in-band one, the out-of-band digit is delivered and the in-band one dropped. To give the out-of-band event that chance, an in-band digit is delivered 200 ms after its tone ends. A key pressed twice in quick succession is still delivered twice.

The detector cuts the audio into 10 ms blocks and accepts a digit when both tones win their groups, hold steady, sit within 2.5% of the Q.23 frequencies, reach `MinLevelDbm0`, keep within the twist limits, carry most of the block's power, and show none of the harmonic structure of speech or music. A digit needs at least `MinTone` (40 ms) of tone and ends after `MinPause` (40 ms) without it. It works at any sample rate from 8 kHz that is a multiple of 100 Hz.

`DtmfToneGenerator` and `DtmfToneDetector` also work on their own, on 16-bit mono PCM:

```csharp
using HPD.Audio.Calls;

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

## Digits Through A Bridge

[`AudioBridge`](/guides/bridge-calls#dtmf-through-a-bridge) forwards each digit one leg receives to the other leg with `SendDtmfAsync` when that leg's `CanSendDtmf` is true, which every call kind in these packages can be. Browser to phone, phone to browser, and phone to phone bridges relay digits: an RFC 4733 digit from a browser reaches a caller as tones, and a caller's key reaches a browser as an RFC 4733 event.

Audio passes through a bridge as audio, so tones in one leg's audio reach the other leg whatever the bridge does with digits. When the receiving leg also turns those tones into a digit, the bridge forwards that digit too, and a DTMF-capable far leg gets the key twice: once as tones in its audio and once as a forwarded digit. A carrier leg with `DetectInBandDtmf` does exactly that with every key the caller sends as tones. Leave `DetectInBandDtmf` off on a bridged carrier leg unless the far side ignores tones in its audio, or set `AudioBridgeOptions.Dtmf` to `Drop` and handle digits in `DtmfReceived`.

## Send Digits From An RTP Session

`RtpAudioSession.SendDtmfAsync(ReadOnlyMemory<DtmfDigit> digits, TimeSpan tone, CancellationToken)` is what an RTP call's `SendDtmfAsync` runs. It takes tones from 10 ms to 60 s. Received events go to `RtpAudioSessionOptions.TelephoneEventReceived` as one `RtpTelephoneEventObservation` per key press, with `Code`, `StartedAt`, `Duration`, and `EndSeen`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.Transport;

public static class SessionDigits
{
    public static RtpAudioSessionOptions Create(IDatagramPath path, RtpAudioMediaMap map, IAudioCodecFactory codecs) => new()
    {
        Path = path,
        Keying = RtpKeying.None,
        MediaMap = map,
        Codecs = codecs,
        Dtmf = new RtpDtmfOptions { Mode = RtpDtmfMode.Rfc4733 },
        TelephoneEventReceived = key =>
            Console.WriteLine($"event {key.Code}, {key.Duration.TotalMilliseconds} ms, end seen {key.EndSeen}")
    };

    public static async Task SendPinAsync(RtpAudioSession session, CancellationToken cancellationToken)
    {
        if (session.CanSendDtmf)
        {
            DtmfDigit[] pin = [DtmfDigit.Four, DtmfDigit.Two, DtmfDigit.Pound];
            await session.SendDtmfAsync(pin, TimeSpan.FromMilliseconds(100), cancellationToken);
        }
    }
}
```

Events share the audio stream's SSRC and sequence numbers. Each digit sends a start packet with the marker bit, packets with growing durations one packet time apart, then `EndPacketCount` end packets one packet time apart. A tone longer than a 16-bit duration splits into segments. With the jitter buffer on, event packets take their sequence numbers out of playout without counting as loss.

While a digit plays, it owns the packet-time slots when `SuppressAudioDuringEvents` is true (the default), always for in-band tones, and always when the telephone-event clock differs from the codec's. With pacing, the audio queue waits, so nothing is lost and its latency grows by the digit's length; without pacing, frames written meanwhile are dropped and counted in `SuppressedOutboundFrames`. `ClearAsync` does not cancel digits. Calls run one at a time in order; cancellation lets the digit in progress finish and drops the rest; disposing the session ends the digit in progress at once, sending its end packets back to back.

## Options

`RtpDtmfOptions` (in `HPD.Audio.Rtp`) is on `RtpAudioCallOptions.Dtmf`, `RtpAudioSessionOptions.Dtmf`, and `SipMediaOptions.Dtmf`:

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
| `AudioCallOptions.DetectInBandDtmf` | `bool` | false | Runs the in-band detector on decoded inbound audio. |
| `RtpAudioCallOptions.TelephoneEvents` | `bool` | true | Offers and accepts RFC 4733 telephone events on an RTP call. |
| `CarrierAudioCallOptions.SendDtmfAsTones` | `bool` | true | Sends a carrier call's digits as tones; false makes `CanSendDtmf` false. |
| `DtmfToneOptions.LowGroupDbm0`, `HighGroupDbm0` | `double` | -9, -7 | The generator's tone levels. |
| `DtmfToneOptions.Ramp`, `Gap` | `TimeSpan` | 2 ms, 50 ms | The generator's rise and fall time, and the silence after each tone. |
| `DtmfDetectorOptions.MinLevelDbm0` | `double` | -30 | The weakest tone accepted. |
| `DtmfDetectorOptions.MaxTwistDb`, `MaxReverseTwistDb` | `double` | 8, 4 | How far the high tone may be below, or above, the low tone. |
| `DtmfDetectorOptions.MinTone`, `MinPause` | `TimeSpan` | 40 ms, 40 ms | The shortest digit, and the shortest pause between digits. |

`AudioCall.SendDtmfAsync` takes a tone length from 40 ms to 5 s, 100 ms when null. A received RFC 4733 event shorter than 10 ms with no end packet is dropped.

## What Is Verified

- **Chrome** (Chromium 156, Opus call): `call.sendDtmf('1234#', 100, 70)` arrived as `1234#`, each digit `Rfc4733` with a 120 ms duration; the server's `SendDtmfAsync("9")` went out on payload type 110 and Chrome played it. No packets were lost during the digits. DTMF on a PCMU call has not been run in Chrome.
- **Asterisk 22.11.0 and FreeSWITCH 1.11.3**: RFC 4733 `1234#` both ways through SIP media. See [Compatibility](/reference/compatibility#sip-equipment).
- **Carriers and bridges**: against the test suite's fake Twilio, digits sent to a caller decode as the right tones in order, in-band detection is deduplicated against the carrier's events, and bridges relay digits between RTP and carrier legs. A real Twilio call is not verified.
- **Tones**: the generator through µ-law and A-law into the detector finds all 16 keys.

## Pitfalls

### NotSupportedException From SendDtmfAsync

`CanSendDtmf` was false: an Opus call with `TelephoneEvents = false`, `Mode = Off`, a receive-only call, or a carrier call with `SendDtmfAsTones = false`. Check `CanSendDtmf` before sending.

### Digits Arrive Late On A Phone Call

Tones queue behind the speech already written. Call `ClearOutboundAudioAsync` first when the digit must go now.

### In-Band Digits Arrive 200 ms After The Tone

That is the deduplication hold. Out-of-band digits are not held.

### A Digit Arrives Twice Through A Bridge

See [Digits Through A Bridge](#digits-through-a-bridge).

## Next

- [SIP Media](/guides/sip-media): telephone events on SIP calls, payload type 101.
- [Bridge Calls](/guides/bridge-calls): forwarding digits between two calls.
- [AudioCall](/reference/audio-call#senddtmfasync): the exact checks `SendDtmfAsync` runs.
- [TypeScript Client API](/reference/typescript-client-api): `sendDtmf` and its errors.
