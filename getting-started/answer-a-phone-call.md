# Answer A Phone Call

Build an ASP.NET Core server that answers calls to a Twilio phone number, echoes the caller's voice back, and hangs up when the caller presses `#`. This page is for .NET developers who want phone calls in their app.

## Prerequisites

- The .NET 10 SDK or later.
- A Twilio account, its Account SID and Auth Token, and a Twilio phone number that takes voice calls.
- A tunnel that gives your machine a public HTTPS address, such as ngrok or cloudflared.
- A phone to call from.

You do not need the Twilio SDK, a media server, or any native library. Twilio carries the call over the phone network and sends its audio to your server over a WebSocket (Twilio Media Streams). To answer calls from a SIP trunk instead, see [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk); [Choose A Route](/guides/choose-a-route) compares the two.

::: info
The flow on this page runs in the test suite against a fake Twilio that speaks Twilio's webhook, signature, and Media Streams formats. A real Twilio call is not verified. See [Compatibility](/reference/compatibility#carriers).
:::

## Create The Project

```bash
dotnet new web -o PhoneEcho
cd PhoneEcho
dotnet add package HPD-RealtimeMedia.AspNetCore
dotnet add package HPD-Audio.Carriers.Twilio
```

## Write The Server

Replace `Program.cs` with this:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // The call is connected here. Say who called, echo them, hang up on #.
    Console.WriteLine($"Call from {call.From?.Number} to {call.To?.Number}");
    _ = Task.Run(async () =>
    {
        await foreach (DtmfEvent key in call.ReadDtmfAsync(ct))
            if (key.Digit == DtmfDigit.Pound) await call.HangUpAsync();
    }, ct);
    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        call.OutboundAudio.TryWrite(frame);
})
.AddTwilio(builder.Configuration.GetSection("Twilio"));

var app = builder.Build();
app.UseWebSockets(); // the carrier's media stream is a WebSocket
app.MapAudioCalls(); // POST /phone/twilio, its media socket, /phone/twilio/status
app.Run();
```

## Configure Twilio

Twilio must reach your server from the internet. Start the tunnel for port 5211, and note the HTTPS address it prints, such as `https://example.ngrok.app`:

```bash
ngrok http 5211
```

Add the account and the tunnel's address to `appsettings.json`:

```json
{
  "Twilio": {
    "AccountSid": "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "PublicBaseUrl": "https://example.ngrok.app"
  }
}
```

Keep the Auth Token out of the file. Pass it as an environment variable, which configuration reads as `Twilio:AuthToken`.

In the Twilio Console, open your phone number's voice configuration. Set the webhook for incoming calls to the public address followed by `/phone/twilio`, with HTTP `POST`:

```text:no-line-numbers
https://example.ngrok.app/phone/twilio
```

## Run It

```bash
export Twilio__AuthToken="<your auth token>"
dotnet run --urls http://localhost:5211
```

Call your Twilio number from your phone.

## You Succeeded If

- The server prints `Call from +1... to +1...`, with your number and the Twilio number.
- You hear your own voice a moment after you speak.
- Pressing `#` ends the call.
- The log shows the call's progress, such as `Call CA... admitted on route twilio (Inbound).`, `... connected after ... ms.`, and `Call CA... on route twilio ended: HungUp after 12.3 s.` Hanging up your phone instead ends it with `RemoteHungUp`.

At startup the log also shows a `CarrierNoTokenKey` warning. It matters only when several instances serve the same number; [Deploy A Phone Service](/guides/deploy-a-phone-service) shows the fix.

## What Happens

**The packages.** `HPD-RealtimeMedia.AspNetCore` brings the hosting extensions and the call model. `HPD-Audio.Carriers.Twilio` adds Twilio.

**`AddAudioCalls`** registers one handler for every call, whatever route it arrives on. The handler starts once the call is connected, and the call ends when the handler returns. It returns a builder that routes are added to.

**`AddTwilio`** binds the `Twilio` section: the Account SID, the Auth Token that checks Twilio's signatures and authenticates REST requests, and the public base URL. Invalid configuration stops the app at startup with a message that names the key. [Configuration](/guides/configuration) lists every key.

**`UseWebSockets`** turns on ASP.NET Core's WebSocket middleware. Without it, each media socket is refused with a 400 problem that names `UseWebSockets`, and the first refusal is logged as an error.

**`MapAudioCalls`** maps the carrier routes under `/phone`:

| Route | What it does |
| --- | --- |
| `POST /phone/twilio` | The voice webhook. Checks Twilio's signature, then answers with TwiML that connects the call to a Media Stream. |
| `GET /phone/twilio/media/{token}` | The media WebSocket. Checks the single-use token and the upgrade's signature, then carries the call's audio. |
| `POST /phone/twilio/status` | Twilio's call-status callback, used by [outbound calls](/guides/outbound-phone-calls). |

**`PublicBaseUrl`** is the address Twilio calls. The tunnel ends TLS and forwards plain HTTP, so the URL the server receives differs from the one Twilio signed. The server checks the signature against `PublicBaseUrl` plus the path instead. See [Carrier Security](/guides/carrier-security).

**`From` and `To`** hold the parties in E.164 form; [Call Identity](/guides/call-identity) explains them per route.

**`ReadAudioAsync`** yields the caller's audio as 16-bit PCM at 8000 Hz, mono. Writing a frame to `OutboundAudio` sends it back. The loop ends when the call ends.

**`ReadDtmfAsync`** yields each key the caller presses. `HangUpAsync` ends the call through Twilio's REST API and closes the socket.

## Troubleshooting

### The App Stops At Startup

The message names the configuration key, such as `Twilio:AuthToken`. Check that the environment variable is set in the terminal that runs the app.

### Twilio Gets 403 From The Webhook

The signature did not match. Check that `PublicBaseUrl` equals the tunnel's address exactly, with `https` and no trailing path, and that the webhook is that address plus `/phone/twilio`. A tunnel that gives a new address on each start needs both updated.

### The Call Connects And Drops At Once

The media socket was refused. The log names the reason, such as `InvalidToken` (more than 60 seconds between the webhook and the socket, or the socket reached another instance) or `InvalidMediaSignature`. See [Carrier Security](/guides/carrier-security#media-socket-signatures).

### The Caller Hears A Busy Signal

The host refused the call because it reached `MaxCalls`.

## Next

- [Place A Phone Call](/getting-started/place-a-phone-call): have the server dial a number.
- [Play Audio](/guides/play-audio): play a greeting or a tone instead of an echo.
- [Deploy A Phone Service](/guides/deploy-a-phone-service): `TokenKey`, several instances, and the startup warnings.
