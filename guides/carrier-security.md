# Carrier Security

This guide explains how a carrier endpoint decides which requests are really from your carrier: webhook signatures, the public URL they are checked against, the single-use tokens that bind a media socket to its call, and the media socket's own signature. It is for developers putting phone calls on a public server, behind a proxy, a tunnel, or several instances.

## When To Use This

Read this before you expose carrier routes to the internet, and when a carrier's requests get 403. The routes must be public, because the carrier calls them, so nothing but these checks keeps others out. Someone who could post a fake webhook could start calls on your server; someone who could open a media socket could hear a caller or speak to one.

`CarrierCallEndpoint` makes four checks, in this order:

```text:no-line-numbers
Carrier                                   CarrierCallEndpoint
-------                                   -------------------
POST {pattern}/twilio  (signed form) ---> 1. webhook signature over the
                                             public URL and the form
                    <------------------- answer: stream URL with a token
                                             bound to the CallSid
GET  .../media/{token} (WebSocket)   ---> 2. upgrade signature
                                          3. token: valid, unexpired,
                                             unused, this carrier
start message {callSid, accountSid}  ---> 4. same call as the token,
                                             same account
                                          admitted into the host
```

A failed webhook or upgrade check gets 403 with an empty body. A failed start check closes the socket with 1008 and admits nothing.

## Webhook Signatures

Twilio signs every webhook in its `X-Twilio-Signature` header. The signature is the Base64 of an HMAC over the full URL Twilio requested, followed by each form field's key and value, keys in ordinal order, with no separators. `TwilioCarrier.ValidateWebhook` recomputes it and compares the two in constant time.

The key and algorithm depend on how the account signs:

| The webhook carries | Key | Algorithm |
| --- | --- | --- |
| No `X-Twilio-Webhooks-Signature-Settings` header | `AuthToken` | HMAC-SHA1 |
| `X-Twilio-Webhooks-Signature-Settings` | `WebhookSharedKeySecret` | The header's `algorithm`: `HMAC_SHA256`, or `HMAC_SHA1` when it names that or none |

A webhook with the settings header is refused when `WebhookSharedKeySecret` is not set, or when the header names any other algorithm. Set the secret when your account signs webhooks with a SharedKey:

```csharp
using HPD.Audio.Carriers.Twilio;

var options = new TwilioCarrierOptions
{
    AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
    AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!,
    WebhookSharedKeySecret = Environment.GetEnvironmentVariable("TWILIO_WEBHOOK_SECRET")
};
```

The URL is tried as received, then once more with its explicit port removed, or with the scheme's default port added (443 for `https` and `wss`, 80 otherwise). A port difference between the URL Twilio signed and the URL you configured does not fail the check; any other difference does.

A form that repeats a key is not a valid form, so the endpoint answers it with 400 before any signature check. `TwilioCarrier.ComputeSignature` and `ValidateSignature` are public, for checking a signature by hand or signing requests in your own tests.

`ValidateWebhookSignatures = false` turns the check off. Use it only for local tests against a fake carrier; with it off, anyone who can reach the route can start a call.

## The Public URL

The signature covers the URL Twilio requested, byte for byte. Your server must check it against that same URL, which is often not the URL the request arrived with:

- A tunnel or a TLS-terminating proxy receives `https://example.ngrok.app/phone/twilio` and forwards `http://localhost:5211/phone/twilio`.
- A proxy can change the host, the port, or strip a path prefix.

Set `PublicBaseUrl` to the address the carrier calls:

```text:no-line-numbers
received:        http://localhost:5211/phone/twilio?x=1
PublicBaseUrl:   https://example.ngrok.app
checked against: https://example.ngrok.app/phone/twilio?x=1
```

The endpoint replaces the scheme and host of each request's URL with `PublicBaseUrl` and keeps the path and query as received. A base with a path, such as `https://example.com/voice`, goes in front of the received path, which suits a proxy that strips `/voice`. The base must be an absolute `http` or `https` URL without a query.

The same value builds the stream URL in the webhook's answer: `wss://` for an `https` base and `ws://` for `http`, then the webhook path, `/media/`, and the token. The media socket's upgrade is checked against that URL too.

Without `PublicBaseUrl`, the URL comes from the request as received. The carrier routes `MapAudioCalls` maps rebuild it from the scheme, host, path base, path, and raw query, so it matches the public URL only when ASP.NET Core's forwarded headers middleware restores the scheme and host from a proxy you trust:

```csharp
using HPD.Audio.Calls;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);
builder.Services.Configure<ForwardedHeadersOptions>(forwarded =>
{
    forwarded.ForwardedHeaders = ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
    // Add your proxy to forwarded.KnownProxies; by default only loopback proxies are trusted.
});
builder.Services.AddAudioCalls((AudioCall call, CancellationToken ct) => call.WaitForEndAsync(ct))
    .AddTwilio(builder.Configuration.GetSection("Twilio")); // AccountSid and AuthToken, no PublicBaseUrl

var app = builder.Build();
app.UseForwardedHeaders();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

When `ForwardedHeadersOptions` forward both the scheme and the host, request URLs count as public and the startup warning about a missing `PublicBaseUrl` (event 4002) is not logged. When your proxy restores them another way, set `RequestUrlIsPublic` in `AddCarriers`.

Prefer `PublicBaseUrl` when you know the address. It does not depend on headers, and a header from an untrusted client cannot change it.

## Tunnels And TLS Termination

During development a tunnel gives your machine a public HTTPS address. Three things follow from how tunnels work:

- **TLS ends at the tunnel.** Your server sees plain HTTP, so set `PublicBaseUrl` to the tunnel's `https` address.
- **The address can change.** Many tunnels give a new address on each start. Update `PublicBaseUrl` and the number's webhook together, or the next webhook gets 403.
- **WebSockets must pass.** The media stream is a WebSocket upgrade on the same address. A tunnel or proxy that does not forward upgrades breaks every call after the webhook.

In production, a load balancer or reverse proxy usually ends TLS the same way. The same rules apply.

## Stream Tokens

The webhook's answer tells the carrier where to open the media socket. That URL carries a token in its path:

```text:no-line-numbers
wss://example.ngrok.app/phone/twilio/media/AQAAAABn...
```

The token travels in the path because carriers drop query strings from stream URLs. It is:

- **Bound to the call.** It holds the `CallSid` from the webhook. The stream's start message must name the same call, and the carrier's `Matches` checks that the stream belongs to your account; otherwise the socket closes with 1008 and nothing is admitted.
- **Single use.** A second socket with the same token gets 403.
- **Short-lived.** It expires `TokenLifetime` after the webhook answers, 60 seconds by default.
- **Signed per carrier.** A truncated HMAC-SHA256 with a key derived from `TokenKey` and the carrier's name, so a token for one carrier is invalid for another. Lengths are strict and the MAC is compared in constant time.

### Tokens Across Instances

By default each endpoint signs tokens with 32 random bytes, and remembers the tokens it has seen. Both stay inside one process:

- **Another instance cannot read the token.** With several instances behind a load balancer, the webhook and the media socket can reach different ones. Set the same `TokenKey`, at least 32 bytes, on every instance.
- **A restart forgets the key.** Tokens minted before a restart fail after it. Their calls were lost with the process anyway.
- **Single use is per process.** Each instance remembers only the tokens it consumed, until they expire. With a shared key, one token could open one socket on each instance within its lifetime. The token's short life limits this; route a call's webhook and socket to one instance if you need strict single use.

When another instance minted the token, the receiving instance has not seen the webhook, so it checks the stream against the token's call id and the carrier account only.

Set the key, the public address, and a shorter lifetime in the `Twilio` section:

```json
{
  "Twilio": {
    "AccountSid": "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "PublicBaseUrl": "https://calls.example.com",
    "TokenLifetime": "00:00:30"
  }
}
```

Keep `AuthToken` and `TokenKey`, the key in Base64, in your secret store, such as `Twilio__TokenKey` in the environment. Without a `TokenKey`, the endpoint logs a startup warning (event 4001). See [Configuration](/guides/configuration#keep-secrets-out-of-files).

Generate the key once, for example with `openssl rand -base64 32`, and store it with your other secrets.

Tokens appear in access logs, as part of the request path. Their single use and short life limit what a leaked token is worth.

## Media Socket Signatures

Besides the token, Twilio signs the media socket's upgrade request. `TwilioCarrier` checks `X-Twilio-Signature` on the upgrade over its `wss` URL with no form fields, with the same key rules as a webhook. `MediaSocketSignature` sets how strictly:

| `CarrierSignatureMode` | Effect |
| --- | --- |
| `Required` (default) | The upgrade must carry a valid signature. |
| `IfPresent` | A signature, when present, must be valid; an upgrade without one is accepted. |
| `Off` | The upgrade's signature is not checked. |

The token is always required, whatever the mode. Whether Twilio signs the upgrade of a real call is not verified; if media sockets get 403 with `InvalidMediaSignature` while webhooks pass, set `MediaSocketSignature = CarrierSignatureMode.IfPresent`.

## Phone Numbers Stay Out Of URLs

URLs end up in access logs, proxy logs, and tunnel dashboards. The caller's and the called number are personal data, so `TwilioCarrier` keeps them out of every URL it builds. The webhook's answer passes them as stream parameters, `hpd_from`, `hpd_to`, and `hpd_direction`, which Twilio sends back inside the stream's start message. They fill `CarrierCallInfo.From`, `To`, and `Direction`, and never appear in `CustomParameters`.

The stream URL holds only the carrier name and the token. Keep your own values the same way: pass ids through `CarrierAnswer.Connect(parameters)` or `TwilioDialRequest.Parameters`, not names or numbers. Dial parameters go into the webhook URL's query.

## Empty 403s

Every signature and token failure gets 403 with no body. A client probing your routes learns nothing about which check failed. To see why your own carrier's requests fail, read the log: each refusal is logged at Warning under `HPD.Audio.Carriers.CarrierCallEndpoint` with the carrier, the reason, and the call id (event 4010; a full host is event 4011, and your own `Answer` refusing a call is event 4012 at Debug). Every refusal is also counted on `hpd.carrier.webhooks.rejected`, tagged with the reason; see [Observability](/guides/observability).

To act on refusals in code, set `Rejected` through `AddCarriers`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls((AudioCall call, CancellationToken ct) => call.WaitForEndAsync(ct))
    .AddTwilio(builder.Configuration.GetSection("Twilio"))
    .AddCarriers(carriers => carriers.Rejected = rejection =>
    {
        if (rejection.Reason == CarrierRejectionReason.InvalidSignature)
        {
            Console.WriteLine($"Check PublicBaseUrl and AuthToken: a {rejection.Carrier} webhook failed its signature.");
        }
    });

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

`Rejected` gets a `CarrierRejection` for every refused request or call. An exception it throws is ignored, so it never changes the response.

| `Reason` | Response | Likely cause |
| --- | --- | --- |
| `InvalidSignature` | 403 on a webhook | `PublicBaseUrl` or the forwarded headers do not give the URL the carrier called; wrong `AuthToken`; a SharedKey webhook without `WebhookSharedKeySecret`. |
| `InvalidToken` | 403 on the upgrade | The token expired, was used, was minted for another carrier, or was signed with another key (another instance or a restart). |
| `InvalidMediaSignature` | 403 on the upgrade | The upgrade's URL differs from the stream URL, or the upgrade is unsigned under `Required`. |
| `CallMismatch` | Socket closed with 1008 | The stream started for another call or account than its token's, or the call already has a stream. |
| `NoStart` | Socket closed with 1008 | No valid start message within `StartTimeout` (10 s by default). |
| `Busy` | The carrier's busy reject, or socket closed with 1013 | The host was at `MaxCalls`. A call refused at the socket is also ended through the carrier's API. |
| `Rejected` | The carrier's reject | Your `Answer` refused the call. |

## Credentials

`TwilioCarrier` needs the account's Auth Token in every case: it keys the webhook and upgrade signatures. REST requests, to hang up and to dial, authenticate with the Account SID and Auth Token, or with an API key when `ApiKeySid` and `ApiKeySecret` are both set. Keep all of them out of source control: read them from environment variables or your secret store.

## Pitfalls

- **Authorization on carrier routes.** A carrier cannot send your app's credentials, so the carrier routes allow anonymous callers and conventions on the group `MapAudioCalls` returns, such as `RequireAuthorization`, never reach them. A fallback authorization policy or middleware of your own that demands a signed-in user makes every webhook fail; the signatures are the authorization.
- **A trailing difference in the URL.** `https://example.ngrok.app/` and `https://example.ngrok.app` give the same result, since the trailing `/` of the base is trimmed, but a different host, scheme, or path does not. Copy the webhook URL from one place into both the console and `PublicBaseUrl`.
- **Signatures off in production.** `ValidateWebhookSignatures = false` and `MediaSocketSignature = Off` leave only the token. Use them only against a fake carrier.
- **Logging full request URLs.** Webhook URLs are safe to log, and stream URLs hold a short-lived token. Do not add numbers to either.

## Next

- [Answer A Phone Call](/getting-started/answer-a-phone-call): a working server to apply this to.
- [CarrierCallEndpoint](/reference/carrier-call-endpoint): the options, refusals, and routes in full.
- [TwilioCarrier](/reference/twilio-carrier): the signature methods and options.
- [ASP.NET Core](/guides/aspnet-core#what-mapaudiocalls-maps): the carrier routes `MapAudioCalls` maps, and the WebSocket middleware.
