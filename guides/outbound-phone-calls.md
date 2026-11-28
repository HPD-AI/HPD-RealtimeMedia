# Outbound Phone Calls

This guide has your server dial a phone number through Twilio with `TwilioCarrier.DialAsync`, run the answered call in the same handler as incoming calls, and follow the call's progress through Twilio's status callback. It is for developers whose app calls people: reminders, callbacks, and voice agents that phone out.

## When To Use This

Use `DialAsync` when the server starts the call. The person's phone rings; once they answer, Twilio posts your carrier webhook, and the call reaches your `AudioCallHost` like an incoming call, with `CarrierCallInfo.Direction` set to `Outbound`. Everything in [Answer A Phone Call](/getting-started/answer-a-phone-call) applies to it.

Set up the tunnel, the variables, and the webhook as that page does first. Dialing needs one more value: a `From` number, a Twilio number or verified caller id on your account.

## Dial A Number

`AddTwilio` returns the `TwilioCarrier` it adds. Keep it to dial:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.Carriers.Twilio;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

string publicUrl = Environment.GetEnvironmentVariable("PUBLIC_URL")!;
string from = Environment.GetEnvironmentVariable("TWILIO_FROM")!;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    var phone = (CarrierAudioCall)call;
    Console.WriteLine($"{phone.Info.Direction} call {phone.Id} connected");
    await call.WaitForEndAsync(ct);
});

TwilioCarrier twilio = null!;
app.UseWebSockets();
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = publicUrl;
    twilio = carriers.AddTwilio(new()
    {
        AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
        AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!,
        CallStatusChanged = status => Console.WriteLine($"{status.CallSid}: {status.Status}")
    });
});

// Protect this route in a real app: anyone who can reach it can place calls on your account.
app.MapPost("/dial", async (string to) =>
{
    try
    {
        TwilioOutboundCall placed = await twilio.DialAsync(new TwilioDialRequest
        {
            To = to,
            From = from,
            WebhookUrl = $"{publicUrl}/phone/twilio",
            StatusCallbackUrl = $"{publicUrl}/phone/twilio/status",
            RingTimeout = TimeSpan.FromSeconds(30)
        });
        return Results.Ok(new { placed.CallSid, placed.Status });
    }
    catch (TwilioRestException refused)
    {
        return Results.Problem(refused.Message, statusCode: 502, title: $"Twilio refused the call ({refused.Code})");
    }
});
app.Run();
```

Start it as in [Answer A Phone Call](/getting-started/answer-a-phone-call#run-it), with `TWILIO_FROM` set too, and ask it to dial a phone you have:

```bash
curl -X POST 'http://localhost:5211/dial?to=%2B15551234567'
```

The response carries the call's SID and Twilio's status at creation, usually `queued`. The server then prints each status Twilio reports, and `Outbound call CA... connected` once you answer.

`MapCarrierCalls` runs `configure` before it returns, so `twilio` is set by the time the app serves a request.

## What DialAsync Sends

`DialAsync` posts one request to Twilio's REST API, `POST /2010-04-01/Accounts/{AccountSid}/Calls.json`, with these fields:

| Field | From | Meaning |
| --- | --- | --- |
| `To` | `To` | The number, SIP address, or client to call. |
| `From` | `From` | The caller id. |
| `Url` | `WebhookUrl`, with `Parameters` added to its query | The webhook Twilio posts once the call is answered. |
| `Method` | always `POST` | How Twilio calls `Url`. |
| `Timeout` | `RingTimeout`, in whole seconds | How long the phone rings; Twilio's default is 60 s. |
| `StatusCallback`, `StatusCallbackMethod`, `StatusCallbackEvent` | `StatusCallbackUrl` | Where Twilio posts progress, with `POST`, for `initiated`, `ringing`, `answered`, and `completed`. |

`WebhookUrl` must be the public URL of the carrier's webhook, the same URL an incoming call uses. Twilio posts it with `Direction=outbound-api`, and the endpoint answers it as it answers any call: it checks the signature, mints a stream token bound to the call's SID, and connects the stream. That is why the call needs a webhook URL rather than TwiML of its own.

`DialAsync` returns a `TwilioOutboundCall` with the `CallSid` and Twilio's `Status` once Twilio has created the call. The SID becomes the call's `Id` when it is answered. The request is not retried.

## Follow The Call's Progress

A dialed call can be busy, go unanswered, or fail, and then no call ever reaches your handler. Twilio reports those outcomes only through the status callback.

`TwilioCarrier` serves the callback at `POST {pattern}/twilio/status`, its one `ExtraWebhookPaths` entry. Pass that URL as `StatusCallbackUrl`. The endpoint checks each callback's signature like any webhook, then the carrier reads `CallSid`, `CallStatus`, and `Direction`, calls `CallStatusChanged` with a `TwilioCallStatus`, and answers 204.

| `Status` | Meaning |
| --- | --- |
| `queued`, `initiated`, `ringing` | The call is on its way. |
| `in-progress` | Answered. Twilio also posts the webhook, and the call reaches your handler. |
| `completed` | The call ended after it was answered. |
| `busy`, `no-answer`, `canceled`, `failed` | The call ended without being answered. Nothing reaches your handler. |

`CallStatusChanged` runs on the request that delivered the callback. An exception it throws is written with `Trace.TraceWarning` and the callback still gets 204.

## Cancel A Ringing Call

`TwilioCarrier.HangUpAsync(callSid)` ends a call through the REST API. For a call this carrier dialed that has not been answered, it asks Twilio for `Status=canceled`, which stops the ringing; for any other call, `Status=completed`. Once a call is answered, `HangUpAsync` on the `CarrierAudioCall` ends it the same way.

```csharp
using HPD.Audio.Carriers.Twilio;

static class Calls
{
    public static async Task CancelAsync(TwilioCarrier twilio, TwilioOutboundCall placed)
    {
        bool ended = await twilio.HangUpAsync(placed.CallSid);
        Console.WriteLine(ended ? "Canceled" : "Twilio could not be reached or refused");
    }
}
```

It returns true when the call ended or had already ended, and false when Twilio refused or could not be reached. A failure on Twilio's side (5xx) or the network is retried once after 500 ms.

## Pass Values To The Answered Call

`Parameters` adds fields to the webhook URL's query. With the endpoint's default answer, the webhook's query fields become stream parameters, and they arrive in the answered call's `Info.CustomParameters`:

```csharp
using HPD.Audio.Carriers;
using HPD.Audio.Carriers.Twilio;

static class Reminders
{
    public static Task<TwilioOutboundCall> DialAsync(TwilioCarrier twilio, string publicUrl, string to, string from, string reminderId) =>
        twilio.DialAsync(new TwilioDialRequest
        {
            To = to,
            From = from,
            WebhookUrl = $"{publicUrl}/phone/twilio",
            Parameters = new Dictionary<string, string> { ["reminder"] = reminderId }
        });

    public static string? ReminderOf(CarrierAudioCall call) =>
        call.Info.CustomParameters.TryGetValue("reminder", out string? id) ? id : null;
}
```

Names starting with `hpd_` are reserved; `DialAsync` throws `ArgumentException` for them. When you set `CarrierCallsBuilder.Answer`, return `CarrierAnswer.Connect(parameters)` with the values you want: only the default answer passes the query fields on. Pass ids, not personal data: the query is part of a URL, and URLs end up in logs.

## Errors

| Exception | When |
| --- | --- |
| `ArgumentException` | `To` or `From` is empty, `WebhookUrl` or `StatusCallbackUrl` is not an absolute `http` or `https` URL, or a parameter name is empty or reserved. |
| `ArgumentOutOfRangeException` | `RingTimeout` is not whole seconds from 5 to 600. |
| `TwilioRestException` | Twilio did not create the call. `Status` is the HTTP status and `Code` is Twilio's error code, such as 21211 for an invalid number. |
| `HttpRequestException` | Twilio could not be reached. |
| `TimeoutException` | Twilio did not answer within `RestTimeout` (10 s by default). |

## Options

| Member of `TwilioDialRequest` | Type | Default | Effect |
| --- | --- | --- | --- |
| `To` | `string` | required | The number, SIP address, or client to call, such as `+15551234567`. |
| `From` | `string` | required | A Twilio number or verified caller id on the account. |
| `WebhookUrl` | `string` | required | The public URL of the carrier's webhook. |
| `Parameters` | `IReadOnlyDictionary<string, string>?` | null | Fields added to the webhook URL's query. |
| `RingTimeout` | `TimeSpan?` | null (Twilio's 60 s) | How long the phone rings, 5 to 600 whole seconds. |
| `StatusCallbackUrl` | `string?` | null | The public URL Twilio posts progress to, usually `{public}/phone/twilio/status`. |

## Pitfalls

- **An open dial route.** A route that dials any number lets anyone place calls billed to your account. Put authorization and a rate limit on it, and check the number against what your app expects.
- **A webhook URL that does not match.** `WebhookUrl` must be `PublicBaseUrl` plus the webhook path, byte for byte, or the answered call's webhook fails its signature check and gets 403. Build it from the same value, as the sample does.
- **Waiting for a call that never comes.** A busy or unanswered call never reaches your handler. Watch `CallStatusChanged` for `busy`, `no-answer`, `canceled`, and `failed`.
- **Several instances.** `HangUpAsync` cancels an unanswered call only on the instance that dialed it, which remembers the SID for 15 minutes. Elsewhere it asks for `completed`.

## Next

- [TwilioCarrier](/reference/twilio-carrier): every member, option, and wire format.
- [Carrier Security](/guides/carrier-security): signatures and the public URL.
- [Bridge Calls](/guides/bridge-calls): connect the person you dialed to someone else.
