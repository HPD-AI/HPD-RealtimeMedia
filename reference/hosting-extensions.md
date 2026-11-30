# Hosting Extensions

Every extension method and type `HPD-RealtimeMedia.Hosting` and `HPD-RealtimeMedia.AspNetCore` add for running calls in a .NET app.

| Method | Extends | Package | Namespace |
| --- | --- | --- | --- |
| `AddAudioCalls` (three overloads) | `IServiceCollection` | Hosting | `Microsoft.Extensions.DependencyInjection` |
| `AddSip` (two overloads) | `IAudioCallsBuilder` | Hosting | `Microsoft.Extensions.DependencyInjection` |
| `AddFrontEnd` | `IAudioCallsBuilder` | Hosting | `Microsoft.Extensions.DependencyInjection` |
| `AddAudioCalls(params string[] tags)` | `IHealthChecksBuilder` | Hosting | `Microsoft.Extensions.DependencyInjection` |
| `AddWebRtc` (two overloads) | `IAudioCallsBuilder` | AspNetCore | `Microsoft.Extensions.DependencyInjection` |
| `AddTwilio` (two overloads) | `IAudioCallsBuilder` | AspNetCore | `Microsoft.Extensions.DependencyInjection` |
| `AddCarriers` | `IAudioCallsBuilder` | AspNetCore | `Microsoft.Extensions.DependencyInjection` |
| `MapAudioCalls` | `IEndpointRouteBuilder` | AspNetCore | `Microsoft.AspNetCore.Builder` |

The types they use are in `HPD.RealtimeMedia.Hosting` (`IAudioCallsBuilder`, `IAudioCallFrontEnd`, `SipSettings`) and `HPD.RealtimeMedia.AspNetCore` (`WebRtcRouteOptions`, `AudioCallRoutes`, `TwilioSettings`, `WebRtcSettings`). Every `configure` callback receives an immutable options record and returns the one to use, usually `options => options with { ... }`; one that returns null throws `InvalidOperationException`.

## AddAudioCalls

```csharp
IAudioCallsBuilder AddAudioCalls<THandler>(this IServiceCollection services, Func<AudioCallHostOptions, AudioCallHostOptions>? configure = null)
    where THandler : class, IAudioCallHandler;
IAudioCallsBuilder AddAudioCalls(this IServiceCollection services, AudioCallHandler handler, Func<AudioCallHostOptions, AudioCallHostOptions>? configure = null);
IAudioCallsBuilder AddAudioCalls(this IServiceCollection services, Func<IServiceProvider, AudioCallHandler> handler, Func<AudioCallHostOptions, AudioCallHostOptions>? configure = null);
```

Registers the `AudioCallHost` singleton, the app's `IAudioCallDialer`, and the hosted service that starts and stops every route.

- **`THandler`** is registered as scoped unless already registered, and resolved from a dependency injection scope created for each call. The scope is disposed once the call has closed and the handler has returned.
- **The delegate factory** runs once per call, with that call's scoped services.
- **`configure`** receives the default `AudioCallHostOptions` with the app's `ILoggerFactory`, `IMeterFactory`, and `TimeProvider` filled in. A `LoggerFactory` or `MeterFactory` it sets to null is filled from the app's services again.
- A second call throws `InvalidOperationException`: add every route to the builder the first call returned.

A handler is resolved only for a call that starts its handler. A resolution failure ends the call with `HandlerFaulted`.

## AddSip

```csharp
IAudioCallsBuilder AddSip(this IAudioCallsBuilder builder, IConfigurationSection section, Func<SipEndpointOptions, SipEndpointOptions>? configure = null);
IAudioCallsBuilder AddSip(this IAudioCallsBuilder builder, Func<IServiceProvider, SipEndpointOptions> options);
```

Adds a `SipEndpoint`. The first overload binds `section` to `SipSettings` ([Configuration Schema](/reference/configuration-schema#sip)), validates it when the app starts with errors that start with the key, and then applies `configure`. The second takes the options from a factory that runs once, before the routes start. Logger and meter factories come from the app unless the options set them.

Call it once per endpoint; each needs a distinct `Name`, and two with one name fail the start. Each endpoint is registered as `SipEndpoint`, resolvable with `GetServices<SipEndpoint>()` or `GetRequiredKeyedService<SipEndpoint>(name)`. Its route in logs is `sip:{Name}`. A trunk's `OptionsPing` starts a pinger with the endpoint and reports it in the health check.

## AddWebRtc

```csharp
IAudioCallsBuilder AddWebRtc(this IAudioCallsBuilder builder, Func<WebRtcRouteOptions, WebRtcRouteOptions>? configure = null);
IAudioCallsBuilder AddWebRtc(this IAudioCallsBuilder builder, IConfigurationSection section, Func<WebRtcRouteOptions, WebRtcRouteOptions>? configure = null);
```

Adds a `WebRtcAudioCallEndpoint` whose `POST`, `PATCH`, and `DELETE` routes `MapAudioCalls` maps. The section overload binds `WebRtcSettings` when it is called and throws `ArgumentException` with the key for a bad value. The first `AddWebRtc` puts the signaling and problem JSON contexts first in the HTTP JSON options; one with `OpenApi` adds the OpenAPI document. Add it more than once for routes with different call options, each with its own `Pattern`. Each endpoint resolves with `GetServices<WebRtcAudioCallEndpoint>()`.

### WebRtcRouteOptions

A `sealed record`.

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Pattern` | `string?` | `null` | The route's path, starting with `/`; null for the `webRtcPattern` of `MapAudioCalls`. |
| `OpenApi` | `bool` | `false` | Publishes the signaling operations in the document named `OpenApiDocumentName`, served by `app.MapOpenApi()`. |
| `OpenApiDocumentName` | `string` | `"hpd-realtime-media-v2"` | The document's name. |
| `IdentifyCaller` | `Func<HttpContext, AudioCallParty?>?` | `null` | Runs on each offer request before admission; its result is the call's `From`. Renegotiations keep the first identity. |
| `Calls` | `WebRtcAudioCallOptions` | `RealtimeMediaDefaults.WebRtc` | The options of each call; a null `LoggerFactory` is filled from the app. |

## AddTwilio And AddCarriers

```csharp
IAudioCallsBuilder AddTwilio(this IAudioCallsBuilder builder, IConfigurationSection section, Func<TwilioCarrierOptions, TwilioCarrierOptions>? configure = null);
IAudioCallsBuilder AddTwilio(this IAudioCallsBuilder builder, Func<IServiceProvider, TwilioCarrierOptions> options);
IAudioCallsBuilder AddCarriers(this IAudioCallsBuilder builder, Action<CarrierCallsBuilder> configure);
```

Every carrier is served by one `CarrierCallEndpoint`, built when `MapAudioCalls` maps it, and started and stopped with the app. Stopping ends its calls with `HostStopped` and disposes every disposable carrier.

- **`AddTwilio(section)`** binds `TwilioSettings` ([Configuration Schema](/reference/configuration-schema#twilio)), validated at start. The account keys build `TwilioCarrierOptions`; `PublicBaseUrl`, `TokenKey`, `TokenLifetime`, `LogCallerIdentity`, and `Calls` set the endpoint. `configure` changes the carrier options, for `CallStatusChanged` or `HttpHandler`.
- **`AddTwilio(options)`** takes the carrier options from a factory; set the endpoint's settings with `AddCarriers`.
- **`AddCarriers`** adds other carriers with `CarrierCallsBuilder.Add` and sets the endpoint: `PublicBaseUrl`, `TokenKey`, `Call`, the answer hook, and the rejection callback. Its callbacks run after the settings from `AddTwilio(section)`, in the order added, so they override them. `Path` left at its default becomes the carrier pattern of `MapAudioCalls`.

Add Twilio once; a second `AddTwilio` throws `InvalidOperationException`. `TwilioCarrier` and `CarrierCallEndpoint` resolve as singletons. When the app's `ForwardedHeadersOptions` forward both `XForwardedHost` and `XForwardedProto`, `RequestUrlIsPublic` is set and the `CarrierNoPublicBaseUrl` warning is not logged. [CarrierCallEndpoint](/reference/carrier-call-endpoint) lists every builder setting.

## MapAudioCalls

```csharp
IEndpointConventionBuilder MapAudioCalls(this IEndpointRouteBuilder endpoints, string webRtcPattern = "/offer", string carrierPattern = "/phone");
```

Maps `POST`, `PATCH`, and `DELETE` at each WebRTC route's pattern, tagged `WebRtcAudioCalls`, and for each carrier `POST {carrierPattern}/{carrier}`, `GET {carrierPattern}/{carrier}/media/{token}`, and `POST {carrierPattern}/{carrier}/{path}` per extra webhook path, in a group tagged `CarrierCalls` that allows anonymous callers and is excluded from API descriptions. It returns the conventions of the WebRTC routes only.

| Exception | When |
| --- | --- |
| `InvalidOperationException` | `AddAudioCalls` was not called, the routes are already mapped, or two WebRTC routes share a pattern. |

A carrier media request without the WebSocket middleware gets a 400 problem naming `UseWebSockets`, and the first one is logged at Error (event 6100). Routes added but never mapped fail the app's start.

### AudioCallRoutes

| Constant | Value |
| --- | --- |
| `OpenApiDocumentName` | `"hpd-realtime-media-v2"` |
| `ContractVersion` | `"2.3.0"` |
| `WebRtcTag` | `"WebRtcAudioCalls"` |
| `CarrierTag` | `"CarrierCalls"` |
| `MaxWebhookBodyBytes` | 65536 |

## Health Checks

`AddAudioCalls(params string[] tags)` on `IHealthChecksBuilder` registers `audio-calls-host` (`HostCheckName`) and `sip-{name}` (`SipCheckPrefix` plus the endpoint's name) for every SIP endpoint, each with `tags`. [Metrics And Events](/reference/metrics-and-events#health-checks) lists their states and data.

## IAudioCallsBuilder And Front Ends

`IAudioCallsBuilder` has one member, `Services`. A package that adds a route of its own implements `IAudioCallFrontEnd` and adds it with `AddFrontEnd(Func<IServiceProvider, IAudioCallFrontEnd>)`:

| Member | Meaning |
| --- | --- |
| `Name` | The route's name in logs, unique among the front ends. |
| `Dialers` | The dialers of the routes it places calls on, or an empty list; the app's `IAudioCallDialer` routes across them. |
| `StartAsync(cancellationToken)` | Starts admitting calls. |
| `StopAsync(cancellationToken)` | Stops admitting and ends its calls with `HostStopped`; the token signals the shutdown timeout. |

Every front end is created before any starts, then started in the order added and stopped in reverse. When one fails to start, the ones already started are stopped and the start fails (event 6004).

## Related

- [ASP.NET Core](/guides/aspnet-core) and [Generic Host](/guides/generic-host): these methods in an app.
- [Configuration Schema](/reference/configuration-schema): every key the section overloads read.
- [AudioCallHost](/reference/audio-call-host): the host options `configure` returns.
- [IAudioCallDialer](/reference/audio-call-dialer): the dialer `AddAudioCalls` registers.
