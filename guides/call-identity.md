# Call Identity

This guide reads who a call is from and to, and the route it came on, the same way on every route: `From`, `To`, and `Route`. It covers what each route fills in, how to identify a browser caller, privacy, and logging. It is for developers who greet callers by name, look up accounts, or route calls by number.

## When To Use This

Every `AudioCall` has three identity members, set when the call is created and fixed for its life:

| Member | Type | What it is |
| --- | --- | --- |
| `From` | `AudioCallParty?` | The caller, whatever the direction: the remote party of an incoming call, this side's caller ID on a placed call. |
| `To` | `AudioCallParty?` | The called party. |
| `Route` | `string` | `webrtc`, `twilio`, `sip:` and a trunk name, `sip` for a SIP call without a trunk, or a LiveKit route's name (`livekit` by default). |

Read them without casting. Cast to `SipAudioCall` or `CarrierAudioCall` only for route-specific detail, in `Info`: Diversion and History-Info on SIP, custom parameters on a carrier.

## The Party

`AudioCallParty` holds what the route knows about one side. Every member is optional:

| Member | Holds |
| --- | --- |
| `Number` | The phone number in E.164 form with its plus, such as `+15551234567`. |
| `Uri` | A URI, such as `sip:alice@example.com`, or a carrier's address that is not a number, such as `client:alice`. |
| `DisplayName` | A display name. |
| `UserId` | An application identity, such as the authenticated user of a browser call. |

`ToString()` returns the most specific of them: `Number`, then `Uri`, `UserId`, `DisplayName`, else `unknown`. To parse or compare numbers yourself, `PhoneNumber` in `HPD.Audio.Calls` reads international, national, and `tel:` forms, and `Matches` compares two numbers by digits.

## What Each Route Fills In

| Route | `From` | `To` |
| --- | --- | --- |
| `webrtc` | What `IdentifyCaller` returns; null without it. | Null. |
| `twilio`, incoming | Twilio's `From`: `Number` when it is a phone number, else `Uri` with Twilio's text. | Twilio's `To`, the same way. |
| `twilio`, placed | The caller ID. | The number dialed. |
| `sip:<trunk>` or `sip` | `Number` from the caller's number, `Uri` from the From URI, `DisplayName` from the From display name. | `Number` from the called number, `Uri` from the Request-URI, `DisplayName` from the To display name. |
| `livekit`, a participant in a room | The participant: `UserId` its identity, `DisplayName` its name, and for a SIP participant `Number` from its `sip.phoneNumber` attribute. | This side: `UserId` its identity, `Uri` `livekit:{room}`, and for a SIP participant `Number` from `sip.trunkPhoneNumber`. |
| `livekit`, placed through LiveKit SIP | This side: `UserId` its identity, `Uri` `livekit:{room}`, `Number` the caller number the request or the route sets (null for the trunk's own number). | `UserId` the SIP participant's identity, `sip-{call id}`, and `Number` the number dialed. |

On LiveKit, a number that is not E.164 leaves `Number` null. On SIP, a national number becomes E.164 with the trunk's `DefaultCountryCode`; a number that cannot be made E.164 leaves `Number` null, and the URI still holds it. When the trunk sets `TrustIdentity` and the INVITE carries `P-Asserted-Identity`, the asserted identity wins over the From. When the caller asked for privacy, `From` has no number or URI, only `DisplayName = "Anonymous"`; `SipAudioCall.Info.IsPrivate` is true. A trusted trunk's asserted number stays in `Info.CallerNumber` for applications that may see it.

A SIP call that was transferred to you is a new call with its own identity.

## Identify Browser Callers

WebRTC signaling carries no identity, so the application supplies it. `IdentifyCaller` on `AddWebRtc` runs on each offer request, before the call is admitted, and its result is the call's `From`:

```csharp
using System.Security.Claims;
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAuthentication().AddCookie();
builder.Services.AddAuthorization();
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    string who = call.Route switch
    {
        "webrtc" => $"user {call.From?.UserId}",
        "twilio" => $"phone {call.From?.Number ?? call.From?.Uri}",
        _ when call.Route.StartsWith("sip", StringComparison.Ordinal) => $"{call.From?.DisplayName} <{call.From?.Uri}>",
        _ => "unknown"
    };
    Console.WriteLine($"{call.Direction} call {call.Id} on {call.Route} from {who}");

    if (call is SipAudioCall { Info.IsPrivate: true })
    {
        Console.WriteLine("The caller asked for privacy.");
    }

    await call.WaitForEndAsync(ct);
})
.AddWebRtc(options => options with
{
    // Runs on each offer request, before the call is admitted.
    IdentifyCaller = context => new AudioCallParty
    {
        UserId = context.User.FindFirstValue(ClaimTypes.NameIdentifier),
        DisplayName = context.User.Identity?.Name
    }
})
.AddTwilio(builder.Configuration.GetSection("Twilio"))
.AddSip(builder.Configuration.GetSection("Sip"));

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.UseWebSockets();
app.MapAudioCalls().RequireAuthorization(); // the WebRTC routes only; carrier webhooks stay signature-checked
app.Run();
```

Renegotiations keep the call's identity. `RequireAuthorization` on `MapAudioCalls` applies to the WebRTC routes only; carrier webhooks stay anonymous and are checked by signature.

## Privacy And Logging

Numbers and URIs identify people, so the library keeps them out of production logs and metrics:

- Library log lines name callers and called parties only at Debug and below. Set `LogCallerIdentity` to `true` in the `Sip` or `Twilio` section to include them at Information.
- Metric tags never hold call ids, numbers, or addresses. `route` holds trunk names, which come from configuration.
- Health check data holds counts only.

Your own logs are yours to decide. `log.LogInformation("Call from {From}", call.From)` writes the caller's number into your logs; log `call.Route` and `call.Id` instead when that matters. See [Observability](/guides/observability).

## Pitfalls

### From Is Null On A Browser Call

Set `IdentifyCaller`. Without it the call knows nothing about the browser user.

### Number Is Null On A SIP Call

The caller's number is national and the trunk has no `DefaultCountryCode`, or the caller asked for privacy. Read `Uri`, or set `DefaultCountryCode` on the trunk.

### A Placed Call's From Is Your Own Number

`From` is the caller, and on a call you placed the caller is you. The party you called is `To`.

## Next

- [Answer SIP Calls](/guides/sip-calls): trunks, `TrustIdentity`, and `DefaultCountryCode`.
- [Observability](/guides/observability): logs, metrics, and traces.
- [AudioCall](/reference/audio-call): every member of the call.
