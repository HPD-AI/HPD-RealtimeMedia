# Place A Phone Call

Have your server dial a phone number, play a beep when the person answers, and run the answered call in the same handler as incoming calls. This page is for developers whose app calls people: reminders, callbacks, and voice agents that phone out.

## Prerequisites

- The server from [Answer A Phone Call](/getting-started/answer-a-phone-call), with its tunnel and Twilio settings working.
- A phone to call.

Dialing works the same way on every route that can dial: Twilio, and SIP trunks. This page dials through Twilio; [Dial Through A SIP Trunk](#dial-through-a-sip-trunk) shows the one change for a trunk.

::: info
Dialing runs in the test suite against a fake Twilio. A real Twilio call is not verified.
:::

## Set The Caller ID

A dialed call needs a caller ID: a Twilio number or verified caller ID on your account. Add it to the `Twilio` section of `appsettings.json`:

```json
{
  "Twilio": {
    "AccountSid": "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "PublicBaseUrl": "https://example.ngrok.app",
    "CallerId": "+15557654321"
  }
}
```

## Write The Server

Replace `Program.cs` with this:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // Runs once the person answers, the same as for an incoming call.
    Console.WriteLine($"{call.Direction} call {call.Id} to {call.To?.Number} answered");
    var beep = new AudioFormat { SampleRate = 8000, ChannelCount = 1, SampleFormat = AudioSampleFormat.Pcm16 };
    await using (IAudioSource tone = AudioSources.Tone(440, beep, TimeSpan.FromSeconds(1)))
    {
        await call.PlayAsync(tone, ct);
    }

    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        call.OutboundAudio.TryWrite(frame);
},
options => options with
{
    // Runs for every call once it has closed, answered or not.
    CallEnded = call => Console.WriteLine($"Call {call.Id} ended: {call.End} {call.Failure}")
})
.AddTwilio(builder.Configuration.GetSection("Twilio"));

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();

// The number travels in the body, not the URL, so it stays out of request logs.
app.MapPost("/call", async (IAudioCallDialer dialer, DialBody body) =>
{
    AudioCall call = await dialer.DialAsync(new AudioCallDialRequest { To = body.To });
    return Results.Ok(call.Id);
});
app.Run();

record DialBody(string To);
```

::: warning
Anyone who can reach `/call` can place calls billed to your account. In a real app, add authorization and a rate limit, and check the number against what your app expects.
:::

## Run It

Start the server as before, then ask it to dial your phone:

```bash
export Twilio__AuthToken="<your auth token>"
dotnet run --urls http://localhost:5211
```

```bash
curl -X POST http://localhost:5211/call -H 'Content-Type: application/json' -d '{"to":"+15551234567"}'
```

## You Succeeded If

- `curl` prints the call's id at once, such as `"CA..."`, while your phone rings.
- When you answer, the server prints `Outbound call CA... to +15551234567 answered`, and you hear a one-second beep, then your own voice.
- When you hang up, the server prints `Call CA... ended: RemoteHungUp`.
- When Twilio reports the line busy or unanswered instead, the handler never runs, and the server prints `Call CA... ended: Failed RemoteBusy` or `Failed NoAnswer`.

## What Happens

**`IAudioCallDialer`** is the one way to place a call. `AddAudioCalls` registers it, and it places each call on the route the request names. With one route that can dial, `Route` can stay null.

**`DialAsync`** asks Twilio to place the call and returns it at once, admitted to the host and still `Connecting`. Its `Id` is Twilio's `CallSid`, `From` is the caller ID, and `To` is the number dialed. Keep the call if you need it, for example to [bridge it](/guides/bridge-calls) to another call.

**The handler** starts when the person answers, exactly as for an incoming call. `call.Direction` is `Outbound`.

**A call nobody answers** never runs the handler. It ends with a failure that is the same on every route: `RemoteBusy`, `NoAnswer`, `Declined`, or `Unreachable`. `CallEnded` runs for every call once it has closed, so it sees those outcomes too. The host also logs them and counts them in its [metrics](/guides/observability).

**`AudioSources.Tone`** makes a sine tone, and `PlayAsync` plays it in real time in the call's format. See [Play Audio](/guides/play-audio).

## Dial Through A SIP Trunk

Add the `Sip` section from [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk) to the configuration, chain `AddSip` after `AddTwilio`, and name the route in the request:

```csharp
.AddTwilio(builder.Configuration.GetSection("Twilio"))
.AddSip(builder.Configuration.GetSection("Sip"));
```

```csharp
AudioCall call = await dialer.DialAsync(new AudioCallDialRequest { To = body.To, Route = "sip:telnyx" });
```

The route of a trunk is `sip:` followed by its name. With two routes that can dial, a request without `Route` throws `ArgumentException`, and so does a route that does not exist. `dialer.Routes` lists the routes.

## Troubleshooting

### The Request Fails With 500

Twilio refused the call, and the server log shows a `TwilioRestException` with Twilio's error code, such as an invalid number or a caller ID that is not on the account. A caller ID missing from both the request and the settings throws `ArgumentException`.

### The Phone Rings But The Handler Never Runs

Twilio could not reach the webhook after the answer. Check that `PublicBaseUrl` is the tunnel's current address. A call that sees neither its media stream nor a final status within the ringing timeout plus 30 seconds fails with `NoAnswer`.

### The Request Fails With An AudioCallException

With `Busy`, the host is at `MaxCalls`, and nothing was sent to Twilio.

## Next

- [Outbound Phone Calls](/guides/outbound-phone-calls): ringing timeouts, parameters, digits after answer, and several instances.
- [Place SIP Calls](/guides/sip-outbound-calls): caller ID, identity assertion, and outcomes on a trunk.
- [Call Identity](/guides/call-identity): `From`, `To`, and `Route` on every route.
