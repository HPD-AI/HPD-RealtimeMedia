# AudioCallHost

Every public member of `AudioCallHost`, the handlers it runs, and `AudioCallHostOptions`. This page is for developers who host calls, choose when handlers start, limit how many calls run at once, report handler failures, or write a signaling front end of their own.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `AudioCallHost` | class | `HPD.Audio.Calls` | Runs one handler per call, whatever route admitted the call, and ends each call. |
| `AudioCallHandler` | delegate | `HPD.Audio.Calls` | Handles one call. |
| `IAudioCallHandler` | interface | `HPD.Audio.Calls` | Handles calls, as a type a host resolves per call. |
| `AudioCallHostOptions` | record | `HPD.Audio.Calls` | The call limit, when handlers start, end and failure callbacks, logging, metrics, and the clock. |
| `AudioCallHandlerStart` | enum | `HPD.Audio.Calls` | Whether a handler starts once its call connects or as soon as it is admitted. |

All of them are in the `HPD-Audio.Calls` package. A front end, such as [`WebRtcAudioCallEndpoint`](/reference/webrtc-audio-call-endpoint), [`CarrierCallEndpoint`](/reference/carrier-call-endpoint), or [`SipEndpoint`](/reference/sip-endpoint), creates calls and admits them into a host. Several front ends share one host; see [Multiple Endpoints](/guides/multiple-endpoints).

An application on the .NET generic host or ASP.NET Core does not create the host itself: `AddAudioCalls` registers it as a singleton, starts and stops it with the application, and fills its logger and meter factories from dependency injection. See [Hosting Extensions](/reference/hosting-extensions).

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(
        async (AudioCall call, CancellationToken ct) =>
        {
            // The call is connected here.
            Console.WriteLine($"{call.Route} call {call.Id} from {call.From}");
            await call.WaitForEndAsync(ct);
        },
        options => options with
        {
            MaxCalls = 10,
            CallEnded = call => Console.WriteLine($"{call.Id} ended: {call.End} {call.Failure}")
        })
    .AddWebRtc();

var app = builder.Build();
app.MapAudioCalls();
app.Run();
```

## AudioCallHandler

```csharp
public delegate Task AudioCallHandler(AudioCall call, CancellationToken cancellationToken);
```

Handles one call. The host starts it on the thread pool once the call connects (the default, `AudioCallHandlerStart.Connected`), or right after admission with `AudioCallHandlerStart.Admitted`. `call` is typed [`AudioCall`](/reference/audio-call); `From`, `To`, and `Route` need no cast. Cast to `WebRtcAudioCall`, `RtpAudioCall`, `CarrierAudioCall`, or `SipAudioCall` only for members of that kind.

The call ends when the handler returns or throws. `cancellationToken` is canceled when the call ends first: it failed, the peer hung up, or the host or a front end stopped. Pass it to waits such as `WaitForEndAsync(ct)` and to `ReadAudioAsync(ct)`. Do not pass it to `InboundAudio.ReadAsync` in a loop that relies on `HasFrame` being false at the end: the token is canceled before the inbound audio completes, so the read throws `OperationCanceledException` instead.

## IAudioCallHandler

```csharp
public interface IAudioCallHandler
{
    Task HandleAsync(AudioCall call, CancellationToken cancellationToken);
}
```

A handler as a type. `AddAudioCalls<THandler>()` registers it as scoped and resolves one per call from a dependency injection scope the host disposes once the call has closed, so a handler can take scoped services. The interface itself has no dependency injection dependency.

## AudioCallHostOptions

```csharp
public sealed record AudioCallHostOptions
{
    public int? MaxCalls { get; init; }
    public AudioCallHandlerStart HandlerStart { get; init; } = AudioCallHandlerStart.Connected;
    public Action<AudioCall>? CallEnded { get; init; }
    public Action<AudioCall, Exception>? HandlerFailed { get; init; }
    public ILoggerFactory? LoggerFactory { get; init; }
    public IMeterFactory? MeterFactory { get; init; }
    public TimeProvider TimeProvider { get; init; } = TimeProvider.System;
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxCalls` | `int?` | null (no limit) | How many calls may run at once. A call beyond it is refused with `busy` before it is created; a phone call gets the carrier's busy reject, a SIP INVITE `503` with `Retry-After: 5`. Must be positive. |
| `HandlerStart` | `AudioCallHandlerStart` | `Connected` | When the handler starts. See [AudioCallHandlerStart](#audiocallhandlerstart). |
| `CallEnded` | `Action<AudioCall>?` | null | Runs once for every admitted call after it closed, whether or not its handler ran, with `End` and `Failure` set. Exceptions it throws are logged and ignored. |
| `HandlerFailed` | `Action<AudioCall, Exception>?` | null: logged at Error | Called when a handler throws before its call ended. The call then ends with `HandlerFaulted`. |
| `LoggerFactory` | `ILoggerFactory?` | null (no logs) | The host's logger factory, category `HPD.Audio.Calls.AudioCallHost`. `AddAudioCalls` fills it from the application. |
| `MeterFactory` | `IMeterFactory?` | null (process-wide meter) | The factory the host's instruments are created through. `AddAudioCalls` fills it from the application. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind setup and call durations. |

The options are a record, so `AddAudioCalls` takes a `Func<AudioCallHostOptions, AudioCallHostOptions>`: `options => options with { MaxCalls = 1 }`.

### Handler Exceptions

When a handler throws while its call is still running, the host reports the exception and ends the call with `AudioCallEnd.HandlerFaulted`. With `HandlerFailed` set, the host calls it with the call and the exception; an exception thrown by `HandlerFailed` itself is logged at Warning, and the call still ends. Without it, the host logs the exception at Error (`HandlerFailed`, event 1004).

An exception thrown after the call already ended is not reported, such as an `OperationCanceledException` from the canceled token. A call that fails before it connects never runs a `Connected` handler; read its outcome in `CallEnded`.

## AudioCallHandlerStart

```csharp
public enum AudioCallHandlerStart
{
    Connected,
    Admitted
}
```

| Value | Meaning |
| --- | --- |
| `Connected` | The default. The handler starts once `WaitForConnectedAsync` completes. A call that fails or is hung up before it connects never runs the handler; it is still logged, counted, and reported through `CallEnded`, and the host still hangs it up. |
| `Admitted` | The handler starts as soon as the call is admitted, before it connects: for answering a ringing SIP call later (`SipCallDecision.Ring` needs it), early media, or a bridge that starts before the second leg answers. The handler waits with `WaitForConnectedAsync` before relying on audio. |

Deciding an incoming SIP call before admission (`SipEndpointOptions.IncomingCall`) and attaching early media to a dialed call (the dialer returns the call before it connects) work under either value.

## AudioCallHost

```csharp
public sealed partial class AudioCallHost : IAsyncDisposable
```

| Member | Kind | Summary |
| --- | --- | --- |
| `AudioCallHost(...)` | constructor | Creates a host from a handler, an `IAudioCallHandler`, or a handler factory. |
| `ActiveCalls` | property | The number of calls in progress. |
| `MaxCalls` | property | How many calls may run at once, or null for no limit. |
| `HandlerStart` | property | When handlers start. |
| `IsDisposed` | property | Whether the host is disposed and admits no more calls. |
| `TryGetCall` | method | Gets a running call by id. |
| `AdmitAsync` | method | Creates a call and runs the handler for it. |
| `EndAsync` | method | Ends a call and waits until the host has removed it. |
| `DisposeAsync` | method | Ends every call with `HostStopped`. |

A call is in the host from admission until it ends. The host ends a call when its handler returns or throws, and when the call fails it hangs the call up at once, which closes it and completes its inbound audio. Either way the host removes the call, and its id can be admitted again. The host does not wait for a handler that keeps running after its call ended.

### Constructors

```csharp
public AudioCallHost(AudioCallHandler handler, AudioCallHostOptions? options = null)
public AudioCallHost(IAudioCallHandler handler, AudioCallHostOptions? options = null)
public AudioCallHost(Func<AudioCall, (AudioCallHandler Handler, IAsyncDisposable? Scope)> handlerFactory, AudioCallHostOptions? options = null)
```

The factory runs once per call that starts its handler, outside any lock, right before the handler starts; it returns the handler and, optionally, a scope the host disposes once the call has closed and the handler has returned. A call that never starts its handler never calls it. An exception from the factory ends the call with `HandlerFaulted`.

**Throws** `ArgumentNullException` for a null handler, factory, or `TimeProvider`, and `ArgumentOutOfRangeException` when `MaxCalls` is zero or negative or `HandlerStart` is undefined.

### ActiveCalls, MaxCalls, HandlerStart, IsDisposed

```csharp
public int ActiveCalls { get; }
public int? MaxCalls { get; }
public AudioCallHandlerStart HandlerStart { get; }
public bool IsDisposed { get; }
```

`ActiveCalls` counts calls in progress across every front end. A front end compares `MaxCalls` with it to refuse a call before it sets anything up: `CarrierCallEndpoint` answers a webhook with the carrier's busy reject, and `SipEndpoint` answers an INVITE `503 Service Unavailable` with `Retry-After: 5`. `AdmitAsync` still checks the limit itself; a carrier call that finds the host full when its media stream starts is refused with a socket close 1013 and ended through the carrier. `SipEndpoint` reads `HandlerStart` to refuse a `Ring` decision under `Connected` with `500 Ringing Needs HandlerStart Admitted`.

### TryGetCall

```csharp
public bool TryGetCall(string id, [NotNullWhen(true)] out AudioCall? call)
```

Gets a running call by id. Returns false for an id the host does not have, including a call that has ended and one still being created.

### AdmitAsync

```csharp
public async Task<TCall> AdmitAsync<TCall>(
    string id,
    string route,
    Func<CancellationToken, Task<TCall>> create,
    CancellationToken cancellationToken = default)
    where TCall : AudioCall
```

Reserves the call's slot (a unique id and room under `MaxCalls`) under the host's lock, then runs `create` outside the lock, so a slow creation on one route, such as a WebRTC answer gathering candidates, does not delay admissions on another. When `create` throws, the reservation is released. A refused call never binds a socket or gathers candidates. `route` is the call's route, used for the refusal metric and log when the host is full. `create` must create a call whose `Id` is `id`. A call created while the host is being disposed is admitted and then ended with `HostStopped`.

This is the method a front end calls. `WebRtcAudioCallEndpoint` admits each offer with `WebRtcAudioCall.AnswerAsync`, `CarrierCallEndpoint` admits each media stream and each dialed call with the carrier's call id, and `SipEndpoint` admits an incoming call before it rings or answers and an outbound call before its INVITE is sent. A front end of your own does the same:

```csharp
string id = WebRtcAudioCall.NewId();
WebRtcAudioCall call = await calls.AdmitAsync(
    id,
    WebRtcAudioCall.RouteName,
    ct => WebRtcAudioCall.AnswerAsync(offerSdp, RealtimeMediaDefaults.WebRtc, id, cancellationToken: ct),
    cancellationToken);
string answer = call.LocalDescription;
```

**Returns** the created call. The handler starts after `AdmitAsync` returns it.

**Throws**

| Exception | When |
| --- | --- |
| `AudioCallException` with `Busy` | The host already runs or creates `MaxCalls` calls. The message is `A call is already in progress.` with `MaxCalls = 1`, and `The host already runs {max} calls.` otherwise. |
| `AudioCallException` with `InvalidState` | The host already runs or creates a call with this id. |
| `ObjectDisposedException` | The host was disposed. |
| `InvalidOperationException` | `create` returned a call with a different id. That call is disposed. |
| Anything `create` throws | Creating the call failed, such as `AudioCallException` with `OfferRejected`. Nothing is admitted. |

### EndAsync

```csharp
public async ValueTask EndAsync(string id, AudioCallEnd reason)
```

Hangs up the call with `reason` and waits until the host has removed it. Does nothing for an unknown id. `WebRtcAudioCallEndpoint` uses it with `RemoteHungUp` for a hang-up and for an offer with `restart_pc: true`.

### DisposeAsync

```csharp
public async ValueTask DisposeAsync()
```

Stops admitting calls, waits for calls still being created, then ends every call with `HostStopped`. Under `AddAudioCalls` the application stops the front ends first, in reverse order, then disposes the host.

## Logs, Metrics, And Traces

The host writes each call's admission, connection, and end at Information (events 1000-1003), a handler fault at Error (1004), and a refusal at Warning (1005). Each call's handler runs inside a log scope with `CallId`, `Route`, and `Direction`. It records `hpd.calls.active`, `hpd.calls.admitted`, `hpd.calls.refused` (`host_full`), `hpd.calls.ended`, `hpd.call.setup.duration`, `hpd.call.duration`, and `hpd.call.audio.packets.lost` on the `HPD.RealtimeMedia` meter, and starts a `call.setup` span per call on the `HPD.RealtimeMedia` activity source, from admission until the call connects or fails, tagged `hpd.call.id`, `hpd.call.route`, `hpd.call.direction`, and `hpd.call.outcome`. Every event, instrument, and tag is in [Metrics And Events](/reference/metrics-and-events).

## Related

- [AudioCall](/reference/audio-call): the call every handler receives.
- [Hosting Extensions](/reference/hosting-extensions): `AddAudioCalls`, the routes, and `MapAudioCalls`.
- [Multiple Endpoints](/guides/multiple-endpoints): one host behind several routes.
- [Observability](/guides/observability): the host's logs, metrics, and traces in an application.
