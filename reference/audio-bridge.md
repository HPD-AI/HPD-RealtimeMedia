# AudioBridge

Every public member of `AudioBridge`, which connects two calls so each hears the other, and of `AudioBridgeOptions`, `AudioBridgeDtmf`, and `AudioBridgeStatistics`. This page is for developers who join calls and need the exact behavior.

| Type | Kind | Summary |
| --- | --- | --- |
| `AudioBridge` | sealed class | Forwards each leg's audio to the other, converted, and ends both legs together. |
| `AudioBridgeOptions` | sealed record | The resampler quality, latency limit, DTMF policy, and hang-up behavior. |
| `AudioBridgeDtmf` | enum | What the bridge does with digits a leg receives. |
| `AudioBridgeStatistics` | record struct | The bridge's counters. |

All four are in the `HPD-Audio.Bridging` package, namespace `HPD.Audio.Bridging`. The package depends on `HPD-Audio.Calls`, `HPD-Audio.Primitives`, and `HPD-Audio.Resampling`, and `HPD-RealtimeMedia` references it. [Bridge Calls](/guides/bridge-calls) shows it in a working server.

## AudioBridge

```csharp
public sealed class AudioBridge : IAsyncDisposable
```

Connects two calls of any kind. Audio read from one leg's `InboundAudio` goes to the other leg's `OutboundAudio`, converted to that leg's sample rate and channel count. Stereo becomes mono by averaging the channels, and mono becomes stereo by copying the channel; rates change through a streaming resampler whose output is regrouped into 20 ms frames.

| Member | Kind | Summary |
| --- | --- | --- |
| `Start` | static method | Starts bridging two calls and returns the running bridge. |
| `RunAsync` | static method | Bridges two calls and returns when the bridge stops. |
| `Completion` | property | Completes when the bridge has stopped. |
| `EndedBy` | property | The leg whose end stopped the bridge. |
| `Statistics` | property | The bridge's counters. |
| `StopAsync` | method | Stops bridging and leaves both legs running. |
| `DisposeAsync` | method | Stops the bridge as `StopAsync` does. |

### Start

```csharp
public static AudioBridge Start(AudioCall first, AudioCall second, AudioBridgeOptions? options = null)
```

Checks the legs and returns the running bridge before any audio moves. The bridge then waits for both legs to connect, clears both outbound queues, and forwards audio and DTMF in both directions. Null `options` uses the defaults.

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `first` or `second` is null. |
| `ArgumentException` | The legs are the same call; a leg does not receive into `InboundAudio` (`CanReceiveAudio` is false, or its options set `InboundAudioSink`, which leaves `InboundAudio` completed) or does not send (`CanSendAudio` is false); or a leg's audio is not 16-bit PCM, mono or stereo, at 8, 16, 24, 32, 44.1, or 48 kHz. |
| `ArgumentOutOfRangeException` | `MaxQueuedLatency` is not positive. |

### RunAsync

```csharp
public static Task RunAsync(
    AudioCall first,
    AudioCall second,
    AudioBridgeOptions? options = null,
    CancellationToken cancellationToken = default)
```

Starts a bridge and returns when it stops: when either leg ends, which with `HangUpTogether` also hangs up the other. It throws what `Start` throws, and what faults `Completion`. Canceling `cancellationToken` stops the bridge as `StopAsync` does and throws `OperationCanceledException`, unless a leg had already ended; then the bridge ends as for that leg and `RunAsync` returns.

### Completion

```csharp
public Task Completion { get; }
```

Completes when the bridge has stopped, after it hung up the other leg when it does. It faults when the bridge failed, such as when `DtmfReceived` threw.

### EndedBy

```csharp
public AudioCall? EndedBy { get; }
```

The leg whose end, or failure to connect, stopped the bridge. Null while the bridge runs and after `StopAsync` stopped it.

### Statistics

```csharp
public AudioBridgeStatistics Statistics { get; }
```

A snapshot of the counters. See [AudioBridgeStatistics](#audiobridgestatistics).

### StopAsync

```csharp
public ValueTask StopAsync()
```

Stops bridging and leaves both legs running: neither is hung up, and their audio endpoints stay open. Completes when the bridge has stopped; a failure stays on `Completion`, not thrown here. A leg that had already ended still ends the bridge as usual, including hanging up the other leg with `HangUpTogether`.

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

Stops the bridge as `StopAsync` does. It never hangs up a leg.

### Behavior

- **Starting.** DTMF readers subscribe before the outbound queues are cleared, and audio starts after.
- **Converting.** Each direction builds its conversion chain from the first frame's format, and rebuilds it if the format changes. A frame in a format the bridge cannot convert is skipped.
- **The latency guard.** When the receiving leg's `OutboundAudio` is an `IClearableAudioSink` whose `QueuedDuration` exceeds `MaxQueuedLatency`, the frame is dropped and counted in `DroppedForLatency`. This bounds the delay that clock drift between the legs would otherwise grow. Paced RTP and WebRTC calls and carrier calls report their queue.
- **Ending.** Either leg ending, or failing to connect, stops both directions and sets `EndedBy`. With `HangUpTogether`, the bridge hangs up the other leg with `AudioCallEnd.HungUp`.
- **Ownership.** The bridge never completes or disposes a leg's audio endpoints. The caller keeps the legs and can use or bridge them again after `StopAsync`.
- **Placed calls.** A leg from `IAudioCallDialer.DialAsync` is admitted and still connecting, so a handler can bridge it at once: `AudioBridge.RunAsync(call, await dialer.DialAsync(request, ct), options, ct)`. The bridge waits for it to connect, and a leg that fails to connect, such as with `NoAnswer`, ends the bridge and sets `EndedBy`. See [IAudioCallDialer](/reference/audio-call-dialer).

## AudioBridgeOptions

```csharp
public sealed record AudioBridgeOptions
```

A record, so defaults can be adjusted with `with { ... }`.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Quality` | `AudioResamplerQuality` | `LowLatency` | The resampling filter when the legs run at different rates. |
| `MaxQueuedLatency` | `TimeSpan` | 200 ms | How much audio a leg's outbound queue may hold before the bridge drops audio for it. Must be positive. For a carrier leg the queue includes its playout lead, so keep this above the lead plus one frame. |
| `Dtmf` | `AudioBridgeDtmf` | `ForwardWhenSupported` | What the bridge does with received digits. |
| `DtmfReceived` | `Action<AudioCall, DtmfEvent>?` | null | Gets each digit the bridge does not send to the other leg, with the call that received it. Runs on the bridge's DTMF loop; an exception it throws stops the bridge and faults `Completion`. |
| `HangUpTogether` | `bool` | true | Hang up the other leg with `HungUp` when one leg ends. |

## AudioBridgeDtmf

```csharp
public enum AudioBridgeDtmf
{
    Drop,
    ForwardWhenSupported
}
```

| Value | Effect |
| --- | --- |
| `Drop` | Never sends digits to the other leg; `DtmfReceived` still sees them. |
| `ForwardWhenSupported` | Sends each digit to the other leg with `SendDtmfAsync` when that leg's `CanSendDtmf` is true, with the received duration clamped to 40 ms to 5 s. Otherwise, or when the send throws `AudioCallException` (the other leg is not connected), `DtmfReceived` sees it. |

A digit without a duration, such as a carrier digit, is sent with the default 100 ms tone. Every call kind in these packages can send digits with its default options (`WebRtcAudioCall` with telephone-event negotiated, `CarrierAudioCall` with `SendDtmfAsTones`), so with `ForwardWhenSupported` digits cross the bridge and `DtmfForwarded` counts them. See [DTMF](/guides/dtmf#digits-through-a-bridge).

## AudioBridgeStatistics

```csharp
public readonly record struct AudioBridgeStatistics(
    long FirstToSecondFrames,
    long SecondToFirstFrames,
    long DroppedForLatency,
    long DtmfForwarded,
    long DtmfNotForwarded);
```

| Counter | Counts |
| --- | --- |
| `FirstToSecondFrames` | Audio frames read from the first leg and written to the second. |
| `SecondToFirstFrames` | Audio frames read from the second leg and written to the first. |
| `DroppedForLatency` | Frames dropped, in either direction, because the receiving leg's outbound queue held more than `MaxQueuedLatency`. |
| `DtmfForwarded` | Digits sent to the other leg. |
| `DtmfNotForwarded` | Digits received but not sent to the other leg. |

## Related

- [Bridge Calls](/guides/bridge-calls): a phone-to-browser server, and when to stop a bridge.
- [AudioCall](/reference/audio-call): the legs' members, including DTMF and clearing.
- [Audio Resampling](/reference/audio-resampling): the resampler and its quality settings.
- [CarrierAudioCall](/reference/carrier-audio-call): the phone leg.
