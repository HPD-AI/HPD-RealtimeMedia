# Other Web Frameworks

This guide serves the signaling API from a server that is not ASP.NET Core minimal APIs, by calling `WebRtcAudioCallEndpoint` directly. It is for developers whose server is `HttpListener`, another .NET web framework, or anything else that can read a request body and write JSON.

## When To Use This

`MapWebRtcAudioCalls` is a thin layer over three methods on `WebRtcAudioCallEndpoint`. When your server is not ASP.NET Core, call those methods yourself and do the JSON and the refusals the way `MapWebRtcAudioCalls` does. In ASP.NET Core, use [ASP.NET Core](/guides/aspnet-core) instead.

## The Pieces

| Member | Package | Role |
| --- | --- | --- |
| `WebRtcAudioCallEndpoint.HandleOfferAsync(WebRtcOfferRequest, CancellationToken)` | `HPD-RealtimeMedia` (namespace `HPD.Audio.WebRTC`) | Answers a new call or renegotiates one. Returns a `WebRtcOfferResponse`. |
| `WebRtcAudioCallEndpoint.HandleCandidatesAsync(WebRtcCandidateRequest, CancellationToken)` | `HPD-RealtimeMedia` | Adds trickled candidates to a call. Returns nothing. |
| `WebRtcAudioCallEndpoint.HandleHangUpAsync(WebRtcHangUpRequest, CancellationToken)` | `HPD-RealtimeMedia` | Ends a call the client hung up, with `RemoteHungUp`. Completes once the host has removed it. |
| `WebRtcAudioCallJsonContext` | `HPD-RealtimeMedia` | Source-generated JSON for `WebRtcOfferRequest`, `WebRtcOfferResponse`, `WebRtcCandidateRequest`, and `WebRtcHangUpRequest`. |
| `AudioCallProblem.From(AudioCallException)` | `HPD-RealtimeMedia.AspNetCore` | Builds the problem body for a refusal: `type`, `title`, `status`, `detail`, and `reason`. |
| `AudioCallProblem.StatusCodeFor(AudioCallFailure)` | `HPD-RealtimeMedia.AspNetCore` | The HTTP status for a reason. `From` puts it in `Status`. |
| `AudioCallProblemJsonContext` | `HPD-RealtimeMedia.AspNetCore` | Source-generated JSON for `AudioCallProblem`. |

Each request takes four steps:

1. Read the body into the request type with `WebRtcAudioCallJsonContext`.
2. Call `HandleOfferAsync`, `HandleCandidatesAsync`, or `HandleHangUpAsync`.
3. On success, write 200 with the `WebRtcOfferResponse` as `application/json`, or 204 with no body for candidates and hang-ups.
4. On an `AudioCallException`, write `AudioCallProblem.From(exception)` as `application/problem+json`, with its `Status` as the HTTP status.

The [Signaling API](/reference/signaling-api) gives the paths, bodies, and statuses a client expects.

The endpoint admits each call into an `AudioCallHost`, which runs your handler. For signaling of a different shape, such as a WebSocket protocol of your own, skip the endpoint: create each call yourself inside `AudioCallHost.AdmitAsync`, and the host runs the same handler for it. See [AudioCallHost](/reference/audio-call-host).

## Map Invalid JSON To invalid_request

The endpoint never sees a body that failed to parse, so it cannot refuse it. `MapWebRtcAudioCalls` answers those itself with 400 and `invalid_request`, and clients rely on that. Do the same: catch the `JsonException` from deserialization and turn it into an `AudioCallException` with `AudioCallFailure.InvalidRequest`.

With the source-generated context, `System.Text.Json` throws `JsonException` for all three cases the ASP.NET Core tests cover: invalid JSON, an empty body, and a missing required member such as `sdp`. A body of `null` deserializes to null, so treat that as invalid too. `MapWebRtcAudioCalls` starts the `detail` with `The request body is not valid signaling JSON:`; the sample below keeps that text.

## A Complete Server On HttpListener

This server uses `System.Net.HttpListener` from the base class library. Create a console project and add both packages; the problem types live in `HPD-RealtimeMedia.AspNetCore`:

```bash
dotnet new console -n ListenerCalls
cd ListenerCalls
dotnet add package HPD-RealtimeMedia
dotnet add package HPD-RealtimeMedia.AspNetCore
```

Replace `Program.cs`:

```csharp
using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

await using var calls = new AudioCallHost(EchoAsync, new AudioCallHostOptions
{
    HandlerFailed = (call, error) => Console.WriteLine($"Call {call.Id} failed: {error}")
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

using var listener = new HttpListener();
listener.Prefixes.Add("http://localhost:8080/");
listener.Start();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; listener.Stop(); };
Console.WriteLine("Signaling on http://localhost:8080/offer");

while (true)
{
    HttpListenerContext context;
    try
    {
        context = await listener.GetContextAsync();
    }
    catch (Exception) when (!listener.IsListening)
    {
        break; // Ctrl+C stopped the listener; disposing the endpoint and host ends the calls.
    }

    _ = Task.Run(() => HandleAsync(context, webrtc));
}

static async Task HandleAsync(HttpListenerContext context, WebRtcAudioCallEndpoint webrtc)
{
    HttpListenerResponse response = context.Response;
    try
    {
        if (context.Request.Url?.AbsolutePath != "/offer")
        {
            response.StatusCode = 404;
        }
        else if (context.Request.HttpMethod == "POST")
        {
            WebRtcOfferRequest offer = await ReadAsync(context.Request, WebRtcAudioCallJsonContext.Default.WebRtcOfferRequest);
            WebRtcOfferResponse answer = await webrtc.HandleOfferAsync(offer);
            await WriteAsync(response, 200, "application/json", answer, WebRtcAudioCallJsonContext.Default.WebRtcOfferResponse);
        }
        else if (context.Request.HttpMethod == "PATCH")
        {
            WebRtcCandidateRequest candidates = await ReadAsync(context.Request, WebRtcAudioCallJsonContext.Default.WebRtcCandidateRequest);
            await webrtc.HandleCandidatesAsync(candidates);
            response.StatusCode = 204;
        }
        else if (context.Request.HttpMethod == "DELETE")
        {
            WebRtcHangUpRequest hangUp = await ReadAsync(context.Request, WebRtcAudioCallJsonContext.Default.WebRtcHangUpRequest);
            await webrtc.HandleHangUpAsync(hangUp);
            response.StatusCode = 204;
        }
        else
        {
            response.StatusCode = 405;
        }
    }
    catch (AudioCallException exception)
    {
        AudioCallProblem problem = AudioCallProblem.From(exception);
        await WriteAsync(response, problem.Status, "application/problem+json", problem, AudioCallProblemJsonContext.Default.AudioCallProblem);
    }
    catch (Exception exception)
    {
        Console.WriteLine($"Signaling failed: {exception}");
        response.StatusCode = 500;
    }
    finally
    {
        response.Close();
    }
}

// Invalid JSON, an empty body, or a missing required member becomes invalid_request.
static async Task<T> ReadAsync<T>(HttpListenerRequest request, JsonTypeInfo<T> type)
    where T : class
{
    try
    {
        return await JsonSerializer.DeserializeAsync(request.InputStream, type)
            ?? throw new JsonException("The request body was null.");
    }
    catch (JsonException exception)
    {
        throw new AudioCallException(
            AudioCallFailure.InvalidRequest,
            "The request body is not valid signaling JSON: " + exception.Message);
    }
}

static async Task WriteAsync<T>(HttpListenerResponse response, int status, string contentType, T body, JsonTypeInfo<T> type)
{
    byte[] json = JsonSerializer.SerializeToUtf8Bytes(body, type);
    response.StatusCode = status;
    response.ContentType = contentType;
    response.ContentLength64 = json.Length;
    await response.OutputStream.WriteAsync(json);
}

static async Task EchoAsync(AudioCall call, CancellationToken ct)
{
    try
    {
        await call.WaitForConnectedAsync(ct);
        while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
        {
            call.OutboundAudio!.TryWrite(read.Frame);
        }
    }
    catch (AudioCallException exception)
    {
        Console.WriteLine($"Call not connected: {exception.Reason}");
    }
}
```

`HandlerFailed` prints anything the handler throws while its call runs; the call then ends with `HandlerFaulted`. A connection failure ends the call before `WaitForConnectedAsync` throws, so the host does not report it, and the handler catches it instead. `HttpListener` has no request-aborted token, so the sample passes none to the endpoint.

### Run It

```bash
dotnet run
```

Check a refusal from another terminal. A `PATCH` for a call that does not exist is a 404 problem (the `Date` and `Server` headers are left out below):

```bash
curl -i -X PATCH http://localhost:8080/offer -H 'Content-Type: application/json' -d '{"pc_id":"pc_none","candidates":[]}'
```

```text:no-line-numbers
HTTP/1.1 404 Not Found
Content-Type: application/problem+json
Content-Length: 146

{"type":"urn:hpd:realtime-media:unknown_call","title":"unknown call","status":404,"detail":"No call \u0027pc_none\u0027.","reason":"unknown_call"}
```

A body that is not JSON, such as `-d '{not json'`, gets 400 with `"reason":"invalid_request"`. The default `System.Text.Json` encoder writes `'` as `\u0027`; any JSON parser reads it back as an apostrophe.

The listener serves signaling only. To call it from Chrome, serve your page from the same origin, or answer CORS preflights as [Notes For Other Servers](#notes-for-other-servers) describes. Then point the client's `endpoint` at `http://localhost:8080/offer`.

## Notes For Other Servers

Any framework that can read a request body as a stream or a string and write a status, a content type, and bytes can host the endpoint:

- **One host and endpoint.** Create the `AudioCallHost` and the `WebRtcAudioCallEndpoint` once and share them across requests. Dispose them at shutdown to end every call.
- **One path, three methods.** The browser client sends `POST`, `PATCH`, and `DELETE` to the same `endpoint` URL. The `DELETE` carries a JSON body, `{"pc_id"}`, so the server must read the body of a `DELETE` request.
- **JSON.** Pass the `JsonTypeInfo` from `WebRtcAudioCallJsonContext.Default` and `AudioCallProblemJsonContext.Default` to `JsonSerializer`. This keeps the server trim-safe for [Native AOT](/guides/native-aot) and needs no serializer options.
- **The problem body without the ASP.NET Core package.** `HPD-RealtimeMedia.AspNetCore` references the ASP.NET Core shared framework. To avoid it, write a type with the same five members yourself. `AudioCallFailure` carries its own string-enum converter, so it serializes as the snake_case wire name in any context. Use the statuses in [Failure Reasons](/reference/failure-reasons): 404 for `unknown_call`, 409 for `busy` and `invalid_state`, 500 for `ice_failed` and `dtls_failed`, 400 for the rest.
- **CORS.** A page from another origin sends a preflight `OPTIONS` before each request, because of `Content-Type: application/json` and the `PATCH` and `DELETE` methods. Answer it with `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: POST, PATCH, DELETE`, and `Access-Control-Allow-Headers: Content-Type`, plus any header you pass through the client's `headers` option.

## Pitfalls

- **A JSON parse error that becomes 500.** Without the `JsonException` catch, clients get a generic error instead of `invalid_request`, and the browser client reports `unexpected_response`.
- **A reflection-based serializer.** Calling `JsonSerializer` without a `JsonTypeInfo` relies on reflection, which a Native AOT publish disables. Pass the types from the contexts.
- **HttpListener prefixes on Windows.** `http://localhost:<port>/` works without extra setup. Other host names or `http://+:<port>/` need a URL reservation on Windows (standard `HttpListener` behavior).
- **An endpoint per request.** A new instance knows no calls, so every `PATCH` gets `unknown_call`.

## Next

- [Signaling API](/reference/signaling-api): every body, status, and refusal your server must produce.
- [Failure Reasons](/reference/failure-reasons): each reason and its status.
- [ASP.NET Core](/guides/aspnet-core): the mapping this guide reproduces.
- [Native AOT](/guides/native-aot): publishing the server as one binary.
