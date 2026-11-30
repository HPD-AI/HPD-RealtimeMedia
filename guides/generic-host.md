# Generic Host

This guide runs SIP calls on the .NET generic host with no web server: a handler with services of its own, SIP endpoints from configuration, code-only options, and how the endpoints start and stop. It is for developers building a SIP-only service, such as an agent that answers a trunk.

## When To Use This

Use `HPD-RealtimeMedia.Hosting` when every call arrives or leaves over SIP. Browser calls and carrier media streams need HTTP routes, so they need [ASP.NET Core](/guides/aspnet-core), which builds on this package and takes the same `AddSip`.

```bash
dotnet add package HPD-RealtimeMedia.Hosting
```

Start from a worker project (`dotnet new worker`), which references `Microsoft.Extensions.Hosting`. The package brings `HPD-RealtimeMedia`, so every call kind and the SIP stack come with it.

## Answer A Trunk

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls<Agent>()
    .AddSip(builder.Configuration.GetSection("Sip"));
builder.Build().Run();

sealed class Agent(ILogger<Agent> log) : IAudioCallHandler
{
    private static readonly AudioFormat Narrowband = new() { SampleRate = 8000, ChannelCount = 1, SampleFormat = AudioSampleFormat.Pcm16 };

    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        log.LogInformation("Call {CallId} connected on {Route}", call.Id, call.Route);
        await using (IAudioSource beep = AudioSources.Tone(440, Narrowband, TimeSpan.FromSeconds(1)))
        {
            await call.PlayAsync(beep, ct);
        }

        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

```json
{
  "Sip": {
    "Listen": "0.0.0.0:5060",
    "Transports": [ "Udp", "Tcp" ],
    "PublicAddress": "198.51.100.7",
    "Media": { "Ports": "10000-20000" },
    "Trunks": [
      { "Name": "telnyx", "Preset": "Telnyx", "UserName": "acme", "Password": "...", "Numbers": [ "+15557654321" ] }
    ]
  }
}
```

The handler plays a one-second tone and then echoes the caller. It starts once the call connects, so audio flows at once. `PlayAsync` converts the tone to the call's format and paces it; [Play Audio](/guides/play-audio) covers sources and barge-in. Each call gets its own dependency injection scope, so `Agent` can take scoped services such as a database context.

The `Sip` section sets the listeners, the one public address that goes into signaling and media, the media port range, and a trunk built from the Telnyx preset. [Configuration](/guides/configuration) walks through every part, and keeping `Password` out of `appsettings.json`. [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk) runs a service like this step by step.

## Set Options In Code

The `configure` callback of `AddSip` receives the options built from configuration and returns the options to use. It sets what configuration cannot hold, such as the incoming-call hook:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddSip(builder.Configuration.GetSection("Sip"), options => options with
    {
        IncomingCall = (incoming, ct) => ValueTask.FromResult(
            incoming.Trunk is null ? SipCallDecision.Reject(403) : SipCallDecision.Answer)
    });
builder.Build().Run();
```

For options built entirely in code, pass a factory instead of a section: `.AddSip(services => new SipEndpointOptions { ... })`. The factory runs once, before the routes start, and can resolve services.

## Run Several Endpoints

Call `AddSip` once per endpoint, for example a public trunk and an internal PBX. Each endpoint needs a distinct `Name`, which appears in its logs, metrics, and health check. Resolve them with `GetServices<SipEndpoint>()`, or one by name with `GetRequiredKeyedService<SipEndpoint>("pbx")`.

## Place Calls

`IAudioCallDialer` places calls on every route that can dial, which on the generic host means every SIP endpoint with an outbound trunk. The returned call is admitted and connecting, and the handler runs for it once it answers. [Place A Phone Call](/getting-started/place-a-phone-call) shows it, and [IAudioCallDialer](/reference/audio-call-dialer) lists the routing rules.

## How The Endpoints Start And Stop

One hosted service starts every endpoint with the app, in the order added: each binds its listeners, registers its trunks, and logs a summary. Invalid configuration fails the app's start with a message that starts with the configuration key, such as `Sip:Trunks:0:AllowedSources:1: '10.0.0.300/24' is not an address range.` When the app stops, the endpoints stop in reverse order, their calls end with `HostStopped`, and then the host is disposed.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `section` on `AddSip` | `IConfigurationSection` | none | The endpoint's configuration; see [Configuration Schema](/reference/configuration-schema). |
| `configure` on `AddSip` | `Func<SipEndpointOptions, SipEndpointOptions>?` | `null` | Changes the options built from the section. |
| `configure` on `AddAudioCalls` | `Func<AudioCallHostOptions, AudioCallHostOptions>?` | `null` | Changes the host options, such as `MaxCalls` or `HandlerStart`. |

## Pitfalls

- **Ringing without `Admitted`.** A `Ring` decision needs `HandlerStart = AudioCallHandlerStart.Admitted`; under the default the endpoint answers the INVITE with 500 and logs an Error.
- **Two endpoints with one name.** The app's start fails; give each `AddSip` its own `Name`.
- **No public address.** An endpoint on a wildcard address with public trunks logs `SipNoPublicAddress` at start, and its calls connect without audio. See [Deploy A Phone Service](/guides/deploy-a-phone-service#fix-the-startup-warnings).
- **Calling `AddAudioCalls` twice.** The second call throws `InvalidOperationException`; add every endpoint to the builder the first call returned.

## Next

- [Configuration](/guides/configuration): the SIP schema, presets, secrets, and validation.
- [Observability](/guides/observability): logs, metrics, traces, and health checks.
- [Answer SIP Calls](/guides/sip-calls): trunks, the decision hook, ring and answer.
