# WebRtcAudioCallEndpoint

Every public member of `WebRtcAudioCallEndpoint`, the signaling JSON types, and how ASP.NET Core maps it to HTTP. This page is for developers hosting calls behind HTTP signaling, with ASP.NET Core or another web framework.

| Type | Kind | Package | Namespace | Summary |
| --- | --- | --- | --- | --- |
| `WebRtcAudioCallEndpoint` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Turns signaling requests into WebRTC calls run by an `AudioCallHost`. |
| `WebRtcOfferRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | An offer posted by a client. |
| `WebRtcOfferResponse` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | The answer returned to the client. |
| `WebRtcCandidateRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Trickled candidates for a call. |
| `WebRtcCandidate` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | One trickled candidate. |
| `WebRtcHangUpRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | A hang-up sent by a client. |
| `WebRtcAudioCallJsonContext` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Source-generated JSON for the request and response types. |
| `WebRtcRouteOptions` | record | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | A WebRTC route's pattern, OpenAPI document, caller identity, and call options, for `AddWebRtc`. |
| `AudioCallRoutes` | static class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | The OpenAPI document name, contract version, route tags, and webhook body limit. |
| `AudioCallProblem` | class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | The `application/problem+json` refusal body. |
| `AudioCallProblemJsonContext` | class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | Source-generated JSON for the problem body and the failure reasons. |

What each request means on the wire, how a `POST` is routed, and every refusal are in [Signaling API](/reference/signaling-api). This page covers the .NET side.

## WebRtcAudioCallEndpoint

```csharp
public sealed class WebRtcAudioCallEndpoint : IAsyncDisposable
```

The WebRTC signaling front end of an [`AudioCallHost`](/reference/audio-call-host). A new call id answers a new call, a known one renegotiates it (an ICE restart included), candidates trickle in by id, and a hang-up ends a call by id. The offer and candidate JSON follows the shape of pipecat's SmallWebRTC signaling. The endpoint creates calls; the host runs the handler for each, limits how many run, and ends them.

In ASP.NET Core, `AddWebRtc` creates the endpoint on the application's host and `MapAudioCalls` maps it; see [In ASP.NET Core](#in-asp-net-core). In another web framework, create it yourself and pass each request to it:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    Console.WriteLine($"Call {call.Id} from {call.From} connected"); // the handler starts once the call connects
    await call.WaitForEndAsync(ct);
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

// Your framework's POST handler calls Signaling.OfferAsync(webrtc, offer, user, ct).

static class Signaling
{
    public static Task<WebRtcOfferResponse> OfferAsync(WebRtcAudioCallEndpoint webrtc, WebRtcOfferRequest offer, string? user, CancellationToken ct) =>
        webrtc.HandleOfferAsync(offer, user is null ? null : new AudioCallParty { UserId = user }, ct);
}
```

| Member | Kind | Summary |
| --- | --- | --- |
| `WebRtcAudioCallEndpoint(host, options)` | constructor | Creates an endpoint that admits calls with `options` into `host`. |
| `HandleOfferAsync` | method | Answers a new call or renegotiates an existing one. |
| `HandleCandidatesAsync` | method | Adds trickled candidates to a call. |
| `HandleHangUpAsync` | method | Ends a call the client hung up. |
| `DisposeAsync` | method | Ends the calls this endpoint admitted. |

The number of running calls is on the host: `AudioCallHost.ActiveCalls`.

### Constructor

```csharp
public WebRtcAudioCallEndpoint(AudioCallHost host, WebRtcAudioCallOptions options)
```

| Parameter | Description |
| --- | --- |
| `host` | The host that runs the handler for every call this endpoint admits. Several endpoints can share one host; see [Multiple Endpoints](/guides/multiple-endpoints). |
| `options` | The options every call is answered with. All calls of this endpoint share this one instance, so an `InboundAudioSink` in it receives frames from every call on the endpoint. The endpoint logs through its `LoggerFactory` (category `HPD.Audio.WebRTC.WebRtcAudioCallEndpoint`). |

**Throws** `ArgumentNullException` when `host` or `options` is null.

### HandleOfferAsync

```csharp
public async Task<WebRtcOfferResponse> HandleOfferAsync(
    WebRtcOfferRequest request,
    AudioCallParty? caller = null,
    CancellationToken cancellationToken = default)
```

Answers a new call or renegotiates an existing one, routed by `request.Type`, `request.PcId`, and `request.RestartPc` as [How The Endpoint Routes A POST](/reference/signaling-api#how-the-endpoint-routes-a-post) describes. A new call is admitted into the host through `AudioCallHost.AdmitAsync`, which answers it with `WebRtcAudioCall.AnswerAsync`; the host starts its handler once the call connects. A renegotiation goes to `WebRtcAudioCall.RenegotiateAsync` on the running call. With `RestartPc` set to `true`, the running call is ended with `AudioCallEnd.RemoteHungUp` and a new call is admitted under the same id.

`caller` is who the application says placed the call, such as the authenticated user of the request as `AudioCallParty.UserId`. WebRTC signaling carries no identity of its own. A new call's `From` is `caller` and its `To` is null: a browser calls the application, not an addressable party. A renegotiation keeps the call's identity. A restart keeps the old call's caller unless `caller` names one. Its `Route` is `webrtc` (`WebRtcAudioCall.RouteName`). See [Call Identity](/guides/call-identity).

The endpoint sees only the calls it admitted itself. An id that another front end on the same host runs is unknown here.

**Returns** a `WebRtcOfferResponse` with the answer SDP and the call id: a fresh `pc_` id from `WebRtcAudioCall.NewId()` for a new call, or the request's `pc_id` for a renegotiation or a `restart_pc` replacement.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `request` is null. |
| `AudioCallException` with `OfferRejected` | `Type` is neither empty nor `offer` (ignoring case), or the call refused the offer. |
| `AudioCallException` with `UnknownCall` | `PcId` names no call of this endpoint and `RestartPc` is not `true`. |
| `AudioCallException` with `Busy` | The host already runs `MaxCalls` calls, for a new call. |
| `AudioCallException` with `InvalidState` | The endpoint or its host is stopped; or the host already runs a call with the requested id from another front end, for a `restart_pc` offer. Also thrown by the call, below. |
| `AudioCallException` with another reason | Thrown by `AnswerAsync` or `RenegotiateAsync`: `NoCommonCodec`, `IceFailed`, `RenegotiationRejected`, or `InvalidState`. See [WebRtcAudioCall](/reference/webrtc-audio-call). |

### HandleCandidatesAsync

```csharp
public async Task HandleCandidatesAsync(WebRtcCandidateRequest request, CancellationToken cancellationToken = default)
```

Adds each candidate in `request.Candidates` to the call named by `request.PcId`, through `WebRtcAudioCall.AddRemoteCandidateAsync` with the candidate's `Candidate` and `SdpMid`. A candidate the call cannot parse, such as an unresolved mDNS name, is skipped and the rest still apply. An empty `Candidate` is the end-of-candidates marker: it ends the call's remote candidates, so once every candidate pair has failed the call fails with `IceFailed` at once instead of after the ICE failed timeout.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `request` is null. |
| `AudioCallException` with `UnknownCall` | `PcId` names no running call of this endpoint. |

### HandleHangUpAsync

```csharp
public async Task HandleHangUpAsync(WebRtcHangUpRequest request, CancellationToken cancellationToken = default)
```

Ends the call named by `request.PcId` through the host's `AudioCallHost.EndAsync`, with `AudioCallEnd.RemoteHungUp`. The returned task completes once the host has removed the call: its handler's token is canceled, its `InboundAudio` has completed, and its `pc_id` gets `unknown_call` from then on.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `request` is null. |
| `OperationCanceledException` | `cancellationToken` is already canceled. |
| `AudioCallException` with `InvalidRequest` | `PcId` is null or empty. |
| `AudioCallException` with `UnknownCall` | `PcId` names no running call of this endpoint. |

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

Stops the endpoint: offers still being answered are cancelled, every call this endpoint admitted ends with `AudioCallEnd.HostStopped`, and later offers are refused with `InvalidState`. It waits until the host has removed each call. The host keeps running, along with the calls other front ends admitted. In ASP.NET Core the application disposes the endpoint when it stops.

### How A Call Runs

The host runs its `AudioCallHandler` once per new call, on the thread pool, once the call connects (`AudioCallHandlerStart.Connected`, the default). A call that fails before it connects, such as with `IceFailed`, never runs the handler; it is logged, counted, and reported through `AudioCallHostOptions.CallEnded`. With `HandlerStart` set to `Admitted`, the handler starts as soon as the call is answered, before it connects. The call ends when the first of these happens:

- The handler returns, or throws. A handler that throws while its call runs is reported through `AudioCallHostOptions.HandlerFailed`, or logged at Error without it, and the call ends with `HandlerFaulted`.
- The call moves to `Failed`.
- The client hangs up with `HandleHangUpAsync` (`DELETE`), a `restart_pc` offer replaces the call, or the endpoint or host is disposed.

The host then removes the call, so its `pc_id` gets `unknown_call`, and closes it. Closing completes `InboundAudio`, so a handler reading it or `ReadAudioAsync` sees the end and can return; the handler's cancellation token is canceled as well. The host does not wait for a handler that keeps running.

A handler can read `ReadStateChangesAsync`, `WaitForEndAsync`, or both; state is a broadcast and nothing else competes for it. A complete handler is in [Handle Failures On The Server](/reference/failure-reasons#handle-failures-on-the-server).

To serve calls with different options, create one endpoint per set of options on the same host, or call `AddWebRtc` once per set with its own `Pattern`; see [Multiple Endpoints](/guides/multiple-endpoints).

## WebRtcOfferRequest

```csharp
public sealed class WebRtcOfferRequest
{
    [JsonPropertyName("sdp")]
    public required string Sdp { get; init; }

    [JsonPropertyName("type")]
    public string Type { get; init; } = "offer";

    [JsonPropertyName("pc_id")]
    public string? PcId { get; init; }

    [JsonPropertyName("restart_pc")]
    public bool? RestartPc { get; init; }
}
```

| Property | JSON | Description |
| --- | --- | --- |
| `Sdp` | `sdp` | The offer SDP. |
| `Type` | `type` | The description type; `offer` by default. |
| `PcId` | `pc_id` | The call this offer renegotiates, or null for a new call. |
| `RestartPc` | `restart_pc` | Whether to replace the call with a new one under the same id. |

## WebRtcOfferResponse

```csharp
public sealed class WebRtcOfferResponse
{
    [JsonPropertyName("sdp")]
    public required string Sdp { get; init; }

    [JsonPropertyName("type")]
    public string Type { get; init; } = "answer";

    [JsonPropertyName("pc_id")]
    public required string PcId { get; init; }
}
```

| Property | JSON | Description |
| --- | --- | --- |
| `Sdp` | `sdp` | The answer SDP. |
| `Type` | `type` | The description type; `answer`. |
| `PcId` | `pc_id` | The call id to send with later offers and candidates. |

## WebRtcCandidateRequest

```csharp
public sealed class WebRtcCandidateRequest
{
    [JsonPropertyName("pc_id")]
    public required string PcId { get; init; }

    [JsonPropertyName("candidates")]
    public required IReadOnlyList<WebRtcCandidate> Candidates { get; init; }
}
```

| Property | JSON | Description |
| --- | --- | --- |
| `PcId` | `pc_id` | The call id. |
| `Candidates` | `candidates` | The candidates. |

## WebRtcCandidate

```csharp
public sealed class WebRtcCandidate
{
    [JsonPropertyName("candidate")]
    public required string Candidate { get; init; }

    [JsonPropertyName("sdp_mid")]
    public string? SdpMid { get; init; }

    [JsonPropertyName("sdp_mline_index")]
    public int? SdpMLineIndex { get; init; }
}
```

One trickled candidate, as `RTCIceCandidate.toJSON()` gives it in snake case.

| Property | JSON | Description |
| --- | --- | --- |
| `Candidate` | `candidate` | The `candidate:` line; empty marks the end of candidates. |
| `SdpMid` | `sdp_mid` | The media id. |
| `SdpMLineIndex` | `sdp_mline_index` | The m-line index. Accepted but not used. |

## WebRtcHangUpRequest

```csharp
public sealed class WebRtcHangUpRequest
{
    [JsonPropertyName("pc_id")]
    public required string PcId { get; init; }
}
```

A hang-up sent by a client that ends its call: `{"pc_id"}`.

| Property | JSON | Description |
| --- | --- | --- |
| `PcId` | `pc_id` | The id of the call to end. |

## WebRtcAudioCallJsonContext

```csharp
[JsonSerializable(typeof(WebRtcOfferRequest))]
[JsonSerializable(typeof(WebRtcOfferResponse))]
[JsonSerializable(typeof(WebRtcCandidateRequest))]
[JsonSerializable(typeof(WebRtcHangUpRequest))]
public sealed partial class WebRtcAudioCallJsonContext : JsonSerializerContext;
```

Source-generated JSON for the endpoint types, for trimmed and Native AOT hosts. The routes `MapAudioCalls` maps read and write with it, and `AddWebRtc` adds it to the HTTP JSON options. In another web framework, pass `WebRtcAudioCallJsonContext.Default.WebRtcOfferRequest` and the other type infos to `System.Text.Json`; see [Other Web Frameworks](/guides/other-web-frameworks).

## In ASP.NET Core

`HPD-RealtimeMedia.AspNetCore` runs the endpoint with the application. `AddWebRtc` on the builder `AddAudioCalls` returns adds a WebRTC route, and `MapAudioCalls` maps it:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    Console.WriteLine($"Call from {call.From?.UserId}");
    await foreach (var frame in call.ReadAudioAsync(ct))
        call.OutboundAudio.TryWrite(frame);
})
.AddWebRtc(options => options with
{
    OpenApi = true,
    IdentifyCaller = context => new AudioCallParty { UserId = context.User.Identity?.Name }
});

var app = builder.Build();
app.MapOpenApi();
app.MapAudioCalls(); // POST, PATCH, and DELETE /offer
app.Run();
```

| Request | Operation ID | Calls | Success |
| --- | --- | --- | --- |
| `POST {pattern}` | `SendOffer` | `HandleOfferAsync`, with the caller from `IdentifyCaller` | 200 with a `WebRtcOfferResponse` |
| `PATCH {pattern}` | `SendCandidates` | `HandleCandidatesAsync` | 204, no body |
| `DELETE {pattern}` | `HangUp` | `HandleHangUpAsync` | 204, no body, once the call is removed |

The pattern is the route's `Pattern`, else the `webRtcPattern` of `MapAudioCalls` (default `/offer`). The routes carry the tag `WebRtcAudioCalls` (`AudioCallRoutes.WebRtcTag`). A body that is empty, not valid JSON, or missing a required member gets a 400 `invalid_request` problem before the endpoint sees it. An `AudioCallException` from the endpoint becomes an `AudioCallProblem` with the status from `StatusCodeFor`. The handlers use source-generated JSON and the request delegate generator, so they are safe under Native AOT.

`MapAudioCalls` returns the conventions of the WebRTC routes, so conventions you add, such as `RequireAuthorization()` or `RequireRateLimiting(...)`, apply to all three operations of every WebRTC route, and not to carrier routes. It throws `InvalidOperationException` when audio calls are not added, when the routes are already mapped, or when two WebRTC routes share a pattern. A WebRTC route that is added but never mapped fails the application's start. See [ASP.NET Core](/guides/aspnet-core), and [the routes guide](/guides/aspnet-core-routes) for protecting and publishing them.

### WebRtcRouteOptions

```csharp
public sealed record WebRtcRouteOptions
```

`AddWebRtc(configure)` passes the defaults to `configure` and uses the record it returns: `options => options with { ... }`. `AddWebRtc(section, configure)` builds them from configuration first; see [Configuration Schema](/reference/configuration-schema).

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Pattern` | `string?` | null | The route's pattern, starting with `/`; null for the `webRtcPattern` of `MapAudioCalls`. Each WebRTC route needs its own. |
| `OpenApi` | `bool` | false | Publishes the signaling operations in an OpenAPI document named `OpenApiDocumentName`, served by `app.MapOpenApi()`. |
| `OpenApiDocumentName` | `string` | `hpd-realtime-media-v2` | The OpenAPI document's name. |
| `IdentifyCaller` | `Func<HttpContext, AudioCallParty?>?` | null | Runs on each offer request before the call is admitted; its result is the call's `From`. Null leaves `From` null. Renegotiations keep the call's identity. |
| `Calls` | `WebRtcAudioCallOptions` | `RealtimeMediaDefaults.WebRtc` | The options of each call. A `LoggerFactory` left null is filled from the application's services. |

The route's endpoint is resolvable with `GetServices<WebRtcAudioCallEndpoint>()`. The application disposes it when it stops.

### The OpenAPI Document

With `OpenApi` set, `AddWebRtc` adds an OpenAPI document named `OpenApiDocumentName` that `app.MapOpenApi()` serves at `/openapi/hpd-realtime-media-v2.json` under the default name. The document:

- is OpenAPI 3.1;
- holds only operations tagged `WebRtcAudioCalls`, from every WebRTC route;
- is titled `HPD Realtime Media signaling`, with `info.version` set to `AudioCallRoutes.ContractVersion`;
- types integers as JSON numbers only;
- names no server.

The served document matches the committed contract in `contracts/hpd-realtime-media-v2.json`. See [The OpenAPI Document](/reference/signaling-api#the-openapi-document).

### AudioCallRoutes

```csharp
public static class AudioCallRoutes
{
    public const string OpenApiDocumentName = "hpd-realtime-media-v2";
    public const string ContractVersion = "2.3.0";
    public const string WebRtcTag = "WebRtcAudioCalls";
    public const string CarrierTag = "CarrierCalls";
    public const int MaxWebhookBodyBytes = 64 * 1024;
}
```

The OpenAPI document name the clients are generated from, the signaling contract version written to the document's `info.version`, the tag on the WebRTC operations (which the document holds), the tag on the carrier routes (which no document holds), and the largest carrier webhook body accepted, in bytes.

## AudioCallProblem

```csharp
public sealed class AudioCallProblem
{
    [JsonPropertyName("type")]
    public required string Type { get; init; }

    [JsonPropertyName("title")]
    public required string Title { get; init; }

    [JsonPropertyName("status")]
    [JsonNumberHandling(JsonNumberHandling.Strict)]
    public required int Status { get; init; }

    [JsonPropertyName("detail")]
    public string? Detail { get; init; }

    [JsonPropertyName("reason")]
    public required AudioCallFailure Reason { get; init; }

    public static int StatusCodeFor(AudioCallFailure reason);
    public static AudioCallProblem From(AudioCallException exception);
}
```

The `application/problem+json` body (RFC 9457) for a refused signaling request. Clients branch on `reason`; the other members are for people. Each member's value is in [The Problem Body](/reference/failure-reasons#the-problem-body).

| Method | Description |
| --- | --- |
| `StatusCodeFor(reason)` | The HTTP status for a reason: 404 for `UnknownCall` and `NotFound`; 409 for `Busy`, `InvalidState`, and `RemoteBusy`; 500 for `IceFailed` and `DtlsFailed`; 408 for `NoAnswer`; 403 for `Declined`; 502 for `Unreachable`; 401 for `AuthenticationFailed`; 400 for every other reason. |
| `From(exception)` | Builds the body from an `AudioCallException`: `type` is `urn:hpd:realtime-media:` plus the wire name, `title` is the wire name with spaces for underscores, `status` is from `StatusCodeFor`, `detail` is the exception message, and `reason` is the exception's `Reason`. Throws `ArgumentNullException` when `exception` is null. |

Outside ASP.NET Core, `From` builds the same refusal bodies. `AudioCallProblem` is in the `HPD-RealtimeMedia.AspNetCore` package.

## AudioCallProblemJsonContext

```csharp
[JsonSerializable(typeof(AudioCallProblem))]
[JsonSerializable(typeof(AudioCallFailure))]
public sealed partial class AudioCallProblemJsonContext : JsonSerializerContext;
```

Source-generated JSON for the problem body and the `AudioCallFailure` wire names.

## Related

- [Signaling API](/reference/signaling-api): the HTTP requests, routing, and refusals.
- [AudioCallHost](/reference/audio-call-host): runs the handler for every call the endpoint admits.
- [ASP.NET Core](/guides/aspnet-core): `AddAudioCalls`, `AddWebRtc`, and `MapAudioCalls`.
- [Hosting Extensions](/reference/hosting-extensions): every extension method and its options.
- [Other Web Frameworks](/guides/other-web-frameworks): `HandleOfferAsync`, `HandleCandidatesAsync`, and `HandleHangUpAsync` without ASP.NET Core.
