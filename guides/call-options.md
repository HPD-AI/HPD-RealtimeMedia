# Call Options

This guide lists every option a WebRTC call takes, at each of its three levels, shows how to start from `RealtimeMediaDefaults.WebRtc` and change only what you need, and says when to change each option. It is for developers configuring calls for a real deployment.

## When To Use This

Read this when the defaults stop fitting: the browser is on another machine, you need TURN, you want G.711 only, or you want quality numbers sooner. Every WebRTC call and every `WebRtcCallEndpoint` takes one `WebRtcCallOptions` instance. The endpoint passes the same instance to every call it answers; for calls that need different options, run [several endpoints](/guides/multiple-endpoints) on one host.

## The Three Levels

Options are records that build on each other. Each call kind sees only the options that apply to it:

```text:no-line-numbers
CallOptions          every call kind       Audio: InboundAudioSink,
  ^                                             InboundFrameCapacity,
  |                                             DetectInBandDtmf
RtpCallOptions       calls carried on RTP  Codecs, BindAddress, Ports,
  ^                                             AdvertisedAddress, RtcpInterval
  |                                             JitterBuffer, Scheduling
WebRtcCallOptions    WebRTC calls          Dtls, IceServers, IcePolicy,
                                                Certificate, SrtpProfiles,
                                                GatheringTimeout
```

| Level | Namespace | Kind | Members |
| --- | --- | --- | --- |
| `CallOptions` | `HPD.Calls` | abstract record | The call's audio options, in `Audio`: how decoded inbound audio is delivered, and in-band DTMF. |
| `RtpCallOptions` | `HPD.Calls.Rtp` | abstract record, derives from `CallOptions` | Codecs, addressing, RTCP, inbound playout, and outbound scheduling. |
| `WebRtcCallOptions` | `HPD.Calls.WebRTC` | sealed record, derives from `RtpCallOptions` | DTLS, ICE, and SRTP. |

You create only the last level; the first two are abstract. A `WebRtcCallOptions` instance carries every member of all three, and a `with` expression on it can change any of them.

## Start From The Defaults

`RealtimeMediaDefaults`, in `HPD.RealtimeMedia`, has three members:

| Member | Type | Value |
| --- | --- | --- |
| `WebRtc` | `WebRtcCallOptions` | `Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls()` and `Codecs = Codecs`. Every other option keeps its record default. |
| `Codecs` | `IReadOnlyList<RtpAudioCodec>` | Always Opus, then PCMU. Where libopus does not load, the Opus entry is unavailable and calls offer and accept PCMU alone. |
| `OpusVersion` | `string?` | The loaded libopus version, such as `libopus 1.5.2`, or null when Opus is unavailable. Reading it loads libopus. |

`WebRtc` and `Codecs` build a new instance on every read. Read `WebRtc` once and keep the result.

Reading `WebRtc` or `Codecs` loads nothing. libopus loads once per process, when a call that lists the defaults' Opus first writes its description, or when you read `OpusVersion`. Replace `Codecs` with a list without the defaults' Opus, as in [G.711 Without libopus](#g-711-without-libopus), and it never loads.

```csharp
using HPD.Calls.Rtp;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

Console.WriteLine(RealtimeMediaDefaults.OpusVersion ?? "Opus unavailable: offering PCMU only");

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc; // read once, then reuse
foreach (RtpAudioCodec codec in options.Codecs)
{
    Console.WriteLine($"{codec.RtpMap.EncodingName}/{codec.RtpMap.ClockRate} available: {codec.IsAvailable()}");
}
```

On a platform with the bundled libopus this prints `libopus 1.5.2`, `opus/48000 available: True`, and `PCMU/8000 available: True`. Where libopus does not load, the Opus line says `False`, and calls leave Opus out of their descriptions.

## Change Options With `with`

A `with` expression copies the record and changes the members you name, at any level. The original stays as it was, so one set of defaults can feed several variants:

```csharp
using System.Net;
using HPD.Calls.Rtp;
using HPD.Calls.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions defaults = RealtimeMediaDefaults.WebRtc;
WebRtcCallOptions lan = defaults with { AdvertisedAddress = IPAddress.Parse("192.168.1.20") };
WebRtcCallOptions g711 = lan with { Codecs = [RtpAudioCodec.Pcmu(), RtpAudioCodec.Pcma()] };
WebRtcCallOptions relay = g711 with
{
    IcePolicy = IceGatheringPolicy.RelayOnly,
    Audio = new CallAudioOptions { InboundFrameCapacity = 100 }
};
```

`with` copies references. Variants share the same `Dtls` factory, `Certificate`, and `Audio.InboundAudioSink` objects.

## Options

The defaults below are the records' own. `RealtimeMediaDefaults.WebRtc` changes only `Dtls` and `Codecs`.

| Option | Level | Type | Default | Effect | In depth |
| --- | --- | --- | --- | --- | --- |
| `Audio.InboundAudioSink` | `CallOptions` | `IAudioFrameViewSink?` | `null` | Receives decoded frames directly on the call's media loop. When set, `Audio.Inbound` is a completed source. | [Allocation-Free Audio](/guides/allocation-free-audio) |
| `Audio.InboundFrameCapacity` | `CallOptions` | `int` | 50 | How many decoded frames `Audio.Inbound` buffers before it drops new ones. | [Audio Frames](/concepts/audio-frames#inbound-audio) |
| `Audio.DetectInBandDtmf` | `CallOptions` | `bool` | `false` | Finds DTMF tones in the decoded inbound audio and delivers them as `DtmfSource.InBand` digits, deduplicated against out-of-band digits. | [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#detect-digits-in-the-audio) |
| `Codecs` | `RtpCallOptions` | `IReadOnlyList<RtpAudioCodec>` | `[RtpAudioCodec.Pcmu()]` | The codecs to offer or accept, in preference order. Unavailable codecs are left out; at least one must be available. | [Codecs](/guides/codecs) |
| `BindAddress` | `RtpCallOptions` | `IPAddress` | `IPAddress.Any` | The local address the call's UDP socket binds to. | [Network Scenarios](/guides/network-scenarios) |
| `Ports` | `RtpCallOptions` | `UdpPortRange?` | `null` | The UDP ports the call's socket may use; it binds the first free one. When every port is in use, creating the call fails with `IceFailed`, naming the range. Null lets the operating system pick an ephemeral port. | [Firewalls And Ports](/guides/firewalls-and-ports#limit-calls-to-a-port-range) |
| `AdvertisedAddress` | `RtpCallOptions` | `IPAddress?` | `null` | The address in the host candidate. Null uses the bound address, and `127.0.0.1` when that is the wildcard. | [Network Scenarios](/guides/network-scenarios) |
| `RtcpInterval` | `RtpCallOptions` | `TimeSpan` | 5 seconds | The mean interval between RTCP reports. | [Call Quality](/guides/call-quality) |
| `JitterBuffer` | `RtpCallOptions` | `RtpJitterBufferOptions?` | `null` (off) | Buffers inbound packets and plays them out on a steady clock, concealing lost packets. Turn it on when the server plays received audio out in real time. | [Call Quality](/guides/call-quality#smooth-playout) |
| `Scheduling` | `RtpCallOptions` | `AudioSendScheduling?` | `new()` (on) | Sends frames written ahead of real time one frame duration apart. Null sends each frame as it is written. | [Scheduling](#scheduling) |
| `TelephoneEvents` | `RtpCallOptions` | `bool` | `true` | Offers and accepts RFC 4733 telephone events, so `Dtmf.ReadAsync` and `Dtmf.SendAsync` carry digits. | [DTMF](/guides/dtmf) |
| `Dtmf` | `RtpCallOptions` | `RtpDtmfOptions` | `new()` | How digits are sent: RFC 4733 or in-band, volume, gap, end packets, audio suppression. | [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#options) |
| `ResamplerQuality` | `RtpCallOptions` | `AudioResamplerQuality` | `Standard` | The filter used when a pipeline runs at another rate than the call's audio endpoints. A WebRTC call never needs it. | [Audio Resampling](/reference/audio-resampling) |
| `Dtls` | `WebRtcCallOptions` | `Func<DtlsRole, ISecureHandshake>` | Required, no default | Creates the DTLS-SRTP handshake once the call knows its DTLS role. | [Securing](/concepts/securing) |
| `IceServers` | `WebRtcCallOptions` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers. Each `stun:` entry gives a server-reflexive candidate; `turn:` and `turns:` entries give relay candidates, the first that allocates over each transport to the server (UDP, TCP, TLS). | [Network Scenarios](/guides/network-scenarios) |
| `IcePolicy` | `WebRtcCallOptions` | `IceGatheringPolicy` | `All` | Which local candidates are gathered and paired: `All`, `HostOnly`, or `RelayOnly`. Only `All` gathers server-reflexive candidates; `RelayOnly` gathers and pairs only relay candidates. | [TURN And Relay](/guides/turn-and-relay) |
| `Certificate` | `WebRtcCallOptions` | `X509Certificate2?` | `null` | The DTLS certificate. Null creates a self-signed ECDSA P-256 certificate per call. | [Securing](/concepts/securing#the-certificate) |
| `SrtpProfiles` | `WebRtcCallOptions` | `IReadOnlyList<SrtpProtectionProfile>` | `AeadAes128Gcm`, then `Aes128CmHmacSha1_80` | The SRTP profiles, in preference order. | [Securing](/concepts/securing#srtp) |
| `GatheringTimeout` | `WebRtcCallOptions` | `TimeSpan` | 5 seconds | How long gathering local candidates may take before the description is written with what was found. | [Signaling](/concepts/signaling#what-the-answer-contains) |

`CallAudioOptions` is in `HPD.Calls`, `RtpJitterBufferOptions` is in `HPD.Media.Rtp`, `AudioSendScheduling` and `RtpDtmfOptions` in `HPD.Audio.Rtp`, `RtpAudioCodec` in `HPD.Calls.Rtp`, and `AudioResamplerQuality` in `HPD.Audio.Resampling`. `IceServerOptions` and `IceGatheringPolicy` are in `HPD.Media.WebRTC`. `UdpPortRange`, `DtlsRole`, `ISecureHandshake`, and `SrtpProtectionProfile` are in `HPD.Media.Transport`. `IAudioFrameViewSink` is in `HPD.Audio.Primitives`.

## Dtls

`Dtls` is a factory, not a handshake. The DTLS role follows the `a=setup` attributes, so the call learns it only after both descriptions are known. It then calls the factory with `DtlsRole.Client` or `DtlsRole.Server`.

`BouncyCastleDtlsSrtpHandshake.ForCalls`, in `HPD.Media.Dtls.BouncyCastle`, returns such a factory. As server, the handshake it creates keeps reading after completion, for at least the handshake timeout, to answer a retransmitted final flight from the client. As client it does not linger. `ForCalls` takes an optional `BouncyCastleDtlsOptions`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `HandshakeTimeout` | `TimeSpan` | 10 seconds | The time the whole handshake may take, including retransmissions. |
| `MaximumDatagramSize` | `int` | 1200 | The largest DTLS datagram sent; handshake messages are fragmented to fit. At least 256. |
| `ServerRetransmitLinger` | `TimeSpan` | zero | `ForCalls` uses this as the server linger when it is longer than `HandshakeTimeout`, and `HandshakeTimeout` otherwise. |

Wrap the factory to observe or change what each call gets. This one logs the role:

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.Dtls.BouncyCastle;
using HPD.Media.Transport;
using HPD.RealtimeMedia;

Func<DtlsRole, ISecureHandshake> forCalls = BouncyCastleDtlsSrtpHandshake.ForCalls(new BouncyCastleDtlsOptions
{
    HandshakeTimeout = TimeSpan.FromSeconds(15)
});

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Dtls = role =>
    {
        Console.WriteLine($"DTLS role: {role}");
        return forCalls(role);
    }
};
```

A call answering a browser logs `Client`; a call offering to Chrome logs `Server`, because Chrome answers `active`. To use another DTLS implementation, return your own `ISecureHandshake`.

## Certificate

With `Certificate` null, each call creates its own certificate, valid for 30 days, and disposes it when the call ends. A certificate you set is used by every call made with those options, and no call disposes it. Keep it alive while calls use it. [Securing](/concepts/securing#options) has a sample.

## SrtpProfiles

The DTLS server picks the profile: the first in its own list that the client also offered. Your order decides only when HPD is the server, which is when HPD places the call. When HPD answers a browser, the browser picks from the profiles you allow.

To allow only AES-GCM, as the repository's browser harness does on its `/gcm/offer` endpoint:

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.Transport;
using HPD.RealtimeMedia;

WebRtcCallOptions gcmOnly = RealtimeMediaDefaults.WebRtc with
{
    SrtpProfiles = [SrtpProtectionProfile.AeadAes128Gcm]
};
```

## RtcpInterval, Audio.InboundFrameCapacity, And GatheringTimeout

`RtcpInterval` is a mean; each interval is randomized around it. A shorter interval gives `Statistics.RoundTripTime` sooner and sends more RTCP.

`Audio.InboundFrameCapacity` sizes the queue behind `Audio.Inbound`. With 20 ms frames, 50 frames hold about a second. When it is full, the newest frame is dropped and counted in `Audio.Statistics.DroppedPackets`.

`GatheringTimeout` bounds how long `AnswerAsync` and `OfferAsync` wait for local candidates. When it runs out, the description carries the candidates found so far. If there are none, the call throws `ice_failed`. A TURN allocation happens during gathering, so a slow TURN server can need more time.

```csharp
using HPD.Calls;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    RtcpInterval = TimeSpan.FromSeconds(2),  // Statistics.RoundTripTime arrives sooner
    Audio = new CallAudioOptions { InboundFrameCapacity = 100 }, // about 2 s of 20 ms frames
    GatheringTimeout = TimeSpan.FromSeconds(2)
};
```

## Audio.InboundAudioSink

`Audio.InboundAudioSink` skips the per-frame copy and queue. The sink runs on the call's media loop (the receive loop, or the playout loop when `JitterBuffer` is set) and sees each frame as a view valid only during `TryWrite`. Because an endpoint gives every call the same options, one sink instance receives the frames of every call on that endpoint.

## Scheduling

`Scheduling` is on by default, so every RTP call, WebRTC calls included, schedules what you write to `Audio.Outbound`:

- A frame written on time, with nothing queued ahead of it, goes out at once.
- Frames written ahead of time wait in a queue and go out one frame duration apart. A source faster than real time, such as speech synthesis, can write as fast as it produces.
- When the queue holds `MaxQueuedDuration` of audio (2 s by default), `TryWrite` returns false and `WriteAsync` waits for room. A single frame always fits an empty queue.
- When nothing was queued for more than 30 ms, the next frame starts a new talkspurt: its RTP timestamp skips the pause and its marker bit is set (RFC 3551 section 4.1).
- `Audio.Outbound.FlushAsync` waits until the queue is sent. `Audio.ClearAsync` on the call drops what is still queued, for example when the listener interrupts; see [Call](/reference/call#clearasync).

`AudioSendScheduling` has one option:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxQueuedDuration` | `TimeSpan` | 2 s | How much encoded audio the queue holds before `TryWrite` refuses and `WriteAsync` waits. Must be positive. |

```csharp
using HPD.Audio.Rtp;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions shortQueue = RealtimeMediaDefaults.WebRtc with
{
    Scheduling = new AudioSendScheduling { MaxQueuedDuration = TimeSpan.FromMilliseconds(500) }
};
WebRtcCallOptions unpaced = RealtimeMediaDefaults.WebRtc with { Scheduling = null };
```

With `Scheduling` null, each frame is encoded, protected, and queued for sending as it is written, and `TryWrite` never refuses for a full queue. Then pace your own writes, one 20 ms frame per 20 ms, or the audio plays fast. `Audio.ClearAsync` then has nothing to drop.

## G.711 Without libopus

Replace `Codecs` with the G.711 presets and libopus is never loaded, whether you start from the defaults or build the options yourself:

```csharp
using HPD.Calls.Rtp;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions fromDefaults = RealtimeMediaDefaults.WebRtc with
{
    Codecs = [RtpAudioCodec.Pcmu(), RtpAudioCodec.Pcma()]
};
```

Built from scratch, with no reference to `RealtimeMediaDefaults`:

```csharp
using HPD.Calls.Rtp;
using HPD.Calls.WebRTC;
using HPD.Media.Dtls.BouncyCastle;

var options = new WebRtcCallOptions
{
    Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls(),
    Codecs = [RtpAudioCodec.Pcmu(), RtpAudioCodec.Pcma()]
};
```

## Pitfalls

### Opus Disappears

`new WebRtcCallOptions { ... }` starts from the record defaults, whose `Codecs` (from `RtpCallOptions`) is PCMU alone. Start from `RealtimeMediaDefaults.WebRtc` to keep Opus, or list it yourself as [Codecs](/guides/codecs) shows.

### Out-Of-Range Playout Or Scheduling Options

`AnswerAsync` and `OfferAsync` check `JitterBuffer` and `Scheduling` before they start the call, and throw `ArgumentOutOfRangeException` for an out-of-range value, naming the option. Keep the delays between 0 and 1 s in order (`MinDelay` <= `InitialDelay` <= `MaxDelay`) and `MaxQueuedDuration` positive.

### A Hand-Written Dtls Factory Does Not Linger

`role => new BouncyCastleDtlsSrtpHandshake()` creates handshakes with `ServerRetransmitLinger` at zero. As server, a lost final flight can then leave the peer to time out. Use `ForCalls`, or set the linger for the server role yourself.

## Next

- [Network Scenarios](/guides/network-scenarios): which addressing options each network needs.
- [Codecs](/guides/codecs): Opus settings, codec order, and another libopus.
- [Securing](/concepts/securing): DTLS roles, certificates, and SRTP profiles.
- [Multiple Endpoints](/guides/multiple-endpoints): several option sets side by side.
