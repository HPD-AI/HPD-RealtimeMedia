# ASP.NET Core

This guide runs browser and phone calls in an ASP.NET Core app: one handler, the routes `MapAudioCalls` maps, the caller's identity, and how calls start and stop with the app.

## When To Use This

Use `HPD-RealtimeMedia.AspNetCore` when an ASP.NET Core app answers browser calls, carrier phone calls, or both. It builds on `HPD-RealtimeMedia.Hosting`, so SIP routes join the same handler. A SIP-only service needs no web server: see [Generic Host](/guides/generic-host). For other web servers, see [Other Web Frameworks](/guides/other-web-frameworks).

```bash
dotnet add package HPD-RealtimeMedia.AspNetCore
```

## Add The Calls

`AddAudioCalls` registers the handler and returns a builder; every route added to it runs its calls through that handler. `MapAudioCalls` maps the HTTP routes of every browser and carrier route:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls<EchoHandler>(options => options with { MaxCalls = 20 })
    .AddWebRtc()
    .AddTwilio(builder.Configuration.GetSection("Twilio"));
builder.Services.AddHealthChecks().AddAudioCalls();

var app = builder.Build();
app.UseWebSockets();             // a carrier's media stream is a WebSocket
app.MapAudioCalls();             // POST, PATCH, and DELETE /offer; the Twilio routes under /phone
app.MapHealthChecks("/healthz");
app.Run();

sealed class EchoHandler(ILogger<EchoHandler> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        log.LogInformation("Call {CallId} connected on {Route}", call.Id, call.Route);
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

The handler starts once the call connects, so it reads and writes audio at once. A call that fails before it connects never reaches it; see [How A Call Works](/concepts/how-a-call-works#when-the-handler-starts). [Configuration](/guides/configuration) lists the `Twilio` keys, and [Observability](/guides/observability) covers the logs, metrics, and health checks.

## What MapAudioCalls Maps

`MapAudioCalls(webRtcPattern = "/offer", carrierPattern = "/phone")` maps:

| Route | Served for | What it does |
| --- | --- | --- |
| `POST`, `PATCH`, and `DELETE {pattern}` | Each `AddWebRtc` | The [signaling API](/reference/signaling-api): offer, candidates, and hang-up. `{pattern}` is the route's own `Pattern`, or `webRtcPattern`. |
| `POST {carrierPattern}/{carrier}` | Each carrier | The carrier's call webhook, such as `POST /phone/twilio`. |
| `GET {carrierPattern}/{carrier}/media/{token}` | Each carrier | The carrier's media WebSocket, with a single-use token bound to the call. |
| `POST {carrierPattern}/{carrier}/{path}` | Each carrier | Each extra webhook, such as Twilio's `status` callback. |

SIP routes listen on their own sockets and need no mapping.

A refused offer is an `application/problem+json` body with a `reason`, as [Failure Reasons](/reference/failure-reasons#the-problem-body) describes. A carrier request with a bad signature or token gets 403 with an empty body; see [Carrier Security](/guides/carrier-security).

`MapAudioCalls` returns the conventions of the WebRTC routes, so `RequireAuthorization()`, `RequireRateLimiting(...)`, and `RequireCors(...)` apply to them; [ASP.NET Core Routes](/guides/aspnet-core-routes) shows each. The carrier routes are a separate group that allows anonymous callers, because carriers authenticate by signing their requests. They carry the tag `CarrierCalls` (`AudioCallRoutes.CarrierTag`) and stay out of the OpenAPI document.

## The Handler And Its Services

`AddAudioCalls` takes the handler in one of three forms:

| Form | The handler |
| --- | --- |
| `AddAudioCalls<THandler>()` | A class implementing `IAudioCallHandler`, registered as scoped and resolved from a dependency injection scope created for each call. The scope is disposed once the call has closed. |
| `AddAudioCalls(AudioCallHandler handler)` | One delegate for every call. |
| `AddAudioCalls(Func<IServiceProvider, AudioCallHandler> handler)` | A delegate created for each call from that call's scoped services. |

Each form takes an optional `configure` callback that receives the default `AudioCallHostOptions` and returns the options to use, such as `options => options with { MaxCalls = 20 }`. The logger factory, meter factory, and `TimeProvider` come from the app's services unless you set them. A handler that throws is logged at Error by the host unless you set `HandlerFailed`. Call `AddAudioCalls` once; a second call throws `InvalidOperationException`.

[Hosting Extensions](/reference/hosting-extensions) lists every overload.

## Identify The Caller

A browser call has no phone number. `IdentifyCaller` runs on each offer request before the call is admitted, and its result becomes the call's `From`:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    Console.WriteLine($"Browser call from {call.From?.UserId ?? "an anonymous user"}");
    await call.WaitForEndAsync(ct);
})
.AddWebRtc(options => options with
{
    IdentifyCaller = context => new AudioCallParty { UserId = context.User.Identity?.Name }
});

var app = builder.Build();
app.MapAudioCalls();
app.Run();
```

Renegotiations keep the call's first identity. [Call Identity](/guides/call-identity) covers `From`, `To`, and `Route` on every route.

## How The Calls Start And Stop

One hosted service runs every route. When the app starts, it creates every route first, so invalid options fail the start before anything listens, and then starts them in the order you added them. When the app stops, it stops them in reverse order: each stops admitting and ends its calls with `HostStopped`, and then the host is disposed.

The start fails with a message that names the fix when:

- a route's configuration is invalid; the message starts with the configuration key, such as `Twilio:AccountSid`;
- `AddWebRtc`, `AddTwilio`, or `AddCarriers` was called but `MapAudioCalls` was not;
- two routes share a name, such as two `AddSip` endpoints without distinct names.

The services resolve from dependency injection: `AudioCallHost`, `IAudioCallDialer`, every `WebRtcAudioCallEndpoint`, the `CarrierCallEndpoint`, the `TwilioCarrier`, and every `SipEndpoint`. To place calls, see [Place A Phone Call](/getting-started/place-a-phone-call).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `webRtcPattern` on `MapAudioCalls` | `string` | `"/offer"` | The path of each WebRTC route that sets no `Pattern`. Set the client's `endpoint` to match. |
| `carrierPattern` on `MapAudioCalls` | `string` | `"/phone"` | The path carrier routes are mapped under. |
| `WebRtcRouteOptions.Pattern` | `string?` | `null` | A WebRTC route's own path; each route added more than once needs one. |
| `WebRtcRouteOptions.OpenApi` | `bool` | `false` | Publishes the signaling operations in an OpenAPI document. |
| `WebRtcRouteOptions.IdentifyCaller` | `Func<HttpContext, AudioCallParty?>?` | `null` | The caller of each offer. |
| `WebRtcRouteOptions.Calls` | `WebRtcAudioCallOptions` | `RealtimeMediaDefaults.WebRtc` | The options of each call. |

## Pitfalls

- **No WebSocket middleware.** Without `app.UseWebSockets()`, every phone call's webhook succeeds and its media socket gets a 400 problem naming `UseWebSockets`. The first refusal is logged at Error (event 6100).
- **Routes not mapped.** Calling `AddWebRtc` or `AddTwilio` without `app.MapAudioCalls()` fails the app's start.
- **Two calls to `MapAudioCalls`, or two WebRTC routes on one pattern.** `MapAudioCalls` throws `InvalidOperationException`.
- **A rewritten path.** A reverse proxy must leave `POST`, `PATCH`, and `DELETE` on the same path; the client sends all three to one `endpoint`.

## Next

- [ASP.NET Core Routes](/guides/aspnet-core-routes): the OpenAPI document, authorization, rate limits, HTTPS, and CORS.
- [Configuration](/guides/configuration): every route from `appsettings.json`.
- [Deploy A Phone Service](/guides/deploy-a-phone-service): public addresses, ports, TLS, and several instances.
- [Answer A Phone Call](/getting-started/answer-a-phone-call): Twilio end to end.
