# Call

Every public member of `Call`, the base class of every call, and the types it uses: identity, states, failures, the exception, how a call ends, its statistics, playback, DTMF, and the options every call kind shares. This page is for developers who write call handlers or need the exact behavior behind them.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `Call` | abstract class | `HPD.Calls` | One call of any kind: its identity, state, failure, end, media, audio, and DTMF. |
| `CallAudio` | sealed class | `HPD.Calls` | The audio of a call: frames in and out, playback, and counters. |
| `CallVideo` | sealed class | `HPD.Calls` | One video of a call, camera or screen: frames in and out, state, and counters. |
| `CallAudioState`, `CallVideoState` | record structs | `HPD.Calls` | What a call can receive and send now. |
| `VideoStatistics` and its parts, `VideoQualityLimitation` | records, enum | `HPD.Calls` | The counters of one video. |
| `CallVideoRoute` | sealed class | `HPD.Calls` | What a call kind drives one video with. |
| `CallDtmf` | sealed class | `HPD.Calls` | The DTMF of a call: digits in and digits out. |
| `CallMediaKinds` | flags enum | `HPD.Calls` | The kinds of media a call or route carries: `None`, `Audio`, `Video`. |
| `CallParty` | record | `HPD.Calls` | One side of a call: number, URI, display name, or application identity. |
| `CallIdentity` | record | `HPD.Calls` | The route, caller, and called party a call kind passes to the base constructor. |
| `AudioPlayback` | class | `HPD.Calls` | What the listener has heard of the outbound audio: played, queued, marks, events. |
| `AudioPlaybackMark`, `AudioPlaybackClear`, `AudioPlaybackPause`, `AudioPlaybackResult`, `AudioPlaybackEvent` | class, record structs | `HPD.Calls` | A point in the outbound audio, a clear's cut, a playback's result, and one playback change. |
| `AudioPlaybackAccuracy`, `AudioPlaybackOutcome`, `AudioPlaybackMarkOutcome`, `AudioPlaybackEventKind` | enums | `HPD.Calls` | How playback is known, and how playbacks, marks, and events end. |
| `CallOptions` | abstract record | `HPD.Calls` | Options every call kind shares. |
| `CallAudioOptions` | sealed record | `HPD.Calls` | The options of a call's audio, in `CallOptions.Audio`. |
| `CallDirection` | enum | `HPD.Calls` | Which side placed a call. |
| `CallState` | enum | `HPD.Calls` | The call's state, named as `RTCPeerConnectionState` names it. |
| `CallFailure` | enum | `HPD.Calls` | Why a call or a call operation failed. |
| `CallException` | class | `HPD.Calls` | A failed call operation, with the reason. |
| `CallEnd` | enum | `HPD.Calls` | Why a call ended. |
| `CallStatistics` | record struct | `HPD.Calls` | A snapshot of the counters that belong to no one kind of media. |
| `AudioStatistics` | record struct | `HPD.Calls` | A snapshot of a call's audio packet counters. |
| `DtmfDigit` | enum | `HPD.Calls` | A DTMF key, valued by its RFC 4733 event code. |
| `DtmfSource` | enum | `HPD.Calls` | Where a received DTMF digit came from. |
| `DtmfEvent` | record struct | `HPD.Calls` | A DTMF digit received on a call. |
| `DtmfDigits` | static class | `HPD.Calls` | Converts between `DtmfDigit` values and keypad characters. |
| `DtmfToneGenerator`, `DtmfToneOptions` | class, record | `HPD.Calls` | Renders digits as ITU-T Q.23 dual tones in 16-bit PCM. |
| `DtmfToneDetector`, `DtmfDetectorOptions` | class, record | `HPD.Calls` | Finds Q.23 digits in decoded mono 16-bit PCM. |
| `DtmfDeduplicator` | class | `HPD.Calls` | Merges in-band and out-of-band digits so a key sent both ways is delivered once. |

All of them are in the `HPD-Calls` package, which depends on `HPD-Audio.Primitives` and `HPD-Audio.Resampling` (for `PlayAsync`). `HPD-RealtimeMedia` brings it in. A [`WebRtcCall`](/reference/webrtc-call), a [`CarrierCall`](/reference/carrier-call), and a [`SipCall`](/reference/sip-call) are `Call`s, and a [`CallHost`](/reference/call-host) hands every handler one typed `Call`.

## Call

```csharp
public abstract class Call : IAsyncDisposable
```

One call of any kind. `From`, `To`, and `Route` say who it is between, `Media` says what it carries, `Audio`, `Video`, `Screen`, and `Dtmf` hold its audio, video, and digits, `State` follows the connection, and `HangUpAsync` or disposal ends it. `Audio`, `Video`, `Screen`, and `Dtmf` are never null. The audio endpoints exist before the call is admitted, are never null, and stay the same objects for the whole call, so a handler or an `AudioBridge` can wire them up front. Inbound audio arrives once media flows; outbound frames are dropped, not queued, until the call kind opens its outbound path: when the call connects, or earlier for early media the call kind starts on purpose.

Code that needs a kind's own members casts: `WebRtcCall` for `LocalDescription` and renegotiation, `RtpCall` for `Pipeline` and `Transport`, [`CarrierCall`](/reference/carrier-call) for `Info` and `CarrierStatistics`, [`SipCall`](/reference/sip-call) for `Info`, hold, and transfer. Identity needs no cast. See [Call Model](/concepts/call-model).

| Member | Kind | Summary |
| --- | --- | --- |
| `Id` | property | The call id, such as `pc_3f9a0c51d2e87b46` for a WebRTC call, or the carrier's call id for a phone call. |
| `Direction` | property | Which side placed the call. |
| `From`, `To` | property | The caller and the called party, or null when the route does not know them. |
| `Route` | property | The route that carries the call, such as `webrtc`, `twilio`, `sip:telnyx`, or `livekit`. |
| `SetupActivityContext` | property | The context of the call's `call.setup` span. |
| `State` | property | The call's state. |
| `Failure` | property | Why the call failed, or null. |
| `End` | property | Why the call ended, or null while it runs. |
| `Media` | property | The kinds of media the call carries. |
| `Audio` | property | The call's audio: frames in and out, playback, and counters. See [CallAudio](#callaudio). |
| `Dtmf` | property | The call's DTMF digits. See [CallDtmf](#calldtmf). |
| `Statistics` | property | A snapshot of the call's counters. |
| `ReadStateChangesAsync` | method | Reads the current state and every later change until the call closes. |
| `WaitForConnectedAsync` | method | Waits until the call connects, or throws why it could not. |
| `WaitForEndAsync` | method | Waits until the call has failed or closed. |
| `HangUpAsync` | method | Ends the call with a reason. |
| `DisposeAsync` | method | Hangs up with `HungUp`. |

### Id

```csharp
public string Id { get; }
```

The call id, never empty. A `CallHost` keys its calls by it, and the WebRTC signaling sends it as `pc_id`.

### Direction

```csharp
public CallDirection Direction { get; }
```

Which side placed the call, set by the call kind when it creates the call: `Inbound` when the peer called and this side answered, `Outbound` when this side placed it. A WebRTC call from `AnswerAsync` (and so every call `WebRtcCallEndpoint` admits) is `Inbound`, and one from `OfferAsync` is `Outbound`. A `CarrierCall` takes the carrier's direction, `CarrierCallInfo.Direction`. A `SipCall` is `Inbound` for an INVITE a `SipEndpoint` accepted and `Outbound` for one it placed with `PlaceCallAsync`, including a call placed for an accepted transfer. See [CallDirection](#calldirection).

### From And To

```csharp
public CallParty? From { get; }
public CallParty? To { get; }
```

`From` is the caller, whatever the direction, and `To` the called party; for an outbound call `From` is this side. Each is null when the route does not know the party. The call kind fixes both when it creates the call, from what its route knows:

| Call kind | `From` and `To` |
| --- | --- |
| `SipCall` | `Number` in E.164 from the caller and called numbers, `Uri` from the SIP URIs, `DisplayName` from the caller's display name. A trusted P-Asserted-Identity wins; a private caller has `DisplayName` `Anonymous` and no number or URI. |
| `CarrierCall` | `Number` from the carrier's from and to, normalized to E.164; text that is not a phone number, such as `client:alice`, goes in `Uri`. |
| `WebRtcCall` | Null, unless the application identifies the caller: `WebRtcRouteOptions.IdentifyCaller` in ASP.NET Core, or the `caller` argument of `WebRtcCallEndpoint.HandleOfferAsync`, becomes `From`. |

See [CallParty](#callparty) and [Call Identity](/guides/call-identity).

### Route

```csharp
public string Route { get; }
```

The route that carries the call: `webrtc` (`WebRtcCall.RouteName`), a carrier name such as `twilio` (`TwilioCarrier.CarrierName`), `sip:` and a trunk name, or `sip` for a SIP call without a trunk (`SipCall.RouteName(trunk)`), or a LiveKit route's name, `livekit` by default (`LiveKitOptions.RouteName`). Route names come from configuration, so they are safe in logs and metric tags.

### SetupActivityContext

```csharp
public ActivityContext SetupActivityContext { get; }
```

The context of the call's `call.setup` span, for linking the application's own spans to it. It is default when nothing listened to the `HPD.RealtimeMedia` activity source or the call was not admitted to a host. See [Metrics And Events](/reference/metrics-and-events).

### State

```csharp
public CallState State { get; }
```

The call's current state. See [CallState](#callstate).

### Failure

```csharp
public CallFailure? Failure { get; }
```

Why the call failed, or null. It is set when the call moves to `Failed`; for a WebRTC call that is `IceFailed` or `DtlsFailed`. The first reason stays. Failures thrown by method calls, such as a rejected renegotiation, do not set it.

### End

```csharp
public CallEnd? End { get; }
```

Why the call ended, or null while it runs. A failure sets it to `Failed`. Otherwise the first `HangUpAsync` sets it to the reason passed; later reasons are ignored. See [CallEnd](#callend).

### Media

```csharp
public virtual CallMediaKinds Media { get; }
```

What the call carries, as a `CallMediaKinds` value. A `WebRtcCall` returns the kinds it negotiated, or offers. Every other call kind returns `CallMediaKinds.Audio`. See [CallMediaKinds](#callmediakinds).

### Audio

```csharp
public CallAudio Audio { get; }
```

The call's audio. It is never null. See [CallAudio](#callaudio).

### Video And Screen

```csharp
public CallVideo Video { get; }
public CallVideo Screen { get; }
```

The camera, or avatar, video, and the screen-share video. Neither is ever null. `IsSupported` says whether the route and your options allow it. See [CallVideo](#callvideo).

### PlayAsync With Video

```csharp
public Task<AudioPlaybackResult> PlayAsync(IAudioSource audio, IVideoSource video, CancellationToken cancellationToken = default)
```

Plays a voice and its picture in step: `audio` to `Audio` as `Audio.PlayAsync` plays it, and the frames of `video` to `Video`, each as the audio it belongs to leaves. [Avatars](/guides/avatars) shows it.

| Case | Behavior |
| --- | --- |
| A frame's `CaptureTime` | Counts from the first audio sample of this call. The frame leaves when that sample does, and its `CaptureTime` is then set to the time it leaves, on the machine's monotonic clock. |
| Several frames are due | Only the newest is sent. |
| A later frame has no `CaptureTime` | It is skipped. |
| The video ends first | The last picture stays. |
| The audio ends first | The playback ends, and later frames are not sent. |
| `ClearAsync`, cancellation, the call ending | Both stop. |
| `Audio.PauseAsync` | Both pause until `Audio.Resume`. |
| The call cannot send video | The audio plays; frames are read and disposed. |
| The call can send video but not audio | The picture runs by the machine's clock, and the result reports nothing played. |
| The video source fails | The exception is thrown once the audio has played. |

Meanwhile, writes to `Video.Outbound` are taken and dropped. Every frame read is disposed exactly once, and neither source is disposed. The end cancels the pending video read and waits up to 100 ms for it. `IVideoSource.ReadAsync` must not block the calling thread. Run one playback at a time.

When a sample leaves depends on `Audio.Playback.Accuracy`: with `Sent` on WebRTC it is when its packet goes to the network.

| Exception | When |
| --- | --- |
| `ArgumentException` | The first frame has no `CaptureTime`. When that frame was ready at the start, no audio was queued; otherwise the audio has played. |
| `NotSupportedException` | The audio format cannot be converted to the call's. |
| `CallException` | The call has ended, or sends neither audio nor video. |

### Dtmf

```csharp
public CallDtmf Dtmf { get; }
```

The call's DTMF digits. It is never null. See [CallDtmf](#calldtmf).

### Statistics

```csharp
public abstract CallStatistics Statistics { get; }
```

A snapshot of the counters that belong to no one kind of media: the round-trip time, the path's bit rates, and refused packets. The packet counters of audio are `Audio.Statistics`, and each video has its own. Every field is zero or null before media runs. Read it as often as you like; each read builds a new snapshot. See [CallStatistics](#callstatistics) and [Call Quality](/guides/call-quality).

### ReadStateChangesAsync

```csharp
public IAsyncEnumerable<CallState> ReadStateChangesAsync(CancellationToken cancellationToken = default)
```

Reads state changes. Each reader first gets the current state, then every later change, and the sequence ends after `Closed`. A reader that starts after the call closed gets `Closed` alone.

Any number of readers can read at once, and each sees every change. A handler run by a `CallHost` can read it freely; the host does not compete with it. Canceling `cancellationToken` stops only that reader.

```csharp
await foreach (CallState state in call.ReadStateChangesAsync(ct))
{
    Console.WriteLine($"{call.Id}: {state}");
}
```

### WaitForConnectedAsync

```csharp
public Task WaitForConnectedAsync(CancellationToken cancellationToken = default)
```

Completes when the call first reaches `Connected`. A failure after that point does not affect it; watch `WaitForEndAsync`, the end of `Audio.Inbound`, or `Failure` instead.

**Throws**

| Exception | When |
| --- | --- |
| `CallException` with the failure reason | The call failed before it connected, such as `IceFailed` or `DtlsFailed`. |
| `CallException` with `InvalidState` | The call closed before it connected. `Failure` stays null. |
| `OperationCanceledException` | `cancellationToken` was canceled. The call is not affected. |

### WaitForEndAsync

```csharp
public Task WaitForEndAsync(CancellationToken cancellationToken = default)
```

Completes when the call reaches `Failed` or `Closed`, whichever comes first. It never throws for the call's own outcome; read `End` and `Failure` afterwards. Canceling `cancellationToken` throws `OperationCanceledException` and does not affect the call.

### HangUpAsync

```csharp
public ValueTask HangUpAsync(CallEnd reason = CallEnd.HungUp, CancellationToken cancellationToken = default)
```

Ends the call: stops media and releases its network resources. `reason` becomes `End` when the call has no reason yet. `Audio.Inbound` completes, `Audio.Outbound` stops accepting frames, the video readers end, a pending `WaitForConnectedAsync` throws `InvalidState`, and `State` becomes `Closed`. Every call after the first returns the same task. `cancellationToken` does not stop the teardown, which always completes.

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

The same as `HangUpAsync()`: ends the call with `HungUp`.

### Members For Call Kinds

A call kind derives from `Call` and uses its protected members to run the audio endpoints and the digits. These keep their names because they are audio hooks:

```csharp
protected Call(string id, CallDirection direction, CallIdentity identity, CallOptions options);
protected CallOptions Options { get; }
protected AudioFormat? AudioEndpointFormat { get; }
protected IAudioFrameViewSink? InboundFrameSink { get; }
protected virtual TimeProvider TimeProvider { get; }
protected virtual bool CanSendDtmfCore { get; }
protected abstract AudioStatistics ReadAudioStatistics();
protected abstract ValueTask OnClosingAsync();
protected void CreateAudioEndpoints(AudioFormat pcm, bool canReceive, bool canSend);
protected void SetAudioDirections(bool canReceive, bool canSend);
protected CallVideoRoute SupportVideo(CallVideo video, int inboundFrameCapacity = 3);
protected void AttachOutbound(IAudioSink? sink, IAudioPlaybackTracker? playback = null);
protected void OpenOutbound();
protected void SetConnected();
protected void Fail(CallFailure reason, string message);
protected void Transition(CallState next);
protected void PublishDtmf(in DtmfEvent dtmf);
protected virtual ValueTask SendDtmfCoreAsync(ReadOnlyMemory<DtmfDigit> digits, TimeSpan toneDuration, CancellationToken cancellationToken);
protected ValueTask<AudioPlaybackPause> PauseOutboundAudioForCallKindAsync(CancellationToken cancellationToken = default);
protected bool ResumeOutboundAudioForCallKind();
```

| Member | Behavior |
| --- | --- |
| Constructor | Sets `Id`, `Direction`, `Route`, `From`, `To`, and the options; identity is fixed for the life of the call. Throws `ArgumentException` for an empty id or route, and `ArgumentOutOfRangeException` for an undefined direction or a non-positive `Audio.InboundFrameCapacity`. |
| `AudioEndpointFormat` | The PCM format of both endpoints, or null before `CreateAudioEndpoints`. |
| `TimeProvider` | The clock `Audio.PlayAsync` paces with; `TimeProvider.System` unless the call kind returns its own. |
| `ReadAudioStatistics` | The call kind's audio counters, which `Audio.Statistics` returns. |
| `CanSendDtmfCore`, `SendDtmfCoreAsync` | What `Dtmf.CanSend` and `Dtmf.SendAsync` run. A call kind that can send digits overrides both. |
| `CreateAudioEndpoints` | Creates `Audio.Inbound` (or wires `Options.Audio.InboundAudioSink`) and `Audio.Outbound` in one PCM format, before the call is admitted. It runs once per call; a second call throws `InvalidOperationException`. |
| `SetAudioDirections` | Sets the audio directions that run now, as negotiated. A direction can go off and come back; the endpoints stay the same objects. |
| `SupportVideo` | Enables `Video` or `Screen` for a route that carries it, once, before the call starts connecting. Returns a [`CallVideoRoute`](#callvideoroute). Both directions are off until `SetState` says otherwise. |
| `AttachOutbound` | Sets where `Audio.Outbound` frames go once the outbound path is open, or null for nowhere. A later call replaces the target, such as a replacement pipeline, and keeps the gate's state. `Audio.Playback` follows the sink's timeline when it implements `IAudioPlaybackTracker` (or `playback`, when the sink wraps the tracking sink in a conversion); otherwise audio counts as played when handed to the sink. Replacing or detaching the sink resolves pending marks as `Cleared`. |
| `OpenOutbound` | Opens the outbound path. Before it, frames are dropped even with a sink attached, so a call kind can attach its media early (to receive early media, say) without the application being heard. Opening an open path does nothing. `WebRtcCall` and `CarrierCall` open it when they connect; `SipCall` opens it when it connects or starts early media, so an outbound SIP call never sends audio before the 200 OK. |
| `PublishDtmf` | Delivers one received digit to every `Dtmf.ReadAsync` reader. |
| `PauseOutboundAudioForCallKindAsync`, `ResumeOutboundAudioForCallKind` | The call kind's own pause of the playbacks, independent of the application's `Audio.PauseAsync`: a held SIP call, or a LiveKit room whose media is down. Playback resumes once neither holds it. |

## CallAudio

```csharp
public sealed class CallAudio
```

The audio of one call, as `call.Audio` returns it: the decoded audio from the peer, the sink for audio to send, playback, and the audio counters. The endpoints exist before the call is admitted and stay the same for the whole call. Directions come and go during a call (`State`). The endpoints stay: while the call does not receive, a reader waits, and while it does not send, what is written is dropped.

| Member | Kind | Summary |
| --- | --- | --- |
| `Inbound` | property | Decoded audio from the peer. |
| `Outbound` | property | The sink for audio to send. |
| `State`, `ReadStatesAsync` | property, method | Which directions run now, and each change. |
| `Statistics` | property | A snapshot of the audio counters. |
| `Playback` | property | What the listener has heard of the outbound audio. |
| `ReadAsync` | method | Reads the peer's audio until the inbound side completes. |
| `PlayAsync` | method | Plays a source or samples in real time and returns how far it got. |
| `ClearAsync` | method | Drops outbound audio written but not yet played and returns the cut. |
| `PauseAsync` | method | Pauses the running playbacks and returns where the pause fell. |
| `Resume` | method | Ends the pause `PauseAsync` made. |

### Inbound

```csharp
public IAudioSource Inbound { get; }
```

Decoded audio from the peer, as 16-bit PCM frames in the call's format. It buffers up to `CallAudioOptions.InboundFrameCapacity` frames and drops frames beyond that. It completes when the call closes, so a reader takes the frames that already arrived and then sees `HasFrame` false. A host closes a call as soon as it fails, so under a host the read loop also finishes on failure. `Audio.ReadAsync` reads it as an `await foreach`.

It is never null. When `CallOptions.Audio.InboundAudioSink` is set, it is a source that is already completed. While the call does not receive (`State.CanReceive` false), a reader waits, and the first frame after it receives again has `AudioFrameFlags.Discontinuity`. It throws `InvalidOperationException` only for a call kind that has not created its endpoints; every call kind creates them before the call is admitted. See [Audio Frames](/concepts/audio-frames).

### Outbound

```csharp
public IAudioSink Outbound { get; }
```

The sink for audio to send, in the same PCM format as `Audio.Inbound`; `PreferredFormat` gives it. The format stays the same for the whole call, even when the call kind's media changes codec underneath. Frames written before the call kind opens its outbound path (on connect for WebRTC and carrier calls; on connect, or when early media starts on an incoming call, for SIP calls) are dropped and `TryWrite` returns true. Once the call closes, `TryWrite` returns false.

Once the path is open, the call kind's outbound path decides queuing. An RTP call paces by default (`RtpCallOptions.Scheduling`): frames written ahead of real time wait in a queue and go out one frame duration apart. Then:

| Member | Behavior |
| --- | --- |
| `TryWrite` | Returns false when the queue is full, or the frame's format or size is wrong. |
| `WriteAsync` | Waits while the queue is full, then queues the frame. Throws `InvalidOperationException` when the frame cannot be encoded, or once the call has ended. |
| `FlushAsync` | Waits until everything queued has been sent. |

The sink also implements `IClearableAudioSink` (from `HPD.Audio.Primitives`): `QueuedDuration` is the audio waiting to be sent, and `ClearAsync` drops it, as `Audio.ClearAsync` does. Without a queue, `QueuedDuration` is zero and clearing does nothing.

It is never null. While the call does not send (`State.CanSend` false), what is written is dropped.

### State And ReadStatesAsync

```csharp
public CallAudioState State { get; }
public IAsyncEnumerable<CallAudioState> ReadStatesAsync(CancellationToken cancellationToken = default)
```

`CallAudioState` has `CanReceive`, whether the peer is sending audio to this side as negotiated, and `CanSend`, whether it is receiving from this side. Both are false before the call kind creates its endpoints. `ReadStatesAsync` gives the current state and then each change until the call closes. Any number of readers can read at once.

### Statistics

```csharp
public AudioStatistics Statistics { get; }
```

A snapshot of the audio counters, as an `AudioStatistics`: `ReceivedPackets`, `DroppedPackets`, and `LostPackets`. See [AudioStatistics](#audiostatistics).

### Playback

```csharp
public AudioPlayback Playback { get; }
```

What the listener has heard of `Audio.Outbound`: the audio played and still queued, marks in the audio, and playback events, with the accuracy the route allows. See [AudioPlayback](#audioplayback).

### ReadAsync

```csharp
public IAsyncEnumerable<AudioFrame> ReadAsync(CancellationToken cancellationToken = default)
```

Reads `Audio.Inbound` until the call's inbound side completes: when the call ends. While the call does not receive, it waits. Each frame is valid until the next `MoveNextAsync`. One reader at a time. It throws `InvalidOperationException` when `CallAudioOptions.InboundAudioSink` is set, since the sink receives the frames.

```csharp
await foreach (AudioFrame frame in call.Audio.ReadAsync(ct))
{
    call.Audio.Outbound.TryWrite(frame); // echo
}
```

### PlayAsync

```csharp
public Task<AudioPlaybackResult> PlayAsync(IAudioSource source, CancellationToken cancellationToken = default)
public Task<AudioPlaybackResult> PlayAsync(ReadOnlyMemory<short> samples, AudioFormat format, CancellationToken cancellationToken = default)
```

Plays a source, or interleaved PCM16 samples, to the peer in real time. The audio is converted to `Audio.Outbound.PreferredFormat`, resampled and mixed to its channel count, and written as 20 ms frames on the call's clock, with at most 200 ms queued so that `Audio.ClearAsync` takes effect at once. Input is PCM16 at 8, 16, 24, 32, 44.1, or 48 kHz; mono and stereo convert to the call's channels, and more channels are averaged into mono. The caller keeps the source: playing neither completes nor disposes it. Audio written before the outbound path opens is dropped. One playback at a time. It allocates nothing per frame once it runs.

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `source` is null. |
| `ArgumentException` | `samples` does not hold whole sample frames of `format`. |
| `NotSupportedException` | The format cannot be converted, such as an unsupported rate; the message names it. |
| `CallException` with `InvalidState` | The call ended before the playback started, or `Audio.State.CanSend` is false. A playback that is already running goes on unheard when sending stops. |

The result is an [`AudioPlaybackResult`](#audioplaybackresult): how much of this playback's audio played, and how it ended. `AudioSources.Tone`, `AudioSources.Silence`, and `WavAudioSource` (in `HPD.Audio.Primitives`) make sources to play. [Play Audio](/guides/play-audio) shows them.

```csharp
AudioPlaybackResult result = await call.Audio.PlayAsync(new WavAudioSource("greeting.wav"), ct);
if (result.Outcome == AudioPlaybackOutcome.Cleared)
{
    Console.WriteLine($"The caller heard {result.Played.TotalSeconds:F1} s of the greeting");
}
```

### ClearAsync

```csharp
public ValueTask<AudioPlaybackClear> ClearAsync(CancellationToken cancellationToken = default)
```

Drops the outbound audio written but not yet played, such as speech the listener interrupted, and returns where the cut fell on the playback timeline. `Audio.Outbound` stays open and accepts new frames, and the next frame starts a new talkspurt. A running `PlayAsync` stops with `Cleared`, and pending marks resolve as `Cleared`.

On an RTP call `PlayedAt` is the exact position sent. On a carrier the call also tells the carrier to drop what it buffered, and `PlayedAt` is the last position the carrier confirmed plus the time since, at most what was sent. It completes at once, with nothing discarded, when the call does not send or keeps no queue (an RTP call with `Scheduling` null).

```csharp
// The caller started speaking over the reply: stop it now.
AudioPlaybackClear cut = await call.Audio.ClearAsync();
Console.WriteLine($"Heard up to {cut.PlayedAt}; {cut.Discarded} never played");
```

### PauseAsync

```csharp
public ValueTask<AudioPlaybackPause> PauseAsync(CancellationToken cancellationToken = default)
```

Pauses the running playbacks (`PlayAsync`) and returns where the pause fell on the playback timeline, as an `AudioPlaybackPause` (`PausedAt`, `Held`, `Paused`). The playbacks stop writing, the outbound path (and a carrier's buffer) drops what they queued, and each keeps the audio of its own that had not played, so nothing is lost. They stay open, paused, until `Resume` sends the kept audio first and goes on; the timeline stays continuous.

While paused, `ClearAsync` ends the playbacks as `Cleared` at the pause point and discards the kept audio; the call ending ends them as `CallEnded`, and a playback's own cancellation ends it as `Canceled`. A `PlayAsync` started while paused starts paused. Frames written straight to `Outbound` are not paused. `Playback.IsPaused` says whether a pause is in effect, and `Playback.ReadEventsAsync` reports `Paused` and `Resumed`. A call kind can hold its own pause too, such as a held SIP call or a LiveKit room whose media is down; playback resumes once neither holds it. Pausing while paused returns the pause in effect, and with nothing playing it does nothing and returns `Paused` false.

### Resume

```csharp
public bool Resume()
```

Ends the pause `PauseAsync` made: each paused playback sends the audio it kept, then goes on reading its source, paced as at its start. It returns true when a pause by `PauseAsync` was in effect and has ended, and does nothing when not paused. It is synchronous because the paused playbacks do the sending on their own schedule, and any failure surfaces from their `PlayAsync`.

## CallVideo

```csharp
public sealed class CallVideo
```

One video of one call, as `call.Video` or `call.Screen` returns it. The endpoints stay the same for the whole call.

| Member | Description |
| --- | --- |
| `IsSupported` | Whether the route carries this video and the application enabled it. It does not change during a call. |
| `State` | A `CallVideoState`. See below. |
| `ReadStatesAsync(ct)` | The current state, then each change, until the call closes. When `IsSupported` is false it ends after the first. Any number of readers. |
| `Inbound` | An `IVideoSource` of the peer's frames. It ends when the call ends. |
| `ReadAsync(ct)` | The same frames as an `IAsyncEnumerable<OwnedVideoFrame>`. The reader disposes each exactly once. `Inbound` and `ReadAsync` share one reader; a second throws `InvalidOperationException`. It ends without an exception when the call ends. |
| `Outbound` | An `IVideoSink` for the frames to send. `TryWrite` takes a borrowed `VideoFrame`, which is copied, or an `OwnedVideoFrame`, which the sink keeps when it returns true. |
| `RequestKeyFrame()` | Asks the peer for a keyframe. Does nothing while nothing is received. |
| `Statistics` | A `VideoStatistics` snapshot. |

Behavior:

- **Writing.** `TryWrite` returns false when the video is not supported, the call ended or failed, or sending failed for good. A refused owned frame stays the writer's. While the call cannot send, only the newest frame is kept, and it is sent as a keyframe when sending starts. During `PlayAsync` with video, writes to `Video.Outbound` are taken and dropped.
- **Reading.** Up to the route's inbound capacity (3 by default) waits; a full queue drops the oldest and counts it. When receiving stops, queued frames are disposed and the reader waits. The first frame after it starts again has `VideoFrameFlags.Discontinuity`.

### CallVideoState

| Member | Meaning |
| --- | --- |
| `CanReceive` | The peer is sending this video. |
| `CanSend` | The peer is receiving this video. |
| `IsReceivePaused` | A server holds the peer's picture back. WebRTC calls never set it. |
| `IsSendPaused` | Nothing is sent: `CanSend` is false, or no bandwidth is left for the video. True at the start. |

### VideoStatistics

`Inbound` is a `VideoInboundStatistics` and `Outbound` a `VideoOutboundStatistics`, which has `Source` (`VideoSourceStatistics`) and `Encodings`, a list of one `VideoEncodingStatistics`.

| Type | Members |
| --- | --- |
| `VideoInboundStatistics` | `Frames`, `DroppedFrames`, `KeyFrames`, `FreezeCount`, `TotalFreezesDuration`, `Width`, `Height`, `FrameRate`, `Bitrate` (`long?`, bit/s), `Codec` (such as `video/VP8`) |
| `VideoSourceStatistics` | `Frames` written, `SkippedFrames`, `Width`, `Height`, `FrameRate` |
| `VideoEncodingStatistics` | `Rid`, `Ssrc`, `Active`, `Codec`, `ScalabilityMode` (never set), `Frames`, `KeyFrames`, `Width`, `Height`, `Bitrate`, `QualityLimitation` |
| `VideoQualityLimitation` | `None`, `Cpu`, `Bandwidth`, `Other` |

Counters never go back during a call. Frame rates and bit rates are measured between reads at least one second apart.

### CallVideoRoute

A call kind gets one from `SupportVideo` and drives the video with it.

| Member | Description |
| --- | --- |
| `SetState(state)` | Sets the directions that run now. |
| `AttachReceiver(requestKeyFrame)` | The receiving end, and how to ask its peer for a keyframe. |
| `AttachSender(sink, forceKeyFrame)` | Where the frames to send go. |
| `WaitForFrameToSendAsync(ct)` | Completes when the application has written a frame. |
| `FailReceive()`, `FailSend()` | End one direction for good. |
| `SetStatisticsSource(read)` | The call kind's counters behind `Statistics`. |
| `Inbound` | The sink for received frames. |

## CallDtmf

```csharp
public sealed class CallDtmf
```

The DTMF of one call, as `call.Dtmf` returns it: the digits the peer presses and the digits this side sends. DTMF travels as RFC 4733 events, in-band tones, SIP INFO, or LiveKit data, so it belongs to the call and not to its audio.

| Member | Kind | Summary |
| --- | --- | --- |
| `CanSend` | property | Whether `SendAsync` can send digits on this call. |
| `ReadAsync` | method | Reads the DTMF digits received from the peer until the call closes. |
| `SendAsync` | method | Sends DTMF digits, when the call kind can. |

### CanSend

```csharp
public bool CanSend { get; }
```

Whether `Dtmf.SendAsync` can send digits on this call now. False unless the call kind can send. An RTP call, such as a `WebRtcCall`, returns its pipeline's `CanSendDtmf`: true while the session sends and either a telephone-event payload type is negotiated or `RtpDtmfOptions.Mode` allows in-band tones on a G.711 or L16 sending codec; false before the call connects. A `CarrierCall` returns `CarrierCallOptions.SendDtmfAsTones`, true by default. A `LiveKitCall` returns true when its participant is a phone participant (a SIP participant, or a dialed call's phone leg) and its room carries data (`LiveKitRoom.DataEnabled`).

### ReadAsync

```csharp
public IAsyncEnumerable<DtmfEvent> ReadAsync(CancellationToken cancellationToken = default)
```

Reads the DTMF digits received from the peer, from the moment the reader starts until the call closes. Any number of readers can read at once, and each sees every digit received while it reads; earlier digits are not replayed. Each reader holds up to 64 unread digits and drops its oldest beyond that. A reader that starts after the call closed ends at once. Canceling `cancellationToken` stops only that reader.

A call kind delivers digits through the protected `PublishDtmf` method. An RTP call, such as a `WebRtcCall`, publishes each RFC 4733 event once, when it ends, with `DtmfSource.Rfc4733`, its start, and its duration. `CarrierCall` publishes each key the caller presses, from the carrier's media stream, with `DtmfSource.Carrier`. A `LiveKitCall` publishes each `sip_dtmf` packet from its phone participant once, at once, with `DtmfSource.DataChannel` and no duration. With `CallOptions.DetectInBandDtmf`, each also publishes tones found in the decoded inbound audio, with `DtmfSource.InBand`, 200 ms after the tone ends unless the same key arrived out-of-band within 200 ms. [DTMF](/guides/dtmf) covers every path.

```csharp
await foreach (DtmfEvent dtmf in call.Dtmf.ReadAsync(ct))
{
    Console.WriteLine($"{call.Id}: pressed {DtmfDigits.ToChar(dtmf.Digit)} ({dtmf.Source})");
}
```

### SendAsync

```csharp
public ValueTask SendAsync(string digits, TimeSpan? toneDuration = null, CancellationToken cancellationToken = default)
```

Sends `digits` to the peer, one tone per digit, in order. Each character is a keypad character: `0` to `9`, `*`, `#`, or `A` to `D` in either case. `toneDuration` is the length of each tone, from 40 ms to 5 s; null means 100 ms. Canceling `cancellationToken` stops sending the remaining digits.

The checks run in this order, and the first that fails throws:

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `digits` is null. |
| `ArgumentException` | `digits` is empty, or holds a character that is not a keypad character; the message names it and its index. |
| `ArgumentOutOfRangeException` | `toneDuration` is shorter than 40 ms or longer than 5 s. |
| `NotSupportedException` | `Dtmf.CanSend` is false. |
| `CallException` with `InvalidState` | The call is not `Connected`. |

A call kind that can send overrides the protected `CanSendDtmfCore` and `SendDtmfCoreAsync`, which receives the parsed digits. An RTP call sends RFC 4733 events when telephone-event is negotiated, else in-band tones on G.711 or L16, and completes after the last end packet. A `CarrierCall` queues dual tones behind its outbound audio. A `LiveKitCall` sends one LiveKit `sip_dtmf` packet per digit to its phone participant on the room's reliable data channel, and waits the tone duration plus 50 ms after each. Cancellation lets the digit in progress finish and drops the rest.

## CallParty

```csharp
public sealed record CallParty
{
    public string? Number { get; init; }
    public string? Uri { get; init; }
    public string? DisplayName { get; init; }
    public string? UserId { get; init; }
    public override string ToString();
}
```

One side of a call, as the route knows it. Every member is optional.

| Member | Meaning |
| --- | --- |
| `Number` | The phone number in E.164 with its plus, such as `+15551234567`, or null. |
| `Uri` | A URI such as `sip:alice@example.com`, or carrier text that is not a number, such as `client:alice`. |
| `DisplayName` | The display name, or null. |
| `UserId` | An application identity, such as the authenticated user of a browser call. |
| `ToString` | `Number`, else `Uri`, else `UserId`, else `DisplayName`, else `unknown`. |

A number or URI identifies a person; the library logs them only at Debug unless `LogCallerIdentity` is on. See [Observability](/guides/observability).

## CallIdentity

```csharp
public sealed record CallIdentity(string Route, CallParty? From = null, CallParty? To = null);
```

What a call kind passes to the `Call` constructor: the route and both parties.

## AudioPlayback

```csharp
public sealed class AudioPlayback
{
    public const int MaxPendingMarks = 256;
    public TimeSpan Played { get; }
    public TimeSpan Queued { get; }
    public AudioPlaybackAccuracy Accuracy { get; }
    public bool IsPaused { get; }
    public long DroppedEvents { get; }
    public AudioPlaybackMark Mark(string? name = null);
    public IAsyncEnumerable<AudioPlaybackEvent> ReadEventsAsync(CancellationToken cancellationToken = default);
}
```

What the listener has heard of a call's outbound audio. The playback timeline starts at zero when the call opens its outbound path (on connect, or for early media) and counts only the call's own audio: silence a call kind sends on its own, and DTMF an RTP call sends as telephone events, do not count. A clear drops the queued audio and the timeline continues from the cut. When the call kind replaces or detaches its outbound path, the timeline continues from what had played and pending marks resolve as `Cleared`. Reading and marking are thread-safe; tracking allocates nothing per frame, and each mark allocates once.

| Member | Behavior |
| --- | --- |
| `Played` | The audio played since the outbound path opened: sent to the network, or confirmed by the carrier, per `Accuracy`. |
| `Queued` | Written but not yet played: queued locally, or sent and not yet confirmed. |
| `Accuracy` | How the call knows what played; `Sent` while it has no outbound path. |
| `IsPaused` | Whether a pause (`Audio.PauseAsync`, or the call kind's own) is in effect. |
| `Mark` | Places a mark at the end of the queued audio. Throws `InvalidOperationException` when 256 marks are already waiting. A mark at an empty queue resolves `Played` at once; a mark placed after the call ended resolves `CallEnded`. The name stays local; it is not sent to the peer. |
| `ReadEventsAsync` | Reads playback changes until the call closes, per change, never per frame. Any number of readers; each holds 128 unread events and drops its oldest beyond that, counted in `DroppedEvents`. |

| Route | `Accuracy` | What `Played` means |
| --- | --- | --- |
| SIP, WebRTC (RTP) | `Sent` | Audio handed to the network. The far end's network and jitter buffer, typically 40-200 ms, are not visible. |
| Twilio (carrier with marks) | `CarrierConfirmed` | Audio the carrier confirmed by echoing a mark. The call places a mark every 200 ms of audio and at each user mark, so `Played` lags by at most about 200 ms. |
| Carriers without marks | `Sent` | As RTP. |

```csharp
AudioPlaybackMark endOfSentence = call.Audio.Playback.Mark("sentence-1");
AudioPlaybackMarkOutcome outcome = await endOfSentence.Reached;
Console.WriteLine($"{endOfSentence}: {outcome}");
```

### AudioPlaybackMark

```csharp
public sealed class AudioPlaybackMark
{
    public string? Name { get; }
    public TimeSpan Position { get; }
    public Task<AudioPlaybackMarkOutcome> Reached { get; }
}
```

A point in the outbound audio. `Reached` completes in mark order with `Played` once the audio before it played, `Cleared` when a clear dropped it or the outbound path was replaced first, or `CallEnded` when the call ended first. It never faults or cancels.

### AudioPlaybackClear

```csharp
public readonly record struct AudioPlaybackClear(TimeSpan PlayedAt, TimeSpan Discarded);
```

Where a clear cut the audio: `PlayedAt` had played, and `Discarded` was written but never plays.

### AudioPlaybackPause

```csharp
public readonly record struct AudioPlaybackPause(TimeSpan PausedAt, TimeSpan Held, bool Paused);
```

Where a pause fell: `PausedAt` had played, `Held` was written but not played and is kept to send first on resume, and `Paused` is true when a playback was running or a pause was already in effect (false when nothing was playing, with `PausedAt` the played position and `Held` zero).

### AudioPlaybackResult

```csharp
public readonly record struct AudioPlaybackResult(TimeSpan Played, AudioPlaybackOutcome Outcome);
```

How far a `PlayAsync` got: how much of its own audio played, per `Accuracy`, and how it ended.

| `AudioPlaybackOutcome` | Meaning |
| --- | --- |
| `Completed` | The whole source played. |
| `Cleared` | A clear cut it off; `Played` is up to the cut. |
| `CallEnded` | The call ended while it played. |
| `Canceled` | The caller's token stopped it; what was queued still plays unless cleared. |

### AudioPlaybackEvent

```csharp
public readonly record struct AudioPlaybackEvent
{
    public AudioPlaybackEventKind Kind { get; init; }
    public TimeSpan Position { get; init; }
    public AudioPlaybackMark? Mark { get; init; }
    public AudioPlaybackClear Clear { get; init; }
}
```

| `Kind` | `Position` | Also set |
| --- | --- | --- |
| `Started` | Where audio began after silence. | |
| `MarkReached` | The mark's position. | `Mark` |
| `Cleared` | Where the clear cut the audio. | `Clear` |
| `Drained` | Where everything written had played and the audio stopped. | |
| `Paused` | Where the pause fell. | |
| `Resumed` | Where the playbacks went on. | |

## CallOptions

```csharp
public abstract record CallOptions
{
    public CallAudioOptions Audio { get; init; } = new();
}
```

The options every call kind shares. Each kind derives its own record: `RtpCallOptions` adds the RTP options, and `WebRtcCallOptions` adds the WebRTC ones. [Call Options](/guides/call-options) shows all three levels. `Audio` is never null; change it with `options with { Audio = new CallAudioOptions { ... } }`.

## CallAudioOptions

```csharp
public sealed record CallAudioOptions
{
    public IAudioFrameViewSink? InboundAudioSink { get; init; }
    public int InboundFrameCapacity { get; init; } = 50;
    public bool DetectInBandDtmf { get; init; }
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `InboundAudioSink` | `IAudioFrameViewSink?` | null | Receives decoded inbound frames directly on the call's media loop, with no copy and no queue. Frames are valid only during the call. When set, `Audio.Inbound` is a completed source and `Audio.ReadAsync` throws. See [Allocation-Free Audio](/guides/allocation-free-audio). |
| `InboundFrameCapacity` | `int` | 50 | How many decoded frames `Audio.Inbound` buffers before dropping. Must be positive. |
| `DetectInBandDtmf` | `bool` | false | Runs a `DtmfToneDetector` on the decoded inbound audio and publishes the digits it finds with `DtmfSource.InBand`. An in-band digit is delivered 200 ms after its tone ends, and dropped when the same key arrives out-of-band within 200 ms. Costs CPU on every inbound frame. Call kinds without decoded inbound audio ignore it. |

## CallDirection

```csharp
public enum CallDirection
{
    Inbound,
    Outbound
}
```

| Value | Meaning |
| --- | --- |
| `Inbound` | The peer placed the call and this side answered it. |
| `Outbound` | This side placed the call. |

## CallState

```csharp
public enum CallState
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
| `Connecting` | The call is setting up its connection, or a WebRTC ICE restart is moving it to a new path. A SIP call is `Connecting` while it rings or plays early media; `SipCall.Progress` says which. |
| `Connected` | Media can flow. |
| `Disconnected` | The connection has lapsed; the call may return to `Connected` or fail. |
| `Failed` | The call failed; `Failure` holds the reason. Only `Closed` can follow. |
| `Closed` | The call ended. Nothing follows. |

## CallFailure

```csharp
[JsonConverter(typeof(JsonStringEnumConverter<CallFailure>))]
public enum CallFailure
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
    NotAcceptable,
    ConnectionLost,
    MediaNotSupported,
    MediaCongested
}
```

Each member serializes to a snake_case wire name through `JsonStringEnumMemberName`, such as `UnknownCall` to `unknown_call`.

| C# name | Wire name | Meaning |
| --- | --- | --- |
| `OfferRejected` | `offer_rejected` | The remote offer could not be parsed or applied. |
| `AnswerRejected` | `answer_rejected` | The remote answer could not be parsed or applied. |
| `NoCommonCodec` | `no_common_codec` | The peer offered no codec this call accepts. |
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
| `ConnectionLost` | `connection_lost` | The connection to the service that carries the call was lost and could not be recovered, such as a LiveKit room membership that ended. The far end may still be there. |
| `MediaNotSupported` | `media_not_supported` | The route does not carry a kind of media the call asked for, such as a dial request for video on a route that carries audio only. |
| `MediaCongested` | `media_congested` | The RFC 8083 circuit breaker stopped the call's media: the peer's RTCP stopped, the peer received nothing, or the reported loss said the send rate was far beyond what a TCP flow would get. |

Causes, HTTP statuses, and fixes for each reason are in [Failure Reasons](/reference/failure-reasons).

## CallException

```csharp
public sealed class CallException(CallFailure reason, string message) : Exception(message)
{
    public CallFailure Reason { get; }
}
```

A failed call operation. `Reason` holds why; `Message` describes what went wrong with this operation. Calls, hosts, endpoints, and keyings throw it, and `WaitForConnectedAsync` throws it for a call that could not connect.

## CallEnd

```csharp
public enum CallEnd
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
| `HandlerFaulted` | The host's handler threw before the call ended. See [CallHost](/reference/call-host#handler-exceptions). |
| `HostStopped` | The host or the endpoint that admitted the call was disposed, or the LiveKit rooms stopped. |
| `Rejected` | This side refused an incoming call before answering it: `SipCall.RejectAsync` or `RedirectAsync`. |
| `Transferred` | The call left this side through a transfer: a successful `SipCall.TransferAsync`, a REFER the endpoint accepted, an INVITE with Replaces, or a completed `LiveKitCall.TransferAsync`. |

## CallMediaKinds

```csharp
[Flags]
public enum CallMediaKinds
{
    None = 0,
    Audio = 1,
    Video = 2
}
```

The kinds of media a call or a route carries. `Call.Media`, `ICallFrontEnd.Media`, and `ICallDialer.Media` report what is carried, and `CallDialRequest.Media` (default `Audio`) says what a dialed call must carry. Every route of this release carries `Audio`; the WebRTC route also carries `Video` when its calls have video options. A dial request for a kind the route does not carry throws a `CallException` with `CallFailure.MediaNotSupported`, and a request that names `None` throws `ArgumentException`. No dialing route carries video.

## CallStatistics

```csharp
public readonly record struct CallStatistics
```

| Field | Type | Meaning |
| --- | --- | --- |
| `RoundTripTime` | `TimeSpan?` | The round-trip time to the peer, or null before it is known. |
| `AvailableBitrate` | `long?` | The bit rate the path can carry, for all media together, in bit/s over the RTP header, payload, and SRTP tag (W3C `availableOutgoingBitrate`), or null while it is not measured. |
| `TargetBitrate` | `long?` | The target bit rate of the call's RTP transport, in bit/s, or null on a route with no RTP transport of the call's own. |
| `RefusedPackets` | `long` | Packets the transport refused before any media got them: failed authentication, an address latching does not take media from, or a payload type or SSRC nothing negotiated. |

For an RTP call the round-trip time comes from the peer's RTCP reports. It stays null until the call has sent RTP, because the peer reports only about a stream it receives. A `CarrierCall` returns null: a carrier media stream has no round-trip measurement.

The two bitrates by route:

| Route | `AvailableBitrate` | `TargetBitrate` |
| --- | --- | --- |
| WebRTC | The target, once the first congestion feedback has arrived; null before. | The transport's target. Before feedback it is only the start rate (300 kbit/s by default), which measures nothing. |
| SIP | Null: a SIP call negotiates no congestion feedback. | The transport's target, which measures nothing without feedback. |
| LiveKit | Null on an audio-only room, which negotiates congestion feedback for video only; the target once feedback has arrived otherwise. | The target of the room's one peer connection, null while the room has no connected peer. Every call in the room reports the same value. |
| Carrier (Twilio) | Null: a carrier's media stream has no RTP transport. | Null. |

A LiveKit room has one peer connection for all its calls, so a LiveKit call's bitrates are the room's. See [LiveKit Rooms And Calls](/reference/livekit#bandwidth).

## AudioStatistics

```csharp
public readonly record struct AudioStatistics
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ReceivedPackets` | `long` | Packets received and decoded. |
| `DroppedPackets` | `long` | Audio packets dropped: format or backpressure, and with a jitter buffer also duplicates and late packets. What the transport refused is `CallStatistics.RefusedPackets`. |
| `LostPackets` | `long` | Packets the network lost, as the receiver's sequence numbers show. Zero on routes that carry audio over a reliable connection, such as a carrier's WebSocket. |

`call.Audio.Statistics` returns it. The host adds each call's `LostPackets` to the `hpd.call.audio.packets.lost` counter when the call ends. See [Call Quality](/guides/call-quality).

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
    SipInfo,
    DataChannel
}
```

| Value | Meaning |
| --- | --- |
| `Rfc4733` | RFC 4733 telephone-event packets in the media stream. |
| `Carrier` | The carrier's own signaling, such as a media-stream event from a telephony provider. |
| `InBand` | Q.23 dual tones in the call's decoded audio, found by `DtmfToneDetector`. |
| `SipInfo` | A SIP INFO request carrying the digit, as `application/dtmf-relay` or `application/dtmf`. |
| `DataChannel` | A message on the media service's data channel, such as a LiveKit `sip_dtmf` packet from a phone participant that LiveKit SIP bridges into a room. It carries no duration. |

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

Merges in-band digits with out-of-band ones (`Rfc4733`, `Carrier`, `SipInfo`, or `DataChannel`) of the same call. An in-band and an out-of-band digit match when they are the same key and their spans are no more than `Window` apart (`DefaultWindow`, 200 ms; 0 to 2 s). The out-of-band digit is delivered at once and the matching in-band one suppressed. An in-band digit is held for `Window` and delivered only if nothing matched it; call `Release` when `TryGetNextRelease` says one is due, and `Flush` when the media ends. Each digit matches at most one of the other kind. Up to 16 digits are held and 16 out-of-band digits remembered. Thread-safe; `deliver` runs under the instance's lock and must not call back into it.

## Related

- [CallHost](/reference/call-host): runs a handler for every call and ends it.
- [Play Audio](/guides/play-audio) and [Call Identity](/guides/call-identity): `PlayAsync`, the sources, barge-in, and `From`, `To`, and `Route` in use.
- [WebRtcCall](/reference/webrtc-call) and [SipCall](/reference/sip-call): the WebRTC and SIP calls and their options.
- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and how to respond.
- [How A Call Works](/concepts/how-a-call-works): the layers behind these members.
