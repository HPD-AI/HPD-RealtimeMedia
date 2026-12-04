# Configuration

This guide configures SIP endpoints, Twilio, WebRTC routes, and LiveKit routes from `appsettings.json`, environment variables, and secret stores: what each section holds, how values are written, how secrets stay out of files, and what happens when a value is wrong. It is for developers moving a call server from code to configuration.

## When To Use This

Use it when routes come from `AddSip`, `AddTwilio`, `AddWebRtc`, or `AddLiveKit` with a configuration section. Each takes any `IConfigurationSection`, so the section names are yours; the samples use `Sip`, `Twilio`, `WebRtc`, and `LiveKit`. [Configuration Schema](/reference/configuration-schema) lists every key with its default.

## Bind The Sections

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddWebRtc(builder.Configuration.GetSection("WebRtc"))
    .AddTwilio(builder.Configuration.GetSection("Twilio"))
    .AddSip(builder.Configuration.GetSection("Sip"));

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

Binding uses the configuration binding source generator, so it is trim and Native AOT safe.

## The Sip Section

```json
{
  "Sip": {
    "Name": "trunks",
    "Listen": "0.0.0.0:5060",
    "Transports": [ "Udp", "Tcp" ],
    "PublicAddress": "198.51.100.7",
    "Media": { "Ports": "10000-20000", "Codecs": [ "PCMU", "PCMA" ] },
    "Trunks": [
      { "Name": "twilio", "Preset": "Twilio", "TerminationName": "acme", "Numbers": [ "+15551234567" ] },
      {
        "Name": "pbx",
        "Address": "pbx.internal.example:5060",
        "AllowedSources": [ "10.0.0.0/8" ],
        "OptionsPing": { "Interval": "00:00:30" }
      }
    ]
  }
}
```

**The endpoint.** `Listen` is the address and port every listener binds, and `Transports` lists the listeners, UDP and TCP by default; a `Tls` transport listens on 5061 when `Listen` uses 5060. `Tls` holds the server certificate as a PEM pair (`CertificatePath`, `KeyPath`) or a PKCS#12 file. `PublicAddress` is the one address callers reach: it fills each listener's public host and, when it is an IP address, the media's advertised address. `Name` names the endpoint in logs, metrics, and its health check (default `sip`).

**Media.** `Media` sets the calls' port range, codecs in preference order (`Opus`, `PCMU`, `PCMA`, `L16`), SRTP with SDES (`Encryption`), packet time, hold style, and the jitter buffer. A trunk's own `Media` applies on top of the endpoint's.

**Trunks.** A trunk with `Preset` is built from the provider's published facts: `Twilio` (Elastic SIP Trunking, needing `TerminationName` and `Numbers`) or `Telnyx` (needing `UserName` and `Password`). Every key you set overrides the preset's value. Without a preset, the keys you set decide the trunk's parts: `Address` adds outbound calls, any of `AllowedSources`, `InboundNumbers`, `AllowedCallers`, `Authentication`, or `TrustIdentity` adds inbound calls, and `Registrar` adds a registration. `OptionsPing` pings the trunk's address and reports it in the endpoint's health check. [SIP Trunk Providers](/guides/sip-trunk-providers) explains the presets.

## The Twilio Section

```json
{
  "Twilio": {
    "AccountSid": "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "PublicBaseUrl": "https://calls.example.com",
    "CallerId": "+15551234567",
    "Calls": { "SampleRate": "16000" }
  }
}
```

`AccountSid` and `AuthToken` are required. `PublicBaseUrl` is the address Twilio reaches the server at; webhook signatures are checked against it, and dialing needs it. `TokenKey` signs media stream tokens, the same on every instance. `CallerId` is the caller ID of dialed calls that name none. `Calls` sets each call's options, such as the sample rate the handler reads and writes.

## The WebRtc Section

`Pattern` and `OpenApi` set the route. The media keys are shared with SIP: `Ports`, `BindAddress`, `AdvertisedAddress`, `Codecs`, and `JitterBuffer`. `GatheringTimeout`, `IcePolicy`, `IceTcp`, and `IceServers` (each with `Url`, `UserName`, `Credential`) set ICE.

## The LiveKit Section

```json
{
  "LiveKit": {
    "Url": "wss://livekit.example.com",
    "ApiKey": "APIxxxxxxxxxxxx",
    "Rooms": [ "support" ],
    "Participants": { "Kinds": [ "Standard", "Sip" ] },
    "Network": { "Ports": "50000-50100" },
    "Sip": { "TrunkId": "ST_xxxxxxxxxxxx" }
  }
}
```

`AddLiveKit(builder.Configuration.GetSection("LiveKit"))` reads it. `Url` and `ApiKey` name the server and the key that signs tokens and server API requests; `Rooms` are joined when the app starts. `Participants:Kinds` selects who becomes a call, `TrackVisibility` who hears each call's track, `Data` whether rooms carry data channels (default true; phone calls need them for DTMF), and `Audio` the Opus bitrate and DTX. `Network` sets the rooms' peer connections: `ForceRelay`, `IceServers`, `Ports`, `BindAddress`, `AdvertisedAddress`, `GatheringTimeout`, and `IceTcp` (default `Enabled`). `Sip:TrunkId` lets the route place phone calls through LiveKit SIP. See [LiveKit Rooms](/guides/livekit-rooms) and [Phone Calls Through LiveKit SIP](/guides/livekit-sip).

## Write Values

Every value is text, so a bad value is reported with its key rather than by the binder:

| Kind | Written as |
| --- | --- |
| Duration | `hh:mm:ss`, such as `00:00:30` or `00:00:00.020` |
| Boolean | `true` or `false` |
| Enumeration | The member's name in any case, such as `Udp` or `udp`; numbers are refused |
| Address and port | `0.0.0.0:5060` or `[::]:5060`; an address alone takes port 5060 |
| Port range | `10000-20000` |
| Address range | An address or CIDR block, such as `10.0.0.0/8` |
| List | A JSON array, or `Key:0`, `Key:1` in other providers |

## Keep Secrets Out Of Files

These keys are secrets: SIP `Password` (trunks and `Authentication`), `DigestKey`, and `Tls:Password`; Twilio `AuthToken`, `TokenKey`, `ApiKeySecret`, and `WebhookSharedKeySecret`; LiveKit `ApiSecret`; and each ICE server's `Credential`. They bind like any value, so set them where your app keeps secrets:

```bash
dotnet user-secrets set "Twilio:AuthToken" "<token>"
export Sip__Trunks__0__Password="<password>"
export Twilio__TokenKey="$(openssl rand -base64 32)"
export LiveKit__ApiSecret="<secret>"
```

A secret never appears in an error message or a log. `TokenKey` and `DigestKey` are base64 and at least 32 bytes; generate them with `openssl rand -base64 32`, and share each across instances.

## Validation

The `Sip`, `Twilio`, and `LiveKit` sections are validated when the app starts, before any route listens. A wrong value fails the start with an `OptionsValidationException` whose message starts with the key:

```text:no-line-numbers
Sip:Trunks:0:AllowedSources:1: '10.0.0.300/24' is not an address range.
```

Rules that need the whole endpoint are checked when the start creates it, with an `ArgumentException` that starts with the section's path: for example a `Media:AdvertisedAddress` that contradicts `PublicAddress`, or a host-name `PublicAddress` with media bound to a wildcard address. The TLS certificate's files are checked at validation and loaded when the endpoint is created. `AddWebRtc` binds its section when you call it, so a wrong `WebRtc` value throws `ArgumentException` from `AddWebRtc`, with the same key prefix.

## Change What Configuration Cannot Hold

The option types are immutable records. Each `configure` callback receives the options built from configuration and returns the options to use, usually with `with`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(
        async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct),
        host => host with { MaxCalls = 50 })
    .AddTwilio(builder.Configuration.GetSection("Twilio"), twilio => twilio with
    {
        CallStatusChanged = status => Console.WriteLine($"{status.CallSid}: {status.Status}")
    })
    .AddSip(builder.Configuration.GetSection("Sip"), sip => sip with
    {
        IncomingCall = (incoming, ct) => ValueTask.FromResult(SipCallDecision.Answer)
    });

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

Use it for hooks, a `TimeProvider`, certificates loaded in code, and anything else the schema does not hold. A callback that returns null throws `InvalidOperationException`.

## Pitfalls

- **Numbers in enumerations.** `"Transports": [ 0 ]` is refused; write the name.
- **A secret in `appsettings.json`.** It reaches source control. Use user secrets in development and environment variables or a key vault in production.
- **No `TokenKey` behind a load balancer.** Each instance signs with its own random key, so a media socket that reaches another instance than its webhook is refused. See [Deploy A Phone Service](/guides/deploy-a-phone-service#run-several-instances).
- **A preset key without `Preset`.** `TerminationName`, `Edge`, `Secure`, `Region`, and `Register` are refused unless the trunk names its preset.

## Next

- [Configuration Schema](/reference/configuration-schema): every key, type, and default.
- [Deploy A Phone Service](/guides/deploy-a-phone-service): public addresses, ports, TLS, and several instances.
- [Generic Host](/guides/generic-host): SIP routes without a web server.
