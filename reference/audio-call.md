# AudioCall

Every public member of `AudioCall`, the base class of every call, and the types it uses: states, failures, the exception, how a call ends, its statistics, DTMF, and the options every call kind shares. This page is for developers who write call handlers or need the exact behavior behind them.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `AudioCall` | abstract class | `HPD.Audio.Calls` | One audio call of any kind: its audio, state, failure, end, and statistics. |
| `AudioCallOptions` | abstract record | `HPD.Audio.Calls` | Options every call kind shares. |
| `AudioCallDirection` | enum | `HPD.Audio.Calls` | Which side placed a call. |
| `AudioCallState` | enum | `HPD.Audio.Calls` | The call's state, named as `RTCPeerConnectionState` names it. |
| `AudioCallFailure` | enum | `HPD.Audio.Calls` | Why a call or a call operation failed. |
| `AudioCallException` | class | `HPD.Audio.Calls` | A failed call operation, with the reason. |
| `AudioCallEnd` | enum | `HPD.Audio.Calls` | Why a call ended. |
| `AudioCallStatistics` | record struct | `HPD.Audio.Calls` | A snapshot of a call's media counters. |
| `DtmfDigit` | enum | `HPD.Audio.Calls` | A DTMF key, valued by its RFC 4733 event code. |
| `DtmfSource` | enum | `HPD.Audio.Calls` | Where a received DTMF digit came from. |
| `DtmfEvent` | record struct | `HPD.Audio.Calls` | A DTMF digit received on a call. |
| `DtmfDigits` | static class | `HPD.Audio.Calls` | Converts between `DtmfDigit` values and keypad characters. |
| `DtmfToneGenerator`, `DtmfToneOptions` | class, record | `HPD.Audio.Calls` | Renders digits as ITU-T Q.23 dual tones in 16-bit PCM. |
| `DtmfToneDetector`, `DtmfDetectorOptions` | class, record | `HPD.Audio.Calls` | Finds Q.23 digits in decoded mono 16-bit PCM. |
| `DtmfDeduplicator` | class | `HPD.Audio.Calls` | Merges in-band and out-of-band digits so a key sent both ways is delivered once. |

All of them are in the `HPD-Audio.Calls` package, which depends only on `HPD-Audio.Primitives`. `HPD-RealtimeMedia` brings it in. A [`WebRtcAudioCall`](/reference/webrtc-audio-call), a [`CarrierAudioCall`](/reference/carrier-audio-call), and a [`SipAudioCall`](/reference/sip-audio-call) are `AudioCall`s, and an [`AudioCallHost`](/reference/audio-call-host) hands every handler one typed `AudioCall`.

## AudioCall

```csharp
public abstract class AudioCall : IAsyncDisposable
```

One audio call of any kind. `InboundAudio` and `OutboundAudio` carry the audio, `State` follows the connection, and `HangUpAsync` or disposal ends it. Both audio endpoints exist before the call connects and stay the same objects for the whole call, so a handler or an `AudioBridge` can wire them up front. Inbound audio arrives once media flows; outbound frames are dropped, not queued, until the call kind opens its outbound path: when the call connects, or earlier for early media the call kind starts on purpose.

Code that needs a kind's own members casts: `WebRtcAudioCall` for `LocalDescription` and renegotiation, `RtpAudioCall` for `Session`, [`CarrierAudioCall`](/reference/carrier-audio-call) for `Info` and `CarrierStatistics`.

| Member | Kind | Summary |
| --- | --- | --- |
| `Id` | property | The call id, such as `pc_3f9a0c51d2e87b46` for a WebRTC call, or the carrier's call id for a phone call. |
| `Direction` | property | Which side placed the call. |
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

### Direction

```csharp
public AudioCallDirection Direction { get; }
```

Which side placed the call, set by the call kind when it creates the call: `Inbound` when the peer called and this side answered, `Outbound` when this side placed it. A WebRTC call from `AnswerAsync` (and so every call `WebRtcAudioCallEndpoint` admits) is `Inbound`, and one from `OfferAsync` is `Outbound`. A `CarrierAudioCall` takes the carrier's direction, `CarrierCallInfo.Direction`. A `SipAudioCall` is `Inbound` for an INVITE a `SipEndpoint` accepted and `Outbound` for one it placed with `PlaceCallAsync`, including a call placed for an accepted transfer. See [AudioCallDirection](#audiocalldirection).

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

The sink for audio to send, in the same PCM format as `InboundAudio`; `PreferredFormat` gives it. The format stays the same for the whole call, even when the call kind's media changes codec underneath. Frames written before the call kind opens its outbound path (on connect for WebRTC and carrier calls; on connect, or when early media starts on an incoming call, for SIP calls) are dropped and `TryWrite` returns true. Once the call closes, `TryWrite` returns false.

Once the path is open, the call kind's outbound path decides queuing. An RTP call paces by default (`RtpAudioCallOptions.Pacing`): frames written ahead of real time wait in a queue and go out one frame duration apart. Then:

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

Whether `SendDtmfAsync` can send digits on this call now. False unless the call kind overrides it. An RTP call, such as a `WebRtcAudioCall`, returns its session's `CanSendDtmf`: true while the session sends and either a telephone-event payload type is negotiated or `RtpDtmfOptions.Mode` allows in-band tones on a G.711 or L16 sending codec; false before the call connects. A `CarrierAudioCall` returns `CarrierAudioCallOptions.SendDtmfAsTones`, true by default.

### ReadDtmfAsync

```csharp
public IAsyncEnumerable<DtmfEvent> ReadDtmfAsync(CancellationToken cancellationToken = default)
```

Reads the DTMF digits received from the peer, from the moment the reader starts until the call closes. Any number of readers can read at once, and each sees every digit received while it reads; earlier digits are not replayed. Each reader holds up to 64 unread digits and drops its oldest beyond that. A reader that starts after the call closed ends at once. Canceling `cancellationToken` stops only that reader.

A call kind delivers digits through the protected `PublishDtmf` method. An RTP call, such as a `WebRtcAudioCall`, publishes each RFC 4733 event once, when it ends, with `DtmfSource.Rfc4733`, its start, and its duration. `CarrierAudioCall` publishes each key the caller presses, from the carrier's media stream, with `DtmfSource.Carrier`. With `AudioCallOptions.DetectInBandDtmf`, both also publish tones found in the decoded inbound audio, with `DtmfSource.InBand`, 200 ms after the tone ends unless the same key arrived out-of-band within 200 ms. [DTMF](/guides/dtmf) covers every path.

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

A call kind that can send overrides `CanSendDtmf` and the protected `SendDtmfCoreAsync`, which receives the parsed digits. An RTP call sends RFC 4733 events when telephone-event is negotiated, else in-band tones on G.711 or L16, and completes after the last end packet. A `CarrierAudioCall` queues dual tones behind its outbound audio. Cancellation lets the digit in progress finish and drops the rest.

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

### Members For Call Kinds

A call kind derives from `AudioCall` and uses its protected members to run the audio endpoints:

```csharp
protected AudioCall(string id, AudioCallDirection direction, AudioCallOptions options);
protected AudioFormat? AudioEndpointFormat { get; }
protected void CreateAudioEndpoints(AudioFormat pcm, bool canReceive, bool canSend);
protected void AttachOutbound(IAudioSink? sink);
protected void OpenOutbound();
```

| Member | Behavior |
| --- | --- |
| Constructor | Sets `Id`, `Direction`, and the options. Throws `ArgumentOutOfRangeException` for an undefined direction or a non-positive `InboundFrameCapacity`. |
| `AudioEndpointFormat` | The PCM format of both endpoints, or null before `CreateAudioEndpoints`. |
| `CreateAudioEndpoints` | Creates `InboundAudio` (or wires `InboundAudioSink`) and `OutboundAudio` in one PCM format. A call kind may call it from its constructor, before any media is negotiated. It runs once per call; a second call throws `InvalidOperationException`. |
| `AttachOutbound` | Sets where `OutboundAudio` frames go once the outbound path is open, or null for nowhere. A later call replaces the target, such as a replacement media session, and keeps the gate's state. |
| `OpenOutbound` | Opens the outbound path. Before it, frames are dropped even with a sink attached, so a call kind can attach its media early (to receive early media, say) without the application being heard. Opening an open path does nothing. `WebRtcAudioCall` and `CarrierAudioCall` open it when they connect; `SipAudioCall` opens it when it connects or starts early media, so an outbound SIP call never sends audio before the 200 OK. |

## AudioCallOptions

```csharp
public abstract record AudioCallOptions
{
    public IAudioFrameViewSink? InboundAudioSink { get; init; }
    public int InboundFrameCapacity { get; init; } = 50;
    public bool DetectInBandDtmf { get; init; }
}
```

The options every call kind shares. Each kind derives its own record: `RtpAudioCallOptions` adds the RTP options, and `WebRtcAudioCallOptions` adds the WebRTC ones. [Call Options](/guides/call-options) shows all three levels.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `InboundAudioSink` | `IAudioFrameViewSink?` | null | Receives decoded inbound frames directly on the call's media loop, with no copy and no queue. Frames are valid only during the call. When set, `InboundAudio` is null. See [Allocation-Free Audio](/guides/allocation-free-audio). |
| `InboundFrameCapacity` | `int` | 50 | How many decoded frames `InboundAudio` buffers before dropping. Must be positive. |
| `DetectInBandDtmf` | `bool` | false | Runs a `DtmfToneDetector` on the decoded inbound audio and publishes the digits it finds with `DtmfSource.InBand`. An in-band digit is delivered 200 ms after its tone ends, and dropped when the same key arrives out-of-band within 200 ms. Costs CPU on every inbound frame. Call kinds without decoded inbound audio ignore it. |

## AudioCallDirection

```csharp
public enum AudioCallDirection
{
    Inbound,
    Outbound
}
```

| Value | Meaning |
| --- | --- |
| `Inbound` | The peer placed the call and this side answered it. |
| `Outbound` | This side placed the call. |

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
| `New` | Created; not yet connecting. A WebRTC call from `OfferAsync` stays here until `AcceptAnswerAsync`; an incoming SIP call stays here until it rings, starts early media, or is answered. |
| `Connecting` | The call is setting up its connection, or a WebRTC ICE restart is moving it to a new path. A SIP call is `Connecting` while it rings or plays early media; `SipAudioCall.Progress` says which. |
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
    InvalidRequest,
    MediaTimeout,
    RemoteBusy,
    NoAnswer,
    Declined,
    NotFound,
    Unreachable,
    AuthenticationFailed,
    NotAcceptable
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
| `MediaTimeout` | `media_timeout` | No media arrived from the peer for the call's media timeout; the peer is presumably gone. |
| `RemoteBusy` | `remote_busy` | The party called is busy. `Busy` is this host being full. |
| `NoAnswer` | `no_answer` | Nobody answered before the ringing timeout, or the far end reported no answer. |
| `Declined` | `declined` | The called party or its network refused the call. |
| `NotFound` | `not_found` | The number or address called does not exist. |
| `Unreachable` | `unreachable` | The call could not be delivered: the destination did not resolve, did not respond, or failed on its side. |
| `AuthenticationFailed` | `authentication_failed` | The far end refused this side's credentials, or asked for credentials this side does not have. |
| `NotAcceptable` | `not_acceptable` | The two sides share no media they both accept, including the media encryption. |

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
    HostStopped,
    Rejected,
    Transferred
}
```

| Value | Meaning |
| --- | --- |
| `HungUp` | This side hung up: the handler returned, or the call was hung up or disposed. |
| `RemoteHungUp` | The peer hung up. A WebRTC client's `DELETE /offer` ends the call this way, and so does an offer with `restart_pc: true` for the call it replaces. A SIP call ends this way on the peer's BYE, whatever its `Reason`, or a caller's CANCEL. |
| `Failed` | The call failed; `Failure` says why. A browser that closes its peer connection without hanging up ends the call this way, once ICE consent expires, with `ice_failed`. |
| `HandlerFaulted` | The host's handler threw before the call ended. See [AudioCallHost](/reference/audio-call-host#handler-exceptions). |
| `HostStopped` | The host or the endpoint that admitted the call was disposed. |
| `Rejected` | This side refused an incoming call before answering it: `SipAudioCall.RejectAsync` or `RedirectAsync`. |
| `Transferred` | The call left this side through a transfer: a successful `SipAudioCall.TransferAsync`, a REFER the endpoint accepted, or an INVITE with Replaces. |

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
    Carrier,
    InBand,
    SipInfo
}
```

| Value | Meaning |
| --- | --- |
| `Rfc4733` | RFC 4733 telephone-event packets in the media stream. |
| `Carrier` | The carrier's own signaling, such as a media-stream event from a telephony provider. |
| `InBand` | Q.23 dual tones in the call's decoded audio, found by `DtmfToneDetector`. |
| `SipInfo` | A SIP INFO request carrying the digit, as `application/dtmf-relay` or `application/dtmf`. |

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

## DtmfToneGenerator

```csharp
public sealed class DtmfToneGenerator
{
    public DtmfToneGenerator(int sampleRate, int channelCount = 1, DtmfToneOptions? options = null);
    public int SampleRate { get; }
    public int ChannelCount { get; }
    public DtmfToneOptions Options { get; }
    public bool IsActive { get; }
    public int PendingDigits { get; }
    public static (int Low, int High) GetFrequencies(DtmfDigit digit);
    public void Enqueue(DtmfDigit digit, TimeSpan duration);
    public void Clear();
    public int Render(Span<short> destination);
}
```

Renders digits as ITU-T Q.23 dual tones in 16-bit PCM, for paths that carry only audio. Each digit is its low-group tone (697, 770, 852, or 941 Hz) plus its high-group tone (1209, 1336, 1477, or 1633 Hz), shaped by raised-cosine ramps, then the gap's silence. The oscillators are phase-continuous across `Render` calls, and every channel carries the same signal.

| Member | Summary |
| --- | --- |
| Constructor | `sampleRate` at least 8000; `channelCount` 1 to 8. |
| `IsActive`, `PendingDigits` | A tone or gap is rendering or queued; digits queued and not started. |
| `GetFrequencies` | The digit's two frequencies in hertz. |
| `Enqueue` | Queues a tone of 1 ms to 60 s, then the gap. Ramps longer than half the tone are shortened to half. |
| `Clear` | Drops the queue and stops the current tone at once. |
| `Render` | Fills interleaved samples (a multiple of `ChannelCount`) and returns the frames written; 0 when idle. It stops when the queue runs out and leaves the rest untouched. |

`Render` does not allocate; `Enqueue` allocates only when its queue grows past 16 digits. Not thread-safe.

`DtmfToneOptions`: `LowGroupDbm0` (-9), `HighGroupDbm0` (-7), `Ramp` (2 ms), `Gap` (50 ms). Levels are relative to the G.711 overload point: a sine peaking at 32,124 is +3.17 dBm0, so the defaults peak at about 7,913 and 9,962.

## DtmfToneDetector

```csharp
public sealed class DtmfToneDetector
{
    public DtmfToneDetector(int sampleRate, DtmfDetectorOptions? options = null);
    public int SampleRate { get; }
    public DtmfDetectorOptions Options { get; }
    public void Process(ReadOnlySpan<short> monoPcm, DateTimeOffset at, Action<DtmfEvent> detected);
    public void Flush(Action<DtmfEvent> detected);
    public void Reset();
}
```

Finds Q.23 digits in decoded mono 16-bit PCM and reports each once, when its tone ends, as a `DtmfEvent` with `DtmfSource.InBand`, its start measured from `at` (the time of the first sample), and its duration. `sampleRate` is at least 8000 and a multiple of 100. `Flush` reports a digit still in progress; `Reset` forgets the stream state.

The audio is cut into 10 ms blocks. A block holds a digit when each group's winner is at least 8 dB above the rest of its group, the block is steady, both tones are within 2.5% of nominal (Q.24's ±1.5% passes, ±3.5% fails), each reaches `MinLevelDbm0`, the twist is within `MaxTwistDb` and `MaxReverseTwistDb`, the two tones carry at least 80% of the power, they are not an octave apart, and no harmonic, sum, or difference component is within 15 dB of them. A digit starts after `MinTone` and ends after `MinPause` without it. The constructor allocates every buffer; `Process` does not allocate. Not thread-safe.

`DtmfDetectorOptions`: `MinLevelDbm0` (-30), `MaxTwistDb` (8), `MaxReverseTwistDb` (4), `MinTone` (40 ms), `MinPause` (40 ms).

## DtmfDeduplicator

```csharp
public sealed class DtmfDeduplicator
{
    public DtmfDeduplicator(TimeSpan? window = null);
    public static TimeSpan DefaultWindow { get; }
    public TimeSpan Window { get; }
    public int HeldCount { get; }
    public long SuppressedCount { get; }
    public void Add(in DtmfEvent dtmf, DateTimeOffset now, Action<DtmfEvent> deliver);
    public void Release(DateTimeOffset now, Action<DtmfEvent> deliver);
    public bool TryGetNextRelease(out DateTimeOffset at);
    public void Flush(Action<DtmfEvent> deliver);
    public void Reset();
}
```

Merges in-band digits with out-of-band ones (`Rfc4733` or `Carrier`) of the same call. An in-band and an out-of-band digit match when they are the same key and their spans are no more than `Window` apart (`DefaultWindow`, 200 ms; 0 to 2 s). The out-of-band digit is delivered at once and the matching in-band one suppressed. An in-band digit is held for `Window` and delivered only if nothing matched it; call `Release` when `TryGetNextRelease` says one is due, and `Flush` when the media ends. Each digit matches at most one of the other kind. Up to 16 digits are held and 16 out-of-band digits remembered. Thread-safe; `deliver` runs under the instance's lock and must not call back into it.

## Related

- [AudioCallHost](/reference/audio-call-host): runs a handler for every call and ends it.
- [WebRtcAudioCall](/reference/webrtc-audio-call) and [SipAudioCall](/reference/sip-audio-call): the WebRTC and SIP calls and their options.
- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and how to respond.
- [How A Call Works](/concepts/how-a-call-works): the layers behind these members.
