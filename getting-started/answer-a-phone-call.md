# Answer A Phone Call

Build an ASP.NET Core server that answers calls to a Twilio phone number, echoes the caller's voice back, prints the keys they press, and hangs up on `#`. This page is for .NET developers who want phone calls in their app.

## Prerequisites

- The .NET 10 SDK or later.
- A Twilio account, its Account SID and Auth Token, and a Twilio phone number that takes voice calls.
- A tunnel that gives your machine a public HTTPS address, such as ngrok or cloudflared.
- A phone to call from.

You do not need the Twilio SDK, a media server, or any native library. Twilio carries the call over the phone network and sends its audio to your server over a WebSocket.

::: info
The flow on this page runs in the test suite against a fake Twilio that speaks Twilio's webhook, signature, and Media Streams formats. A call through Twilio's network is not verified. See [Compatibility](/reference/compatibility#carriers).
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
using HPD.Audio.Carriers;
using HPD.Audio.Primitives;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    var phone = (CarrierAudioCall)call;
    Console.WriteLine($"Call {phone.Id} from {phone.Info.From} to {phone.Info.To}");
    _ = Task.Run(async () =>
    {
        await foreach (DtmfEvent key in call.ReadDtmfAsync())
        {
            Console.WriteLine($"Pressed {DtmfDigits.ToChar(key.Digit)}");
            if (key.Digit == DtmfDigit.Pound) await call.HangUpAsync();
        }
    });

    while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
    {
        call.OutboundAudio!.TryWrite(read.Frame); // echo the caller's voice
    }

    Console.WriteLine($"Call ended: {call.End}");
});

app.UseWebSockets(); // Twilio sends the call's audio over a WebSocket
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = Environment.GetEnvironmentVariable("PUBLIC_URL");
    carriers.AddTwilio(new()
    {
        AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
        AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!
    });
});
app.Run();
```

## Open A Tunnel

Twilio must reach your server from the internet. Start the tunnel for port 5211, and note the HTTPS address it prints, such as `https://example.ngrok.app`:

```bash
ngrok http 5211
```

## Point The Number At The Server

In the Twilio Console, open your phone number's voice configuration. Set the webhook for incoming calls to the public address followed by `/phone/twilio`, with HTTP `POST`:

```text:no-line-numbers
https://example.ngrok.app/phone/twilio
```

The URL must be exactly the tunnel's address plus `/phone/twilio`. Twilio signs the URL it calls, and the server checks the signature against `PublicBaseUrl` plus the path.

## Run It

Set the three variables in the terminal that runs the server, then start it on the port the tunnel forwards to:

```bash
export PUBLIC_URL=https://example.ngrok.app
export TWILIO_ACCOUNT_SID="<your account SID>"
export TWILIO_AUTH_TOKEN="<your auth token>"
dotnet run --urls http://localhost:5211
```

Call your Twilio number from your phone.

## You Succeeded If

- The server prints `Call CA... from +1... to +1...`, with your number and the Twilio number.
- You hear your own voice a moment after you speak.
- Each key you press prints `Pressed 5`, `Pressed *`, and so on.
- Pressing `#` ends the call, and the server prints `Call ended: HungUp`.
- Hanging up your phone instead prints `Call ended: RemoteHungUp`.

## What Happens

**The packages.** `HPD-RealtimeMedia.AspNetCore` maps carrier routes into ASP.NET Core and brings `AudioCallHost` and `CarrierAudioCall`. `HPD-Audio.Carriers.Twilio` adds Twilio: `AddTwilio` and `TwilioCarrier`.

**`AudioCallHost`** runs the handler once per call and ends the call when the handler returns. It is the same host a browser call uses, so one host can run both kinds; see [Bridge Calls](/guides/bridge-calls).

**`UseWebSockets`** turns on ASP.NET Core's WebSocket middleware. The media route needs it; without it, Twilio's upgrade gets a 400 problem.

**`MapCarrierCalls`** builds a [`CarrierCallEndpoint`](/reference/carrier-call-endpoint) from the settings and maps three routes for Twilio:

| Route | What it does |
| --- | --- |
| `POST /phone/twilio` | The voice webhook. Checks Twilio's signature, then answers with TwiML that connects the call to a Media Stream at `wss://{public host}/phone/twilio/media/{token}`. |
| `GET /phone/twilio/media/{token}` | The media WebSocket. Checks the single-use token and the upgrade's signature, then runs the call until it ends. |
| `POST /phone/twilio/status` | Twilio's call-status callback, used by [outbound calls](/guides/outbound-phone-calls). |

**`PublicBaseUrl`** is the address Twilio calls. The tunnel ends TLS and forwards plain HTTP to `localhost`, so the URL the server receives differs from the one Twilio signed. The endpoint swaps the scheme and host for `PublicBaseUrl` before it checks the signature, and builds the stream URL from it. [Carrier Security](/guides/carrier-security) explains both checks.

**`AddTwilio`** adds a `TwilioCarrier` for your account. The Auth Token signs Twilio's webhooks and authenticates the REST request that ends a call.

**The handler** gets a [`CarrierAudioCall`](/reference/carrier-audio-call). The call is connected when the handler starts: Twilio already answered. Its `Id` is Twilio's `CallSid`, and `Info` says who called whom.

**`InboundAudio`** gives the caller's audio as 16-bit PCM at 8000 Hz, mono, decoded from Twilio's G.711 µ-law; each media message from Twilio is one frame. `OutboundAudio` takes frames in the same format. It regroups them into 20 ms frames, encodes them, and paces them so Twilio holds about 100 ms of audio ahead of playout. Set `SampleRate` on the call options for another rate; see [Choose The Audio Format](/reference/carrier-audio-call#choose-the-audio-format).

**`ReadDtmfAsync`** yields each key the caller presses, with `DtmfSource.Carrier`. Twilio's Media Streams carry no outbound digit events, so `SendDtmfAsync` sends digits to the caller as tones in the audio; see [DTMF](/guides/dtmf#send-digits-on-a-phone-call).

**Hanging up.** `HangUpAsync` ends the call through Twilio's REST API, then closes the socket. When the caller hangs up, Twilio stops the stream, the inbound audio completes, and the call ends with `RemoteHungUp`.

**Stopping speech.** This echo has nothing to interrupt. A voice agent that is speaking calls `ClearOutboundAudioAsync` when the caller talks over it: the call drops its queue and tells Twilio to drop the audio it buffered.

## Troubleshooting

### Twilio Gets 403 From The Webhook

The signature did not match. Check that `PUBLIC_URL` equals the tunnel's address exactly, with `https` and no trailing path, and that the number's webhook is that address plus `/phone/twilio`. Check `TWILIO_AUTH_TOKEN`. A tunnel that gives a new address on each start needs both updated. See [Carrier Security](/guides/carrier-security#the-public-url).

### The Call Connects And Drops At Once

The media socket was refused. If the server logs nothing, check that `app.UseWebSockets()` comes before `MapCarrierCalls`. To see why a request was refused, set `carriers.Rejected = r => Console.WriteLine(r);`. `InvalidToken` means more than 60 seconds passed between the webhook and the socket, or the socket reached another server instance. `InvalidMediaSignature` means the upgrade's signature did not match; see [Media Socket Signatures](/guides/carrier-security#media-socket-signatures).

### The Caller Hears A Busy Signal

The host refused the call. With `AudioCallHostOptions.MaxCalls` set, a call beyond the limit gets Twilio's busy reject.

### Nothing Reaches The Server

Check that the tunnel forwards to the port `dotnet run` listens on, and that the webhook method is `POST`.

## Next

- [Bridge Calls](/guides/bridge-calls): connect the phone caller to a browser.
- [Outbound Phone Calls](/guides/outbound-phone-calls): have the server dial a number.
- [Carrier Security](/guides/carrier-security): signatures, the public URL, and stream tokens.
- [CarrierAudioCall](/reference/carrier-audio-call): every option and counter of a phone call.
