# Native AOT

This guide publishes a call server as one native executable with Native AOT, and explains what makes the libraries safe to trim and where the bundled libopus goes. It is for developers deploying a server without a .NET runtime on the target machine.

## When To Use This

Use Native AOT for one native executable with no .NET runtime to install. Every HPD-RealtimeMedia package is marked `IsAotCompatible`.

## Set Up The Project

Add `PublishAot` to the `PropertyGroup` of your project file. A server from [Answer A Browser Call](/getting-started/answer-a-browser-call) needs nothing else:

```xml
<PropertyGroup>
  <TargetFramework>net10.0</TargetFramework>
  <Nullable>enable</Nullable>
  <ImplicitUsings>enable</ImplicitUsings>
  <PublishAot>true</PublishAot>
</PropertyGroup>
```

Keep the package reference that `dotnet add package HPD-RealtimeMedia.AspNetCore` wrote. A service on the generic host references `HPD-RealtimeMedia.Hosting` instead.

## Write The Server

This `Program.cs` answers calls and echoes the audio. It uses `CreateSlimBuilder`, ASP.NET Core's smaller host for Native AOT:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.RealtimeMedia;

var builder = WebApplication.CreateSlimBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
    {
        // The call is connected here: echo until it ends.
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    })
    .AddWebRtc(options => options with { OpenApi = true });

var app = builder.Build();
Console.WriteLine(RealtimeMediaDefaults.OpusVersion ?? "libopus not loaded; offering PCMU");
app.MapAudioCalls(); // POST, PATCH, and DELETE /offer
app.MapOpenApi();    // /openapi/hpd-realtime-media-v2.json
app.Run();
```

## Publish

Publish for one runtime identifier:

```bash
dotnet publish -r osx-arm64 -c Release
```

Replace `osx-arm64` with your target, such as `linux-x64`, `linux-arm64`, `osx-x64`, or `win-x64`. The executable and the native libopus land in `bin/Release/net10.0/<rid>/publish/`. Deploy that folder, not the executable alone.

Run the executable directly. It is named after your project, `EchoCall` for the quickstart's:

```bash
./bin/Release/net10.0/osx-arm64/publish/EchoCall
```

## What Makes It Trim-Safe

Native AOT removes code it cannot see being used, and it cannot generate code at run time. Five pieces keep the call path visible to the compiler:

| Piece | Where | Why it matters |
| --- | --- | --- |
| `WebRtcAudioCallJsonContext` | `HPD.Audio.WebRTC` | Source-generated JSON for `WebRtcOfferRequest`, `WebRtcOfferResponse`, `WebRtcCandidateRequest`, and `WebRtcHangUpRequest`. No reflection-based serialization. |
| `AudioCallProblemJsonContext` | `HPD.RealtimeMedia.AspNetCore` | Source-generated JSON for the `AudioCallProblem` body and the `AudioCallFailure` wire names. |
| The request delegate generator | `HPD-RealtimeMedia.AspNetCore` project | The routes that `MapAudioCalls` maps are generated at build time, so they are trim- and AOT-safe. |
| The configuration binding source generator | `HPD-RealtimeMedia.Hosting` and `HPD-RealtimeMedia.AspNetCore` projects (`EnableConfigurationBindingGenerator`) | `AddSip`, `AddTwilio`, and `AddWebRtc` bind their configuration sections with generated code. The settings types hold text and lists only, and the mappers turn them into option records, so binding needs no reflection. |
| Unmanaged function pointers | `HPD.Audio.Codecs.Opus` | libopus is loaded with `NativeLibrary` and its exports are called through `delegate* unmanaged[Cdecl]` pointers. That needs no global resolver, and a missing library is a `TryCreate` failure with a message, not a type-load crash. |

`AddWebRtc` puts both JSON contexts first in the HTTP JSON options. You do not add a JSON context of your own for signaling, and you do not enable the binding generator in your project for the library's own sections.

## Where libopus Goes

`HPD-RealtimeMedia` brings `HPD-Audio.Codecs.Opus.Native`, which carries libopus 1.5.2 for `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64`, and `win-x64`. The publish folder carries the library under `runtimes/<rid>/native` (`libopus.dylib` on macOS, `libopus.so` on Linux, `opus.dll` on Windows), and depending on how the package is consumed, also beside the executable.

The defaults load libopus lazily: the first call that writes its description with the defaults' Opus loads it, as does the first read of `RealtimeMediaDefaults.OpusVersion`. Reading `RealtimeMediaDefaults.WebRtc` or `RealtimeMediaDefaults.Codecs` loads nothing. With no explicit path it looks in this order:

1. `runtimes/<rid>/native` under the application folder.
2. The application folder itself.
3. A libopus installed on the system.

When none loads, calls with the defaults offer and accept PCMU alone, and `RealtimeMediaDefaults.OpusVersion` is null. Print it at startup to check that the published binary found its libopus:

```csharp
Console.WriteLine(RealtimeMediaDefaults.OpusVersion ?? "libopus not loaded; offering PCMU");
```

## What Was Verified

| Target | What ran | Result |
| --- | --- | --- |
| `osx-arm64` | The repository's AOT smoke app: a full `WebRtcAudioCall` over loopback, with a frame carried, the endpoint JSON round-tripped, and the bundled libopus loaded; and two `SipStack`s over UDP, TCP, and TLS with a digest-authenticated REGISTER resolved through NAPTR and SRV, and INVITE, ACK, and BYE on each transport | Published and ran with 0 IL warnings |
| `osx-arm64` | The server above: `CreateSlimBuilder`, `AddAudioCalls`, `AddWebRtc` with the OpenAPI document, `MapAudioCalls`, and `MapOpenApi` | Published with 0 warnings; ran, loaded libopus 1.5.2, served the OpenAPI document and a typed `unknown_call` refusal |
| `osx-arm64` | A scratch app consuming the libopus package, built for a specific runtime identifier | Loaded libopus 1.5.2 from the application folder |
| `linux-arm64` | An earlier version of the smoke app, covering the layers below `WebRtcAudioCall`, published in a Linux container | Published and ran |
| `osx-x64`, `linux-x64`, `win-x64` | Nothing | Not verified |

A full call and the bundled libopus under Native AOT are verified only on `osx-arm64`. Windows is not verified.

The smoke app is `HPD.Media.AotSmoke.App` in the framework repository, under `dotnet/shared/test/HPD-RealtimeMedia`. It also holds a hosting block: the generic host with `AddAudioCalls`, two SIP endpoints added with `AddSip` from in-memory configuration, one call from one endpoint to the other with audio heard on both sides, and `hpd.calls.admitted` recorded through the application's meter factory.

## Options

| Property | Value | Effect |
| --- | --- | --- |
| `PublishAot` | `true` | `dotnet publish` produces a native executable. |
| `-r` on `dotnet publish` | A runtime identifier | The platform to compile for. Required for Native AOT. |

## Pitfalls

- **The macOS firewall prompt.** A newly built executable can trigger "Do you want the application to accept incoming network connections?". Until you click **Allow**, Chrome's connectivity checks get no response and the call fails with `ice_failed`.
- **PCMU instead of Opus.** The binary was copied without its libopus. Deploy the whole publish folder, and check `RealtimeMediaDefaults.OpusVersion`.
- **Trim warnings from your own code.** The libraries publish without IL warnings; a warning names code in your project or another package. Use source-generated JSON for your own types, as the libraries do.
- **Addresses still apply.** A native binary binds and advertises addresses the same way. Off one machine, set `AdvertisedAddress` or TURN as [Network Scenarios](/guides/network-scenarios) describes.

## Next

- [Containers](/guides/containers): run the published binary in Docker or Kubernetes.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP ports a call uses.
- [Native libopus](/reference/native-libopus): the bundled builds, the build script, and licensing.
