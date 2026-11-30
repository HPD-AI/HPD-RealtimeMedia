# Answer A SIP Trunk

Build a .NET service with no web server that answers calls from a SIP trunk, plays a greeting, and echoes the caller. This page is for developers who connect a voice agent or an IVR to the phone network over SIP.

## Prerequisites

- The .NET 10 SDK or later.
- A 16-bit PCM WAV file to use as the greeting, at any sample rate, mono or stereo.
- To take calls from the phone network: a Telnyx SIP credential connection (a user name and password) with a phone number assigned to it, and a server with a public IP address where UDP and TCP port 5060 and UDP ports 10000 to 20000 are open.
- To try it on one machine first: a softphone. No account is needed.

You do not need ASP.NET Core, a PBX, or a media server. For a Twilio number answered over a WebSocket instead, see [Answer A Phone Call](/getting-started/answer-a-phone-call); [Choose A Route](/guides/choose-a-route) compares the two.

::: info
SIP calls run in the test suite and against Asterisk, FreeSWITCH, and Kamailio in Docker. A call through a carrier's SIP trunk, Telnyx included, is not verified. See [Compatibility](/reference/compatibility).
:::

## Create The Project

```bash
dotnet new worker -o PhoneAgent
cd PhoneAgent
rm Worker.cs
dotnet add package HPD-RealtimeMedia.Hosting
```

Copy your greeting into the project folder as `greeting.wav`, and set it to copy to the output folder, or run the app from the project folder.

## Write The Service

Replace `Program.cs` with this:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls<Agent>()
    .AddSip(builder.Configuration.GetSection("Sip"));
builder.Build().Run();

sealed class Agent(ILogger<Agent> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        log.LogInformation("Call {Id} from {From} via {Route}", call.Id, call.From, call.Route);
        await using (var greeting = new WavAudioSource("greeting.wav"))
        {
            await call.PlayAsync(greeting, ct);
        }

        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

## Try It On One Machine

Put this in `appsettings.json`. It listens on loopback and accepts calls that match no trunk, which suits a softphone on the same machine:

```json
{
  "Sip": {
    "Listen": "127.0.0.1:5060",
    "AcceptCallsWithoutTrunk": true,
    "Media": { "BindAddress": "127.0.0.1" }
  }
}
```

Run it with `dotnet run`, then dial `sip:echo@127.0.0.1` from the softphone.

## Connect The Trunk

On the server, replace the `Sip` section with the trunk. Set `PublicAddress` to the server's public IP address:

```json
{
  "Sip": {
    "Listen": "0.0.0.0:5060",
    "Transports": [ "Udp", "Tcp" ],
    "PublicAddress": "198.51.100.7",
    "Media": { "Ports": "10000-20000" },
    "Trunks": [
      {
        "Name": "telnyx",
        "Preset": "Telnyx",
        "Register": true,
        "UserName": "acme",
        "Numbers": [ "+15557654321" ]
      }
    ]
  }
}
```

Pass the connection's password as an environment variable, which configuration reads as `Sip:Trunks:0:Password`:

```bash
export Sip__Trunks__0__Password="<your connection password>"
dotnet run
```

Call your Telnyx number from a phone.

## You Succeeded If

- The log shows `SIP endpoint sip started.` with the listeners, media, and trunks, and, for the trunk, `trunk telnyx registered.`
- A call logs `Call ... from ... via sip:telnyx` (`via sip` for the softphone), and you hear the greeting, then your own voice.
- Hanging up logs `Call ... on route sip:telnyx ended: RemoteHungUp after ... s.`

## What Happens

**`Host.CreateApplicationBuilder`** is the .NET generic host: configuration, logging, and dependency injection with no web server.

**`AddAudioCalls<Agent>()`** registers `Agent` as the handler of every call. The host creates a dependency injection scope for each call and resolves a new `Agent` in it, so the handler can take scoped services such as a database context. The handler starts once the call is connected.

**`AddSip`** binds the `Sip` section into a SIP endpoint, starts it with the app, and stops it at shutdown, ending its calls with `HostStopped`. Invalid configuration stops the app at startup with a message that names the key. [Configuration](/guides/configuration) lists every key.

**`PublicAddress`** is the one address the provider needs to reach you. It goes into SIP signaling and into the SDP that tells the provider where to send audio. Without it, a server behind NAT connects calls with no audio, and the endpoint logs `SipNoPublicAddress` at startup.

**The `Telnyx` preset** fills in what Telnyx publishes: the region's proxy `sip.telnyx.com`, the addresses Telnyx sends calls from (other sources get `403`), numbers in E.164 with a `+`, and at most 20 calls per second. `Register` registers the credential connection at the proxy, so Telnyx delivers calls to this endpoint. [SIP Trunk Providers](/guides/sip-trunk-providers) lists every value and its source.

**`Media.Ports`** fixes the UDP range for audio, so a firewall can allow it.

**`PlayAsync`** converts the WAV file to the call's format, 8000 Hz mono for G.711, and plays it in real time. It returns once the greeting has been sent. See [Play Audio](/guides/play-audio).

## Troubleshooting

### The Trunk Does Not Register

The log shows `trunk telnyx did not register (403)` or another status. Check the user name and password, and that the server can reach `sip.telnyx.com` on port 5060.

### Calls Connect With No Audio

Check `PublicAddress` and the startup warnings. The provider must reach UDP ports 10000 to 20000 on that address. See [Deploy A Phone Service](/guides/deploy-a-phone-service).

### Calls Get 403

The call came from an address the trunk does not allow. Providers change their address lists; [SIP Trunk Providers](/guides/sip-trunk-providers#override-a-preset) shows how to override them.

### The Softphone Gets No Answer

Check that the softphone dials `127.0.0.1` on port 5060 over UDP or TCP, and that no other program holds port 5060.

## Next

- [Answer SIP Calls](/guides/sip-calls): decide each call, ring before answering, and trunks of your own.
- [Place A Phone Call](/getting-started/place-a-phone-call): dial out through the same trunk.
- [Generic Host](/guides/generic-host): health checks and hosting a SIP service.
