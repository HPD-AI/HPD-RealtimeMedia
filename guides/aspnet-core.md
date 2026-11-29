# ASP.NET Core

This guide hosts `WebRtcAudioCallEndpoint`, `CarrierCallEndpoint`, and their `AudioCallHost` in an ASP.NET Core app: registering the services, mapping the signaling and phone routes, logging handler failures, serving the OpenAPI document, and putting authorization, rate limits, HTTPS, and CORS around the endpoint. It is for developers deploying a call server built on ASP.NET Core.

## When To Use This

Use `HPD-RealtimeMedia.AspNetCore` when your server is an ASP.NET Core app. It maps the [signaling API](/reference/signaling-api) in one call and writes refusals as problem bodies, and it maps a carrier's webhooks and media sockets for phone calls in another. For any other server, see [Other Web Frameworks](/guides/other-web-frameworks).

## Register The Services

The package adds two methods to `IServiceCollection`, both in `HPD.RealtimeMedia.AspNetCore`:

| Method | What it registers |
| --- | --- |
| `AddWebRtcAudioCalls()` | Puts `WebRtcAudioCallJsonContext` and `AudioCallProblemJsonContext` first in the HTTP JSON options' `TypeInfoResolverChain`, so the signaling types and the problem body use source-generated JSON. |
| `AddWebRtcAudioCallOpenApi(documentName)` | Calls `AddWebRtcAudioCalls`, then adds an OpenAPI document that holds only the signaling operations. |

Call one of them. Use `AddWebRtcAudioCallOpenApi` when you want the server to serve the contract; use `AddWebRtcAudioCalls` when you do not.

## Map The Endpoint

`MapWebRtcAudioCalls(webrtc, pattern)` maps three routes on one path:

- `POST {pattern}` reads a `WebRtcOfferRequest`, calls `HandleOfferAsync`, and returns 200 with a `WebRtcOfferResponse`.
- `PATCH {pattern}` reads a `WebRtcCandidateRequest`, calls `HandleCandidatesAsync`, and returns 204.
- `DELETE {pattern}` reads a `WebRtcHangUpRequest`, calls `HandleHangUpAsync`, and returns 204 once the call has ended with `RemoteHungUp` and the host has removed it.

`pattern` defaults to `/offer`. The handlers pass the request's `RequestAborted` token to the endpoint.

An `AudioCallException` becomes an `application/problem+json` body, an `AudioCallProblem`, with the status from `AudioCallProblem.StatusCodeFor`. A body that is not valid JSON, is empty, or lacks a required member never reaches the endpoint: the handler answers 400 with `invalid_request`. [The Problem Body](/reference/failure-reasons#the-problem-body) lists every member.

The method returns the `RouteGroupBuilder` it created. Both routes carry the OpenAPI tag `WebRtcAudioCalls`, the value of `WebRtcAudioCallEndpointRouteBuilderExtensions.Tag`. Anything you add to the group applies to both routes; see [Protect The Endpoint](#protect-the-endpoint).

To run endpoints with different options side by side, create each over the same `AudioCallHost` and map it at its own pattern, such as `app.MapWebRtcAudioCalls(gcm, "/gcm/offer")`. See [Multiple Endpoints](/guides/multiple-endpoints).

## Host The Calls

An `AudioCallHost` runs your handler once per call, and a `WebRtcAudioCallEndpoint` admits WebRTC calls into it. Create both once, when the app starts, and log what a failing handler throws through `AudioCallHostOptions.HandlerFailed`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    while (true)
    {
        AudioReadResult frame = await call.InboundAudio!.ReadAsync();
        if (!frame.HasFrame)
        {
            return;
        }

        call.OutboundAudio!.TryWrite(frame.Frame);
    }
}, new AudioCallHostOptions
{
    HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.MapWebRtcAudioCalls(webrtc); // POST, PATCH, and DELETE /offer
app.MapOpenApi();                // /openapi/hpd-realtime-media-v2.json
app.Run();
```

`HandlerFailed` runs when the handler throws before its call ends; the call then ends with `HandlerFaulted`. Without it, the host writes the exception with `Trace.TraceError`, which ASP.NET Core's logging does not show. An exception thrown after the call ended is not reported: when a call fails to connect, the `AudioCallException` from `WaitForConnectedAsync` comes after the call has already failed, so catch it in the handler if you want it logged. [Failures And Errors](/guides/failures-and-errors) covers what reaches the handler and what does not.

## Create The Host And Endpoint Once

The host holds every running call by `pc_id`, and the endpoint finds only the calls it admitted, so a `PATCH`, a `DELETE`, or a renegotiation finds its call only on the same instances. Create them per app, not per request. Disposing the endpoint ends the calls it admitted with `HostStopped`; disposing the host ends every call and admits no more.

The sample above declares both with `await using` before `app.Run()`. `app.Run()` returns when the host shuts down, and they are disposed after it, the endpoint first. To resolve them from dependency injection instead, register them as singletons. The container disposes them when the app shuts down (standard ASP.NET Core behavior for services the container creates):

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
builder.Services.AddSingleton(services =>
{
    ILogger log = services.GetRequiredService<ILogger<AudioCallHost>>();
    return new AudioCallHost(EchoAsync, new AudioCallHostOptions
    {
        HandlerFailed = (call, error) => log.LogError(error, "Call {Id} failed", call.Id)
    });
});
builder.Services.AddSingleton(services =>
    new WebRtcAudioCallEndpoint(services.GetRequiredService<AudioCallHost>(), RealtimeMediaDefaults.WebRtc));
var app = builder.Build();

app.MapWebRtcAudioCalls(app.Services.GetRequiredService<WebRtcAudioCallEndpoint>());
app.MapOpenApi();
app.Run(); // On shutdown the container disposes the endpoint and the host, which end every call.

static async Task EchoAsync(AudioCall call, CancellationToken ct)
{
    await call.WaitForConnectedAsync(ct);
    while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
    {
        call.OutboundAudio!.TryWrite(read.Frame);
    }
}
```

## Serve The OpenAPI Document

`AddWebRtcAudioCallOpenApi` registers a document named `hpd-realtime-media-v2` (`WebRtcAudioCallServiceCollectionExtensions.OpenApiDocumentName`). `app.MapOpenApi()` serves it at `/openapi/hpd-realtime-media-v2.json`. The document:

- is OpenAPI 3.1;
- includes only operations tagged `WebRtcAudioCalls`, so your other routes stay out of it;
- has the title `HPD Realtime Media signaling` and the version `2.2.0` (`ContractVersion`);
- lists no servers, because each deployment serves it at its own address;
- types integers as JSON numbers only. ASP.NET Core's web JSON defaults also read numbers from strings and say so in the schema; a schema transformer removes the string type and its pattern.

The served document equals the committed contract that clients are generated from. See [Generate A Client](/clients/generate-a-client). To describe your own routes as well, add a separate document with ASP.NET Core's `AddOpenApi()`.

## Protect The Endpoint

The endpoint answers any valid offer. Who may call, and how often, is up to your app. Because `MapWebRtcAudioCalls` returns a `RouteGroupBuilder`, ASP.NET Core's standard route conventions work on it:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
// Register your authentication scheme with builder.Services.AddAuthentication().
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(limits => limits.AddFixedWindowLimiter("calls", window =>
{
    window.PermitLimit = 10;
    window.Window = TimeSpan.FromMinutes(1);
}));
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    // ...
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseRateLimiter();
app.MapWebRtcAudioCalls(webrtc)
    .RequireAuthorization()
    .RequireRateLimiting("calls");
app.Run();
```

The browser client sends extra headers on every signaling request through its `headers` option, which can be a function called per request:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

declare function getToken(): Promise<string>;

const call = await RealtimeAudioCall.connect({
  endpoint: 'https://calls.example.com/offer',
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
});
```

## Serve Over HTTPS

Serve the signaling routes over HTTPS in production. The SDP carries each side's DTLS certificate fingerprint, and the call checks the peer's certificate against it. Anyone who can rewrite the SDP in transit can substitute their own fingerprint. [Securing](/concepts/securing) explains the binding. Use ASP.NET Core's usual setup: an HTTPS endpoint in Kestrel or a TLS-terminating proxy, and `app.UseHttpsRedirection()`.

HTTPS also matters for the page: Chrome offers the microphone only to secure origins. `localhost` counts as one; a LAN or public address over plain HTTP does not.

## Allow Another Origin

When the page comes from a different origin than the signaling routes, the browser sends a CORS preflight first. Every request needs one: `PATCH` and `DELETE` are not simple methods, and the client sends `Content-Type: application/json`. Add a policy with ASP.NET Core's CORS middleware and require it on the group:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCalls();
builder.Services.AddCors(cors => cors.AddPolicy("calls", policy => policy
    .WithOrigins("https://app.example.com")
    .WithMethods("POST", "PATCH", "DELETE")
    .WithHeaders("Content-Type", "Authorization")));
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    // ...
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseHttpsRedirection();
app.UseCors();
app.MapWebRtcAudioCalls(webrtc).RequireCors("calls");
app.Run();
```

List every header you pass through the client's `headers` option in `WithHeaders`. Then set the client's `endpoint` to the absolute URL of the routes.

## Serve The Client Without A Bundler

The client's `dist` folder is plain ES modules. Serve it with `UseStaticFiles` and a `PhysicalFileProvider`, and import it from the page by URL, as [Call From The Browser](/getting-started/call-from-the-browser#without-a-bundler) shows.

## Map Phone Calls

`MapCarrierCalls` answers phone calls from a carrier, such as Twilio, into the same `AudioCallHost`. The package names no provider: each provider package adds its carrier to the builder, as `HPD-Audio.Carriers.Twilio` adds `AddTwilio`:

```bash
dotnet add package HPD-Audio.Carriers.Twilio
```

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct); // a phone call is connected already
    await call.WaitForEndAsync(ct);
}, new AudioCallHostOptions
{
    MaxCalls = 20,
    HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseWebSockets(); // carriers send call audio over WebSockets
app.MapWebRtcAudioCalls(webrtc);
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = app.Configuration["PublicBaseUrl"]; // the URL the carrier calls
    carriers.AddTwilio(new()
    {
        AccountSid = app.Configuration["Twilio:AccountSid"]!,
        AuthToken = app.Configuration["Twilio:AuthToken"]!
    });
});
app.MapOpenApi(); // the document holds the signaling operations only
app.Run();
```

For each carrier, `MapCarrierCalls` maps:

| Route | What it serves |
| --- | --- |
| `POST {pattern}/{carrier}` | The call webhook. A signed webhook gets the carrier's answer, which points the media stream at `wss://{public host}{pattern}/{carrier}/media/{token}` with a single-use token bound to the call. A host at `MaxCalls` gets the carrier's busy reject. |
| `GET {pattern}/{carrier}/media/{token}` | The media WebSocket. The token and the upgrade's signature are checked before the upgrade; the call then runs in the host until it ends. |
| `POST {pattern}/{carrier}/{path}` | Each of the carrier's `ExtraWebhookPaths`, such as Twilio's `status` callback. |

**WebSockets.** Call `app.UseWebSockets()` before `MapCarrierCalls`. Without the middleware, a media request is not a WebSocket upgrade, and the route answers it with a 400 `invalid_request` problem.

**Refusals.** A bad signature or token gets 403 with an empty body. A webhook that is not an `application/x-www-form-urlencoded` body of at most 64 KB, or not a valid form for the carrier, gets a 400 `invalid_request` problem. [Carrier Security](/guides/carrier-security) explains each check.

**OpenAPI.** The routes carry the tag `CarrierCalls` and are excluded from API descriptions, so they never appear in the OpenAPI document. Carriers call them, not generated clients, and the served document still equals the committed signaling contract.

**The public URL.** Carriers sign the URL they call. Behind a tunnel or a TLS-terminating proxy, set `PublicBaseUrl`. Without it, the URL is rebuilt from the request's scheme, host, path base, path, and raw query, which matches only when `UseForwardedHeaders` restores the forwarded scheme and host from proxies you trust. See [The Public URL](/guides/carrier-security#the-public-url).

**Lifetime.** This overload builds a `CarrierCallEndpoint` and owns it. When the application stops, it disposes the endpoint, which ends its calls with `HostStopped`, then disposes every carrier that is disposable, such as `TwilioCarrier` and its HTTP client. To own the endpoint yourself, create a `CarrierCallEndpoint` and map it with `app.MapCarrierCalls(endpoint, "/phone")`; then you dispose it and its carriers.

**Route conventions.** `MapCarrierCalls` returns the `RouteGroupBuilder` it created, like `MapWebRtcAudioCalls`. Do not add `RequireAuthorization` to it: a carrier cannot authenticate as your users, and the signatures are what authorizes its requests.

[CarrierCallEndpoint](/reference/carrier-call-endpoint#mapcarriercalls) lists both overloads and every setting on the builder.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `pattern` on `MapWebRtcAudioCalls` | `string` | `"/offer"` | The path the three routes share. Set the client's `endpoint` to match. |
| `documentName` on `AddWebRtcAudioCallOpenApi` | `string` | `"hpd-realtime-media-v2"` | The OpenAPI document name; `MapOpenApi` serves it at `/openapi/{documentName}.json`. |
| `pattern` on `MapCarrierCalls` | `string` | `"/phone"` on the overload that takes an endpoint; required on the one that takes a host | The path under which each carrier's routes are mapped. The carrier's webhook URL is the public URL plus `{pattern}/{carrier}`. |

## Pitfalls

- **Refusals that are not problem bodies.** A 401 from authorization, a 503 from the rate limiter (its default rejection status), or a proxy's error page has no `reason`. The browser client reports these as `unexpected_response`, with the HTTP status on `status`.
- **Cookies across origins.** The client calls `fetch` without a `credentials` setting, so the browser sends no cookies to another origin. Use a token through `headers`, or pass your own `fetch` option that sets `credentials: 'include'` and add `AllowCredentials()` to the CORS policy.
- **An endpoint per request.** A new `WebRtcAudioCallEndpoint` knows no calls, so every `PATCH` gets `unknown_call`. Create it and its host once.
- **Handler exceptions you never see.** Without `HandlerFailed`, a throwing handler is reported only through `Trace.TraceError`. Wire it to `app.Logger` as shown in [Host The Calls](#host-the-calls).
- **A rewritten path.** A reverse proxy that changes the path must leave `POST`, `PATCH`, and `DELETE` on the same one; the client sends all three to its single `endpoint`.
- **No WebSocket middleware.** Without `app.UseWebSockets()`, every phone call fails at the media socket with a 400 problem after its webhook succeeded.
- **A proxy that drops `DELETE`.** A proxy or firewall that refuses `DELETE` makes every hang-up fail. The browser client still closes the call on the page, reporting a refusal on its `error` event, and the server's call then ends when ICE consent expires.

## Next

- [Signaling API](/reference/signaling-api): the requests and refusals these routes serve.
- [Securing](/concepts/securing): what HTTPS protects and what DTLS-SRTP protects.
- [Answer A Phone Call](/getting-started/answer-a-phone-call): `MapCarrierCalls` with Twilio, end to end.
- [Other Web Frameworks](/guides/other-web-frameworks): the same endpoints without ASP.NET Core.
