# Place SIP Calls

This guide dials phone numbers and SIP addresses through a SIP trunk, sets the caller ID, and reads why a call did not connect. It is for developers whose app calls people over SIP: callbacks, reminders, and voice agents that phone out.

## When To Use This

Use it when your server starts the call and your provider or PBX takes calls over SIP. `IAudioCallDialer.DialAsync` returns the call at once, already admitted, so the same handler runs it as runs incoming calls, with `Direction` `Outbound`, once the called party answers. The code that dials watches the outcome; the handler drives the conversation.

Set up the endpoint as [Answer SIP Calls](/guides/sip-calls) does. For calls through a carrier's REST API instead, see [Outbound Phone Calls](/guides/outbound-phone-calls); the dialer is the same.

## Configure An Outbound Trunk

A trunk's outbound keys say where calls go (`Address`), how (`Transport`), with which credentials, and which caller IDs it may present:

```json
{
  "Sip": {
    "Listen": "0.0.0.0:5060",
    "PublicAddress": "203.0.113.10",
    "Media": { "Ports": "10000-20000" },
    "Trunks": [
      {
        "Name": "provider",
        "Address": "example.pstn.provider.test",
        "Transport": "Tcp",
        "UserName": "app",
        "Numbers": [ "+15551230000" ],
        "MaxCallsPerSecond": 1
      }
    ]
  }
}
```

The password goes in `Sip:Trunks:0:Password`. For Twilio Elastic SIP Trunking and Telnyx, a [preset](/guides/sip-trunk-providers) fills these keys.

## Dial A Number

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // Runs once the called party answers.
    Console.WriteLine($"{call.Direction} call {call.Id} to {call.To} connected");
    await call.WaitForEndAsync(ct);
})
.AddSip(builder.Configuration.GetSection("Sip"));

using IHost host = builder.Build();
await host.StartAsync();

IAudioCallDialer dialer = host.Services.GetRequiredService<IAudioCallDialer>();
AudioCall call = await dialer.DialAsync(new AudioCallDialRequest { To = "+15557654321", Route = "sip:provider" });
try
{
    await call.WaitForConnectedAsync();
    await call.WaitForEndAsync();
}
catch (AudioCallException ex)
{
    Console.WriteLine($"Not connected: {ex.Reason} ({((SipAudioCall)call).Termination?.StatusCode})");
}

await host.StopAsync();
```

The INVITE goes to `sip:+15557654321@example.pstn.provider.test;transport=tcp`, with `From: <sip:+15551230000@example.pstn.provider.test>` and the To equal to the Request-URI without its parameters. A 401 or 407 challenge is answered with the trunk's credentials. The number is written in the trunk's `NumberFormat`: `E164WithPlus` by default, `E164` for providers that expect no plus, `AsDialed` for PBX extensions and dial plans. `UserEqualsPhone` adds `;user=phone`.

The route of a trunk is `sip:` and its name. With one route that can dial, `Route` can be null. A target that is a `sip:` or `sips:` URI, such as `sip:1001@pbx.example.com`, is used as given, with the trunk supplying routing, credentials, and limits. When the endpoint does not have exactly one trunk that can place calls, the route `sip` calls a SIP URI directly, routed by RFC 3263 to its host; a number needs a trunk.

`AudioCallDialRequest` maps onto SIP as follows:

| Member | Effect on SIP |
| --- | --- |
| `To` | A number (`+15557654321`, `tel:+1-555-765-4321`) or a `sip:`/`sips:` URI. |
| `From` | The caller ID. It must be one of the trunk's `Numbers` when the trunk lists any; null uses the first. |
| `RingingTimeout` | How long to wait for the answer; null uses the endpoint's `RingingTimeout` (60 s). |
| `DigitsAfterAnswer` | RFC 4733 digits sent once the call connects: `0`-`9`, `*`, `#`, `A`-`D`, and `w` for a 0.5 s pause. |
| `Parameters` | INVITE headers. A key that starts with `X-` is the header name; any other key gets the `X-` prefix, so `customerId` travels as `X-customerId`. |
| `Id` | The call id; null for a new one. |

## SIP-Only Options

`SipEndpoint.PlaceCallAsync` takes a `SipDialRequest` with what only SIP has: a display name, an asserted identity, anonymity, and any header. Resolve the endpoint by its name:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using Microsoft.Extensions.DependencyInjection;

public static class Dialing
{
    public static ValueTask<SipAudioCall> CallSupportAsync(IServiceProvider services)
    {
        SipEndpoint sip = services.GetRequiredKeyedService<SipEndpoint>("sip");
        return sip.PlaceCallAsync(new SipDialRequest
        {
            To = "+15557654321",
            Trunk = "provider",
            DisplayName = "Support",
            AssertIdentity = true,
            DigitsAfterAnswer = "ww204#",
            Headers = new Dictionary<string, string> { ["X-Campaign"] = "renewals" },
            RingingTimeout = TimeSpan.FromSeconds(30)
        });
    }
}
```

| `SipDialRequest` | Default | Effect |
| --- | --- | --- |
| `Trunk` | null | The trunk's name; null for the only trunk that can place calls. |
| `DisplayName` | null | The From display name. Null sends none, so the network can supply a caller name. |
| `AssertIdentity` | false | Adds `P-Asserted-Identity` (RFC 3325); for trunks that trust you. |
| `Anonymous` | false | Sends `From: "Anonymous" <sip:anonymous@anonymous.invalid>` and `Privacy: id` (RFC 3323). |
| `Headers` | empty | Extra headers after the trunk's `Headers`. |

Headers the SIP stack writes itself are refused with `ArgumentException`: Via, From, To, Call-ID, CSeq, Contact, Route, Record-Route, Max-Forwards, Authorization, Proxy-Authorization, every `Content-` header, and their compact forms.

## Follow The Call

Before it connects, the call is `Connecting`, and `SipAudioCall.Progress` says how far it got: `Trying` (the INVITE is sent), `Ringing` (180, or 183 without SDP), or `EarlyMedia` (183 or 180 with SDP: `InboundAudio` carries ringback or an announcement). `ReadProgressAsync` streams the changes, starting with the current value:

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

The handler starts once the call connects, unless `HandlerStart` is `Admitted`. Your own audio is held back until the 200 OK: frames written during early media are dropped, so the called party never hears the application before answering.

## Outcomes

`WaitForConnectedAsync` throws an `AudioCallException` whose `Reason` says why the call did not connect, and the call ends `Failed` with the same `Failure`. The handler does not run. A Q.850 cause in the response's `Reason` header (other than 16) decides over the status code:

| Final response | Q.850 cause | `AudioCallFailure` |
| --- | --- | --- |
| 486, 600 | 17 | `RemoteBusy` |
| 408, 480; nobody answered within the ringing timeout | 18, 19, 20, 31 | `NoAnswer` |
| 603, 403, other 6xx | 21 | `Declined` |
| 404, 410, 484, 485, 604 | 1, 2, 3, 22, 28 | `NotFound` |
| 401, 407 after the credentials were tried | | `AuthenticationFailed` |
| 488, 606, 415, 406 | 65, 79, 88 | `NotAcceptable` |
| 5xx, other 4xx, no response, a transport failure | any other | `Unreachable` |

A provider's capacity rejection is never `RemoteBusy`: a 503 is `Unreachable`, and so is a 486 or 403 with a Twilio or Telnyx capacity marker. The exact outcome stays on `SipAudioCall.Termination`: the status code, the `Reason`, and which side ended the session.

Some failures happen before the INVITE, and `DialAsync` itself throws: `ArgumentException` for an unknown route, a caller ID the trunk does not list, a reserved header, or malformed digits; `AudioCallException` with `Busy` when the trunk is at `MaxConcurrentCalls`, its next calls-per-second slot is further away than `CallsPerSecondWait` (10 s by default), no RTP port is free, or the host is full.

When the ringing timeout passes, the endpoint sends CANCEL and the call fails with `NoAnswer`. Hanging up an unanswered call sends CANCEL too.

## Pitfalls

### The Provider Answers 403

Providers refuse a caller ID the account does not own or has not verified. List the numbers you may present in the trunk's `Numbers`.

### Calls Fail With Busy At Once

The trunk's limiter refused the call. `SipEndpoint.Trunks` shows each trunk's active, waiting, and refused calls.

### An Open Dial Route

A web route that dials any number lets anyone place calls through your trunk. Add authorization and a rate limit.

## Next

- [Place A Phone Call](/getting-started/place-a-phone-call): the dialer in a complete app.
- [SIP Transfer And Hold](/guides/sip-transfer-and-hold): what to do with a connected call.
- [SRTP With SDES](/guides/srtp-sdes): encrypted media on a trunk.
- [Failure Reasons](/reference/failure-reasons): every reason and its wire name.
