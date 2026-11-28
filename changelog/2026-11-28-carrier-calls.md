# Carrier Calls

On 2026-11-28 HPD-RealtimeMedia added phone calls through carriers, a Twilio provider, and a bridge that connects any two calls, and `AudioCallHost` gained a public `MaxCalls`. This entry lists what was added and what changed. It is for developers upgrading code written against the [Media Foundations](/changelog/2026-11-28-media-foundations) release. Nothing breaks.

## Why It Changed

**Phone calls did not reach the host.** A carrier such as Twilio answers a phone call on the phone network and sends its audio over a WebSocket, with its own webhooks and message format. Nothing turned that into an `AudioCall`, so a phone caller could not reach the handler that browser calls use. `HPD-Audio.Carriers` adds `CarrierAudioCall` and a framework-neutral `CarrierCallEndpoint`, and `HPD-Audio.Carriers.Twilio` adds Twilio, without the Twilio SDK.

**Connecting two calls was left to each app.** Joining a phone caller to a browser means converting 8 kHz mono to 48 kHz stereo and back, keeping the delay bounded as the two clocks drift, and ending both calls together. `HPD-Audio.Bridging` adds `AudioBridge`, which does that for any two calls.

**A webhook could not refuse politely.** A front end learned that the host was full only when admission failed, after the call was set up. A carrier webhook must answer busy before the media stream opens, so `AudioCallHost` exposes `MaxCalls` for front ends to compare with `ActiveCalls`.

## Changed

| Before | After |
| --- | --- |
| `AudioCallHost` had no public limit; `AudioCallHostOptions.MaxCalls` was read only by `AdmitAsync` | `AudioCallHost.MaxCalls` (`int?`) returns the configured limit. `AdmitAsync` still enforces it. |
| `HPD-RealtimeMedia` referenced `HPD-Audio.WebRTC`, `HPD-Media.Dtls.BouncyCastle`, and the Opus packages | It also references `HPD-Audio.Bridging`, which brings `HPD-Audio.Resampling`. |
| `HPD-RealtimeMedia.AspNetCore` referenced `HPD-Audio.Calls` and `HPD-Audio.WebRTC` | It also references `HPD-Audio.Carriers`, for `MapCarrierCalls`. |
| `HPD-Audio.Resampling` was referenced by no other package | `HPD-Audio.Carriers` and `HPD-Audio.Bridging` reference it, so `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore` bring it. |
| No call kind received DTMF | `CarrierAudioCall` publishes the caller's digits with `DtmfSource.Carrier`. No call kind sends digits. |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `CarrierAudioCall`, `CarrierAudioCallOptions`, `CarrierPlayoutOptions`, `CarrierAudioCallStatistics` | `HPD-Audio.Carriers` | A phone call over a carrier's media WebSocket: G.711 decoded to PCM at 8 kHz or a chosen `SampleRate`, timestamp-gap concealment, optional paced inbound playout, outbound pacing a set lead ahead of the carrier with mark correction, clear for barge-in, and DTMF from the caller. |
| `CarrierCallInfo`, `CarrierCallDirection` | `HPD-Audio.Carriers` | What the carrier says about a call when its stream starts. |
| `CarrierCallEndpoint`, `CarrierCallEndpointOptions`, `CarrierMediaGrant`, `CarrierCallsBuilder` | `HPD-Audio.Carriers` | Turns carrier webhooks and media sockets into calls in an `AudioCallHost`, with the public URL, single-use stream tokens bound to the call, the answer, and refusals. |
| `Carrier`, `ICarrierProtocol`, `CarrierEvent`, `CarrierEventKind`, `CarrierProtocolException`, `ICarrierCallControl` | `HPD-Audio.Carriers` | What a provider package implements for one carrier. |
| `CarrierHttpRequest`, `CarrierHttpResponse`, `CarrierIncomingCall`, `CarrierAnswer`, `CarrierRejectReason`, `CarrierSignatureMode`, `CarrierRejection`, `CarrierRejectionReason` | `HPD-Audio.Carriers` | The requests, answers, and refusals the endpoint and carriers exchange. |
| `TwilioCarrier`, `TwilioCarrierOptions`, `TwilioSignatureAlgorithm`, `TwilioProtocol`, `AddTwilio` | `HPD-Audio.Carriers.Twilio` | Twilio's webhook signatures (HMAC-SHA1 and SharedKey HMAC-SHA256), TwiML answers, Media Streams, the call-status callback, and REST hang-up. |
| `TwilioCarrier.DialAsync`, `TwilioDialRequest`, `TwilioOutboundCall`, `TwilioCallStatus`, `TwilioRestException` | `HPD-Audio.Carriers.Twilio` | Outbound calls that reach the host like incoming ones, and their progress. |
| `AudioBridge`, `AudioBridgeOptions`, `AudioBridgeDtmf`, `AudioBridgeStatistics` | `HPD-Audio.Bridging` | Connects two calls of any kind, with resampling, channel mixing, a latency guard, DTMF forwarding, and hang-up together. |
| `MapCarrierCalls`, `CarrierCallEndpointRouteBuilderExtensions` | `HPD-RealtimeMedia.AspNetCore` | Maps each carrier's webhook, media WebSocket, and extra webhook paths under one pattern, excluded from the OpenAPI document. |
| `AudioCallHost.MaxCalls` | `HPD-Audio.Calls` | The configured call limit, or null. |

## Move Code Across

**Existing code.** Nothing to change: no type was renamed or removed, and the signaling contract is still `2.1.0`.

**A reference to `HPD-Audio.Resampling`.** Keep it or remove it. A project that references `HPD-RealtimeMedia` or `HPD-RealtimeMedia.AspNetCore` gets the package through them.

**A front end of your own that refused calls by catching `Busy` from `AdmitAsync`.** It still works. To refuse before setting anything up, compare `calls.ActiveCalls` with `calls.MaxCalls` first.

**Phone calls.** Add the provider package and map the carrier:

```bash
dotnet add package HPD-Audio.Carriers.Twilio
```

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

await using var calls = new AudioCallHost((call, ct) => call.WaitForEndAsync(ct));

app.UseWebSockets();
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = "https://example.ngrok.app";
    carriers.AddTwilio(new()
    {
        AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
        AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!
    });
});
app.Run();
```

## Next

- [Answer A Phone Call](/getting-started/answer-a-phone-call): a Twilio call end to end.
- [Bridge Calls](/guides/bridge-calls): a phone caller connected to a browser.
- [Carrier Security](/guides/carrier-security): signatures, the public URL, and stream tokens.
