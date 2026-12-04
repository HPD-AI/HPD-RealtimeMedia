# Network Scenarios

This guide tells you what network setup each deployment needs for a browser call to connect, on the server and in the browser, and what a server that joins LiveKit rooms needs. It is for anyone moving a call off a single development machine.

## When To Use This

Read this before you deploy, or when a call that works on your machine fails elsewhere with `ice_failed`. Find your scenario in the matrix, then apply the settings from its section.

| Scenario | HPD needs | Browser `iceServers` |
| --- | --- | --- |
| Browser and server on the same machine | Nothing | None |
| Same LAN | `AdvertisedAddress` set to the LAN address, or `BindAddress` | None |
| Server with a public IP on its interface | `AdvertisedAddress` or `BindAddress` set to the public IP | None |
| Cloud VM with a private and a public address | `AdvertisedAddress` set to the public IP | None |
| Server behind a home router | STUN or TURN in `IceServers`; or a forwarded `Ports` range with `AdvertisedAddress` | STUN or TURN |
| Strict or symmetric NAT, UDP blocked | TURN in `IceServers`, optionally `IcePolicy = IceGatheringPolicy.RelayOnly`; `turn:host?transport=tcp` or `turns:` where the server's UDP is blocked | TURN; over TCP or TLS where UDP is blocked |
| Server in a container | `Ports` published with `AdvertisedAddress`, `AdvertisedAddress` on the host network, or TURN | None, or STUN with TURN |
| Caller on a mobile or VPN network | What the server's own network needs | STUN; TURN if the network blocks UDP |
| Server joining LiveKit rooms | Outbound access to the LiveKit server; see [LiveKit Rooms](#livekit-rooms) | Not applicable |

::: info What each `IceServers` entry gives the server
`WebRtcAudioCall` always gathers a host candidate. Each `stun:` entry adds a server-reflexive candidate: the public address and port a NAT maps the call's socket to, learned from that socket itself. A `turn:` or `turns:` entry adds a relay candidate, at most one per transport to the TURN server: UDP, TCP, or TLS. Server-reflexive candidates are gathered only with the default `IcePolicy`, `IceGatheringPolicy.All`.
:::

All the samples below use these namespaces:

```csharp
using System.Net;
using HPD.Audio.WebRTC;
using HPD.Media.Transport;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;
```

## How The Server Picks Its Address

Each call binds one UDP socket to `BindAddress` (default `IPAddress.Any`) and advertises one host candidate. The candidate carries `AdvertisedAddress` if you set it, and the bound address otherwise. When that address is the wildcard `IPAddress.Any`, the call advertises `127.0.0.1` instead.

So with the defaults, the server tells the browser to reach it at `127.0.0.1`. That works only when the browser runs on the same machine. Every other scenario sets an address or uses TURN. `AdvertisedAddress` must be in the same address family as `BindAddress`, IPv4 by default.

The browser's side is learned without configuration in most cases. Chrome signals its host candidate as an mDNS `.local` name, which HPD ignores. When the browser's connectivity check reaches the server's advertised address, HPD learns the browser's real address from that check, as a peer-reflexive candidate. See [Connecting](/concepts/connecting) for the full ICE picture.

## Browser And Server On The Same Machine

The defaults work. The host candidate is `127.0.0.1`, and the browser reaches it directly.

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc;
```

The browser needs no `iceServers`.

## Same LAN

Advertise the server's LAN address. The browser on another machine sends its checks there, and HPD learns the browser's address from them.

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    AdvertisedAddress = IPAddress.Parse("192.168.1.20")
};
```

Setting `BindAddress = IPAddress.Parse("192.168.1.20")` instead binds the socket to that interface only, and the host candidate carries the same address. The browser needs no `iceServers`.

## Server With A Public IP

When the public address is on the machine's own interface, advertise it, or bind to it.

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    AdvertisedAddress = IPAddress.Parse("203.0.113.7")
};
```

Your firewall must let inbound UDP reach the call's port. See [Which Ports Does A Call Use](#which-ports-does-a-call-use).

## Server Behind NAT

### Cloud VM With A Private And A Public Address

The machine's interface has only the private address, so you cannot bind to the public one. Keep `BindAddress` as `IPAddress.Any` and advertise the public address:

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    AdvertisedAddress = IPAddress.Parse("203.0.113.7")
};
```

This works when the provider forwards every UDP port on the public address to the VM, and the security rules allow inbound UDP. The browser needs no `iceServers`.

### Home Router

A router has the public address and translates the server's. There are three ways through it.

**Ask a STUN server.** With a `stun:` entry, each call learns the public address and port the router maps its socket to, and signals it as a `typ srflx` candidate:

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("stun:stun.example.com:3478") }
    }
};
```

This works when the router keeps one mapping for the socket whatever the destination, and lets the browser's checks in once the server has sent its own checks out. A router that maps each destination separately (symmetric NAT) gives the browser a port it cannot use; use TURN there. This path has not been verified with Chrome behind a real router.

**Forward a port range.** Set `Ports` to a range, forward that range on the router to the server, and advertise the public address:

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Ports = new UdpPortRange(50000, 50099),
    AdvertisedAddress = IPAddress.Parse("203.0.113.7")
};
```

The router must forward each port to the same port number on the server, because the call advertises the port it bound.

**Relay through TURN.** Use a TURN server that both sides can reach:

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478"), Username = "u", Credential = "p" }
    }
};
```

With STUN or TURN, give the browser a STUN or TURN server too:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({
  endpoint: '/offer',
  iceServers: [{ urls: 'stun:stun.example.com:3478' }],
});
```

Chrome's mDNS host candidate is ignored, so the server's own checks need a server-reflexive or relay candidate from the browser, and that takes an entry in its `iceServers`. The relay, too, only forwards traffic from addresses the server has permitted, and the server permits each remote candidate the browser signals. [TURN And Relay](/guides/turn-and-relay) covers running a TURN server.

## Strict NAT, Symmetric NAT, And Blocked UDP

When neither side can reach the other directly, the call goes through TURN. To force it, and to keep the server's host address out of the SDP, add `IcePolicy = IceGatheringPolicy.RelayOnly`:

```csharp
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478"), Username = "u", Credential = "p" }
    },
    IcePolicy = IceGatheringPolicy.RelayOnly
};
```

Every relay candidate is written with `raddr 0.0.0.0 rport 0`, so it does not reveal the host behind it. With relay-only, the SDP also leaves out the host candidate and carries the relay candidate alone. The call answers nothing that arrives directly. The tests verify that a relay-only call connects through a TURN server and that its SDP has no `typ host` candidate.

The browser needs a TURN server in `iceServers`, for the same permission reason as above. The server reaches its TURN server over UDP, TCP (`turn:host?transport=tcp`), or TLS (`turns:`); see [TURN Over TCP And TLS](/guides/turn-and-relay#turn-over-tcp-and-tls). If the browser's network blocks UDP, give the browser a TURN server it reaches over TCP or TLS too. Whichever transport each side uses to its TURN server, the relays talk UDP to each other. Chrome in relay mode against a TURN server has not been verified.

## Server In A Container

Inside a container, the socket binds to the container's address. By default the call's port is chosen per call, so a fixed port mapping cannot publish it. Set `Ports` and publish that range to the same port numbers, with `AdvertisedAddress` set to the host's address; or run the container on the host's network and advertise the host's address, as in the LAN or public IP sections; or use TURN as for a home router.

Docker Desktop on macOS puts NAT between the host and its containers. The relay tests ran with every peer and the TURN server inside one Docker network for that reason. A Chrome on the macOS host calling a server inside Docker Desktop has not been verified. See [Containers](/guides/containers).

## Caller On A Mobile Or VPN Network

The server's settings follow from its own network, from the sections above. When the server is publicly reachable, a caller behind a carrier NAT needs nothing more: its checks reach the server, and HPD learns its address from them.

Give the browser a STUN server so it signals a usable address, and a TURN server if the VPN or network blocks UDP. A caller who changes networks mid-call drops the path; the client's reconnect policy restarts ICE on the same call. ICE restart through a relay over TCP is verified in the tests, not in Chrome.

## LiveKit Rooms

A server that joins LiveKit rooms is a client of the LiveKit server: it opens every connection itself, and nothing has to reach it from outside. The LiveKit server sends its own ICE servers with each join; `LiveKitAudioCallOptions` (`IceServers`, `IcePolicy`, `IceTcp`, `Ports`, `BindAddress`, `AdvertisedAddress`) adds to them and configures the one peer connection each room runs on. Paths are tried in this order of preference:

| Path | Needs | When it is used |
| --- | --- | --- |
| UDP to the server's RTC ports | Outbound UDP | Wherever UDP works |
| ICE-TCP to the server's `rtc.tcp_port` | Outbound TCP to that port | Outbound UDP is blocked; on for every room the LiveKit route joins unless `LiveKit:Network:IceTcp` is `Disabled`. See [ICE-TCP](/guides/ice-tcp). |
| The server's TURN | TURN enabled in the LiveKit server's configuration | The server asks for relaying (`force_relay`), or `IcePolicy = IceGatheringPolicy.RelayOnly` (setting `LiveKit:Network:ForceRelay`) |

Relay-only excludes ICE-TCP. [Firewalls And Ports](/guides/firewalls-and-ports#livekit-rooms) lists the traffic, and [LiveKit Rooms](/guides/livekit-rooms) the route.

## Which Ports Does A Call Use

Each call binds one UDP socket to `BindAddress`. By default the operating system picks an ephemeral port per call. With `Ports = new UdpPortRange(first, last)`, the call binds the first free port in that range instead, and a call that finds every port in use fails at creation with `IceFailed`, naming the range. ICE checks, STUN requests, DTLS, RTP, RTCP, and TURN traffic over UDP all use that one socket. A relay over TCP or TLS has its own outbound TCP connection. Open inbound UDP on your OS's ephemeral range or on `Ports`, or use TURN. See [Firewalls And Ports](/guides/firewalls-and-ports).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `BindAddress` | `IPAddress` | `IPAddress.Any` | The local address the call's UDP socket binds to. |
| `Ports` | `UdpPortRange?` | `null` | The UDP ports a call may bind; the first free one is used. Null lets the operating system pick an ephemeral port. |
| `AdvertisedAddress` | `IPAddress?` | `null` | The address in the host candidate. Null uses the bound address, and `127.0.0.1` when that is the wildcard. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | Each `stun:` entry gives a server-reflexive candidate. `turn:` and `turns:` entries give relay candidates: the first relay that allocates over each transport to the server, UDP, TCP, and TLS, ranked in that order. |
| `IcePolicy` | `IceGatheringPolicy` | `All` | `All`, `HostOnly`, or `RelayOnly`. Only `All` gathers server-reflexive candidates. `RelayOnly` gathers and pairs only relay candidates, so the host candidate is hidden and direct checks are never answered. |
| `GatheringTimeout` | `TimeSpan` | 5 seconds | How long gathering may take before the description is written without the rest. |

`IceServerOptions` takes `Uri`, `Username`, `Credential`, and optionally `Realm`, `Nonce`, and `Tls`. The URL follows RFC 7064 and RFC 7065: `stun:host[:port]`, `turn:host[:port]` with an optional `?transport=udp` or `?transport=tcp`, or `turns:host[:port]` with an optional `?transport=tcp`, with an IPv6 address in brackets. The port defaults to 3478, or 5349 for `turns:`. Any other form, such as `turn://host`, is refused when the options are validated, with the reason; see [URL Forms](/guides/turn-and-relay#url-forms). A STUN entry needs only `Uri`; `stuns:` entries are skipped. A STUN server that does not answer within 3 seconds adds nothing. TURN uses long-term credentials over UDP, TCP, or TLS to the server and relays media as ChannelData; the relayed transport is UDP. A TURN entry without a username and credential allocates nothing.

## Pitfalls

### Advertising A Private Address To A Remote Caller

A caller outside your network cannot reach `10.x`, `172.16.x`, or `192.168.x` addresses, or the `127.0.0.1` the defaults advertise. Its checks go nowhere and the call fails with `ice_failed`. Advertise the address the caller can reach, or use TURN. Look for `typ host` in the server's answer SDP to see what it advertised.

### Chrome's mDNS Candidates Are Ignored

Chrome hides its host address behind a `.local` name. HPD does not resolve it, and `HandleCandidatesAsync` skips any candidate it cannot use while applying the rest of the batch. This is fine whenever the browser's checks reach the server, because HPD learns the browser's address from them. It is not fine through a relay, where nothing is learned that way: the browser then needs `iceServers`.

### Relay-Only Without A Working TURN Server

With `RelayOnly` and no TURN server that allocates, the call gathers no candidate and fails at creation with `IceFailed`. Check the URL, the credentials, and that the server reaches the TURN server over the URL's transport.

### UDP Blocked Entirely On The Server

A server with no outbound UDP connects only through a relay it reaches over TCP or TLS. Add `turn:host?transport=tcp` or `turns:host:443` to `IceServers`; the TURN server still needs UDP to the browser's candidates or its relay. See [Firewalls And Ports](/guides/firewalls-and-ports#outbound-udp-blocked). A server that joins LiveKit rooms also connects over ICE-TCP to the LiveKit server's `rtc.tcp_port`, with no TURN server; see [ICE-TCP](/guides/ice-tcp).

## Next

- [TURN And Relay](/guides/turn-and-relay): run a TURN server and set up relay-only calls.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP traffic a call sends and what to open.
- [Connecting](/concepts/connecting): how ICE, candidates, STUN, and TURN fit together.
- [ICE-TCP](/guides/ice-tcp): media over TCP where UDP is blocked.
