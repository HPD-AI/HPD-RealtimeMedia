# Outbound Phone Calls

This guide places calls through Twilio in depth: what the dial sends, how the call's outcome arrives, passing values to the answered call, cancelling a ringing call, and running several instances. It is for developers whose app calls people through a carrier; [Place A Phone Call](/getting-started/place-a-phone-call) is the quick start.

## When To Use This

Use it when the server starts the call and the route is a carrier. `IAudioCallDialer.DialAsync` with `Route = "twilio"` (or no route, when Twilio is the only route that can dial) places the call. `TwilioCarrier.DialAsync` takes a `TwilioDialRequest` for what only Twilio has. Both return the same thing: a `CarrierAudioCall`, admitted to the host and `Connecting`, whose `Id` is Twilio's `CallSid`.

::: info
Dialing runs in the test suite against a fake Twilio. A real Twilio call is not verified.
:::

Dialing needs `PublicBaseUrl` in the `Twilio` section, and a caller ID: `CallerId` in the section, or `From` on each request. The caller ID must be a Twilio number or verified caller ID on the account.

## Dial With Twilio's Options

`AddTwilio` registers the `TwilioCarrier`, so a route can take it as a service:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.Carriers.Twilio;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // The answered call carries the parameters the dial set.
    if (call is CarrierAudioCall phone && phone.Info.CustomParameters.TryGetValue("reminder", out string? reminder))
    {
        Console.WriteLine($"Call {call.Id} answered for reminder {reminder}");
    }

    await call.WaitForEndAsync(ct);
})
.AddTwilio(builder.Configuration.GetSection("Twilio"), options => options with
{
    CallStatusChanged = status => Console.WriteLine($"{status.CallSid}: {status.Status}")
});

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();

app.MapPost("/remind", async (TwilioCarrier twilio, Reminder body) =>
{
    CarrierAudioCall call = await twilio.DialAsync(new TwilioDialRequest
    {
        To = body.To,
        RingingTimeout = TimeSpan.FromSeconds(30),
        Parameters = new Dictionary<string, string> { ["reminder"] = body.Id },
        ReportProgress = true
    });
    return Results.Ok(call.Id);
});
app.Run();

record Reminder(string To, string Id);
```

| Member of `TwilioDialRequest` | Default | Effect |
| --- | --- | --- |
| `To` | required | The number, SIP address, or client to call, such as `+15551234567`. |
| `From` | null | The caller ID; null uses `CallerId` from the settings. |
| `RingingTimeout` | null (Twilio's 60 s) | How long the phone rings, 5 to 600 whole seconds. |
| `DigitsAfterAnswer` | null | Digits Twilio sends once the call is answered: up to 32 of `0`-`9`, `A`-`D`, `#`, and `*`. |
| `Parameters` | null | Fields added to the query of the webhook Twilio posts on answer. |
| `ReportProgress` | false | Also reports `initiated`, `ringing`, and `answered` to `CallStatusChanged`. |

## What The Dial Sends

`DialAsync` posts one request to Twilio's REST API, `POST /2010-04-01/Accounts/{AccountSid}/Calls.json`:

| Field | Value |
| --- | --- |
| `To`, `From` | From the request, or `CallerId`. |
| `Url` | The carrier's webhook, `{PublicBaseUrl}/phone/twilio`, with `Parameters` in its query. Twilio posts it once the call is answered. |
| `Timeout` | `RingingTimeout` in whole seconds, when set. |
| `SendDigits` | `DigitsAfterAnswer`, when set. |
| `StatusCallback` | `{PublicBaseUrl}/phone/twilio/status`, always. |
| `StatusCallbackEvent` | `initiated`, `ringing`, `answered`, `completed`, with `ReportProgress` only. Without it Twilio posts only the final status. |

The request is not retried. When Twilio refuses, `DialAsync` throws `TwilioRestException` with the HTTP `Status` and Twilio's error `Code`; `HttpRequestException` and `TimeoutException` mean Twilio was not reached within `RestTimeout` (10 s by default). An invalid request throws `ArgumentException` before anything is sent, and a full host throws `AudioCallException` with `Busy`.

## How The Call Connects Or Fails

Once the person answers, Twilio posts the webhook. The endpoint checks its signature, mints a stream token bound to the `CallSid`, and connects a media stream. When the stream starts, the endpoint attaches it to the pending call instead of admitting a new one, the call connects, and the handler starts.

A call that is not answered ends through the status callback, with the same failure every route uses:

| Twilio's final status | The call |
| --- | --- |
| `busy` | Fails with `RemoteBusy`. |
| `no-answer` | Fails with `NoAnswer`. |
| `failed` | Fails with `Unreachable`. |
| `canceled` | Fails with `Declined`. |
| `completed` without a stream | Ends with `RemoteHungUp`. |

`WaitForConnectedAsync` on the returned call throws `AudioCallException` with that reason. The handler does not run, and `AudioCallHostOptions.CallEnded` sees the call with its `Failure`. A call that sees neither a stream nor a final status within the ringing timeout plus 30 seconds fails with `NoAnswer` and is cancelled through the REST API.

`CallStatusChanged` gets every status callback Twilio posts, as a `TwilioCallStatus` with `CallSid`, `Status`, and `Direction`, after the call has been updated. An exception it throws is logged as `TwilioCallStatusCallbackFailed`, and Twilio still gets 204.

## Pass Values To The Answered Call

`Parameters` (or `AudioCallDialRequest.Parameters`) adds fields to the webhook URL's query. With the endpoint's default answer they become stream parameters, and the answered call has them in `Info.CustomParameters`, as the sample reads `reminder`. Until the stream starts, they are already the pending call's custom parameters. Names starting with `hpd_` are reserved and throw `ArgumentException`. Pass ids, not personal data: the query is part of a URL, and URLs end up in logs. When you set `CarrierCallsBuilder.Answer` through `AddCarriers`, return `CarrierAnswer.Connect(parameters)` with the values you want: only the default answer passes the query fields on.

## Cancel A Ringing Call

`HangUpAsync` on the returned call ends it at any point. Before the answer, the carrier asks Twilio for `Status=canceled`, which stops the ringing; after it, `Status=completed`. A failure on Twilio's side (5xx) or the network is retried once after 500 ms. `TwilioCarrier.HangUpAsync(callSid)` does the same for a call you know only by its SID.

## Several Instances

The pending call lives in the process that dialed. When the answered call's webhook or stream reaches another instance, that instance admits it as a new call with direction `Outbound`, as if nothing had dialed it, and the dialing instance's call times out with `NoAnswer`. Behind a load balancer, keep the dial and the media on the same instance (affinity), or share `TokenKey` across instances and let the handler accept outbound calls it did not dial. See [Deploy A Phone Service](/guides/deploy-a-phone-service).

## Pitfalls

- **An open dial route.** A route that dials any number lets anyone place calls billed to your account. Put authorization and a rate limit on it, and check the number against what your app expects.
- **A stale `PublicBaseUrl`.** The webhook and the status callback are built from it. With a tunnel that changed its address, Twilio cannot reach the webhook after the answer, so the call never connects; without a final status, it fails with `NoAnswer` after the timeout.
- **Trial accounts and progress events.** Trial accounts have refused calls that ask for progress events. Leave `ReportProgress` off unless you need it.

## Next

- [Place A Phone Call](/getting-started/place-a-phone-call): the dialer in a complete app.
- [TwilioCarrier](/reference/twilio-carrier): every member, option, and wire format.
- [Carrier Security](/guides/carrier-security): signatures, the public URL, and stream tokens.
- [Bridge Calls](/guides/bridge-calls): connect the person you dialed to someone else.
