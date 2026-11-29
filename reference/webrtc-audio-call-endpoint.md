# WebRtcAudioCallEndpoint

Every public member of `WebRtcAudioCallEndpoint`, the signaling JSON types, and the ASP.NET Core members that map it to HTTP. This page is for developers hosting calls behind HTTP signaling, with ASP.NET Core or another web framework.

| Type | Kind | Package | Namespace | Summary |
| --- | --- | --- | --- | --- |
| `WebRtcAudioCallEndpoint` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Turns signaling requests into WebRTC calls run by an `AudioCallHost`. |
| `WebRtcOfferRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | An offer posted by a client. |
| `WebRtcOfferResponse` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | The answer returned to the client. |
| `WebRtcCandidateRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Trickled candidates for a call. |
| `WebRtcCandidate` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | One trickled candidate. |
| `WebRtcHangUpRequest` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | A hang-up sent by a client. |
| `WebRtcAudioCallJsonContext` | class | `HPD-Audio.WebRTC` | `HPD.Audio.WebRTC` | Source-generated JSON for the request and response types. |
| `WebRtcAudioCallEndpointRouteBuilderExtensions` | static class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | `MapWebRtcAudioCalls` and the OpenAPI tag. |
| `WebRtcAudioCallServiceCollectionExtensions` | static class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | `AddWebRtcAudioCalls`, `AddWebRtcAudioCallOpenApi`, and the contract constants. |
| `AudioCallProblem` | class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | The `application/problem+json` refusal body. |
| `AudioCallProblemJsonContext` | class | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore` | Source-generated JSON for the problem body and the failure reasons. |

What each request means on the wire, how a `POST` is routed, and every refusal are in [Signaling API](/reference/signaling-api). This page covers the .NET side.

## WebRtcAudioCallEndpoint

```csharp
public sealed class WebRtcAudioCallEndpoint : IAsyncDisposable
```

The WebRTC signaling front end of an [`AudioCallHost`](/reference/audio-call-host). A new call id answers a new call, a known one renegotiates it (an ICE restart included), candidates trickle in by id, and a hang-up ends a call by id. The offer and candidate JSON follows the shape of pipecat's SmallWebRTC signaling. The endpoint creates calls; the host runs the handler for each, limits how many run, and ends them.

```csharp
await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    await call.WaitForEndAsync(ct);
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);
app.MapWebRtcAudioCalls(webrtc);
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
| `options` | The options every call is answered with. All calls of this endpoint share this one instance, so an `InboundAudioSink` in it receives frames from every call on the endpoint. |

**Throws** `ArgumentNullException` when `host` or `options` is null.

### HandleOfferAsync

```csharp
public async Task<WebRtcOfferResponse> HandleOfferAsync(WebRtcOfferRequest request, CancellationToken cancellationToken = default)
```

Answers a new call or renegotiates an existing one, routed by `request.Type`, `request.PcId`, and `request.RestartPc` as [How The Endpoint Routes A POST](/reference/signaling-api#how-the-endpoint-routes-a-post) describes. A new call is admitted into the host through `AudioCallHost.AdmitAsync`, which answers it with `WebRtcAudioCall.AnswerAsync` and starts the host's handler. A renegotiation goes to `WebRtcAudioCall.RenegotiateAsync` on the running call. With `RestartPc` set to `true`, the running call is ended with `AudioCallEnd.RemoteHungUp` and a new call is admitted under the same id.

The endpoint sees only the calls it admitted itself. An id that another front end on the same host runs is unknown here.

**Returns** a `WebRtcOfferResponse` with the answer SDP and the call id: a fresh `pc_` id from `WebRtcAudioCall.NewId()` for a new call, or the request's `pc_id` for a renegotiation or a `restart_pc` replacement.

**Throws**

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `request` is null. |
| `AudioCallException` with `OfferRejected` | `Type` is neither empty nor `offer` (ignoring case), or the call refused the offer. |
| `AudioCallException` with `UnknownCall` | `PcId` names no call of this endpoint and `RestartPc` is not `true`. |
| `AudioCallException` with `Busy` | The host already runs `MaxCalls` calls, for a new call. |
| `AudioCallException` with `InvalidState` | The host already runs a call with the requested id from another front end, for a `restart_pc` offer. Also thrown by the call, below. |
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
public async ValueTask DisposeAsync()
```

Ends every call this endpoint admitted, with `AudioCallEnd.HostStopped`, and waits until the host has removed each. The host keeps running, along with the calls other front ends admitted.

### How A Call Runs

The host runs its `AudioCallHandler` once per new call, on the thread pool, as soon as the call is answered. The call may not have connected yet; await `WaitForConnectedAsync` to know. The call ends when the first of these happens:

- The handler returns, or throws. A handler that throws while its call runs is reported through `AudioCallHostOptions.HandlerFailed` and the call ends with `HandlerFaulted`.
- The call moves to `Failed`.
- The client hangs up with `HandleHangUpAsync` (`DELETE`), a `restart_pc` offer replaces the call, or the endpoint or host is disposed.

The host then removes the call, so its `pc_id` gets `unknown_call`, and closes it. Closing completes `InboundAudio`, so a handler blocked reading it sees the end and can return; the handler's cancellation token is canceled as well. The host does not wait for a handler that keeps running.

A handler can read `ReadStateChangesAsync`, `WaitForEndAsync`, or both; state is a broadcast and nothing else competes for it. A complete handler is in [Handle Failures On The Server](/reference/failure-reasons#handle-failures-on-the-server).

To serve calls with different options, create one endpoint per set of options on the same host; see [Multiple Endpoints](/guides/multiple-endpoints).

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

Source-generated JSON for the endpoint types, for trimmed and Native AOT hosts. `MapWebRtcAudioCalls` reads and writes with it. In another web framework, pass `WebRtcAudioCallJsonContext.Default.WebRtcOfferRequest` and the other type infos to `System.Text.Json`; see [Other Web Frameworks](/guides/other-web-frameworks).

## MapWebRtcAudioCalls

```csharp
public static RouteGroupBuilder MapWebRtcAudioCalls(
    this IEndpointRouteBuilder endpoints,
    WebRtcAudioCallEndpoint calls,
    string pattern = "/offer")
```

Maps `POST {pattern}` to `HandleOfferAsync`, `PATCH {pattern}` to `HandleCandidatesAsync`, and `DELETE {pattern}` to `HandleHangUpAsync`, in a route group tagged `WebRtcAudioCalls`.

| Request | Operation ID | Success |
| --- | --- | --- |
| `POST {pattern}` | `SendOffer` | 200 with a `WebRtcOfferResponse` |
| `PATCH {pattern}` | `SendCandidates` | 204, no body |
| `DELETE {pattern}` | `HangUp` | 204, no body, once the call is removed |

A body that is empty, not valid JSON, or missing a required member gets a 400 `invalid_request` problem before the endpoint sees it. An `AudioCallException` from the endpoint becomes an `AudioCallProblem` with the status from `StatusCodeFor`. The handlers use source-generated JSON and the request delegate generator, so they are safe under Native AOT.

**Returns** the `RouteGroupBuilder` for the three operations, so conventions you add, such as authorization, apply to all of them. See [ASP.NET Core](/guides/aspnet-core).

**Throws** `ArgumentNullException` when `endpoints` or `calls` is null.

The tag is a constant on the same class:

```csharp
public const string Tag = "WebRtcAudioCalls";
```

## AddWebRtcAudioCalls

```csharp
public static IServiceCollection AddWebRtcAudioCalls(this IServiceCollection services)
```

Adds `AudioCallProblemJsonContext` and `WebRtcAudioCallJsonContext` to the front of the HTTP JSON options' `TypeInfoResolverChain`. `AddWebRtcAudioCallOpenApi` calls it for you.

**Throws** `ArgumentNullException` when `services` is null.

## AddWebRtcAudioCallOpenApi

```csharp
public static IServiceCollection AddWebRtcAudioCallOpenApi(this IServiceCollection services, string documentName = OpenApiDocumentName)
```

Calls `AddWebRtcAudioCalls`, then adds an OpenAPI document named `documentName` that `app.MapOpenApi()` serves at `/openapi/hpd-realtime-media-v2.json` under the default name. The document:

- is OpenAPI 3.1;
- holds only operations tagged `WebRtcAudioCalls`, from every `MapWebRtcAudioCalls` mapping;
- is titled `HPD Realtime Media signaling`, with `info.version` set to `ContractVersion`;
- types integers as JSON numbers only;
- names no server.

The served document matches the committed contract in `contracts/hpd-realtime-media-v2.json`. See [The OpenAPI Document](/reference/signaling-api#the-openapi-document).

**Throws** `ArgumentNullException` when `services` is null.

## OpenApiDocumentName

```csharp
public const string OpenApiDocumentName = "hpd-realtime-media-v2";
```

The OpenAPI document name the clients are generated from, on `WebRtcAudioCallServiceCollectionExtensions`.

## ContractVersion

```csharp
public const string ContractVersion = "2.3.0";
```

The signaling contract version, written to the document's `info.version`, on `WebRtcAudioCallServiceCollectionExtensions`.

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
- [ASP.NET Core](/guides/aspnet-core): mapping, OpenAPI, authorization, and CORS.
- [Other Web Frameworks](/guides/other-web-frameworks): `HandleOfferAsync`, `HandleCandidatesAsync`, and `HandleHangUpAsync` without ASP.NET Core.
