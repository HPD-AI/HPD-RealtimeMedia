# ICallDialer

`ICallDialer` and `CallDialRequest`, in `HPD.Calls`: placing a call the same way on every route that can dial, and how each route reads the request.

| Member | Type | What it does |
| --- | --- | --- |
| `Routes` | `IReadOnlyList<string>` | The routes this dialer places calls on, such as `twilio` or `sip:telnyx`. |
| `Media` | `CallMediaKinds` | The kinds of media the dialer's calls carry. Every route of this release carries `Audio`. |
| `DialAsync(request, cancellationToken)` | `ValueTask<Call>` | Places a call and returns it admitted to the host, in `Connecting`. |

## Implementations

| Implementation | Routes |
| --- | --- |
| The `ICallDialer` service that `AddCalls` registers | Every route of every SIP endpoint and carrier the app added. |
| `SipEndpoint` | `sip:` and the name of each trunk with an outbound part or a registration, in trunk order; then `sip`, for SIP URIs dialed without a trunk, unless the endpoint has exactly one such trunk. |
| `TwilioCarrier` | `twilio`. Dialing needs the carrier to be served by a `CarrierCallEndpoint` with a public base URL. |

WebRTC routes place no calls: a browser offers, and the server answers.

## DialAsync

```csharp
using HPD.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    // Runs once the far end answers, for dialed calls and answered calls alike.
    Console.WriteLine($"{call.Direction} call {call.Id} connected on {call.Route}");
    await call.WaitForEndAsync(ct);
})
.AddSip(builder.Configuration.GetSection("Sip"));

var app = builder.Build();
app.MapPost("/call", async (ICallDialer dialer, DialBody body) =>
{
    Call call = await dialer.DialAsync(new CallDialRequest { To = body.To, Route = "sip:telnyx" });
    return Results.Ok(call.Id);
});
app.Run();

record DialBody(string To);
```

The number travels in the request body, not the URL, so it stays out of request logs.

**What it returns.** The call is admitted and connecting. The host's handler runs for it once it connects, as for any other call, under the default `HandlerStart`. To know the outcome in the code that dialed, await `WaitForConnectedAsync` on the returned call: it completes when the far end answers, and throws `CallException` with the failure when the call does not connect.

**Outcomes.** A busy call fails with `RemoteBusy`, an unanswered one with `NoAnswer`, on every route. Other failures are the route's own: on SIP the status and Q.850 mapping in [SipEndpoint](/reference/sip-endpoint), on Twilio `Unreachable` for `failed` and `Declined` for `canceled`. A call that fails before it connects never runs the handler; it is logged, counted in `hpd.calls.ended`, and passed to `CallHostOptions.CallEnded`.

**Exceptions.**

| Exception | When |
| --- | --- |
| `ArgumentException` | The route is unknown, no route is named while several can dial, a route is served by more than one endpoint, or a field is invalid for the route. The message lists the routes. |
| `CallException` | The call was refused before anything was sent: `Busy` for the host's `MaxCalls`, a trunk's concurrency or calls-per-second limit, or no free RTP ports; `InvalidState` for an id in use; `MediaNotSupported` for a `Media` the route does not carry (no dialing route carries video); on SIP, `NotAcceptable` for SRTP that the signaling may not carry keys for. |
| `InvalidOperationException` | A SIP endpoint is not started, or a carrier has no endpoint or public base URL. |

## Choosing A Route

The app's dialer reads `Route`:

- **Null.** With exactly one route across the app, the call goes there; with none or several, `ArgumentException`.
- **A route name.** Compared without regard to case. The one dialer that has it places the call.
- **A route two endpoints share.** Two SIP endpoints that both have a `sip` route make it ambiguous: `ArgumentException`. Place such calls on the endpoint itself, with `SipEndpoint.PlaceCallAsync`.

## CallDialRequest

A `sealed record`.

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `To` | `string` | required | Who to call: an E.164 number (`+15551234567`) or an address the route understands, such as a `sip:` URI. |
| `From` | `string?` | `null` | The caller ID, or null for the route's default: a SIP trunk's first number, or `TwilioCarrierOptions.CallerId`. |
| `Route` | `string?` | `null` | The route to place the call on; null when only one route can dial. |
| `RingingTimeout` | `TimeSpan?` | `null` | How long the call may ring before it fails with `NoAnswer`; null for the route's default: the SIP endpoint's `RingingTimeout` (60 s), or `TwilioCarrier.DefaultRingingTimeout` (60 s). |
| `DigitsAfterAnswer` | `string?` | `null` | DTMF digits sent once the far end answers, such as an extension. |
| `Parameters` | `IReadOnlyDictionary<string, string>` | empty | Values that travel with the call. |
| `Id` | `string?` | `null` | The call id, or null for one the route assigns. |
| `Media` | `CallMediaKinds` | `Audio` | The kinds of media the call must carry. A route that does not carry every kind named is refused with `CallFailure.MediaNotSupported`, and `None` throws `ArgumentException`. |

## How Each Route Reads The Request

| Field | SIP (`sip:{trunk}`, `sip`) | Twilio (`twilio`) |
| --- | --- | --- |
| `To`, `From`, `RingingTimeout`, `DigitsAfterAnswer` | The same members of `SipDialRequest`; digits go as RFC 4733 events, `w` pausing 0.5 s | The same members of `TwilioDialRequest`; digits go as Twilio's `SendDigits` |
| `Parameters` | INVITE headers: a key that starts with `X-` is the header name as it is, any other key gets the prefix (`customerId` travels as `X-customerId`). An invalid header name, or two keys naming one header, throw `ArgumentException`. | The webhook's query, which the default answer passes to the media stream as custom parameters. |
| `Id` | The call's id | Must be null: the id is Twilio's `CallSid` |
| The returned call | A `SipCall` | A `CarrierCall` whose `Id` is the `CallSid` |

For SIP-only options, such as `AssertIdentity`, `Anonymous`, or headers that are not `X-` headers, call `SipEndpoint.PlaceCallAsync`. For Twilio's progress callbacks, call `TwilioCarrier.DialAsync(TwilioDialRequest)` with `ReportProgress`.

## Several Instances

A Twilio call you dial lives in the process that placed it. When the answered call's webhook or media stream reaches another instance, that instance admits it as a new outbound call, and the dialing instance's call fails with `NoAnswer` after its ringing timeout plus 30 seconds. Keep the dial and the media on one instance, or share `TokenKey` and let the handler accept outbound calls it did not dial. See [Deploy A Phone Service](/guides/deploy-a-phone-service#run-several-instances).

## Related

- [Place A Phone Call](/getting-started/place-a-phone-call): dialing end to end.
- [SipEndpoint](/reference/sip-endpoint): `PlaceCallAsync` and the SIP outcome mapping.
- [TwilioCarrier](/reference/twilio-carrier): `DialAsync` with Twilio's own request.
- [AudioBridge](/reference/audio-bridge): connecting a dialed call to another call.
