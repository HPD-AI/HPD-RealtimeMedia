# Firewalls And Ports

This guide lists the traffic an HPD-RealtimeMedia call sends and receives, and what to open in a host firewall or cloud security group so calls connect, for WebRTC calls, SIP media, and LiveKit rooms. It is for anyone deploying a call server behind a firewall.

## When To Use This

Read this when calls work on your machine but fail with `ice_failed` on a server, or before you write firewall rules for a new deployment. Decide first whether calls connect directly or through TURN; [Network Scenarios](/guides/network-scenarios) says which your network needs.

## What A Call Sends

A call uses two kinds of traffic: signaling over HTTP, and media over UDP.

| Traffic | Protocol | Server port | Direction at the server |
| --- | --- | --- | --- |
| Signaling: `POST`, `PATCH`, and `DELETE /offer` | HTTP or HTTPS (TCP) | Your web app's port | Inbound from browsers |
| ICE checks, DTLS, SRTP, SRTCP | UDP | One port per call: ephemeral, or from `Ports` | Inbound and outbound, to and from browsers |
| STUN, when `IceServers` has a `stun:` entry | UDP | The same port | Outbound to the STUN server, 3478 unless the URI names a port |
| TURN over UDP, for a `turn:` entry | UDP | The same port | Outbound to the TURN server, 3478 unless the URI names a port |
| TURN over TCP, for `turn:host?transport=tcp` | TCP | An ephemeral port per relay | Outbound to the TURN server, 3478 unless the URI names a port |
| TURN over TLS, for a `turns:` entry | TCP (TLS) | An ephemeral port per relay | Outbound to the TURN server, 5349 unless the URI names a port |
| SIP media: RTP and RTCP | UDP | An even/odd port pair per call, from `SipRtpMedia.Bind` | Inbound and outbound, to and from the SIP peer |

Signaling uses whatever port ASP.NET Core listens on, the same as the rest of your app. It is ordinary request and response traffic. See [Signaling](/concepts/signaling).

Media is different. Each call binds one UDP socket to `BindAddress`. By default the operating system picks an ephemeral port for that call. Every UDP packet of the call uses that one socket: STUN connectivity checks and consent checks, Binding requests to `stun:` servers, the DTLS handshake, SRTP audio, SRTCP reports multiplexed on the same port, and TURN messages and ChannelData when the call relays over UDP. A relay over TCP or TLS has its own outbound TCP connection from an ephemeral port, and the checks and media through that relay travel on it.

Two calls at once use two different ports, and the next call uses another. To keep every call inside ports you open, set `Ports`; see [Limit Calls To A Port Range](#limit-calls-to-a-port-range).

```text:no-line-numbers
  Browser                       Server
  -------                       ------
  HTTPS  ------------------->   web port (TCP)     POST/PATCH/DELETE
                                                   /offer
  UDP    <------------------>   port A             call 1: STUN, DTLS,
                                                   SRTP, SRTCP
  UDP    <------------------>   port B             call 2

  With TURN:
  Browser <--UDP--> TURN server:3478 <--UDP--> port C
  Browser <--UDP--> TURN server:443  <--TLS--> outbound TCP
```

## Open The Server For Direct Calls

When the browser reaches the server's advertised address directly, open:

- **Inbound TCP** on your web port, for signaling.
- **Inbound UDP** on the call ports, from any source address: the operating system's whole ephemeral range, or the range in `Ports`. A browser's address is not known in advance, and its first connectivity check must reach the call's port before the server learns it.
- **Outbound UDP** from the call ports to any address, for checks and media back to the browser.

Without `Ports`, opening the whole ephemeral range is the price of the per-call port. To open fewer ports, set `Ports`, or send every call through TURN.

## Limit Calls To A Port Range

`Ports` takes a `UdpPortRange`, an inclusive range of UDP ports from `HPD.Media.Transport`. Each call binds the first port in the range that is free on `BindAddress`:

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.Transport;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Ports = new UdpPortRange(50000, 50099)
};
```

Then open inbound and outbound UDP on 50000 to 50099 only. Each call holds its port until it ends, so the range's `Count` is the most calls you can run at once. When every port is in use, the next call fails at creation with `IceFailed`, and the message names the range, such as `50000-50099`. Over HTTP, that `POST` returns HTTP 500 with `ice_failed`.

`new UdpPortRange(first, last)` throws `ArgumentOutOfRangeException` for a port outside 1 to 65535, or a `last` below `first`. A range of one port, `new UdpPortRange(50000, 50000)`, allows one call at a time.

A connected call sends a consent check every 2.4 to 3.6 seconds, as well as audio. That traffic keeps a stateful firewall's UDP entry for the call alive while the call lasts. See [Connecting](/concepts/connecting#consent-freshness).

## SIP Media And NAT

[SIP media](/guides/sip-media) uses no ICE. Each call binds a UDP port pair: RTP on an even port and RTCP on the next, odd one (RFC 3550 section 11). `SipRtpMedia.Bind` takes a `UdpPortRange` and binds the first pair in it whose two ports are both free, or any free pair when the range is null. `UdpPortRange.BindUdpSocketPair(address)` does the same for your own sockets.

```csharp
using System.Net;
using HPD.Calls.Sip;
using HPD.Media.Transport;

var options = new SipMediaOptions();
await using SipRtpMedia media = SipRtpMedia.Bind(
    options,
    IPAddress.Any,
    advertised: IPAddress.Parse("203.0.113.10"),  // the public address the PBX sends media to
    new UdpPortRange(40000, 40099));              // 50 calls: 40000/40001 to 40098/40099
Console.WriteLine($"RTP {media.LocalAddresses.RtpPort}, RTCP {media.LocalAddresses.RtcpPort}");
```

Open inbound and outbound UDP on the whole range, from the PBX or trunk addresses if you know them. A range of N ports holds N / 2 calls. When every pair is taken, `Bind` throws `IOException` naming the range; a range with no even/odd pair throws `InvalidOperationException`. With rtcp-mux negotiated, the RTCP port is closed and only the even port carries traffic.

**Latching.** A peer behind a NAT often signals a private address, then sends from the NAT's public address. With `SipMediaOptions.Latching` (on by default, `RtpLatchingMode.Follow`), the session sends media back to the address the peer's valid packets come from, so media flows anyway. The paths then accept datagrams from any source (`UdpDatagramPathOptions.AcceptAnySource`) and the session decides which to trust:

| Rule | Default |
| --- | --- |
| A packet is valid with SRTP when it authenticates; without SRTP when it is version 2, parses, carries a negotiated payload type, and keeps the current SSRC while the current remote is live. | Always |
| First latch: one authenticated SRTP packet, or this many in-sequence plain packets of one SSRC (`InitialProbationPackets`). | 2 |
| An address learned before anything came from the signaled one is provisional: the first valid packet from the signaled address takes the media back, in both modes. | Always |
| A later switch, `Follow` only: this many consecutive valid packets from the new address (`SwitchProbationPackets`), none from the current one within `LiveWindow`, and the same SSRC. | 10, 1 s |
| Shortest time between switches (`MinSwitchInterval`). | 2 s |
| The separate RTCP path latches on its own after this many valid packets (`RtcpProbationPackets`); before any RTCP is heard, RTCP follows RTP to its address and port + 1. | 3 |

When RTP latches before any RTCP is heard, RTCP goes to the latched address and port + 1. A NAT that does not map RTCP to port + 1 breaks that guess; RTCP then recovers once the peer's own RTCP arrives and the RTCP path latches onto its source. rtcp-mux avoids the problem, because RTCP shares the RTP port.

`RtpLatchingMode.Initial` learns the address once and then locks until the signaled remote changes, or until the signaled address is heard for the first time. A peer that signals `0.0.0.0` is never latched onto or sent to.

::: warning
Plain-RTP latching lets an attacker who can reach the port and guess the stream take over the media, sometimes called RTP bleed. The defenses are SRTP (only authenticated packets latch), SSRC continuity and probation, the switch rate limit, `RtpLatchingMode.Initial`, and a firewall that admits only your PBX or trunk addresses to the port range. Set `Latching` to null to send only to the signaled address.
:::

## Open The Server For Relay-Only Calls

With `IcePolicy = IceGatheringPolicy.RelayOnly`, the server talks only to the TURN server. The call advertises no host candidate and answers nothing that arrives directly.

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478"), Username = "u", Credential = "p" }
    },
    IcePolicy = IceGatheringPolicy.RelayOnly
};
```

Then the server's media rules shrink to:

- **Outbound UDP** from the call ports to the TURN server's address and port, for a `turn:` entry over UDP.
- **Outbound TCP** to the TURN server's port, for `turn:host?transport=tcp` and `turns:` entries.
- **Inbound** traffic only for the TURN server's replies. A stateful firewall allows these as return traffic. A stateless filter, such as a network ACL, needs a rule allowing UDP from the TURN server's address to the call ports, and TCP return traffic.

Relay-only calls send no Binding requests to `stun:` servers.

No inbound UDP from browsers is needed at all. The TURN server's own firewall is where browsers connect: its listening port and its relay port range. [TURN And Relay](/guides/turn-and-relay#run-coturn-for-development) covers configuring it.

A server whose network allows no outbound UDP can still make relay-only calls through `turn:host?transport=tcp` or `turns:host:443`: the relay reaches browsers over UDP from the TURN server, not from the call server. With all three transports configured, the call prefers the UDP relay, then TCP, then TLS; see [TURN And Relay](/guides/turn-and-relay#turn-over-tcp-and-tls).

## LiveKit Rooms

A server that joins LiveKit rooms opens every connection itself; it accepts none. Each room this side joins runs one peer connection, with one UDP socket from `Ports` (`LiveKit:Network:Ports`) or an ephemeral port, carrying every call of that room.

| Traffic | Protocol | Destination | Direction at this server |
| --- | --- | --- | --- |
| Signaling: the WebSocket to `/rtc/v1` | TCP (TLS for `wss`) | The port of the configured `Url` | Outbound |
| Server API (rooms, participants, SIP), with an API key and secret | HTTPS (TCP) | The same host and port | Outbound |
| ICE checks, DTLS, SRTP, SRTCP | UDP | The LiveKit server's RTC UDP ports | Outbound, and the server's replies |
| ICE-TCP, when UDP does not work | TCP | The LiveKit server's `rtc.tcp_port` | Outbound |
| TURN, when the server asks for relaying or `ForceRelay` is set | UDP, or TCP with TLS | The LiveKit server's TURN ports | Outbound |

The destination ports are the LiveKit server's configuration, not this library's. LiveKit's defaults are port 7880 for signaling, ICE over TCP on `rtc.tcp_port` 7881, and RTC UDP on `rtc.port_range_start` to `rtc.port_range_end` or a `rtc.udp_port` mux; a self-hosted server's built-in TURN is off unless its `turn` section enables it. The server's ICE servers and relay setting arrive with each join.

A stateful firewall admits the server's replies as return traffic, so this side needs no inbound rule. Where outgoing UDP is blocked, allow outbound TCP to the server's `rtc.tcp_port`: [ICE-TCP](/guides/ice-tcp), on by default (`LiveKit:Network:IceTcp`), then carries the media with no TURN server. Data channels travel inside the same DTLS association on the selected path, so they need no port of their own. Relay-only (`ForceRelay`) excludes ICE-TCP and needs the server's TURN.

```text:no-line-numbers
  This server                          LiveKit server
  -----------                          --------------
  TCP  --------------------------->    7880   signal WebSocket, server API
  UDP  <-------------------------->    RTC UDP ports   media (preferred)
  TCP  --------------------------->    7881   ICE-TCP (UDP blocked)
```

## Find Your Ephemeral Port Range

Without `Ports`, the range comes from the operating system, not from HPD-RealtimeMedia:

| Operating system | Command |
| --- | --- |
| Linux | `sysctl net.ipv4.ip_local_port_range` |
| Windows | `netsh int ipv4 show dynamicport udp` |
| macOS | `sysctl net.inet.ip.portrange.first net.inet.ip.portrange.last` |

```bash
sysctl net.ipv4.ip_local_port_range
```

Open the range the command prints, for UDP. To find a running call's port, read the `a=candidate` line with `typ host` in the server's answer SDP, or in `chrome://webrtc-internals`; relay-only answers carry no host candidate.

## The macOS Application Firewall

On macOS, a newly built app run with `dotnet run` can make the application firewall ask whether the app may accept incoming network connections. Until you allow it, Chrome's connectivity checks get no response, and the call never connects. If you missed the prompt, allow the app under System Settings, Network, Firewall, Options.

## Cloud Security Groups

A cloud VM usually sits behind a security group or network firewall rule set as well as its own host firewall. Apply the same rules in both:

| Rule | Direct calls | Relay-only calls |
| --- | --- | --- |
| Inbound TCP, web port | Yes | Yes |
| Inbound UDP, call ports, any source | Yes | No |
| Outbound UDP to the STUN server | When `IceServers` has a `stun:` entry | No |
| Outbound UDP to the TURN server | When `IceServers` has a `turn:` entry over UDP | Yes, for a `turn:` entry over UDP |
| Outbound TCP to the TURN server | When `IceServers` has a `?transport=tcp` or `turns:` entry | Yes, for those entries |

A server that only joins LiveKit rooms needs outbound rules alone; see [LiveKit Rooms](#livekit-rooms).

A VM with a private interface address and a public address also needs `AdvertisedAddress` set to the public address. See [Network Scenarios](/guides/network-scenarios#cloud-vm-with-a-private-and-a-public-address).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `BindAddress` | `IPAddress` | `IPAddress.Any` | The local address each call's UDP socket binds to. |
| `Ports` | `UdpPortRange?` | `null` | The UDP ports a call may bind; the first free one is used. Null lets the operating system pick an ephemeral port. |
| `AdvertisedAddress` | `IPAddress?` | `null` | The address in the host candidate, which browsers send their checks to. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers. A `stun:host` or `turn:host` URI without a port uses 3478, `turns:host` uses 5349. |
| `IcePolicy` | `IceGatheringPolicy` | `All` | `RelayOnly` gathers and pairs only relay candidates, so no inbound UDP from browsers is needed. |

## Pitfalls

### Opening Only One UDP Port

Without `Ports`, a rule for a single UDP port, or a port forward on a router, covers at most one call, and only by chance. The next call binds a different port. Set `Ports` to the ports you open, open the ephemeral range, or use relay-only calls.

### A Range Too Small For Your Calls

With `Ports`, each call at once needs its own port. A call beyond the range's `Count` fails with `ice_failed`, and the problem's detail names the range. Widen the range, or lower `CallHostOptions.MaxCalls` so extra callers get `busy` (409) instead.

### Opening Signaling But Not Media

The `POST /offer` succeeds and the browser gets an answer, so signaling looks fine. Then the call fails with `ice_failed`, because the checks never reach the UDP port: after about 16 seconds, or sooner when the browser has ended its candidates and every candidate pair has failed. In `chrome://webrtc-internals`, the candidate pairs stay in progress or fail. Open inbound UDP.

### Outbound UDP Blocked

A server that cannot send UDP connects only through a relay over TCP or TLS. With relay-only and no such entry, the call gathers no candidate and the `POST` fails with HTTP 500 and `ice_failed`. Add `turn:host?transport=tcp` or `turns:host:443`.

### The Wrong Address Advertised

An open firewall does not help when the host candidate carries an address the browser cannot reach, such as the `127.0.0.1` the defaults advertise. Set `AdvertisedAddress`. See [Troubleshooting](/getting-started/troubleshooting).

## Next

- [Network Scenarios](/guides/network-scenarios): which address or relay your network needs.
- [TURN And Relay](/guides/turn-and-relay): run a TURN server and set up relay-only calls.
- [Containers](/guides/containers): publish a port range from a container, or use the host network or TURN.
- [ICE-TCP](/guides/ice-tcp): media over TCP to a LiveKit server where UDP is blocked.
