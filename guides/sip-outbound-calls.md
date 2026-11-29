# Place SIP Calls

This guide dials phone numbers and SIP addresses through a trunk with `SipEndpoint.PlaceCallAsync`, sets the caller ID, and reads why a call did not connect. It is for developers whose app calls people over SIP: callbacks, reminders, and voice agents that phone out.

## When To Use This

Use `PlaceCallAsync` when your server starts the call and your provider or PBX takes calls over SIP. The method returns the `SipAudioCall` at once, already admitted to your `AudioCallHost`, so the same handler runs it as runs incoming calls, with `Direction` `Outbound`. The caller of `PlaceCallAsync` watches the outcome; the handler drives the conversation.

Set up the endpoint as [Answer SIP Calls](/guides/sip-calls) does. For calls through a carrier's REST API and webhook instead, see [Outbound Phone Calls](/guides/outbound-phone-calls).

## Dial Through A Trunk

An outbound trunk says where calls go (`Address`), how (`Transport`), with which credentials, and which caller IDs it may present:

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using HPD.Media.Sip;
using HPD.RealtimeMedia;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    try
    {
        await call.WaitForConnectedAsync(ct);
        Console.WriteLine($"{call.Direction} call {call.Id} connected");
        await call.WaitForEndAsync(ct);
    }
    catch (AudioCallException)
    {
        // The dialer reports the outcome.
    }
});

await using var sip = new SipEndpoint(calls, new SipEndpointOptions
{
    Listeners = [new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }],
    Calls = RealtimeMediaDefaults.Sip,
    Trunks =
    [
        new SipTrunk
        {
            Name = "provider",
            Outbound = new SipOutboundTrunk
            {
                Address = "example.pstn.provider.test",
                Transport = SipTransportProtocol.Tcp,
                Credentials = new SipCredentials { UserName = "app", Password = "secret" },
                Numbers = ["+15551230000"],
                MaxCallsPerSecond = 1
            }
        }
    ]
});
await sip.StartAsync();

SipAudioCall placed = await sip.PlaceCallAsync(new SipDialRequest { To = "+15557654321" });
try
{
    await placed.WaitForConnectedAsync();
    Console.WriteLine("Answered");
    await placed.WaitForEndAsync();
}
catch (AudioCallException ex)
{
    Console.WriteLine($"Not connected: {ex.Reason} ({placed.Termination?.StatusCode})");
}
```

The INVITE goes to `sip:+15557654321@example.pstn.provider.test;transport=tcp`, with `From: <sip:+15551230000@example.pstn.provider.test>` and the To equal to the Request-URI without its parameters. The number is written in the trunk's `NumberFormat`: `E164WithPlus` by default, `E164` for providers that expect no plus, `AsDialed` for PBX extensions and dial plans. `UserEqualsPhone` adds `;user=phone`. A 401 or 407 challenge is answered with `Credentials`.

`Trunk` in the request names the trunk; when it is null, the endpoint uses its only trunk that can place calls (one with an `Outbound` or `Registration` part). A target that is a `sip:` or `sips:` URI, such as `sip:1001@pbx.example.com`, is used as given, with the trunk supplying routing, credentials, and limits. With no trunk at all, a SIP URI is called directly, routed by RFC 3263 to its host; a number needs a trunk, or `PlaceCallAsync` throws `ArgumentException`.

## Follow The Call

Before it connects, the call is `Connecting`, and `Progress` says how far it got:

| `SipCallProgress` | Meaning |
| --- | --- |
| `Trying` | The INVITE is sent; nothing beyond 100 Trying has arrived. |
| `Ringing` | 180, or 183 without SDP: the called party is alerted. |
| `EarlyMedia` | 183 (or 180) with SDP: `InboundAudio` carries ringback or an announcement. |

`ReadProgressAsync` streams the changes, starting with the current value:

```csharp
using HPD.Audio.Sip;

public static class ProgressLog
{
    public static async Task PrintAsync(SipAudioCall call)
    {
        await foreach (SipCallProgress progress in call.ReadProgressAsync())
        {
            Console.WriteLine($"{call.Id}: {progress}");
        }
    }
}
```

Your own audio is held back until the 200 OK: frames written to `OutboundAudio` during early media are dropped, so the called party never hears the application before answering. DTMF that arrives during early media is published, so an IVR prompt before the answer can be read. When the INVITE forks, the first early dialog with SDP owns early media, and the dialog that answers wins.

## Caller ID And Headers

| `SipDialRequest` | Default | Effect |
| --- | --- | --- |
| `To` | required | A number (`+15557654321`, `tel:+1-555-765-4321`) or a `sip:`/`sips:` URI. |
| `Trunk` | null | The trunk's name; null for the only trunk that can place calls. |
| `From` | null | The caller ID. It must be one of the trunk's `Numbers` when the trunk lists any; null uses the first. |
| `DisplayName` | null | The From display name. Null sends none, so the network can supply a caller name. |
| `AssertIdentity` | false | Adds `P-Asserted-Identity` (RFC 3325); for trunks that trust you. |
| `Anonymous` | false | Sends `From: "Anonymous" <sip:anonymous@anonymous.invalid>` and `Privacy: id` (RFC 3323). |
| `Headers` | empty | Extra headers after the trunk's `Headers`; a header in both takes the request's value. |
| `RingingTimeout` | null | How long to wait for the answer; null uses the endpoint's `RingingTimeout` (60 s). |
| `DigitsAfterAnswer` | null | RFC 4733 digits sent once the call connects: `0`-`9`, `*`, `#`, `A`-`D`, and `w` for a 0.5 s pause. |
| `Id` | null | The call id; null for a new `sip-` id. |

Headers the SIP stack writes itself are refused with `ArgumentException`: Via, From, To, Call-ID, CSeq, Contact, Route, Record-Route, Max-Forwards, Authorization, Proxy-Authorization, every `Content-` header, and their compact forms. `SipOutboundTrunk.IsReservedHeader` tells you which.

This request reaches an extension behind an auto attendant:

```csharp
using HPD.Audio.Sip;

public static class Dialing
{
    public static ValueTask<SipAudioCall> CallExtensionAsync(SipEndpoint sip) =>
        sip.PlaceCallAsync(new SipDialRequest
        {
            To = "+15557654321",
            DisplayName = "Support",
            DigitsAfterAnswer = "ww204#",
            Headers = new Dictionary<string, string> { ["X-Campaign"] = "renewals" },
            RingingTimeout = TimeSpan.FromSeconds(30)
        });
}
```

## Outcomes

`WaitForConnectedAsync` throws an `AudioCallException` whose `Reason` says why the call did not connect, and the call ends `Failed` with the same `Failure`. A Q.850 cause in the response's `Reason` header (other than 16) decides over the status code:

| Final response | Q.850 cause | `AudioCallFailure` | Wire name |
| --- | --- | --- | --- |
| 486, 600 | 17 | `RemoteBusy` | `remote_busy` |
| 408, 480; nobody answered within the ringing timeout | 18, 19, 20, 31 | `NoAnswer` | `no_answer` |
| 603, 403, other 6xx | 21 | `Declined` | `declined` |
| 404, 410, 484, 485, 604 | 1, 2, 3, 22, 28 | `NotFound` | `not_found` |
| 401, 407 after the credentials were tried | | `AuthenticationFailed` | `authentication_failed` |
| 488, 606, 415, 406 | 65, 79, 88 | `NotAcceptable` | `not_acceptable` |
| 5xx, other 4xx, a redirect not followed, no response, a transport failure | any other | `Unreachable` | `unreachable` |

A provider's capacity rejection is never `RemoteBusy`: a 503 is `Unreachable` whatever its text, and so is a 486 or 403 that carries a capacity marker the endpoint knows (Twilio's `X-Twilio-Error` or a reason phrase that reports a limit, Telnyx's `D` codes). The exact outcome stays on `SipAudioCall.Termination`: the status code, the `Reason` with its cause, the response, and which side ended the session.

Some failures happen before the INVITE, and `PlaceCallAsync` itself throws:

| Exception | When |
| --- | --- |
| `ArgumentException` | No target, a reserved header, malformed digits, a caller ID the trunk does not list, an unknown trunk, or a number with no trunk. |
| `AudioCallException` with `Busy` | The trunk is at `MaxConcurrentCalls`, its next calls-per-second slot is further away than `CallsPerSecondWait` (10 s by default), no RTP port pair is free, or the host is full. |
| `AudioCallException` with `NotAcceptable` | The call options require SRTP and the signaling is not TLS (see [Encryption](#encryption)). |
| `AudioCallException` with `InvalidState` | The call id is in use. |

Along the way the call retries what can be retried: a challenge with the trunk's credentials, a 422 with the peer's minimum session interval, a 3xx up to three times when the Contact is a `sip:` or `sips:` URI (`FollowRedirects`, true by default), and a 488 to a best-effort SRTP offer once without crypto. When the ringing timeout passes, the endpoint sends CANCEL and the call fails with `no_answer`. Hanging up an unanswered call sends CANCEL and ends it `HungUp`.

## Encryption

`SipAudioCallOptions.Encryption` is `SipMediaEncryption.Off` by default: plain RTP, which every trunk and PBX accepts. `BestEffort` offers SDES keys in an `RTP/AVP` offer and retries without them after a 488; `Required` offers `RTP/SAVP` and never retries. SDES keys travel in the SDP, so both apply only over TLS signaling (a `sips:` target, `;transport=tls`, or a TLS transport) unless `AllowKeysOverInsecureSignaling` is set. Without TLS, `BestEffort` sends plain RTP and `Required` fails with `not_acceptable` before anything is sent. [SRTP With SDES](/guides/srtp-sdes) covers the keys.

## Hosting In ASP.NET Core

`AddSipEndpoint` registers an endpoint that starts with the application and stops with it. It runs calls through the `AudioCallHost` singleton you register:

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using HPD.Media.Sip;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton(new AudioCallHost(async (call, ct) =>
{
    await call.WaitForEndAsync(ct);
}));
builder.Services.AddSipEndpoint(_ => new SipEndpointOptions
{
    Listeners = [new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }],
    Calls = RealtimeMediaDefaults.Sip,
    Trunks = [new SipTrunk { Name = "pbx", Outbound = new SipOutboundTrunk { Address = "pbx.example.com", NumberFormat = SipNumberFormat.AsDialed } }]
});
var app = builder.Build();

// Protect this route in a real app: anyone who can reach it can place calls through your trunk.
app.MapPost("/dial", async (string to, SipEndpoint sip) =>
{
    SipAudioCall call = await sip.PlaceCallAsync(new SipDialRequest { To = to });
    return Results.Ok(new { call.Id });
});
app.Run();
```

Each `AddSipEndpoint` call adds another endpoint on the same host; `GetServices<SipEndpoint>()` returns them all. Invalid options throw when the endpoint is first resolved, at the latest when the application starts. When the application stops, the endpoint ends its calls with `HostStopped` and unregisters its trunks.

## Pitfalls

### The Provider Answers 403

Providers refuse a caller ID the account does not own or has not verified. List the numbers you may present in the trunk's `Numbers`; a `From` outside the list throws `ArgumentException` before any INVITE.

### Calls Fail With Busy At Once

The trunk's limiter refused the call: `MaxConcurrentCalls` reached, or `MaxCallsPerSecond` would make it wait longer than `CallsPerSecondWait`. `SipEndpoint.Trunks` shows each trunk's active, waiting, and refused calls.

### Unreachable Without A Response

The endpoint could not deliver the INVITE: the host did not resolve, nothing answered on the transport, or a TLS handshake failed. Check `Address` and `Transport`, and that the provider allows your address.

## Next

- [Answer SIP Calls](/guides/sip-calls): incoming calls, trunk matching, and the decision hook.
- [SIP Transfer And Hold](/guides/sip-transfer-and-hold): what to do with a connected call.
- [Failure Reasons](/reference/failure-reasons): every reason and its HTTP status.
- [SIP Trunks](/reference/sip-trunks): every trunk option.
