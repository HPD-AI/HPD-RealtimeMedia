# TwilioCarrier

Every public member of `TwilioCarrier`, its options, the dialing and status types, `TwilioRestException`, and `TwilioProtocol`, with the wire formats they speak: webhook signatures, TwiML, Media Streams messages, and REST requests. This page is for developers running phone calls through Twilio.

| Type | Kind | Summary |
| --- | --- | --- |
| `TwilioCarrier` | sealed class | Twilio as a `Carrier`: webhooks, TwiML, the status callback, REST hang-up and dialing. |
| `TwilioCarrierOptions` | sealed class | The account, its secrets, REST settings, and signature checks. |
| `TwilioSignatureAlgorithm` | enum | The HMAC a webhook signature uses. |
| `TwilioDialRequest` | sealed class | An outbound call to place. |
| `TwilioOutboundCall` | sealed record | A call `DialAsync` placed. |
| `TwilioCallStatus` | sealed record | A call-status callback from Twilio. |
| `TwilioRestException` | sealed class | A REST request Twilio refused. |
| `TwilioProtocol` | sealed class | Twilio Media Streams messages, as an `ICarrierProtocol`. |
| `TwilioCarrierCallsBuilderExtensions` | static class | `AddTwilio` on `CarrierCallsBuilder`. |

All are in the `HPD-Audio.Carriers.Twilio` package. The types are in the namespace `HPD.Audio.Carriers.Twilio`; `AddTwilio` is in `HPD.Audio.Carriers`, next to the builder it extends. The package references `HPD-Audio.Carriers` and does not use the Twilio SDK.

```bash
dotnet add package HPD-Audio.Carriers.Twilio
```

## AddTwilio

```csharp
public static TwilioCarrier AddTwilio(this CarrierCallsBuilder builder, TwilioCarrierOptions options)
```

Creates a `TwilioCarrier`, adds it to the builder, and returns it, so you can dial out and end calls through it. Throws `ArgumentException` when the options are invalid or a carrier named `twilio` was already added. With `MapCarrierCalls(host, pattern, configure)`, the carrier is disposed when the application stops; otherwise dispose it yourself.

## TwilioCarrier

```csharp
public sealed partial class TwilioCarrier : Carrier, IDisposable
```

| Member | Kind | Summary |
| --- | --- | --- |
| `TwilioCarrier(options)` | constructor | A carrier for one Twilio account. |
| `CarrierName` | constant | `"twilio"`: the name and path segment. |
| `StatusPath` | constant | `"status"`: the extra path for call-status callbacks. |
| `Name` | property | `CarrierName`. |
| `AccountSid` | property | The account SID. |
| `ExtraWebhookPaths` | property | `[StatusPath]`. |
| `CallControl` | property | Ends calls through `HangUpAsync`. |
| `ComputeSignature` | static method | Computes a webhook signature. |
| `ValidateSignature` | static method | Checks a webhook signature. |
| `ValidateWebhook`, `ValidateMediaSocket` | methods | The signature checks the endpoint calls. |
| `ReadIncomingCall` | method | Reads a voice webhook. |
| `Connect`, `Reject` | methods | The TwiML answers. |
| `CreateProtocol` | method | A new `TwilioProtocol`. |
| `Matches` | method | Checks that a stream is on this account and for the announced call. |
| `HandleExtraWebhookAsync` | method | Handles the call-status callback. |
| `HangUpAsync` | method | Ends a call through the REST API. |
| `DialAsync` | method | Places an outbound call. |
| `Dispose` | method | Disposes the REST client. |

The carrier owns an `HttpClient` for its REST requests; dispose the carrier when the application stops.

### Constructor

```csharp
public TwilioCarrier(TwilioCarrierOptions options)
```

| Exception | When |
| --- | --- |
| `ArgumentException` | `AccountSid` is not `AC` followed by 32 lowercase hex digits; `AuthToken` is empty; only one of `ApiKeySid` and `ApiKeySecret` is set; or `ApiBaseUrl` is not an absolute `http` or `https` URL. |
| `ArgumentOutOfRangeException` | `RestTimeout` is not positive. |

### Signatures

```csharp
public static string ComputeSignature(
    string secret,
    string url,
    IEnumerable<KeyValuePair<string, string>> form,
    TwilioSignatureAlgorithm algorithm = TwilioSignatureAlgorithm.HmacSha1)

public static bool ValidateSignature(
    string secret,
    string url,
    IEnumerable<KeyValuePair<string, string>> form,
    string signature,
    TwilioSignatureAlgorithm algorithm = TwilioSignatureAlgorithm.HmacSha1)
```

A Twilio signature is the Base64 of an HMAC, keyed with `secret` as UTF-8, over `url` followed by each form key and value, keys in ordinal order, with no separators. `url` is the public URL exactly as Twilio requested it, query included. For a GET or a media socket's upgrade, pass no form fields.

`ValidateSignature` tries the URL as given, then once with its explicit port removed, or with the scheme's default port added (443 for `https` and `wss`, 80 otherwise), and compares in constant time. It returns false for a repeated form key; `ComputeSignature` throws `ArgumentException` for one.

This computes the example from Twilio's own request-validation tests:

```csharp
using HPD.Audio.Carriers.Twilio;

string signature = TwilioCarrier.ComputeSignature(
    "12345",
    "https://mycompany.com/myapp.php?foo=1&bar=2",
    new Dictionary<string, string>
    {
        ["CallSid"] = "CA1234567890ABCDE",
        ["Caller"] = "+14158675309",
        ["Digits"] = "1234",
        ["From"] = "+14158675309",
        ["To"] = "+18005551212"
    });
Console.WriteLine(signature);
```

```text:no-line-numbers
RSOYDt4T1cUTdK1PDd93/VVr8B8=
```

### ValidateWebhook

```csharp
public override bool ValidateWebhook(CarrierHttpRequest request)
```

Checks `X-Twilio-Signature` against the request's public URL and form. Without `X-Twilio-Webhooks-Signature-Settings`, the key is `AuthToken` and the algorithm HMAC-SHA1. With it, the key is `WebhookSharedKeySecret` and the algorithm the header's `algorithm` part: `HMAC_SHA256`, or HMAC-SHA1 for `HMAC_SHA1` or no `algorithm` part. Such a webhook fails when `WebhookSharedKeySecret` is not set or the header names another algorithm. Always true with `ValidateWebhookSignatures` false.

### ValidateMediaSocket

```csharp
public override bool ValidateMediaSocket(CarrierHttpRequest upgrade)
```

Checks `X-Twilio-Signature` on the media socket's upgrade over its `wss` URL with no form fields, with the same key rules, as `MediaSocketSignature` says: `Required` needs a valid signature, `IfPresent` checks one only when the header is present, and `Off` accepts any upgrade. The path token is checked by the endpoint in every mode.

### ReadIncomingCall

```csharp
public override CarrierIncomingCall ReadIncomingCall(CarrierHttpRequest request)
```

Reads `CallSid`, `From`, `To`, `AccountSid`, and `Direction` from a voice webhook. A `Direction` starting with `outbound` (`outbound-api` for a call `DialAsync` placed, `outbound-dial`) gives `CarrierCallDirection.Outbound`; anything else, `Inbound`. Throws `ArgumentException` when the form has no `CallSid` of `CA` and 32 lowercase hex digits; the endpoint answers that with 400.

### Connect And Reject

```csharp
public override CarrierHttpResponse Connect(CarrierIncomingCall call, string streamUrl, IReadOnlyDictionary<string, string> parameters)
public override CarrierHttpResponse Reject(CarrierRejectReason reason)
```

Both answer 200 with `text/xml` TwiML, unindented. `Connect` connects the call to a Media Stream at the stream URL, with the parameters `hpd_from`, `hpd_to` (each when known), and `hpd_direction` first, then the answer's own in ordinal order. This is the answer to a call from `+15551230000` to `+15559870000` with one answer parameter, `line`:

```xml
<?xml version="1.0" encoding="utf-8"?><Response><Connect><Stream url="wss://example.ngrok.app/phone/twilio/media/TOKEN"><Parameter name="hpd_from" value="+15551230000" /><Parameter name="hpd_to" value="+15559870000" /><Parameter name="hpd_direction" value="inbound" /><Parameter name="line" value="support" /></Stream></Connect></Response>
```

Nothing follows `</Connect>`, so the call ends when the stream does. Answer parameters whose names start with `hpd_` are reserved and left out. The caller's and the called number travel in the stream's start message, never in a URL.

`Reject` answers `<Reject reason="busy"/>` for `CarrierRejectReason.Busy` and `<Reject reason="rejected"/>` for `Rejected`:

```xml
<?xml version="1.0" encoding="utf-8"?><Response><Reject reason="busy" /></Response>
```

### Matches

```csharp
public override bool Matches(CarrierCallInfo start, CarrierIncomingCall? fromToken)
```

True when the stream is Twilio's, its `AccountId` equals `AccountSid`, and, when this process saw the webhook, the webhook's call is the stream's and its account is this one.

### HandleExtraWebhookAsync

```csharp
public override ValueTask<CarrierHttpResponse> HandleExtraWebhookAsync(string path, CarrierHttpRequest request, CancellationToken cancellationToken)
```

Handles a call-status callback on `status`: reads `CallSid`, `CallStatus`, and `Direction`, calls `CallStatusChanged` with a `TwilioCallStatus`, and answers 204. A form without `CallSid` or `CallStatus` gets 400; another path, 404. An exception from `CallStatusChanged` is written with `Trace.TraceWarning`. The endpoint checks the callback's signature first.

### HangUpAsync

```csharp
public ValueTask<bool> HangUpAsync(string callSid, CancellationToken cancellationToken = default)
```

Ends a call: `POST /2010-04-01/Accounts/{AccountSid}/Calls/{CallSid}.json` with `Status=completed`, or `Status=canceled` for a call this carrier dialed that has not been answered. Returns true on 200, and on 404 with Twilio error code 20404, which means the call had already ended. A 5xx response or a network failure is retried once after 500 ms. Returns false when Twilio refused or could not be reached, and writes a `Trace.TraceWarning`. Throws `ArgumentException` when `callSid` is not `CA` followed by 32 lowercase hex digits.

`CarrierAudioCall` calls it through `CallControl` when it hangs up, unless Twilio already stopped the stream.

### DialAsync

```csharp
public Task<TwilioOutboundCall> DialAsync(TwilioDialRequest request, CancellationToken cancellationToken = default)
```

Places an outbound call: `POST /2010-04-01/Accounts/{AccountSid}/Calls.json` with `To`, `From`, `Url` (the webhook URL with `Parameters` in its query), `Method=POST`, and, when set, `Timeout` and the status callback fields. Expects 201 with the call's SID. Not retried. Once answered, the call posts `WebhookUrl` and reaches the host like an incoming call, with direction `Outbound`. See [Outbound Phone Calls](/guides/outbound-phone-calls).

| Exception | When |
| --- | --- |
| `ArgumentException` | `To` or `From` is empty, a URL is not absolute `http` or `https`, or a parameter name is empty or starts with `hpd_`. |
| `ArgumentOutOfRangeException` | `RingTimeout` is not whole seconds from 5 to 600. |
| `TwilioRestException` | Twilio did not create the call, or answered 201 without a valid SID. |
| `HttpRequestException` | Twilio could not be reached. |
| `TimeoutException` | Twilio did not answer within `RestTimeout`. |

## TwilioCarrierOptions

```csharp
public sealed class TwilioCarrierOptions
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `AccountSid` | `string` | required | The account SID: `AC` and 32 lowercase hex digits. |
| `AuthToken` | `string` | required | The account's auth token. It keys the HMAC-SHA1 signature of webhooks without the settings header and of the media socket's upgrade, and authenticates REST requests unless an API key is set. |
| `WebhookSharedKeySecret` | `string?` | null | The SharedKey secret that keys webhooks carrying `X-Twilio-Webhooks-Signature-Settings`. Null refuses such webhooks. |
| `ApiKeySid` | `string?` | null | An API key SID that authenticates REST requests instead of the account SID and auth token. Set with `ApiKeySecret`. |
| `ApiKeySecret` | `string?` | null | The API key's secret. Set with `ApiKeySid`. |
| `Region` | `string?` | null | The REST region, such as `ie1`. |
| `Edge` | `string?` | null | The REST edge location, such as `dublin`. An edge without a region uses `us1`. |
| `ApiBaseUrl` | `string?` | null | A base URL that replaces the REST host, such as a local fake in tests. |
| `ValidateWebhookSignatures` | `bool` | true | Whether webhook signatures are checked. Turn off only for local tests. |
| `MediaSocketSignature` | `CarrierSignatureMode` | `Required` | How the media socket upgrade's signature is checked. The path token is always required. |
| `HttpHandler` | `HttpMessageHandler?` | null | The handler REST requests go through; null creates a `SocketsHttpHandler`. The carrier does not dispose a handler you give it. |
| `RestTimeout` | `TimeSpan` | 10 s | How long one REST request may take. Must be positive. |
| `CallStatusChanged` | `Action<TwilioCallStatus>?` | null | Told about each call-status callback posted to the `status` path. |

REST requests use HTTP Basic authentication, with the account SID and auth token or the API key SID and secret, and go to:

| `Region` | `Edge` | Host |
| --- | --- | --- |
| null | null | `api.twilio.com` |
| `ie1` | null | `api.ie1.twilio.com` |
| `ie1` | `dublin` | `api.dublin.ie1.twilio.com` |
| null | `dublin` | `api.dublin.us1.twilio.com` |

## TwilioSignatureAlgorithm

```csharp
public enum TwilioSignatureAlgorithm
{
    HmacSha1,
    HmacSha256
}
```

`HmacSha1` is keyed with the auth token or a SharedKey secret; `HmacSha256` with a SharedKey secret.

## TwilioDialRequest

```csharp
public sealed class TwilioDialRequest
```

| Property | Type | Description |
| --- | --- | --- |
| `To` | `string` | Required. The number, SIP address, or client to call, such as `+15551234567`. |
| `From` | `string` | Required. A Twilio number or verified caller id on the account. |
| `WebhookUrl` | `string` | Required. The public URL of this carrier's webhook, such as `https://example.ngrok.app/phone/twilio`. |
| `Parameters` | `IReadOnlyDictionary<string, string>?` | Fields added to the webhook URL's query. With the endpoint's default answer they arrive in `CarrierCallInfo.CustomParameters`. Names starting with `hpd_` are reserved. |
| `RingTimeout` | `TimeSpan?` | How long Twilio lets the call ring, whole seconds from 5 to 600; null for Twilio's default (60 s). |
| `StatusCallbackUrl` | `string?` | The public URL Twilio posts progress to (`initiated`, `ringing`, `answered`, `completed`), usually the `status` path. |

## TwilioOutboundCall

```csharp
public sealed record TwilioOutboundCall(string CallSid, string Status);
```

`CallSid` is the call's SID; once the call is answered it is the `AudioCall.Id`. `Status` is Twilio's status when the call was created, usually `queued`.

## TwilioCallStatus

```csharp
public sealed record TwilioCallStatus(string CallSid, string Status, string? Direction);
```

`Status` is `queued`, `initiated`, `ringing`, `in-progress`, `completed`, `busy`, `no-answer`, `canceled`, or `failed`. `Direction` is Twilio's, such as `inbound` or `outbound-api`, or null when absent.

## TwilioRestException

```csharp
public sealed class TwilioRestException(int status, int? code, string message) : Exception(message)
{
    public int Status { get; }
    public int? Code { get; }
}
```

A REST request Twilio refused. `Status` is the HTTP status code. `Code` is Twilio's error code, such as 21211 for an invalid number, or null when the response has none. `Message` is Twilio's message, or a description of the status.

## TwilioProtocol

```csharp
public sealed class TwilioProtocol : ICarrierProtocol
```

Twilio Media Streams messages: JSON text with base64 audio. `TwilioCarrier.CreateProtocol` creates one per media socket; use it directly only when you run a socket with `CarrierAudioCall.ReadStartAsync` and `Start` yourself.

| Direction | Messages |
| --- | --- |
| From Twilio | `connected`, `start`, `media`, `dtmf`, `mark`, `stop` |
| To Twilio | `media`, `mark`, `clear` |

| Member | Description |
| --- | --- |
| `ReservedParameterPrefix` | `"hpd_"`: the prefix of the stream parameters the package reserves. |
| `Carrier` | `"twilio"`. |
| `StreamSid` | The stream id from the start, or null before it. Every outbound message names it, so nothing can be written before the start is read; writing earlier throws `InvalidOperationException`. |
| `Read` | Decodes one message. A binary message, invalid JSON, a field of the wrong type, or a known event missing what it needs throws `CarrierProtocolException`. Unknown events return `None`. |
| `WriteMedia`, `TryWriteMark`, `TryWriteClear` | Write `media`, `mark`, and `clear`. |
| `TryWriteHangUp` | Returns false: Twilio ends calls through its REST API or when the stream closes. |

Reading details:

- `chunk`, `timestamp`, and `sequenceNumber` are accepted as JSON numbers or strings of digits.
- Media on any track other than `inbound` (or `inbound_track`) is ignored.
- The start's `customParameters` become `CustomParameters`, except `hpd_from`, `hpd_to`, and `hpd_direction`, which fill `From`, `To`, and `Direction`.
- The start's `mediaFormat` gives `MediaFormat`: `audio/x-mulaw` is PCMU, `audio/x-alaw` PCMA, and `audio/x-l16` `L16LittleEndian`, with its `sampleRate` and `channels`. Without a `mediaFormat`, PCMU at 8000 Hz, mono. Any other encoding throws `CarrierProtocolException`. `CarrierAudioCall` runs only mono PCMU or PCMA. The TwiML that `Connect` writes names no audio format.

Writing reuses one `Utf8JsonWriter`, so media in either direction allocates nothing in the steady state.

## Related

- [Answer A Phone Call](/getting-started/answer-a-phone-call): Twilio calls end to end.
- [Outbound Phone Calls](/guides/outbound-phone-calls): `DialAsync` and the status callback.
- [Carrier Security](/guides/carrier-security): signatures and the public URL.
- [CarrierCallEndpoint](/reference/carrier-call-endpoint): the `Carrier` base class and the endpoint.
