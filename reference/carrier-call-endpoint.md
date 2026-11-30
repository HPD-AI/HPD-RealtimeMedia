# CarrierCallEndpoint

Every public member of `CarrierCallEndpoint`, its options and builder, the `Carrier` base class and `ICarrierProtocol` that provider packages implement, the HTTP types they exchange, and how ASP.NET Core runs the endpoint. This page is for developers hosting phone calls, mapping them into a web framework, or writing a provider for another carrier.

| Type | Kind | Package | Summary |
| --- | --- | --- | --- |
| `CarrierCallEndpoint` | sealed class | `HPD-Audio.Carriers` | Turns carrier webhooks and media sockets into calls run by an `AudioCallHost`. |
| `CarrierCallEndpointOptions` | sealed class | `HPD-Audio.Carriers` | The carriers, the public URL and path, call options, the answer, token settings, and logging. |
| `CarrierCallsBuilder` | sealed class | `HPD-Audio.Carriers` | Collects the same settings and builds the options; provider packages extend it. |
| `CarrierMediaGrant` | sealed class | `HPD-Audio.Carriers` | A media socket that passed authorization. |
| `Carrier` | abstract class | `HPD-Audio.Carriers` | One carrier: its webhooks, its answer, its media protocol, its call control, and dialing. |
| `CarrierDialRequest` | sealed record | `HPD-Audio.Carriers` | A call a provider places through `Carrier.DialCoreAsync`. |
| `ICarrierProtocol` | interface | `HPD-Audio.Carriers` | Reads and writes one carrier's media-stream messages. |
| `CarrierEvent`, `CarrierEventKind` | ref struct, enum | `HPD-Audio.Carriers` | One decoded media-stream message. |
| `CarrierProtocolException` | sealed class | `HPD-Audio.Carriers` | A known message the protocol cannot decode. |
| `CarrierHttpRequest`, `CarrierHttpResponse` | sealed class, sealed record | `HPD-Audio.Carriers` | A request from a carrier, and the response to write back. |
| `CarrierIncomingCall` | sealed class | `HPD-Audio.Carriers` | A call a webhook announced, before it is answered. |
| `CarrierAnswer`, `CarrierRejectReason` | abstract record, enum | `HPD-Audio.Carriers` | How the application answers a call. |
| `CarrierSignatureMode` | enum | `HPD-Audio.Carriers` | How strictly an optional signature is checked. |
| `CarrierRejection`, `CarrierRejectionReason` | sealed record, enum | `HPD-Audio.Carriers` | A refused request or call, for logging. |
| `AddTwilio`, `AddCarriers`, `MapAudioCalls` | extension methods | `HPD-RealtimeMedia.AspNetCore` | Run one endpoint with the application and map its routes. See [In ASP.NET Core](#in-asp-net-core). |

The `HPD-Audio.Carriers` types are in the namespace `HPD.Audio.Carriers`. `CarrierAudioCall` and its options are on [CarrierAudioCall](/reference/carrier-audio-call), and Twilio's carrier on [TwilioCarrier](/reference/twilio-carrier).

## CarrierCallEndpoint

```csharp
public sealed class CarrierCallEndpoint : IAsyncDisposable
```

The phone front end of an [`AudioCallHost`](/reference/audio-call-host), independent of any web framework. A web framework maps three kinds of request to it, per carrier:

```text:no-line-numbers
POST {Path}/{carrier}                  HandleWebhookAsync
POST {Path}/{carrier}/{path}           HandleExtraWebhookAsync
                                       (each of ExtraWebhookPaths)
GET  {Path}/{carrier}/media/{token}    AuthorizeMediaSocket, accept the
                                       WebSocket, RunMediaSocketAsync
```

| Member | Kind | Summary |
| --- | --- | --- |
| `CarrierCallEndpoint(host, options)` | constructor | Creates an endpoint that admits calls into `host`. |
| `Carriers` | property | The carriers served. |
| `Path` | property | `CarrierCallEndpointOptions.Path` without a trailing `/`. |
| `HandleWebhookAsync` | method | Answers a carrier's call webhook. |
| `HandleExtraWebhookAsync` | method | Handles a request to one of a carrier's extra webhook paths. |
| `AuthorizeMediaSocket` | method | Checks a media socket's upgrade before it is accepted. |
| `RunMediaSocketAsync` | method | Runs an accepted media socket until its call ends. |
| `DisposeAsync` | method | Ends the calls this endpoint admitted or dialed. |

### Constructor

```csharp
public CarrierCallEndpoint(AudioCallHost host, CarrierCallEndpointOptions options)
```

| Exception | When |
| --- | --- |
| `ArgumentNullException` | `host`, `options`, `options.Carriers`, `options.Call`, `options.TimeProvider`, or `options.Path` is null. |
| `ArgumentException` | No carrier; a carrier name that is not lowercase letters, digits, and `-`, or that repeats; a carrier another endpoint already serves; an extra webhook path that is invalid, `media`, or repeated; a `PublicBaseUrl` that is not an absolute `http` or `https` URL without a query; a `Path` that does not start with `/` or has a query, fragment, or empty segment; or a `TokenKey` shorter than 32 bytes. |
| `ArgumentOutOfRangeException` | `TokenLifetime` is not positive, or a call option is out of range. |

The constructor binds each carrier to the endpoint (`Carrier.Endpoint`) and logs two configuration warnings: `CarrierNoTokenKey` (event 4001) without a `TokenKey`, and `CarrierNoPublicBaseUrl` (event 4002) without a `PublicBaseUrl`, unless `RequestUrlIsPublic` is set. See [Metrics And Events](/reference/metrics-and-events).

### HandleWebhookAsync

```csharp
public ValueTask<CarrierHttpResponse> HandleWebhookAsync(
    string carrier,
    CarrierHttpRequest request,
    CancellationToken cancellationToken = default)
```

Answers a carrier's call webhook, in this order:

1. An unknown `carrier` gets 404.
2. The request's URL is made public: `PublicBaseUrl`, when set, replaces its scheme and host.
3. A body that is not a valid form gets 400.
4. A bad signature (`Carrier.ValidateWebhook`) gets 403 with an empty body.
5. A form that describes no call (`Carrier.ReadIncomingCall` throws `ArgumentException`) gets 400.
6. A host at `MaxCalls` gets the carrier's busy reject, unless the call is one this side dialed: that call is already admitted.
7. `Answer` decides. Without it, the call is connected and the webhook's query fields become stream parameters.
8. A connected call gets a single-use token bound to its call id, and the carrier's response that points the media stream at `wss://{public host}{webhook path}/media/{token}` (`ws://` when the public URL is `http`).

A bad signature, a busy host, and an answer that rejects are reported through `Rejected`, as `InvalidSignature`, `Busy`, and `Rejected`. A 404 or 400 is not reported.

### HandleExtraWebhookAsync

```csharp
public ValueTask<CarrierHttpResponse> HandleExtraWebhookAsync(
    string carrier,
    string path,
    CarrierHttpRequest request,
    CancellationToken cancellationToken = default)
```

Handles a request to one of a carrier's `ExtraWebhookPaths`, such as Twilio's call-status callback: 404 for an unknown carrier or path, 400 for a body that is not a valid form, 403 with an empty body for a bad signature, else the carrier's own response from `Carrier.HandleExtraWebhookAsync`.

### AuthorizeMediaSocket

```csharp
public CarrierHttpResponse? AuthorizeMediaSocket(
    string carrier,
    string token,
    CarrierHttpRequest upgrade,
    out CarrierMediaGrant? grant)
```

Checks a media socket's upgrade request before you accept it: the carrier (404 when unknown), the upgrade's signature over its public `ws` or `wss` URL (`Carrier.ValidateMediaSocket`), and the token from the path. A token that is malformed, expired, already used, or for another carrier fails. Returns null and sets `grant` when authorized; otherwise returns the response to refuse the upgrade with, 404 or 403 with an empty body. A 403 is reported through `Rejected` as `InvalidMediaSignature` or `InvalidToken`. Pass `upgrade` with the URL as received.

### RunMediaSocketAsync

```csharp
public Task RunMediaSocketAsync(
    CarrierMediaGrant grant,
    WebSocket socket,
    CancellationToken cancellationToken = default)
```

Runs an accepted media socket. It reads the carrier's start message within `StartTimeout` and checks it: the stream must start for the token's call, and `Carrier.Matches` must accept it. A stream for a call this side dialed is attached to that call, which then connects. Any other stream admits a new `CarrierAudioCall` into the host. The method completes when the call ends. The socket belongs to the call once attached or admitted. `cancellationToken`, such as the request being aborted, hangs the call up with `RemoteHungUp`.

| Outcome | Socket | Reported as |
| --- | --- | --- |
| No valid start in time, or a malformed one | Closed with 1008 | `NoStart` |
| A start for another call or account, or a second stream for a running or dialed call | Closed with 1008 | `CallMismatch` |
| The host is at `MaxCalls` | Closed with 1013, and the call is ended through the carrier's `CallControl` | `Busy` |
| Attached to a dialed call, or admitted | Runs until the call ends | |

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

Ends every call this endpoint admitted or dialed with `AudioCallEnd.HostStopped`; dialed calls still ringing are cancelled through their carrier. The host and the carriers keep running. Dispose disposable carriers yourself; in ASP.NET Core the application does both when it stops.

## CarrierCallEndpointOptions

```csharp
public sealed class CarrierCallEndpointOptions
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Carriers` | `IReadOnlyList<Carrier>` | required | The carriers served, each name once. |
| `PublicBaseUrl` | `string?` | null | The base URL carriers reach this server at, such as `https://example.ngrok.app`. Replaces the scheme and host of each request's URL before a carrier sees it; null uses the URL each request arrived with. Dialing needs it, because the carrier is told where to post the answered call before any request arrives. See [The Public URL](/guides/carrier-security#the-public-url). |
| `Path` | `string` | `/phone` | The path the routes are mapped under, as carriers request it (including any path base): a carrier's webhook is `{Path}/{carrier}`. Dialing builds the webhook and callback URLs from `PublicBaseUrl` and this path. Starts with `/`, with no query, fragment, or empty segment. |
| `Call` | `CarrierAudioCallOptions` | `new()` | The options for every admitted call. |
| `Answer` | `Func<CarrierIncomingCall, CancellationToken, ValueTask<CarrierAnswer>>?` | null | Decides each incoming call. Null connects every call, passing the webhook's query fields as stream parameters. |
| `TokenLifetime` | `TimeSpan` | 60 s | How long a stream token is valid after the webhook answers. Must be positive. |
| `TokenKey` | `ReadOnlyMemory<byte>` | empty | The key stream tokens are signed with, at least 32 bytes; empty makes 32 random bytes per endpoint. Set the same key on every instance when webhooks and media sockets may reach different ones. |
| `Rejected` | `Action<CarrierRejection>?` | null | Told about every refused request or call. An exception it throws is ignored. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock for token expiry and for the ringing timeout of dialed calls. |
| `LoggerFactory` | `ILoggerFactory?` | null | The endpoint's logger (category `HPD.Audio.Carriers.CarrierCallEndpoint`), and the calls' when `CarrierAudioCallOptions.LoggerFactory` is null. Null logs nothing. |
| `MeterFactory` | `IMeterFactory?` | null | The factory the `HPD.RealtimeMedia` meter is created from; null uses the process-wide meter. |
| `LogCallerIdentity` | `bool` | false | Writes callers' and called numbers in Information logs. Without it they appear only at Debug and below. |
| `RequestUrlIsPublic` | `bool` | false | Says the URLs the web framework passes are already public, because it restores the forwarded scheme and host from trusted proxies. It only silences the `CarrierNoPublicBaseUrl` warning; requests are handled the same either way. |

Logging (event ids 4000-4099) never includes auth tokens, signatures, stream tokens, or the token key. Every refused request is counted on `hpd.carrier.webhooks.rejected` (tags `carrier` and `reason`), and every refused call on `hpd.calls.refused`.

## CarrierCallsBuilder

```csharp
public sealed class CarrierCallsBuilder
```

Collects carriers and endpoint settings and builds a `CarrierCallEndpointOptions`. In ASP.NET Core, `AddCarriers` passes one to its callback. Provider packages add their carrier through extension methods on it, such as `AddTwilio`.

| Member | Kind | Summary |
| --- | --- | --- |
| `PublicBaseUrl`, `Path`, `Call`, `Answer`, `TokenLifetime`, `TokenKey`, `Rejected`, `TimeProvider`, `LoggerFactory`, `MeterFactory`, `LogCallerIdentity`, `RequestUrlIsPublic` | properties | The same settings as `CarrierCallEndpointOptions`, with the same defaults. |
| `Carriers` | property | The carriers added so far. |
| `Add(carrier)` | method | Adds a carrier and returns the builder. Throws `ArgumentException` when a carrier with the same name was added. |
| `Build()` | method | Builds the endpoint options from the current settings. |

## CarrierMediaGrant

```csharp
public sealed class CarrierMediaGrant
```

The result of a successful `AuthorizeMediaSocket`: `Carrier` is the carrier's name and `CallId` the call its token is bound to. Pass it to `RunMediaSocketAsync`. It has no public constructor.

## CarrierIncomingCall

```csharp
public sealed class CarrierIncomingCall
```

What `Carrier.ReadIncomingCall` reads from a webhook, and what `Answer` decides on.

| Property | Type | Description |
| --- | --- | --- |
| `Carrier` | `string` | The carrier's name. Required. |
| `CallId` | `string` | The carrier's id for the call. Required. |
| `From` | `string?` | The caller's number, or null when unknown. |
| `To` | `string?` | The called number, or null when unknown. |
| `AccountId` | `string?` | The carrier account, or null when the carrier does not say. |
| `Direction` | `AudioCallDirection` | Who placed the call: `Inbound` or `Outbound` (`HPD.Audio.Calls`). |
| `Form` | `IReadOnlyList<KeyValuePair<string, string>>` | The webhook's form fields, in order. |
| `Query` | `IReadOnlyList<KeyValuePair<string, string>>` | The webhook URL's query fields, in order. |

## CarrierAnswer

```csharp
public abstract record CarrierAnswer
{
    public static CarrierAnswer Connect(IReadOnlyDictionary<string, string>? parameters = null);
    public static CarrierAnswer Reject(CarrierRejectReason reason);
}
```

`Connect` connects the call's audio to this application; `parameters` travel with the media stream and arrive in `CarrierCallInfo.CustomParameters`. `Reject` refuses the call with the carrier's reject. The two factories are the only way to make an answer.

```csharp
using HPD.Audio.Carriers;

static class Screening
{
    private static readonly HashSet<string> Blocked = ["+15550100000"];

    public static ValueTask<CarrierAnswer> AnswerAsync(CarrierIncomingCall call, CancellationToken ct) =>
        ValueTask.FromResult(call.From is { } from && Blocked.Contains(from)
            ? CarrierAnswer.Reject(CarrierRejectReason.Rejected)
            : CarrierAnswer.Connect(new Dictionary<string, string> { ["line"] = "support" }));
}
```

Assign it in `AddCarriers(carriers => carriers.Answer = Screening.AnswerAsync)`. The answer runs on the webhook request, so keep it quick: the carrier is waiting for the response.

| `CarrierRejectReason` | Meaning |
| --- | --- |
| `Busy` | The line is busy; the caller hears a busy signal. |
| `Rejected` | The call is refused; carriers usually play a not-in-service tone. |

## CarrierRejection

```csharp
public sealed record CarrierRejection(string Carrier, CarrierRejectionReason Reason, string? CallId);
```

A refused request or call, passed to `Rejected`. `CallId` is set when the call is known.

| `CarrierRejectionReason` | Response |
| --- | --- |
| `InvalidSignature` | A webhook's signature was missing or invalid: 403. |
| `InvalidToken` | A media socket's token was malformed, expired, used, or for another carrier: 403. |
| `InvalidMediaSignature` | A media socket's upgrade signature was missing or invalid: 403. |
| `CallMismatch` | A media stream started for another call or account than its token's: close 1008. |
| `NoStart` | A media stream sent no valid start in time: close 1008. |
| `Busy` | The host was full: the webhook answered busy, or a media stream closed with 1013. |
| `Rejected` | The application's answer refused the call. |

## CarrierSignatureMode

```csharp
public enum CarrierSignatureMode
{
    Required,
    IfPresent,
    Off
}
```

How a carrier checks a signature that is optional, such as Twilio's on the media socket's upgrade (`TwilioCarrierOptions.MediaSocketSignature`). `Required`: a valid signature is required. `IfPresent`: a signature, when present, must be valid. `Off`: not checked.

## CarrierHttpRequest

```csharp
public sealed class CarrierHttpRequest
```

A request from a carrier as the web framework received it: a webhook, or a media socket's upgrade.

| Property | Type | Description |
| --- | --- | --- |
| `Url` | `string` | The absolute URL, kept as a string because `Uri` re-escapes. Pass the URL you received; the endpoint swaps in `PublicBaseUrl` before a carrier sees it, and an upgrade reaches the carrier with a `ws` or `wss` scheme. Required. |
| `Method` | `string` | The HTTP method, such as `POST`. Required. |
| `Headers` | `IReadOnlyDictionary<string, string>` | The headers. Build the dictionary with a case-insensitive comparer. Required. |
| `Body` | `ReadOnlyMemory<byte>` | The raw body. |
| `ContentType` | `string?` | The body's content type, or null. |
| `Form` | `IReadOnlyList<KeyValuePair<string, string>>?` | The body's `application/x-www-form-urlencoded` fields in order; null when the body is not such a form, is not valid UTF-8 or percent-encoding, or repeats a key. `+` decodes to a space. |
| `Query` | `IReadOnlyList<KeyValuePair<string, string>>?` | The URL's query fields in order; null when the query is malformed or repeats a key. |

## CarrierHttpResponse

```csharp
public sealed record CarrierHttpResponse(int Status, string? ContentType, string? Body);
```

A response to write back: the status, and a content type and body, both null for an empty response.

## Carrier

```csharp
public abstract class Carrier
```

One carrier: how its webhooks are checked and answered, its media protocol, how a call is ended through its API, and how a call is placed. `TwilioCarrier` derives from it; derive your own for another carrier. The endpoint serves each carrier under its own path: the webhook at `{Path}/{Name}`, the media socket at `{Path}/{Name}/media/{token}`, and each extra path at `{Path}/{Name}/{path}`. A carrier is served by one endpoint.

| Member | Kind | Implement it to |
| --- | --- | --- |
| `Name` | abstract property | Name the carrier: lowercase letters, digits, and `-`. Used in paths. |
| `ExtraWebhookPaths` | virtual property | List more webhook paths, each one segment of lowercase letters, digits, `-`, or `_`, other than `media`. Empty by default. |
| `CallControl` | abstract property | Return the `ICarrierCallControl` that ends calls through the carrier's API, or null. |
| `ValidateWebhook(request)` | abstract method | Check a webhook's signature against its public URL and form. |
| `ValidateMediaSocket(upgrade)` | abstract method | Check a media socket's upgrade, whose URL has a `ws` or `wss` scheme. The token is checked separately. |
| `ReadIncomingCall(request)` | abstract method | Read the call a webhook announces. Throw `ArgumentException` when it describes no call. |
| `Connect(call, streamUrl, parameters)` | abstract method | Create the webhook response that connects the call's audio to `streamUrl`. |
| `Reject(reason)` | abstract method | Create the webhook response that refuses a call. |
| `CreateProtocol()` | abstract method | Create the `ICarrierProtocol` for one media socket. |
| `Matches(start, fromToken)` | abstract method | Check that a started stream belongs to this carrier's account and, when `fromToken` is not null, to the call the webhook announced. `fromToken` is null when another process minted the token. The stream's call id already equals the token's. |
| `HandleExtraWebhookAsync(path, request, ct)` | virtual method | Handle a signature-checked request to an extra path. Returns 404 by default. |
| `MediaFormat` | virtual property | Name the format the carrier's streams carry. A dialed call is created at it before its stream starts; the start must carry the same rate and channel count. G.711 PCMU at 8000 Hz, mono, by default. |
| `Endpoint` | property | The endpoint that serves the carrier, or null until a `CarrierCallEndpoint` is created with it. |
| `DialCoreAsync(request, place, ct)` | protected method | The shared part of a provider's dial method. See [Dialing](#dialing). |
| `EndDialedCall(callId, failure)` | protected method | Ends a dialed call that has not been answered, from the outcome the carrier reported, such as a status callback. A failure fails the call with it; null ends it with `RemoteHungUp`. The carrier already ended the call, so it is not ended through `CallControl` again. Returns false when no dialed call waits under the id. |

### Dialing

```csharp
protected ValueTask<CarrierAudioCall> DialCoreAsync(
    CarrierDialRequest request,
    Func<string, CancellationToken, Task<string>> place,
    CancellationToken cancellationToken)
```

The endpoint refuses the call when the host is full (`AudioCallException` with `Busy`). Then `place` asks the carrier to place it, given the public webhook URL the carrier requests once the call is answered (`PublicBaseUrl`, `Path`, and the carrier's name), and returns the carrier's id for the call. The call is admitted with that id, `Outbound`, in `Connecting`, with its audio endpoints at `MediaFormat` and no stream yet, and returned.

When the answered call's stream starts, the endpoint attaches it to this call, and the call connects. A call that sees neither a stream nor an outcome within `RingingTimeout` plus 30 seconds fails with `NoAnswer` and is ended through `CallControl`. Without an endpoint, or without `PublicBaseUrl`, it throws `InvalidOperationException`.

The waiting call lives in this process only. When the answered call's webhook or stream reaches another instance, that instance admits it as a new outbound call, and this instance's call times out. Behind a load balancer, keep the dial and the media on the same instance, or share `TokenKey` and let the handler accept outbound calls it did not dial. See [Deploy A Phone Service](/guides/deploy-a-phone-service).

```csharp
public sealed record CarrierDialRequest
{
    public required string To { get; init; }
    public required string From { get; init; }
    public required TimeSpan RingingTimeout { get; init; }
    public IReadOnlyDictionary<string, string> Parameters { get; init; }
}
```

`To` is who to call, as the carrier accepts it; `From` is the caller ID; `RingingTimeout` is how long the carrier lets the call ring. `Parameters` are the dialed call's `CarrierCallInfo.CustomParameters` until its stream starts; empty by default.

## ICarrierProtocol

```csharp
public interface ICarrierProtocol
{
    string Carrier { get; }
    CarrierEvent Read(ReadOnlySpan<byte> message, WebSocketMessageType type, Span<byte> scratch);
    WebSocketMessageType WriteMedia(ReadOnlySpan<byte> encodedAudio, IBufferWriter<byte> destination);
    bool TryWriteMark(ReadOnlySpan<char> name, IBufferWriter<byte> destination, out WebSocketMessageType type);
    bool TryWriteClear(IBufferWriter<byte> destination, out WebSocketMessageType type);
    bool TryWriteHangUp(IBufferWriter<byte> destination, out WebSocketMessageType type);
}
```

Reads and writes one carrier's media-stream messages, JSON with base64 audio or binary frames. A call creates one instance per socket.

| Member | Does |
| --- | --- |
| `Carrier` | The carrier's name, such as `twilio`. |
| `Read` | Decodes one whole WebSocket message. Decode audio into `scratch`, which is at least as long as the message. Return `CarrierEvent.None` for a message the protocol does not know; throw `CarrierProtocolException` for a known message that is malformed, which the call counts as dropped. |
| `WriteMedia` | Writes a message carrying encoded audio and returns its WebSocket type. |
| `TryWriteMark` | Writes a mark, which the carrier echoes once the audio sent before it has played. False when the carrier has no marks; pacing then relies on the local clock. |
| `TryWriteClear` | Writes a message that drops the audio the carrier buffered. False when the carrier cannot clear. |
| `TryWriteHangUp` | Writes a message that ends the call. False when the carrier ends calls only through its API or the socket closing. |

The call's receive loop calls `Read` and its sender calls the write methods, possibly at the same time. Each method is called by one thread at a time. State the two sides share, such as a stream id learned from the start message, must be set before the call starts; `ReadStartAsync` reads the start before the call is created.

### CarrierEvent

```csharp
public readonly ref struct CarrierEvent
```

One decoded message. Its spans point into the message or the scratch buffer and are valid until the next read. Create it with the factories:

| Factory | `Kind` | Carries |
| --- | --- | --- |
| `CarrierEvent.None` | `None` | Nothing; the call ignores it. |
| `CarrierEvent.Connected` | `Connected` | Nothing; the carrier opened the stream and the start follows. |
| `CarrierEvent.Started(start)` | `Start` | `Start`, the `CarrierCallInfo` the start message describes. |
| `CarrierEvent.Media(payload, timestampMs, chunk)` | `Media` | `Payload` in `CarrierCallInfo.MediaFormat`, and the position on the carrier's stream clock and sequence number when the carrier gives them. |
| `CarrierEvent.Dtmf(digit)` | `Dtmf` | `Digit`, the key the caller pressed. |
| `CarrierEvent.Mark(name)` | `Mark` | `MarkName`, the UTF-8 name of an echoed mark. |
| `CarrierEvent.Stopped` | `Stop` | Nothing; the carrier ended the stream and the call is over. |

## Write A Provider

A provider derives from `Carrier` and implements `ICarrierProtocol`. This one is made up, to show the shape: its webhook is a form with `CallId`, `From`, and `To`, signed with an HMAC-SHA256 of the URL in `X-Example-Signature`; it answers with the stream URL as plain text; and its media socket carries binary messages, one letter then a payload.

```csharp
using System.Buffers;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.Codecs;

public sealed class ExampleCarrier(string accountId, byte[] secret) : Carrier
{
    public override string Name => "example";

    public override ICarrierCallControl? CallControl => null; // calls end when the socket closes

    public override bool ValidateWebhook(CarrierHttpRequest request) => Verify(request);

    public override bool ValidateMediaSocket(CarrierHttpRequest upgrade) => Verify(upgrade);

    public override CarrierIncomingCall ReadIncomingCall(CarrierHttpRequest request)
    {
        IReadOnlyList<KeyValuePair<string, string>> form = request.Form ?? [];
        string? Field(string key) => form.FirstOrDefault(field => field.Key == key).Value;
        return new CarrierIncomingCall
        {
            Carrier = Name,
            CallId = Field("CallId") ?? throw new ArgumentException("The webhook has no CallId.", nameof(request)),
            From = Field("From"),
            To = Field("To"),
            AccountId = accountId,
            Form = form,
            Query = request.Query ?? []
        };
    }

    public override CarrierHttpResponse Connect(CarrierIncomingCall call, string streamUrl, IReadOnlyDictionary<string, string> parameters) =>
        new(200, "text/plain", streamUrl);

    public override CarrierHttpResponse Reject(CarrierRejectReason reason) =>
        new(200, "text/plain", reason == CarrierRejectReason.Busy ? "busy" : "rejected");

    public override ICarrierProtocol CreateProtocol() => new ExampleProtocol(accountId);

    public override bool Matches(CarrierCallInfo start, CarrierIncomingCall? fromToken) =>
        start.AccountId == accountId && (fromToken is null || fromToken.CallId == start.CallId);

    private bool Verify(CarrierHttpRequest request)
    {
        if (!request.Headers.TryGetValue("X-Example-Signature", out string? signature))
        {
            return false;
        }

        string expected = Convert.ToHexString(HMACSHA256.HashData(secret, Encoding.UTF8.GetBytes(request.Url)));
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes(signature));
    }
}

// 'S' + call id starts the stream, 'M' + µ-law is audio, 'D' + key is a key press, 'X' stops.
// Outbound: 'M' + µ-law, 'C' clears, 'H' hangs up. No marks.
public sealed class ExampleProtocol(string accountId) : ICarrierProtocol
{
    private static readonly EncodedAudioFormat Pcmu = new() { Encoding = AudioEncoding.Pcmu, SampleRate = 8000, ChannelCount = 1 };

    public string Carrier => "example";

    public CarrierEvent Read(ReadOnlySpan<byte> message, WebSocketMessageType type, Span<byte> scratch)
    {
        if (type != WebSocketMessageType.Binary || message.IsEmpty)
        {
            return CarrierEvent.None;
        }

        ReadOnlySpan<byte> body = message[1..];
        switch (message[0])
        {
            case (byte)'S':
                string callId = Encoding.UTF8.GetString(body);
                return CarrierEvent.Started(new CarrierCallInfo
                {
                    Carrier = Carrier,
                    CallId = callId,
                    StreamId = callId,
                    AccountId = accountId,
                    MediaFormat = Pcmu
                });
            case (byte)'M':
                return CarrierEvent.Media(body, timestampMs: null, chunk: null);
            case (byte)'D':
                if (body.Length != 1 || !DtmfDigits.TryParse((char)body[0], out DtmfDigit digit))
                {
                    throw new CarrierProtocolException("A key message must hold one keypad character.");
                }

                return CarrierEvent.Dtmf(digit);
            case (byte)'X':
                return CarrierEvent.Stopped;
            default:
                return CarrierEvent.None;
        }
    }

    public WebSocketMessageType WriteMedia(ReadOnlySpan<byte> encodedAudio, IBufferWriter<byte> destination)
    {
        Span<byte> span = destination.GetSpan(encodedAudio.Length + 1);
        span[0] = (byte)'M';
        encodedAudio.CopyTo(span[1..]);
        destination.Advance(encodedAudio.Length + 1);
        return WebSocketMessageType.Binary;
    }

    public bool TryWriteMark(ReadOnlySpan<char> name, IBufferWriter<byte> destination, out WebSocketMessageType type)
    {
        type = WebSocketMessageType.Binary;
        return false;
    }

    public bool TryWriteClear(IBufferWriter<byte> destination, out WebSocketMessageType type)
    {
        destination.Write("C"u8);
        type = WebSocketMessageType.Binary;
        return true;
    }

    public bool TryWriteHangUp(IBufferWriter<byte> destination, out WebSocketMessageType type)
    {
        destination.Write("H"u8);
        type = WebSocketMessageType.Binary;
        return true;
    }
}
```

Add it with `AddCarriers(carriers => carriers.Add(new ExampleCarrier(accountId, secret)))`. The endpoint then serves `POST {Path}/example` and `GET {Path}/example/media/{token}`, and does the rest: the public URL, the token, the start checks, and admitting the call. `CarrierAudioCall` handles decoding, concealment, pacing, clearing, and DTMF for any protocol whose media is mono PCMU or PCMA.

## In ASP.NET Core

`HPD-RealtimeMedia.AspNetCore` builds one `CarrierCallEndpoint` for every carrier, runs it with the application, and maps its routes:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (var frame in call.ReadAudioAsync(ct))
        call.OutboundAudio.TryWrite(frame);
})
.AddTwilio(builder.Configuration.GetSection("Twilio"))
.AddCarriers(carriers => carriers.Answer = Screening.AnswerAsync);

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls(); // carrier routes under /phone
app.Run();
```

`AddTwilio` adds the Twilio carrier; `AddCarriers` sets the endpoint's settings on a `CarrierCallsBuilder` and adds other carriers. `MapAudioCalls(carrierPattern: "/phone")` builds the endpoint with `Path` set to the pattern, unless `AddCarriers` set it, and maps, for each carrier:

| Route | Calls |
| --- | --- |
| `POST {pattern}/{carrier}` | `HandleWebhookAsync` |
| `GET {pattern}/{carrier}/media/{token}` | `AuthorizeMediaSocket`, then accepts the WebSocket and runs `RunMediaSocketAsync` for the call's lifetime |
| `POST {pattern}/{carrier}/{path}` for each of `ExtraWebhookPaths` | `HandleExtraWebhookAsync` |

A webhook that is not an `application/x-www-form-urlencoded` body of at most 64 KB (`AudioCallRoutes.MaxWebhookBodyBytes`, 65536), a form the endpoint finds invalid, and a media request that is not a WebSocket upgrade get a 400 [`AudioCallProblem`](/reference/failure-reasons#the-problem-body) with `invalid_request`. Signature and token failures get 403 with an empty body. The routes carry the tag `CarrierCalls` (`AudioCallRoutes.CarrierTag`), allow anonymous callers, and are excluded from the OpenAPI document; the conventions `MapAudioCalls` returns do not apply to them.

The media route needs `app.UseWebSockets()` before `MapAudioCalls`. Without it, each media socket gets a 400 problem naming `UseWebSockets`, and the first one is logged as an Error (event 6100).

Without `PublicBaseUrl`, the request's URL is rebuilt from its scheme, host, path base, path, and raw query. When the application's `ForwardedHeadersOptions` forward both the host and the scheme, `RequestUrlIsPublic` is set for you.

When the application stops, the endpoint is disposed, which ends its calls with `HostStopped`, then every carrier that is disposable. The extension methods are listed on [Hosting Extensions](/reference/hosting-extensions), and the configuration keys on [Configuration Schema](/reference/configuration-schema).

## Related

- [CarrierAudioCall](/reference/carrier-audio-call): the call the endpoint admits.
- [TwilioCarrier](/reference/twilio-carrier): the Twilio provider.
- [Carrier Security](/guides/carrier-security): what each check protects.
- [Other Web Frameworks](/guides/other-web-frameworks#phone-calls-without-asp-net-core): the endpoint without ASP.NET Core.
- [Hosting Extensions](/reference/hosting-extensions): `AddTwilio`, `AddCarriers`, and `MapAudioCalls`.
