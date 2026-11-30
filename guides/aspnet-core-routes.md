# ASP.NET Core Routes

This guide puts the WebRTC signaling routes `MapAudioCalls` maps behind the usual ASP.NET Core protections: the OpenAPI document clients are generated from, authorization, rate limits, HTTPS, and CORS. It is for developers taking a call server to production.

## When To Use This

Use it once the routes from [ASP.NET Core](/guides/aspnet-core) work and you need to say who may call, how often, and from which origin. Everything here applies to the WebRTC routes. Carrier routes stay anonymous and are authorized by the carrier's signature; see [Carrier Security](/guides/carrier-security).

## Serve The OpenAPI Document

Set `OpenApi` on the route, then serve the document with `app.MapOpenApi()`:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddWebRtc(options => options with { OpenApi = true });

var app = builder.Build();
app.MapAudioCalls(); // POST, PATCH, and DELETE /offer
app.MapOpenApi();    // /openapi/hpd-realtime-media-v2.json
app.Run();
```

`AddWebRtc` adds the document itself, named `hpd-realtime-media-v2` (`AudioCallRoutes.OpenApiDocumentName`). The document:

- is OpenAPI 3.1;
- includes only operations tagged `WebRtcAudioCalls` (`AudioCallRoutes.WebRtcTag`), so your other routes and the carrier routes stay out of it;
- has the title `HPD Realtime Media signaling` and the version `2.3.0` (`AudioCallRoutes.ContractVersion`);
- lists no servers, because each deployment serves it at its own address;
- types integers as JSON numbers only, without the numeric-string form ASP.NET Core's web JSON defaults allow.

The served document equals the committed contract clients are generated from. See [Generate A Client](/clients/generate-a-client). To describe your own routes, add a separate document with ASP.NET Core's `AddOpenApi()`.

## Protect The Routes

The routes answer any valid offer. Who may call, and how often, is up to your app. Add ASP.NET Core's conventions to what `MapAudioCalls` returns:

```csharp
using HPD.Audio.Calls;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddWebRtc();
// Register your authentication scheme with builder.Services.AddAuthentication().
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(limits => limits.AddFixedWindowLimiter("calls", window =>
{
    window.PermitLimit = 10;
    window.Window = TimeSpan.FromMinutes(1);
}));

var app = builder.Build();
app.UseRateLimiter();
app.MapAudioCalls()
    .RequireAuthorization()
    .RequireRateLimiting("calls");
app.Run();
```

`RequireAuthorization` needs an authentication scheme; without one, requests fail with 500. With a scheme in place, [Identify The Caller](/guides/aspnet-core#identify-the-caller) turns the authenticated user into the call's `From`.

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

Serve the signaling routes over HTTPS in production. The SDP carries each side's DTLS certificate fingerprint, and the call checks the peer's certificate against it, so anyone who can rewrite the SDP in transit can substitute their own fingerprint. [Securing](/concepts/securing) explains the binding. Use ASP.NET Core's usual setup: an HTTPS endpoint in Kestrel or a TLS-terminating proxy, and `app.UseHttpsRedirection()`.

HTTPS also matters for the page: Chrome offers the microphone only to secure origins. `localhost` counts as one; a LAN or public address over plain HTTP does not.

## Allow Another Origin

When the page comes from another origin than the routes, the browser sends a CORS preflight before every request: `PATCH` and `DELETE` are not simple methods, and the client sends `Content-Type: application/json`. Add a policy and require it on the routes:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddWebRtc();
builder.Services.AddCors(cors => cors.AddPolicy("calls", policy => policy
    .WithOrigins("https://app.example.com")
    .WithMethods("POST", "PATCH", "DELETE")
    .WithHeaders("Content-Type", "Authorization")));

var app = builder.Build();
app.UseHttpsRedirection();
app.UseCors();
app.MapAudioCalls().RequireCors("calls");
app.Run();
```

List every header you pass through the client's `headers` option in `WithHeaders`, and set the client's `endpoint` to the absolute URL of the routes.

## Serve The Client Without A Bundler

The client's `dist` folder is plain ES modules. Serve it with `UseStaticFiles` and a `PhysicalFileProvider`, and import it from the page by URL, as [Call From The Browser](/getting-started/call-from-the-browser#without-a-bundler) shows.

## Pitfalls

- **Refusals that are not problem bodies.** A 401 from authorization, a 503 from the rate limiter (its default rejection status), or a proxy's error page has no `reason`. The browser client reports these as `unexpected_response`, with the HTTP status on `status`.
- **Cookies across origins.** The client calls `fetch` without a `credentials` setting, so the browser sends no cookies to another origin. Use a token through `headers`, or pass your own `fetch` option that sets `credentials: 'include'` and add `AllowCredentials()` to the policy.
- **A proxy that drops `DELETE`.** Every hang-up then fails. The browser client still closes the call on the page, reporting the refusal on its `error` event, and the server's call ends when ICE consent expires.
- **Expecting authorization on carrier routes.** The conventions never reach them, by design: a carrier cannot authenticate as your users, and its signature authorizes each request.

## Next

- [Signaling API](/reference/signaling-api): the requests and refusals these routes serve.
- [Securing](/concepts/securing): what HTTPS protects and what DTLS-SRTP protects.
- [Generate A Client](/clients/generate-a-client): clients from the OpenAPI document.
