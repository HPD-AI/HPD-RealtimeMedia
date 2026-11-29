# AudioCallHost

Every public member of `AudioCallHost`, the `AudioCallHandler` it runs, and `AudioCallHostOptions`. This page is for developers who host calls, limit how many run at once, report handler failures, or write a signaling front end of their own.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `AudioCallHost` | class | `HPD.Audio.Calls` | Runs one handler per call, whatever signaling admitted the call, and ends each call. |
| `AudioCallHandler` | delegate | `HPD.Audio.Calls` | Handles one call. |
| `AudioCallHostOptions` | class | `HPD.Audio.Calls` | The call limit and the handler failure report. |

All three are in the `HPD-Audio.Calls` package. A signaling front end, such as [`WebRtcAudioCallEndpoint`](/reference/webrtc-audio-call-endpoint), [`CarrierCallEndpoint`](/reference/carrier-call-endpoint), or [`SipEndpoint`](/reference/sip-endpoint), creates calls and admits them into a host. Several front ends can share one host; see [Multiple Endpoints](/guides/multiple-endpoints).

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCalls();
var app = builder.Build();

await using var calls = new AudioCallHost(
    async (call, ct) =>
    {
        await call.WaitForConnectedAsync(ct);
        await call.WaitForEndAsync(ct);
    },
    new AudioCallHostOptions
    {
        MaxCalls = 10,
        HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
    });
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.MapWebRtcAudioCalls(webrtc);
app.Run();
```

## AudioCallHandler

```csharp
public delegate Task AudioCallHandler(AudioCall call, CancellationToken cancellationToken);
```

Handles one call. The host starts it on the thread pool right after the call is admitted, before the call connects, so a handler usually begins with `WaitForConnectedAsync`. `call` is typed [`AudioCall`](/reference/audio-call); cast it to `WebRtcAudioCall`, `RtpAudioCall`, or `CarrierAudioCall` only for members of that kind. A `CarrierAudioCall` is connected before its handler starts, so `WaitForConnectedAsync` completes at once.

The call ends when the handler returns or throws. `cancellationToken` is canceled when the call ends first: it failed, the peer hung up, or the host or endpoint stopped. Pass it to waits such as `WaitForConnectedAsync(ct)` and `WaitForEndAsync(ct)`. Do not pass it to `InboundAudio.ReadAsync` in a loop that relies on `HasFrame` being false at the end: the token is canceled before the inbound audio completes, so the read throws `OperationCanceledException` instead.

## AudioCallHostOptions

```csharp
public sealed class AudioCallHostOptions
{
    public int? MaxCalls { get; init; }
    public Action<AudioCall, Exception>? HandlerFailed { get; init; }
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxCalls` | `int?` | null (no limit) | How many calls may run at once. A call beyond it is refused with `busy` before it is created; a phone call gets the carrier's busy reject. Must be positive. `1` runs one call at a time. |
| `HandlerFailed` | `Action<AudioCall, Exception>?` | null: `Trace.TraceError` | Called when a handler throws before its call ended. The call then ends with `HandlerFaulted`. |

### Handler Exceptions

When a handler throws while its call is still running, the host reports the exception and ends the call with `AudioCallEnd.HandlerFaulted`. With `HandlerFailed` set, the host calls it with the call and the exception; an exception thrown by `HandlerFailed` itself is ignored, so the call still ends. Without it, the host writes the exception with `Trace.TraceError`, which no logger sees unless you add a trace listener. Set `HandlerFailed` to route it to your logging.

An exception thrown after the call already ended is not reported. That covers `WaitForConnectedAsync` throwing for a call that failed to connect, because the call reaches `Failed` first, and an `OperationCanceledException` from the canceled token. Catch `AudioCallException` in the handler when you want to log why a call never connected.

## AudioCallHost

```csharp
public sealed class AudioCallHost : IAsyncDisposable
```

| Member | Kind | Summary |
| --- | --- | --- |
| `AudioCallHost(handler, options)` | constructor | Creates a host that runs `handler` for each call. |
| `ActiveCalls` | property | The number of calls in progress. |
| `MaxCalls` | property | How many calls may run at once, or null for no limit. |
| `TryGetCall` | method | Gets a running call by id. |
| `AdmitAsync` | method | Creates a call and runs the handler for it. |
| `EndAsync` | method | Ends a call and waits until the host has removed it. |
| `DisposeAsync` | method | Ends every call with `HostStopped`. |

A call is in the host from admission until it ends. The host ends a call when its handler returns or throws, and when the call fails it hangs the call up at once, which closes it and completes its inbound audio. Either way the host removes the call, and its id can be admitted again.

The host does not wait for a handler that keeps running after its call ended, so such a handler cannot hold up ending calls or disposing the host.

### Constructor

```csharp
public AudioCallHost(AudioCallHandler handler, AudioCallHostOptions? options = null)
```

**Throws** `ArgumentNullException` when `handler` is null, and `ArgumentOutOfRangeException` when `options.MaxCalls` is zero or negative.

### ActiveCalls

```csharp
public int ActiveCalls { get; }
```

The number of calls in progress, across every front end that admits into this host.

### MaxCalls

```csharp
public int? MaxCalls { get; }
```

How many calls may run at once: `AudioCallHostOptions.MaxCalls`, or null for no limit. A front end compares it with `ActiveCalls` to refuse a call before it sets anything up. `CarrierCallEndpoint` does this when a webhook arrives: at the limit, it answers with the carrier's busy reject, so the caller hears a busy signal and no media socket is opened. `AdmitAsync` still checks the limit itself. A call that passes the webhook check and finds the host full when its media stream starts is refused there: the endpoint closes the socket with 1013 and ends the call through the carrier. `SipEndpoint` checks it before it decides an INVITE and answers `503 Service Unavailable` with `Retry-After: 5` at the limit, so a provider fails over to another server; `PlaceCallAsync` throws `AudioCallException` with `Busy`.

### TryGetCall

```csharp
public bool TryGetCall(string id, [NotNullWhen(true)] out AudioCall? call)
```

Gets a running call by id. Returns false for an id the host does not have, including a call that has ended.

### AdmitAsync

```csharp
public async Task<TCall> AdmitAsync<TCall>(
    string id,
    Func<CancellationToken, Task<TCall>> create,
    CancellationToken cancellationToken = default)
    where TCall : AudioCall
```

Creates a call with `create` and starts the handler for it. Admissions run one at a time, so `create` should be quick: a front end that has slow work to do (ringing, answering, waiting for a person) does it after admission. The host checks capacity before `create` runs, so a refused call never binds a socket or gathers candidates. `create` must create a call whose `Id` is `id`.

This is the method a signaling front end calls. `WebRtcAudioCallEndpoint` admits each new offer with `WebRtcAudioCall.AnswerAsync(sdp, options, id, ct)`, and `CarrierCallEndpoint` admits each media stream with `CarrierAudioCall.Start`, using the carrier's call id. `SipEndpoint` binds a call's RTP ports first, then admits a `SipAudioCall` built synchronously, and rings or answers it only after admission; an outbound call is admitted before its INVITE is sent. A front end of your own, for signaling the endpoint does not speak, does the same:

```csharp
string id = WebRtcAudioCall.NewId();
WebRtcAudioCall call = await calls.AdmitAsync(
    id,
    ct => WebRtcAudioCall.AnswerAsync(offerSdp, RealtimeMediaDefaults.WebRtc, id, ct),
    cancellationToken);
string answer = call.LocalDescription;
```

**Returns** the created call. The handler starts after `AdmitAsync` returns it.

**Throws**

| Exception | When |
| --- | --- |
| `AudioCallException` with `Busy` | The host already runs `MaxCalls` calls. The message is `A call is already in progress.` with `MaxCalls = 1`, and `The host already runs {max} calls.` otherwise. |
| `AudioCallException` with `InvalidState` | The host already runs a call with this id. |
| `ObjectDisposedException` | The host was disposed. |
| `InvalidOperationException` | `create` returned a call with a different id. That call is disposed. |
| Anything `create` throws | Creating the call failed, such as `AudioCallException` with `OfferRejected`. Nothing is admitted. |

### EndAsync

```csharp
public async ValueTask EndAsync(string id, AudioCallEnd reason)
```

Hangs up the call with `reason` and waits until the host has removed it. Does nothing for an unknown id. `WebRtcAudioCallEndpoint` uses it with `RemoteHungUp` for a hang-up (`HandleHangUpAsync`) and for an offer with `restart_pc: true`.

### DisposeAsync

```csharp
public async ValueTask DisposeAsync()
```

Stops admitting calls, then ends every running call with `HostStopped` and waits until each is removed. The samples on this site declare the host before its front ends with `await using`, so the front ends are disposed first.

## Related

- [AudioCall](/reference/audio-call): the call every handler receives.
- [WebRtcAudioCallEndpoint](/reference/webrtc-audio-call-endpoint), [CarrierCallEndpoint](/reference/carrier-call-endpoint), and [SipEndpoint](/reference/sip-endpoint): the WebRTC, carrier, and SIP front ends.
- [Multiple Endpoints](/guides/multiple-endpoints): one host behind several front ends.
- [Failures And Errors](/guides/failures-and-errors): handling failures inside a handler.
