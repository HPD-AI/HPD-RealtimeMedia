# Development

This page is for contributors to HPD-RealtimeMedia itself: where the code lives, how to build and test it, how to run the browser harness, how to regenerate the contract and the clients, how to build the bundled libopus, and how to check Native AOT. To use the library in an app, start at [Getting Started](/getting-started/) instead.

## Prerequisites

- The .NET SDK that `global.json` at the repository root pins: `11.0.100`, rolling forward to later feature bands. The libraries and most test projects target `net11.0` and `net10.0`.
- Node.js 20 or later, for the TypeScript client and the browser harness.
- Chrome, for the browser harness.
- A C compiler, only to build libopus: `clang` on macOS, `cc` on Linux, `cl` on Windows.

Run every command on this page from the repository root.

## Repository Layout

```text:no-line-numbers
dotnet/shared/src/HPD-RealtimeMedia/
  HPD-RealtimeMedia.slnx        the solution: libraries, tools, and tests
  src/                          one folder per package
  tools/
    HPD-RealtimeMedia.SDK.Contract          contract reader, validator, IR
    HPD-RealtimeMedia.TypeScriptGenerator   the TypeScript client generator
    HPD-RealtimeMedia.SDK.Generator         hpd-realtime-media-sdk, the CLI
  contracts/
    hpd-realtime-media-v3.json  the signaling contract (OpenAPI 3.1)
    conformance/signaling.json  fixtures every client and the server run
dotnet/shared/test/HPD-RealtimeMedia/
                                one folder per test project
typescript/hpd-realtime-media-client/
                                @hpd/realtime-media-client
```

`src/` holds `HPD-RealtimeMedia` (the convenience package with BouncyCastle DTLS defaults), `HPD-RealtimeMedia.AspNetCore`, `HPD-Calls` (`Call` and `CallHost`), `HPD-Calls.Rtp` (`RtpCall`, `RtpCallOptions`, and `RtpAudioCodec`), `HPD-Audio.Rtp` (`AudioPipeline`, the media map, and the RTP audio pumps), `HPD-Media.RtpTransport` (`RtpTransport` and its senders and receivers), `HPD-Calls.WebRTC` (`WebRtcCall` and the endpoint), `HPD-Calls.Sip`, `HPD-Calls.Carriers`, `HPD-Calls.LiveKit`, `HPD-Audio.Codecs.Opus.Native`, and the protocol packages from `HPD-Media.Sdp` to `HPD-Media.WebRTC`. The [package map](/reference/) shows how they depend on each other.

The test projects that matter most when you change the call or its signaling:

| Project | Covers |
| --- | --- |
| `HPD.Calls.Tests` | `CallHost`: admission, state broadcast, ending, and handler failures |
| `HPD.Media.RtpTransport.Tests` | `RtpTransport`: the send path, header extensions, the pacer on fake time, the demultiplexer, RTCP timing and reports, retransmission, keying, latching, and the allocation gates |
| `HPD.Audio.Rtp.Tests.Pipeline` | `RtpAudioMediaMap` and `RtpAudioMediaMapSide`, the inbound and outbound pumps, and pipeline resynchronization |
| `HPD.Media.Dtls.BouncyCastle.Tests` | The DTLS-SRTP handshake, `AudioPipeline` on an `RtpTransport`, `WebRtcPeerConnection` (negotiation, routing, restarts), and the `WebRtcCall` end-to-end tests |
| `HPD.Media.Sctp.Tests` | SCTP and data channels: chunk codecs, the association's states, a loss, reorder, and duplicate simulator, fuzzing of the chunk parser, and telemetry |
| `HPD.Media.LiveKit.Tests` | The LiveKit protobuf codec and its generator against the golden vectors, access tokens, the signal client, the room connection and its recovery against a scripted signal server, and `LiveKitServerClient` |
| `HPD.Calls.LiveKit.Tests` | `LiveKitRooms`, `LiveKitCall`, and `LiveKitDialer`: which participants become calls, how calls end, recovery, SIP participants, dialing, and the options |
| `HPD.Media.LiveKit.Interop.Tests` | The room client, calls, ICE-TCP, recovery, the server API, and LiveKit SIP against a real LiveKit server in Docker; see [LiveKit Interop Tests](#livekit-interop-tests) |
| `HPD.RealtimeMedia.AspNetCore.Tests` | The HTTP mapping and the committed contract |
| `HPD.RealtimeMedia.Sdk.Tests` | The contract reader, client drift, and server-side conformance |
| `HPD.Audio.Codecs.Opus.Tests` | Opus encoding and decoding through libopus |
| `HPD.Media.Sdp.Tests.Vectors` | `SdpMediaNegotiator` against the offer and answer rules of RFC 9429 and RFC 8285 |
| `HPD.Media.WebRTC.Tests.AotSmoke` | ICE, STUN, and TURN, including the TURN server tests, and the peer connection's transceivers under Native AOT |
| `HPD.Media.AotSmoke.App` | The Native AOT smoke app, outside xUnit |
| `HPD.Media.WebRTC.BrowserHarness` | Manual interop with Chrome |

The `*.Tests.Vectors` projects test each protocol layer against test vectors. `HPD.Audio.Codecs.Tests.Allocation` tests the G.711 and Opus codec adapters, and `HPD.Audio.Pump.Tests.Allocation` the bounded audio frame pipe.

## Build And Test

Run every test project in the solution:

```bash
dotnet test dotnet/shared/src/HPD-RealtimeMedia/HPD-RealtimeMedia.slnx
```

Most test projects run twice, once on `net11.0` and once on `net10.0`. Three groups of tests skip themselves unless you set something up.

### Release-Only Allocation Test

`SteadyStateMedia_WithADirectInboundSink_AllocatesNothingPerFrame` in `HPD.Media.Dtls.BouncyCastle.Tests` measures a running pipeline's allocations process-wide. A Debug build compiles async state machines as classes, so the test skips itself there. Run it in Release:

```bash
dotnet test dotnet/shared/src/HPD-RealtimeMedia/HPD-RealtimeMedia.slnx -c Release
```

### TURN Server Tests

Five tests need a real TURN server: two relayed audio tests in `HPD.Media.Dtls.BouncyCastle.Tests` and three allocation tests in `HPD.Media.WebRTC.Tests.AotSmoke`. They skip unless the first three of these variables are set:

| Variable | Value |
| --- | --- |
| `HPD_TURN_URL` | The server as a `turn:` URI with host and port, such as `turn:127.0.0.1:3478` |
| `HPD_TURN_USERNAME` | A user name the server accepts |
| `HPD_TURN_PASSWORD` | That user's password |
| `HPD_TURN_STALE_NONCE_SECONDS` | Optional. The server's nonce lifetime; the stale-nonce test waits one second longer. Defaults to `2`, to match coturn run with `--stale-nonce=2`. |

[TURN And Relay](/guides/turn-and-relay) covers running coturn.

### libopus Tests

The Opus tests and the Opus call tests load the libopus that `HPD-Audio.Codecs.Opus.Native` copies into each test's output from its staged build. Set `HPD_LIBOPUS_PATH` to test another library file instead. With neither, they look in common system locations, and skip with a message if nothing is found. A fresh clone has nothing staged until you [build libopus](#build-libopus).

### LiveKit Interop Tests

`HPD.Media.LiveKit.Interop.Tests` runs against `livekit/livekit-server:v1.14.1 --dev` in Docker. It needs Docker running; it uses `~/.docker/bin/docker` when that file exists (Docker Desktop on macOS), else `docker` on the `PATH`. Without Docker every test is skipped with the reason. A missing image is pulled on first use.

```bash
dotnet test dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.LiveKit.Interop.Tests -f net11.0
```

The tests run one at a time. Each server runs in its own container, with the signal port and an RTC UDP range published on `127.0.0.1` and `node_ip: 127.0.0.1`, since Docker Desktop on macOS has no host networking. The main server has its built-in TURN on; the ICE-TCP test starts a second server whose UDP ports are not published and whose TURN is off, so only `rtc.tcp_port` carries media. The SIP tests start `redis:7`, a server configured with it, `livekit/sip:v1.29.0`, and Asterisk 22 (`andrius/asterisk:22.11.0_debian-trixie`) as the phone network. Each container's log is written next to the test assembly. [Compatibility](/reference/compatibility#livekit) lists what the runs verified.

## The Browser Harness

`HPD.Media.WebRTC.BrowserHarness` serves a page where Chrome's own WebRTC stack calls HPD through the TypeScript client and `MapCalls`. Build the client first, then run the harness:

```bash
cd typescript/hpd-realtime-media-client
npm install && npm run build
cd ../..
dotnet run --project dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.WebRTC.BrowserHarness
```

It listens on `http://localhost:5199/` and serves the client's `dist` folder at `/client`. Pass options after `--`:

| Option | Default | Effect |
| --- | --- | --- |
| `--port` | `5199` | The HTTP port. |
| `--address` | The first LAN IPv4 address, else loopback | The `AdvertisedAddress` for every call. |
| `--libopus` | The bundled libopus | Another libopus file; the harness then offers Opus from it, then PCMU. |

Open the page in Chrome. The page sends a 440 Hz tone in place of the microphone, and the server sends back 600 Hz. Each side measures the other's tone.

| Button | What it does |
| --- | --- |
| **Start (browser offers)** | Connects with `RealtimeCall` to `/offer`. HPD is the ICE-controlled side and the DTLS client. |
| **Start (HPD offers)** | Fetches HPD's offer from `/hpd-offer`, answers it with a plain `RTCPeerConnection`, and posts the answer to `/hpd-answer`. HPD is the ICE-controlling side and, because Chrome answers `active`, the DTLS server. |
| **Restart ICE** | Calls `restart()` on the client's call. The page records the local ufrag, the selected candidate pair, and packet counts before, and again 4 seconds after, under `restarts`. |

Add `?srtp=gcm` to the page URL to send the browser's offer to `/gcm/offer`, a second `WebRtcCallEndpoint` whose `SrtpProfiles` holds only AES-GCM. Both endpoints share one `CallHost`, so the same handler runs every call.

`GET /status` returns what the server reads from its current call: `mode`, `error`, `state`, `failure`, `receivedRtpPackets`, `droppedRtpPackets`, `roundTripMs`, `browserReportLost`, `browserReportJitter`, `srtpProfile`, `dtlsRole`, `iceRemote`, `mediaMapVersion`, `inboundSampleRate`, and `inboundToneRatio`. The last is the received 440 Hz tone over 1300 Hz, in dB. The page polls it every 500 ms and shows it under `hpd`, next to Chrome's numbers. The same state is on `window.harness` in the page.

[Debugging A Call](/guides/debugging-a-call#use-the-browser-harness-as-a-reference) uses the harness as a reference for app developers.

## Regenerate The Contract And Clients

After changing the signaling surface, rewrite the committed contract from the server:

```bash
HPD_REALTIME_MEDIA_UPDATE_CONTRACT=1 dotnet test dotnet/shared/test/HPD-RealtimeMedia/HPD.RealtimeMedia.AspNetCore.Tests -f net11.0
```

Then regenerate the TypeScript client from it:

```bash
dotnet run --project dotnet/shared/src/HPD-RealtimeMedia/tools/HPD-RealtimeMedia.SDK.Generator -- --target typescript --input dotnet/shared/src/HPD-RealtimeMedia/contracts/hpd-realtime-media-v3.json --output typescript/hpd-realtime-media-client
```

Finish with `npm test` in the client folder, which builds it, runs its tests, and runs the conformance fixtures, and with the tests in `HPD.RealtimeMedia.Sdk.Tests`. [Generate A Client](/clients/generate-a-client) explains each step, the drift test, and the generator's options.

## Build libopus

`HPD-Audio.Codecs.Opus.Native` carries libopus 1.5.2 for `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64` (glibc), and `win-x64`. `pack/prepare-libopus.cs` builds it from the pinned upstream release:

```bash
dotnet run --file dotnet/shared/src/HPD-RealtimeMedia/src/HPD-Audio.Codecs.Opus.Native/pack/prepare-libopus.cs -- --output-root dotnet/shared/src/HPD-RealtimeMedia/src/HPD-Audio.Codecs.Opus.Native/obj/OpusPack
```

The script downloads `opus-1.5.2.tar.gz`, checks its published SHA-256, and compiles upstream's `Makefile.unix` sources and defines (floating point, `USE_ALLOCA`) with the host's C compiler. It loads each library it can run to check that it reports `libopus 1.5.2`. It writes `runtimes/<rid>/native` under the output root and records every digest in `libopus-manifest.json`.

Each platform stages its own runtime identifiers:

| Host | Stages | Notes |
| --- | --- | --- |
| macOS | `osx-arm64` and `osx-x64` | Both from one run. |
| Linux | The host's own, `linux-x64` or `linux-arm64` | |
| Windows | `win-x64` | Run from a Visual Studio developer prompt, so `cl` is found. |

Run it on each platform into the same output root; the manifest merges. `--rid <rid>` (repeatable) chooses the identifiers, and `--cc <compiler>` picks another compiler.

Builds and tests use whatever is staged: projects that reference the package get the staged libraries under `runtimes/<rid>/native` in their output. Packing is stricter. `dotnet pack` fails with `libopus is not staged for:` and the missing identifiers until all five are staged. [Native libopus](/reference/native-libopus) covers the manifest and licensing.

## The Native AOT Smoke App

`HPD.Media.AotSmoke.App` is a console app that exercises the trim-sensitive code paths without xUnit or reflection: the signaling JSON, SDP parsing and negotiation, STUN and TURN messages, RTP and RTCP, SRTP, the DTLS-SRTP handshake, libopus, the RTP audio pumps, and a full `WebRtcCall` over loopback with the endpoint JSON. Publish it with Native AOT. This command, for zsh on macOS arm64, prints every warning, IL trim and AOT warnings included, and keeps `dotnet publish`'s exit code. It hides only the linker's notice about the clang module cache (lines with `clang/ModuleCache` or `built with -gmodules`), which comes from the macOS SDK. A clean publish prints no `warning IL` line:

```bash
dotnet publish './dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.AotSmoke.App/HPD.Media.AotSmoke.App.csproj' --framework net10.0 -c Release -r osx-arm64 /p:PublishAot=true --nologo -m:1 2>&1 | grep -v -e 'clang/ModuleCache' -e 'built with -gmodules'; exit ${pipestatus[1]}
```

Then run the binary:

```bash
./dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.AotSmoke.App/bin/Release/net10.0/osx-arm64/publish/HPD.Media.AotSmoke.App
```

It prints `libopus smoke:` with the libopus version, or `libopus smoke skipped:` when nothing is staged, and ends with `HPD.Media AOT smoke passed.` Any failed check stops it with an exception. `HPD_LIBOPUS_PATH` points it at another libopus; a path that does not load is a failure, not a skip. [Native AOT](/guides/native-aot#what-was-verified) lists the targets verified so far.

## Next

- [Generate A Client](/clients/generate-a-client): the contract pipeline and adding a language.
- [Debugging A Call](/guides/debugging-a-call): reading a call's state against Chrome's.
- [Native libopus](/reference/native-libopus): the bundled builds, the manifest, and licensing.
