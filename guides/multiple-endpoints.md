# Multiple Endpoints

This guide shows how to run one `AudioCallHost` behind several signaling front ends, each with its own options and path, and how to limit a host to one call at a time. It is for developers whose calls need different settings, or who serve one caller at a time.

## When To Use This

An [`AudioCallHost`](/reference/audio-call-host) runs your handler for every call, whatever admitted it. A `WebRtcAudioCallEndpoint` is one front end: it answers offers with one `WebRtcAudioCallOptions` and admits each call into its host. Use several endpoints on one host when calls need different options, such as an SRTP policy, a codec list, or a relay-only network policy, but the same handler, the same call limit, and one count of running calls. Set `MaxCalls` on the host when only a fixed number of calls may run, such as one on a device with one speaker. A [`CarrierCallEndpoint`](/reference/carrier-call-endpoint), mapped with `MapCarrierCalls`, is another front end: phone calls admitted through it share the same handler, limit, and count; see [Bridge Calls](/guides/bridge-calls).

```text:no-line-numbers
POST /offer       --> WebRtcAudioCallEndpoint (all SRTP profiles) --+
                                                                    +--> AudioCallHost --> handler
POST /gcm/offer   --> WebRtcAudioCallEndpoint (AES-GCM only) -------+
```

## One Host, Several Endpoints

Create the host once, then one endpoint per set of options, each passed the same host. Map each at its own path with `MapWebRtcAudioCalls(endpoint, pattern)`. This server runs two, as the repository's browser harness runs `/offer` and `/gcm/offer`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.Media.Transport;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(EchoAsync, new AudioCallHostOptions
{
    HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
});

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc;
await using var webrtc = new WebRtcAudioCallEndpoint(calls, options);
await using var gcm = new WebRtcAudioCallEndpoint(
    calls,
    options with { SrtpProfiles = [SrtpProtectionProfile.AeadAes128Gcm] });

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc);             // POST, PATCH, DELETE /offer
app.MapWebRtcAudioCalls(gcm, "/gcm/offer");  // POST, PATCH, DELETE /gcm/offer
app.MapGet("/calls", () => $"active={calls.ActiveCalls}");
app.MapOpenApi();
app.Run();

static async Task EchoAsync(AudioCall call, CancellationToken ct)
{
    try
    {
        await call.WaitForConnectedAsync(ct);
    }
    catch (AudioCallException exception)
    {
        Console.WriteLine($"{call.Id} did not connect: {exception.Reason}");
        return;
    }

    while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
    {
        call.OutboundAudio!.TryWrite(read.Frame);
    }

    Console.WriteLine($"{call.Id} ended: {call.End} {call.Failure}");
}
```

`/offer` allows both SRTP profiles and `/gcm/offer` allows only AES-GCM. Both admit into `calls`, so one handler runs every call, `calls.ActiveCalls` counts both, and a `MaxCalls` on the host would limit both together.

A handler that needs to know which front end admitted a call can look at the call: the options differ, and a cast to `WebRtcAudioCall` gives `LocalDescription`. To run a different handler or a separate limit, create a second host and give its endpoints that host.

### Point The Client At The Right Path

The browser client's `endpoint` option must match the pattern. It defaults to `/offer`, and the client sends every later offer and candidate for the call to the same path:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

// Calls the endpoint mapped at /gcm/offer; every later request uses the same path.
const call = await RealtimeAudioCall.connect({ endpoint: '/gcm/offer' });
console.log(call.pcId);
```

A `pc_id` belongs to the endpoint that issued it. An endpoint sees only the calls it admitted, so the same `pc_id` sent to another mapping gets `unknown_call` (404), even though both share a host.

### Two Mappings And OpenAPI

`MapWebRtcAudioCalls` sets the operation IDs `SendOffer` and `SendCandidates` through an OpenAPI operation transformer, not through endpoint names. ASP.NET Core endpoint names must be unique across the application, so mapping twice would otherwise collide. The repository's test `TwoMappings_CanServeSideBySide` maps `/offer` and `/gcm/offer` in one application, and each path answers on its own.

Both mappings carry the `WebRtcAudioCalls` tag, so the served `/openapi/hpd-realtime-media-v2.json` lists both paths, each with `SendOffer` and `SendCandidates`. The committed contract describes one path. Generate clients from the contract and set each client's endpoint, rather than generating from a document with several mappings.

`MapWebRtcAudioCalls` returns the `RouteGroupBuilder` for its path, so you can add conventions, such as authorization, to one mapping and not another. See [ASP.NET Core](/guides/aspnet-core).

## One Call At A Time

Set `MaxCalls` on the host:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

await using var desk = new AudioCallHost(
    (call, ct) => Task.Delay(TimeSpan.FromMinutes(1), ct),
    new AudioCallHostOptions { MaxCalls = 1 });
await using var webrtc = new WebRtcAudioCallEndpoint(desk, RealtimeMediaDefaults.WebRtc);
```

While a call is in progress, `HandleOfferAsync` refuses a new call with `busy`, before the call is created, and `MapWebRtcAudioCalls` returns 409. A call is in progress until its handler returns, until the client hangs up with `DELETE`, or until it fails or closes, whichever comes first. A connected call whose handler is still running holds the line. The limit counts the calls of every front end on the host. A phone call that arrives while the host is full gets the carrier's busy reject, and the caller hears a busy signal.

Two offers are never `busy`:

- A renegotiation of the running call, such as an ICE restart, with its `pc_id`.
- An offer with `restart_pc: true` and the running call's `pc_id`. The endpoint ends the old call first, with `RemoteHungUp`, then admits the new one.

In the browser, retry `busy` with a delay or tell the caller the line is taken. [Failures And Errors](/guides/failures-and-errors#retry-a-busy-endpoint) has a retry loop.

## Count And End Calls

`AudioCallHost.ActiveCalls` is the number of calls in progress across all front ends of the host. It drops when a handler returns, a client hangs up, or a call fails or closes. The first sample serves it at `/calls`.

Disposing an endpoint ends the calls it admitted, with `End` set to `HostStopped`, and leaves the host and the other endpoints running. Each handler's read loop finishes with `call.Failure` null. Disposing the host ends every call it runs the same way and admits no more. With `await using`, as in the samples, the endpoints are disposed first, then the host, when `app.Run()` returns at shutdown.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `AudioCallHostOptions.MaxCalls` | `int?` | null (no limit) | Refuses a new call with `busy` while that many calls run on the host. |
| `AudioCallHostOptions.HandlerFailed` | `Action<AudioCall, Exception>?` | null: `Trace.TraceError` | Reports a handler that throws before its call ends. |
| `MapWebRtcAudioCalls` `pattern` | `string` | `"/offer"` | The path of `POST`, `PATCH`, and `DELETE`. |
| Client `endpoint` | `string` | `/offer` | The path the TypeScript client posts to; must match `pattern`. |

## Pitfalls

### The Client Path Does Not Match

When the client posts to a path nothing is mapped at, ASP.NET Core returns 404 with no body. The client reports `unexpected_response` with status 404, not `unknown_call`. Compare the client's `endpoint` with each `pattern`.

### New Calls Wait For Each Other

A host admits new calls one at a time, across all its front ends: an offer waits while the previous new call gathers its candidates, for up to `GatheringTimeout`. Renegotiations do not wait.

### One Sink Receives Every Call

Options with an `InboundAudioSink` give the same sink instance to every call of that endpoint. To keep calls apart, read `InboundAudio` in the handler instead. See [Allocation-Free Audio](/guides/allocation-free-audio).

## Next

- [Call Options](/guides/call-options): the options each endpoint can vary.
- [AudioCallHost](/reference/audio-call-host): admission, limits, and handler failures.
- [ASP.NET Core](/guides/aspnet-core): mapping, OpenAPI, authorization, and CORS.
- [Failures And Errors](/guides/failures-and-errors): handling `busy` and other refusals.
