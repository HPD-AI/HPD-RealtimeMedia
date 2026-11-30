# CarrierAudioCall

Every public member of `CarrierAudioCall`, the phone call carried over a carrier's media WebSocket, and of the types it uses: `CarrierCallInfo`, `CarrierAudioCallOptions`, `CarrierPlayoutOptions`, `CarrierAudioCallStatistics`, and `ICarrierCallControl`. This page is for developers who handle phone calls or tune how their audio is delivered.

| Type | Kind | Summary |
| --- | --- | --- |
| `CarrierAudioCall` | sealed class | A phone call over a carrier's media WebSocket, such as Twilio Media Streams. |
| `CarrierCallInfo` | sealed class | What the carrier said about the call when its stream started. |
| `CarrierAudioCallOptions` | sealed record | The call's audio rate, framing, playout, pacing, and limits. |
| `CarrierPlayoutOptions` | sealed record | Paced inbound playout. |
| `CarrierAudioCallStatistics` | record struct | The carrier-specific media counters. |
| `ICarrierCallControl` | interface | Ends a call through the carrier's own API. |

All of them are in the `HPD-Audio.Carriers` package, namespace `HPD.Audio.Carriers`. `HPD-RealtimeMedia.AspNetCore` references it, and so does each provider package, such as `HPD-Audio.Carriers.Twilio`.

## CarrierAudioCall

```csharp
public sealed partial class CarrierAudioCall : AudioCall
```

A phone call whose audio a carrier sends over a WebSocket: G.711 in both directions, DTMF both ways, and the carrier's marks and clear. It is an [`AudioCall`](/reference/audio-call), so a handler reads `ReadAudioAsync` or `InboundAudio`, writes `OutboundAudio` or calls `PlayAsync`, and hangs up as with any call. Cast the handler's call to `CarrierAudioCall` only for `Info` and `CarrierStatistics`.

A call the carrier announced is `Connected` when it is created: the carrier has already answered. A call this side dialed (`TwilioCarrier.DialAsync`, or `IAudioCallDialer` on a carrier route) starts in `Connecting` without a stream and connects when the answered call's stream starts. Its `Id` is the carrier's call id, Twilio's `CallSid`.

| Identity | Value |
| --- | --- |
| `Route` | The carrier's name, such as `twilio`. |
| `From`, `To` | `CarrierCallInfo.From` and `To` as an `AudioCallParty`: a number that parses as a phone number goes in `Number` in E.164 with its plus; any other text, such as `client:alice`, goes in `Uri`. Null when the carrier gives none. |

See [Call Identity](/guides/call-identity).

| Member | Kind | Summary |
| --- | --- | --- |
| `Info` | property | What the carrier said about the call when its stream started; for a dialed call, what the dial said until then. |
| `Statistics` | property | Media messages received and dropped; no round-trip time. |
| `CarrierStatistics` | property | The carrier-specific counters. |
| `CanSendDtmf` | property | `SendDtmfAsTones`: digits go to the caller as dual tones in the outbound audio. |
| `ReadStartAsync` | static method | Reads a socket until the carrier's start message. |
| `Start` | static method | Starts a connected call on a socket whose start was read. |

The members it inherits, such as `HangUpAsync`, `ClearOutboundAudioAsync`, and `ReadDtmfAsync`, are on [AudioCall](/reference/audio-call). A [`CarrierCallEndpoint`](/reference/carrier-call-endpoint) creates these calls; you call `ReadStartAsync` and `Start` only when you run a media socket without one.

### The Audio

**Inbound.** Each media message is decoded from G.711 and, at another `SampleRate`, resampled. When the carrier's timestamps jump, the gap is filled with concealed audio, so the inbound stream keeps real time; a gap longer than `MaxConcealedGap` is concealed up to that length and the next frame carries `AudioFrameFlags.Discontinuity`. A message whose chunk number does not advance is a duplicate and is dropped, and so is one whose timestamp is more than half its own duration behind the stream while `ConcealTimestampGaps` is on. By default each message is delivered as it arrives, which gives the lowest delay; `InboundPlayout` paces delivery instead.

**Outbound.** Frames written to `OutboundAudio` are regrouped into `FrameDuration` frames, encoded, and paced: the call sends while it estimates the carrier holds less than `PlayoutLead` of unplayed audio. During continuous output the call sends a mark after every 200 ms of audio, and once the audio stops; the carrier's echo of a mark says everything before it has played, which corrects the estimate for clock drift. `MaxQueuedDuration` bounds the local queue: beyond it `TryWrite` returns false and `WriteAsync` waits. One frame always fits an empty queue.

**Clearing.** `ClearOutboundAudioAsync` drops the local queue and sends the carrier a clear ahead of anything else, which drops the audio the carrier buffered. A voice agent calls it when the caller starts speaking. It returns an `AudioPlaybackClear` with the cut: the last confirmed position plus the time played since by the local estimate, at most what was sent.

**Playback.** `Playback.Accuracy` is `CarrierConfirmed` when the protocol has marks, as Twilio's does: `Playback.Played` moves on each echoed mark, so it lags the carrier by at most about 200 ms, and a `Playback.Mark` sends a carrier mark at its position and is reached on that mark's echo. Without marks it is `Sent`: the audio handed to the socket. The timeline includes the DTMF tones the call queues behind the audio. See [Play Audio](/guides/play-audio).

**Flushing.** `OutboundAudio.FlushAsync` sends any partial frame, then waits until the carrier has played everything queued: until the echo of a mark sent after it, a clear, or the call ending. Without an echo it gives up after the queued duration plus 5 seconds.

`OutboundAudio` is typed `IAudioSink` and implements `IClearableAudioSink`. Its `QueuedDuration` counts audio queued locally, waiting for a whole frame, and estimated to be buffered at the carrier.

### Choose The Audio Format

`InboundAudio` and `OutboundAudio` carry 16-bit PCM, mono, at `SampleRate`. With `SampleRate` null they run at the carrier's rate, 8000 Hz on the public telephone network. A dialed call has both from the start; audio written before its stream starts is dropped. Set `SampleRate` to what your code wants, and the call resamples at its edge:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.Resampling;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    Console.WriteLine($"Inbound audio: {call.InboundAudio.Format.SampleRate} Hz"); // 16000
    await call.WaitForEndAsync(ct);
})
.AddTwilio(builder.Configuration.GetSection("Twilio"))
.AddCarriers(carriers => carriers.Call = new CarrierAudioCallOptions
{
    SampleRate = 16000,                              // what a speech recognizer takes
    ResamplerQuality = AudioResamplerQuality.LowLatency,
    PlayoutLead = TimeSpan.FromMilliseconds(80)
});

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

Write outbound frames at the same rate, mono, or let `PlayAsync` convert them. The endpoint gives every call it admits the same options. Configuration sets the same values under `Twilio:Calls` (`SampleRate`, `ResamplerQuality`, `PlayoutLead`); see [Configuration Schema](/reference/configuration-schema).

### Hanging Up

When the call closes, it stops its sender and ends the call at the carrier:

- With an `ICarrierCallControl` (Twilio has one), the call asks the carrier's API to end the call, unless the carrier already stopped the stream. It waits up to 5 seconds; a failure or refusal is logged as a Warning (event 4100 or 4101).
- Without one, the call sends the protocol's in-band hang-up when the protocol has one.

Then it closes the socket with a normal closure (1000).

| What happened | `End` | REST hang-up |
| --- | --- | --- |
| The carrier sent its stop message (the caller hung up) | `RemoteHungUp` | No |
| The socket closed or dropped without a stop | `RemoteHungUp` | Yes |
| Your handler returned, or called `HangUpAsync` | `HungUp` | Yes |
| The host or endpoint stopped | `HostStopped` | Yes |
| A dialed call hung up before its stream started | `HungUp` | Yes, which cancels the ringing call, unless the carrier already reported how it ended |
| A dialed call the carrier reported `busy`, `no-answer`, `failed`, or `canceled` | `Failed` | No |

The call owns the socket: one receive loop reads it and one sender writes it.

### Info

```csharp
public CarrierCallInfo Info { get; }
```

What the carrier said about the call when its stream started. A dialed call's `Info` comes from the dial, with no `StreamId`, and changes to the stream's when the stream starts. See [CarrierCallInfo](#carriercallinfo).

### Statistics

```csharp
public override AudioCallStatistics Statistics { get; }
```

`ReceivedPackets` is the media messages received and decoded, `DroppedPackets` the messages dropped (malformed, duplicate, or longer than `MaxMessageBytes`), and `RoundTripTime` is always null.

### CarrierStatistics

```csharp
public CarrierAudioCallStatistics CarrierStatistics { get; }
```

A snapshot of the carrier-specific counters. See [CarrierAudioCallStatistics](#carrieraudiocallstatistics).

### CanSendDtmf

```csharp
public override bool CanSendDtmf { get; }
```

`CarrierAudioCallOptions.SendDtmfAsTones`, true by default. It does not change during the call. A carrier media stream carries no digit events toward the caller, so `SendDtmfAsync` renders each digit as an ITU-T Q.23 dual tone for the tone duration, followed by 50 ms of silence, at the carrier's rate: -9 dBm0 for the low tone and -7 dBm0 for the high one, with 2 ms raised-cosine ramps. Each digit is queued whole behind the outbound audio already written, so audio written meanwhile goes before or after a digit, never inside it, and a digit waits while the queue lacks room. Call `ClearOutboundAudioAsync` first to send digits at once. Audio written at another `SampleRate` passes a resampler that can hold up to one frame; that remainder follows the digits.

Cancellation stops before the next digit, never inside one. Calls are serialized, so two senders' digits do not interleave. A digit sent while the call ends throws `AudioCallException` with `InvalidState`. With `SendDtmfAsTones` false, `SendDtmfAsync` throws `NotSupportedException`.

Digits the caller presses arrive through `ReadDtmfAsync`, each as a `DtmfEvent` with `DtmfSource.Carrier`, the time it was received as `StartedAt`, and no `Duration`. With `DetectInBandDtmf`, tones in the decoded inbound audio also arrive, as `DtmfSource.InBand` digits with a duration, unless the carrier reported the same digit within 200 ms. See [DTMF](/guides/dtmf#send-digits-on-a-phone-call).

### ReadStartAsync

```csharp
public static ValueTask<CarrierCallInfo> ReadStartAsync(
    WebSocket socket,
    ICarrierProtocol protocol,
    TimeSpan timeout,
    CancellationToken cancellationToken = default)
```

Reads the socket until the carrier's start message and returns the call it describes. Connected and unknown messages before it are skipped; a message before the start may be at most 16 KiB.

| Exception | When |
| --- | --- |
| `TimeoutException` | No start arrived within `timeout`. |
| `CarrierProtocolException` | The start was malformed, or the stream stopped or closed first. |
| `ArgumentOutOfRangeException` | `timeout` is not positive. |

### Start

```csharp
public static CarrierAudioCall Start(
    WebSocket socket,
    ICarrierProtocol protocol,
    CarrierCallInfo info,
    CarrierAudioCallOptions options,
    ICarrierCallControl? control = null)
```

Starts a connected call on a socket whose start message `ReadStartAsync` read, with the protocol that read it. The call owns the socket from here on. `control` ends the call through the carrier's API on hang-up.

| Exception | When |
| --- | --- |
| `ArgumentException` | `info.MediaFormat` is not mono PCMU or PCMA at 8000, 16000, 24000, 32000, 44100, or 48000 Hz. |
| `ArgumentOutOfRangeException` | An option is out of range; see [CarrierAudioCallOptions](#carrieraudiocalloptions). |

## CarrierCallInfo

```csharp
public sealed class CarrierCallInfo
```

| Property | Type | Description |
| --- | --- | --- |
| `Carrier` | `string` | The carrier's name, such as `twilio`. |
| `CallId` | `string` | The carrier's id for the call; also the call's `Id`. |
| `StreamId` | `string?` | The carrier's id for the media stream, or null for a dialed call whose stream has not started. |
| `AccountId` | `string?` | The carrier account the call belongs to, or null when the carrier does not say. |
| `From` | `string?` | The caller's number, or null when unknown. |
| `To` | `string?` | The called number, or null when unknown. |
| `Direction` | `AudioCallDirection` | `Inbound` when a caller dialed one of the carrier's numbers, `Outbound` when this side dialed out through the carrier, such as with `TwilioCarrier.DialAsync`. It is also the call's `AudioCall.Direction`. `AudioCallDirection` is in `HPD.Audio.Calls`; see [AudioCall](/reference/audio-call#audiocalldirection). |
| `CustomParameters` | `IReadOnlyDictionary<string, string>` | The parameters the answer attached to the stream, without the ones the provider package adds for itself. |
| `MediaFormat` | `EncodedAudioFormat` | The stream's audio: G.711 PCMU or PCMA, mono, at the carrier's rate (8000 for the public telephone network). |

`Carrier`, `CallId`, and `MediaFormat` are `required`; a provider's protocol fills them and `StreamId` from the start message.

## CarrierAudioCallOptions

```csharp
public sealed record CarrierAudioCallOptions : AudioCallOptions
```

Set it on `CarrierCallsBuilder.Call` (in ASP.NET Core, through `AddCarriers`), under `Twilio:Calls` in configuration, or on `CarrierCallEndpointOptions.Call`. It also has the members every call kind shares, `InboundAudioSink`, `InboundFrameCapacity`, and `DetectInBandDtmf`; see [AudioCall](/reference/audio-call#audiocalloptions).

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `SampleRate` | `int?` | null (the carrier's rate, 8000) | The rate of `InboundAudio` and `OutboundAudio`: 8000, 16000, 24000, 32000, 44100, or 48000. Audio is resampled at the call's edge. |
| `ResamplerQuality` | `AudioResamplerQuality` | `Standard` | The resampler filter when `SampleRate` differs from the carrier's rate. |
| `FrameDuration` | `TimeSpan` | 20 ms | The duration of frames sent to the carrier, and of paced or concealed inbound frames: 10 to 60 ms, a whole number of samples at the carrier's and the call's rates. |
| `InboundPlayout` | `CarrierPlayoutOptions?` | null | Paced inbound playout; null delivers each media message as it arrives. |
| `ConcealTimestampGaps` | `bool` | true | Fill a jump in the carrier's media timestamps with concealed audio. |
| `MaxConcealedGap` | `TimeSpan` | 1 s | The longest gap concealed; the frame after a longer gap is flagged `Discontinuity`. Must not be negative. |
| `MaxQueuedDuration` | `TimeSpan` | 2 s | How much outbound audio waits locally before writes see backpressure. Must be positive. |
| `SendDtmfAsTones` | `bool` | true | Sends `SendDtmfAsync` digits as dual tones in the outbound audio, queued behind the audio already written. False makes `CanSendDtmf` false. |
| `PlayoutLead` | `TimeSpan` | 100 ms | How far ahead of the carrier's playout outbound audio is sent. A shorter lead lets a clear cut speech off sooner. At least `FrameDuration`. |
| `StartTimeout` | `TimeSpan` | 10 s | How long the endpoint waits for the carrier's start message. Must be positive. |
| `MaxMessageBytes` | `int` | 65536 | The largest WebSocket message read; a longer one is skipped and counted as dropped. At least 1024. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock for pacing, playout, DTMF timestamps, and timeouts. |
| `LoggerFactory` | `ILoggerFactory?` | null | The call's logger (category `HPD.Audio.Carriers.CarrierAudioCall`, event ids 4100-4199). A `CarrierCallEndpoint` fills it with its own `LoggerFactory` when null. |

The options are checked when a call starts, and by the `CarrierCallEndpoint` constructor against the 8000 Hz carrier rate; the first value out of range throws `ArgumentOutOfRangeException` naming it.

### Paced Inbound Playout

A carrier sends audio over TCP, which never loses or reorders it but delivers it in bursts after a stall. By default the call passes each burst straight on. For code that plays the audio out, such as a bridge to a speaker, set `InboundPlayout` to smooth it:

```csharp
using HPD.Audio.Carriers;

CarrierAudioCallOptions smooth = new CarrierAudioCallOptions
{
    InboundPlayout = new CarrierPlayoutOptions { InitialDelay = TimeSpan.FromMilliseconds(80) }
};
```

Received audio then waits in a buffer and leaves it one frame at a time on a local clock, every `FrameDuration`. Playout starts once `InitialDelay` is buffered. When the buffer runs dry, the call plays a concealed frame, counts an underrun, and raises its target delay by 20 ms, up to `MaxDelay`. While the buffer stays more than two frames above the target, it drops frames to cut the delay: after 500 ms only quiet frames, after 1 s any frame, never two in a row. The target decays by 10 ms per 20 s without an underrun, down to `MinDelay`.

## CarrierPlayoutOptions

```csharp
public sealed record CarrierPlayoutOptions
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `InitialDelay` | `TimeSpan` | 60 ms | How much audio is buffered before playout starts. At least `MinDelay`. |
| `MinDelay` | `TimeSpan` | 20 ms | The lowest target delay the buffer decays to. At least the call's `FrameDuration`. |
| `MaxDelay` | `TimeSpan` | 300 ms | The highest target delay underruns raise it to. At least `InitialDelay`, at most 5 s. |

## CarrierAudioCallStatistics

```csharp
public readonly record struct CarrierAudioCallStatistics(
    long MediaMessagesReceived,
    long MediaMessagesSent,
    long DroppedMessages,
    TimeSpan ConcealedAudio,
    long Underruns,
    long DroppedForLatency,
    long MarksSent,
    long MarksAcknowledged,
    TimeSpan? CarrierBuffered);
```

| Counter | Counts |
| --- | --- |
| `MediaMessagesReceived` | Media messages received and decoded. |
| `MediaMessagesSent` | Media messages sent. |
| `DroppedMessages` | Messages dropped: malformed, duplicate, or longer than `MaxMessageBytes`. |
| `ConcealedAudio` | Audio concealed, for timestamp gaps and paced-playout underruns. |
| `Underruns` | Times paced playout ran dry. Zero without `InboundPlayout`. |
| `DroppedForLatency` | Inbound frames paced playout dropped to cut its delay. Zero without `InboundPlayout`. |
| `MarksSent` | Marks sent. |
| `MarksAcknowledged` | Marks the carrier echoed. |
| `CarrierBuffered` | The outbound audio estimated to be buffered at the carrier, or null before any was sent. |

`MarksAcknowledged` far below `MarksSent` during a long call means the carrier does not echo marks; pacing then relies on the local clock alone.

## ICarrierCallControl

```csharp
public interface ICarrierCallControl
{
    ValueTask<bool> HangUpAsync(CarrierCallInfo call, CancellationToken cancellationToken);
}
```

Ends a call through the carrier's own API, such as a REST request. Returns true when the call ended or had already ended, and false when the carrier could not be reached or refused. A provider's `Carrier.CallControl` returns one; `TwilioCarrier`'s calls `TwilioCarrier.HangUpAsync`.

## Related

- [AudioCall](/reference/audio-call): the members every call has, including DTMF and clearing.
- [CarrierCallEndpoint](/reference/carrier-call-endpoint): the endpoint that creates these calls.
- [TwilioCarrier](/reference/twilio-carrier): the Twilio provider.
- [Answer A Phone Call](/getting-started/answer-a-phone-call): a phone call end to end.
