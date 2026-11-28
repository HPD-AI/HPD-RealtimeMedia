# AudioCall

Every public member of `AudioCall`, the base class of every call, and the types it uses: states, failures, the exception, how a call ends, its statistics, DTMF, and the options every call kind shares. This page is for developers who write call handlers or need the exact behavior behind them.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `AudioCall` | abstract class | `HPD.Audio.Calls` | One audio call of any kind: its audio, state, failure, end, and statistics. |
| `AudioCallOptions` | abstract record | `HPD.Audio.Calls` | Options every call kind shares. |
| `AudioCallState` | enum | `HPD.Audio.Calls` | The call's state, named as `RTCPeerConnectionState` names it. |
| `AudioCallFailure` | enum | `HPD.Audio.Calls` | Why a call or a call operation failed. |
| `AudioCallException` | class | `HPD.Audio.Calls` | A failed call operation, with the reason. |
| `AudioCallEnd` | enum | `HPD.Audio.Calls` | Why a call ended. |
| `AudioCallStatistics` | record struct | `HPD.Audio.Calls` | A snapshot of a call's media counters. |
| `DtmfDigit` | enum | `HPD.Audio.Calls` | A DTMF key, valued by its RFC 4733 event code. |
| `DtmfSource` | enum | `HPD.Audio.Calls` | Where a received DTMF digit came from. |
| `DtmfEvent` | record struct | `HPD.Audio.Calls` | A DTMF digit received on a call. |
| `DtmfDigits` | static class | `HPD.Audio.Calls` | Converts between `DtmfDigit` values and keypad characters. |

All of them are in the `HPD-Audio.Calls` package, which depends only on `HPD-Audio.Primitives`. `HPD-RealtimeMedia` brings it in. A [`WebRtcAudioCall`](/reference/webrtc-audio-call) and a [`CarrierAudioCall`](/reference/carrier-audio-call) are `AudioCall`s, and an [`AudioCallHost`](/reference/audio-call-host) hands every handler one typed `AudioCall`.

## AudioCall

```csharp
public abstract class AudioCall : IAsyncDisposable
```

One audio call of any kind. `InboundAudio` and `OutboundAudio` carry the audio, `State` follows the connection, and `HangUpAsync` or disposal ends it. Inbound audio arrives once the call connects; outbound frames written before that are dropped, not queued.

Code that needs a kind's own members casts: `WebRtcAudioCall` for `LocalDescription` and renegotiation, `RtpAudioCall` for `Session`, [`CarrierAudioCall`](/reference/carrier-audio-call) for `Info` and `CarrierStatistics`.

| Member | Kind | Summary |
| --- | --- | --- |
| `Id` | property | The call id, such as `pc_3f9a0c51d2e87b46` for a WebRTC call, or the carrier's call id for a phone call. |
| `State` | property | The call's state. |
| `Failure` | property | Why the call failed, or null. |
| `End` | property | Why the call ended, or null while it runs. |
| `InboundAudio` | property | Decoded audio from the peer. |
| `OutboundAudio` | property | The sink for audio to send. |
| `Statistics` | property | A snapshot of the media counters. |
| `CanSendDtmf` | property | Whether `SendDtmfAsync` can send digits on this call. |
| `ReadStateChangesAsync` | method | Reads the current state and every later change until the call closes. |
| `ReadDtmfAsync` | method | Reads the DTMF digits received from the peer until the call closes. |
| `SendDtmfAsync` | method | Sends DTMF digits, when the call kind can. |
| `ClearOutboundAudioAsync` | method | Drops outbound audio written but not yet sent. |
| `WaitForConnectedAsync` | method | Waits until the call connects, or throws why it could not. |
| `WaitForEndAsync` | method | Waits until the call has failed or closed. |
| `HangUpAsync` | method | Ends the call with a reason. |
| `DisposeAsync` | method | Hangs up with `HungUp`. |

### Id

```csharp
public string Id { get; }
```

The call id, never empty. An `AudioCallHost` keys its calls by it, and the WebRTC signaling sends it as `pc_id`.

### State

```csharp
public AudioCallState State { get; }
```

The call's current state. See [AudioCallState](#audiocallstate).

### Failure

```csharp
public AudioCallFailure? Failure { get; }
```

Why the call failed, or null. It is set when the call moves to `Failed`; for a WebRTC call that is `IceFailed` or `DtlsFailed`. The first reason stays. Failures thrown by method calls, such as a rejected renegotiation, do not set it.

### End

```csharp
public AudioCallEnd? End { get; }
```

Why the call ended, or null while it runs. A failure sets it to `Failed`. Otherwise the first `HangUpAsync` sets it to the reason passed; later reasons are ignored. See [AudioCallEnd](#audiocallend).

### InboundAudio

```csharp
public IAudioSource? InboundAudio { get; }
```

Decoded audio from the peer, as 16-bit PCM frames in the negotiated codec's sample rate and channel count. It buffers up to `InboundFrameCapacity` frames and drops frames beyond that. It completes when the call closes, so a reader takes the frames that already arrived and then sees `HasFrame` false. A host closes a call as soon as it fails, so under a host the read loop also finishes on failure.

Null when `AudioCallOptions.InboundAudioSink` is set, or when the call does not receive. See [Audio Frames](/concepts/audio-frames).

### OutboundAudio

```csharp
public IAudioSink? OutboundAudio { get; }
```

The sink for audio to send, in the same PCM format as `InboundAudio`; `PreferredFormat` gives it. Frames written before the call connects are dropped and `TryWrite` returns true. Once the call closes, `TryWrite` returns false.

Once connected, the call kind's outbound path decides queuing. An RTP call paces by default (`RtpAudioCallOptions.Pacing`): frames written ahead of real time wait in a queue and go out one frame duration apart. Then:

| Member | Behavior |
| --- | --- |
| `TryWrite` | Returns false when the queue is full, or the frame's format or size is wrong. |
| `WriteAsync` | Waits while the queue is full, then queues the frame. Throws `InvalidOperationException` when the frame cannot be encoded, or once the call has ended. |
| `FlushAsync` | Waits until everything queued has been sent. |

The sink also implements `IClearableAudioSink` (from `HPD.Audio.Primitives`): `QueuedDuration` is the audio waiting to be sent, and `ClearAsync` drops it, as `ClearOutboundAudioAsync` does. Without a queue, `QueuedDuration` is zero and clearing does nothing.

Null when the call does not send.

### Statistics

```csharp
public abstract AudioCallStatistics Statistics { get; }
```

A snapshot of the call's media counters. Every field is zero or null before media runs. Read it as often as you like; each read builds a new snapshot. See [AudioCallStatistics](#audiocallstatistics) and [Call Quality](/guides/call-quality).

### ReadStateChangesAsync

```csharp
public IAsyncEnumerable<AudioCallState> ReadStateChangesAsync(CancellationToken cancellationToken = default)
```

Reads state changes. Each reader first gets the current state, then every later change, and the sequence ends after `Closed`. A reader that starts after the call closed gets `Closed` alone.

Any number of readers can read at once, and each sees every change. A handler run by an `AudioCallHost` can read it freely; the host does not compete with it. Canceling `cancellationToken` stops only that reader.

```csharp
await foreach (AudioCallState state in call.ReadStateChangesAsync(ct))
{
    Console.WriteLine($"{call.Id}: {state}");
}
```

### CanSendDtmf

```csharp
public virtual bool CanSendDtmf { get; }
```

Whether `SendDtmfAsync` can send digits on this call. False unless the call kind overrides it. It is false for every call kind in these packages: `WebRtcAudioCall` does not override it, and `CarrierAudioCall` overrides it to false, because carrier media streams carry no outbound digits.

### ReadDtmfAsync

```csharp
public IAsyncEnumerable<DtmfEvent> ReadDtmfAsync(CancellationToken cancellationToken = default)
```

Reads the DTMF digits received from the peer, from the moment the reader starts until the call closes. Any number of readers can read at once, and each sees every digit received while it reads; earlier digits are not replayed. Each reader holds up to 64 unread digits and drops its oldest beyond that. A reader that starts after the call closed ends at once. Canceling `cancellationToken` stops only that reader.

A call kind delivers digits through the protected `PublishDtmf` method. `CarrierAudioCall` publishes each key the caller presses, from the carrier's media stream, with `DtmfSource.Carrier`. `WebRtcAudioCall` publishes none, so on a WebRTC call the sequence yields nothing and ends when the call closes.

```csharp
await foreach (DtmfEvent dtmf in call.ReadDtmfAsync(ct))
{
    Console.WriteLine($"{call.Id}: pressed {DtmfDigits.ToChar(dtmf.Digit)} ({dtmf.Source})");
}
```

### SendDtmfAsync

```csharp
public ValueTask SendDtmfAsync(string digits, TimeSpan? toneDuration = null, CancellationToken cancellationToken = default)
```

Sends `digits` to the peer, one tone per digit, in order. Each character is a keypad character: `0` to `9`, `*`, `#`, or `A` to `D` in either case. `toneDuration` is the length of each tone, from 40 ms to 5 s; null means 100 ms. Canceling `cancellationToken` stops sending the remaining digits.

The checks run in this order, and the first that fails throws:

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `digits` is null. |
| `ArgumentException` | `digits` is empty, or holds a character that is not a keypad character; the message names it and its index. |
| `ArgumentOutOfRangeException` | `toneDuration` is shorter than 40 ms or longer than 5 s. |
| `NotSupportedException` | `CanSendDtmf` is false. |
| `AudioCallException` with `InvalidState` | The call is not `Connected`. |

A call kind that can send overrides `CanSendDtmf` and the protected `SendDtmfCoreAsync`, which receives the parsed digits. On a `WebRtcAudioCall` or a `CarrierAudioCall`, valid arguments throw `NotSupportedException`.

### ClearOutboundAudioAsync

```csharp
public ValueTask ClearOutboundAudioAsync(CancellationToken cancellationToken = default)
```

Drops the outbound audio written but not yet sent, such as speech the listener interrupted. `OutboundAudio` stays open and accepts new frames, and the next frame starts a new talkspurt. It completes at once when the call does not send, has not connected, or keeps no queue (an RTP call with `Pacing` null).

```csharp
// The caller started speaking over the reply: stop it now.
await call.ClearOutboundAudioAsync();
```

### WaitForConnectedAsync

```csharp
public Task WaitForConnectedAsync(CancellationToken cancellationToken = default)
```

Completes when the call first reaches `Connected`. A failure after that point does not affect it; watch `WaitForEndAsync`, the end of `InboundAudio`, or `Failure` instead.

**Throws**

| Exception | When |
| --- | --- |
| `AudioCallException` with the failure reason | The call failed before it connected, such as `IceFailed` or `DtlsFailed`. |
| `AudioCallException` with `InvalidState` | The call closed before it connected. `Failure` stays null. |
| `OperationCanceledException` | `cancellationToken` was canceled. The call is not affected. |

### WaitForEndAsync

```csharp
public Task WaitForEndAsync(CancellationToken cancellationToken = default)
```

Completes when the call reaches `Failed` or `Closed`, whichever comes first. It never throws for the call's own outcome; read `End` and `Failure` afterwards. Canceling `cancellationToken` throws `OperationCanceledException` and does not affect the call.

### HangUpAsync

```csharp
public ValueTask HangUpAsync(AudioCallEnd reason = AudioCallEnd.HungUp, CancellationToken cancellationToken = default)
```

Ends the call: stops media and releases its network resources. `reason` becomes `End` when the call has no reason yet. `InboundAudio` completes, `OutboundAudio` stops accepting frames, a pending `WaitForConnectedAsync` throws `InvalidState`, and `State` becomes `Closed`. Every call after the first returns the same task. `cancellationToken` does not stop the teardown, which always completes.

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

The same as `HangUpAsync()`: ends the call with `HungUp`.

## AudioCallOptions

```csharp
public abstract record AudioCallOptions
{
    public IAudioFrameViewSink? InboundAudioSink { get; init; }
    public int InboundFrameCapacity { get; init; } = 50;
}
```

The options every call kind shares. Each kind derives its own record: `RtpAudioCallOptions` adds the RTP options, and `WebRtcAudioCallOptions` adds the WebRTC ones. [Call Options](/guides/call-options) shows all three levels.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `InboundAudioSink` | `IAudioFrameViewSink?` | null | Receives decoded inbound frames directly on the call's media loop, with no copy and no queue. Frames are valid only during the call. When set, `InboundAudio` is null. See [Allocation-Free Audio](/guides/allocation-free-audio). |
| `InboundFrameCapacity` | `int` | 50 | How many decoded frames `InboundAudio` buffers before dropping. Must be positive. |

## AudioCallState

```csharp
public enum AudioCallState
{
    New,
    Connecting,
    Connected,
    Disconnected,
    Failed,
    Closed
}
```

| Value | Meaning |
| --- | --- |
| `New` | Created; not yet connecting. A WebRTC call from `OfferAsync` stays here until `AcceptAnswerAsync`. |
| `Connecting` | The call is setting up its connection, or a WebRTC ICE restart is moving it to a new path. |
| `Connected` | Media can flow. |
| `Disconnected` | The connection has lapsed; the call may return to `Connected` or fail. |
| `Failed` | The call failed; `Failure` holds the reason. Only `Closed` can follow. |
| `Closed` | The call ended. Nothing follows. |

## AudioCallFailure

```csharp
[JsonConverter(typeof(JsonStringEnumConverter<AudioCallFailure>))]
public enum AudioCallFailure
{
    OfferRejected,
    AnswerRejected,
    NoCommonCodec,
    IceFailed,
    DtlsFailed,
    RenegotiationRejected,
    InvalidState,
    UnknownCall,
    Busy,
    InvalidRequest
}
```

Each member serializes to a snake_case wire name through `JsonStringEnumMemberName`, such as `UnknownCall` to `unknown_call`.

| C# name | Wire name | Meaning |
| --- | --- | --- |
| `OfferRejected` | `offer_rejected` | The remote offer could not be parsed or applied. |
| `AnswerRejected` | `answer_rejected` | The remote answer could not be parsed or applied. |
| `NoCommonCodec` | `no_common_codec` | The peer offered no audio codec this call accepts. |
| `IceFailed` | `ice_failed` | ICE found no working candidate pair. |
| `DtlsFailed` | `dtls_failed` | The DTLS-SRTP handshake or the certificate fingerprint check failed. |
| `RenegotiationRejected` | `renegotiation_rejected` | A renegotiation asked for something a running call cannot change, such as the sending codec. |
| `InvalidState` | `invalid_state` | The operation does not fit the call's current state. |
| `UnknownCall` | `unknown_call` | A request named a call the host does not have. |
| `Busy` | `busy` | The host already runs as many calls as `MaxCalls` allows. |
| `InvalidRequest` | `invalid_request` | A signaling request was not valid JSON or lacked a required member. |

Causes, HTTP statuses, and fixes for each reason are in [Failure Reasons](/reference/failure-reasons).

## AudioCallException

```csharp
public sealed class AudioCallException(AudioCallFailure reason, string message) : Exception(message)
{
    public AudioCallFailure Reason { get; }
}
```

A failed call operation. `Reason` holds why; `Message` describes what went wrong with this operation. Calls, hosts, endpoints, and keyings throw it, and `WaitForConnectedAsync` throws it for a call that could not connect.

## AudioCallEnd

```csharp
public enum AudioCallEnd
{
    HungUp,
    RemoteHungUp,
    Failed,
    HandlerFaulted,
    HostStopped
}
```

| Value | Meaning |
| --- | --- |
| `HungUp` | This side hung up: the handler returned, or the call was hung up or disposed. |
| `RemoteHungUp` | The peer hung up. A WebRTC client's `DELETE /offer` ends the call this way, and so does an offer with `restart_pc: true` for the call it replaces. |
| `Failed` | The call failed; `Failure` says why. A browser that closes its peer connection without hanging up ends the call this way, once ICE consent expires, with `ice_failed`. |
| `HandlerFaulted` | The host's handler threw before the call ended. See [AudioCallHost](/reference/audio-call-host#handler-exceptions). |
| `HostStopped` | The host or the endpoint that admitted the call was disposed. |

## AudioCallStatistics

```csharp
public readonly record struct AudioCallStatistics(long ReceivedPackets, long DroppedPackets, TimeSpan? RoundTripTime);
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ReceivedPackets` | `long` | Packets received and decoded. |
| `DroppedPackets` | `long` | Packets dropped: protection, format, or backpressure; with a jitter buffer also duplicates and late packets. |
| `RoundTripTime` | `TimeSpan?` | The round-trip time to the peer, or null before it is known. |

For an RTP call the counters come from its [`RtpAudioSession`](/guides/rtp-audio-session): RTP packets, and the round-trip time from the peer's RTCP reports. `RoundTripTime` stays null until the call has sent RTP, because the peer reports only about a stream it receives. The peer's full reception report is on the session: `(call as RtpAudioCall)?.Session?.RemoteReceptionReport`.

## DtmfDigit

```csharp
public enum DtmfDigit
{
    Zero = 0, One = 1, Two = 2, Three = 3, Four = 4,
    Five = 5, Six = 6, Seven = 7, Eight = 8, Nine = 9,
    Star = 10, Pound = 11, A = 12, B = 13, C = 14, D = 15
}
```

A DTMF key. Each value is the key's event code in RFC 4733.

## DtmfSource

```csharp
public enum DtmfSource
{
    Rfc4733,
    Carrier
}
```

| Value | Meaning |
| --- | --- |
| `Rfc4733` | RFC 4733 telephone-event packets in the media stream. |
| `Carrier` | The carrier's own signaling, such as a media-stream event from a telephony provider. |

## DtmfEvent

```csharp
public readonly record struct DtmfEvent(DtmfDigit Digit, DtmfSource Source, DateTimeOffset StartedAt, TimeSpan? Duration);
```

| Field | Type | Meaning |
| --- | --- | --- |
| `Digit` | `DtmfDigit` | The key. |
| `Source` | `DtmfSource` | Where the digit came from. |
| `StartedAt` | `DateTimeOffset` | When the tone started, as the receiver observed it. |
| `Duration` | `TimeSpan?` | How long the tone lasted, or null when the source does not say. |

## DtmfDigits

```csharp
public static class DtmfDigits
{
    public static bool TryParse(char c, out DtmfDigit digit);
    public static char ToChar(DtmfDigit digit);
}
```

`TryParse` accepts `0` to `9`, `*`, `#`, and `A` to `D` in either case, and returns false for anything else. `ToChar` returns the keypad character, with letters in upper case, and throws `ArgumentOutOfRangeException` for a value that is not a defined digit.

## Related

- [AudioCallHost](/reference/audio-call-host): runs a handler for every call and ends it.
- [WebRtcAudioCall](/reference/webrtc-audio-call): the WebRTC call and its options.
- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and how to respond.
- [How A Call Works](/concepts/how-a-call-works): the layers behind these members.
