# Firewalls And Ports

This guide lists the traffic an HPD-RealtimeMedia call sends and receives, and what to open in a host firewall or cloud security group so calls connect. It is for anyone deploying a call server behind a firewall.

## When To Use This

Read this when calls work on your machine but fail with `ice_failed` on a server, or before you write firewall rules for a new deployment. Decide first whether calls connect directly or through TURN; [Network Scenarios](/guides/network-scenarios) says which your network needs.

## What A Call Sends

A call uses two kinds of traffic: signaling over HTTP, and media over UDP.

| Traffic | Protocol | Server port | Direction at the server |
| --- | --- | --- | --- |
| Signaling: `POST`, `PATCH`, and `DELETE /offer` | HTTP or HTTPS (TCP) | Your web app's port | Inbound from browsers |
| ICE checks, DTLS, SRTP, SRTCP | UDP | One port per call: ephemeral, or from `Ports` | Inbound and outbound, to and from browsers |
| STUN, when `IceServers` has a `stun:` entry | UDP | The same port | Outbound to the STUN server, 3478 unless the URI names a port |
| TURN, when `IceServers` has a `turn:` entry | UDP | The same port | Outbound to the TURN server, 3478 unless the URI names a port |

Signaling uses whatever port ASP.NET Core listens on, the same as the rest of your app. It is ordinary request and response traffic. See [Signaling](/concepts/signaling).

Media is different. Each call binds one UDP socket to `BindAddress`. By default the operating system picks an ephemeral port for that call. Every packet of the call uses that one socket: STUN connectivity checks and consent checks, Binding requests to `stun:` servers, the DTLS handshake, SRTP audio, SRTCP reports multiplexed on the same port, and TURN messages and ChannelData when the call relays.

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
using HPD.Audio.WebRTC;
using HPD.Media.Transport;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Ports = new UdpPortRange(50000, 50099)
};
```

Then open inbound and outbound UDP on 50000 to 50099 only. Each call holds its port until it ends, so the range's `Count` is the most calls you can run at once. When every port is in use, the next call fails at creation with `IceFailed`, and the message names the range, such as `50000-50099`. Over HTTP, that `POST` returns HTTP 500 with `ice_failed`.

`new UdpPortRange(first, last)` throws `ArgumentOutOfRangeException` for a port outside 1 to 65535, or a `last` below `first`. A range of one port, `new UdpPortRange(50000, 50000)`, allows one call at a time.

A connected call sends a consent check every 2.4 to 3.6 seconds, as well as audio. That traffic keeps a stateful firewall's UDP entry for the call alive while the call lasts. See [Connecting](/concepts/connecting#consent-freshness).

## Open The Server For Relay-Only Calls

With `IcePolicy = IceGatheringPolicy.RelayOnly`, the server talks only to the TURN server. The call advertises no host candidate and answers nothing that arrives directly.

```csharp
using HPD.Audio.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478"), Username = "u", Credential = "p" }
    },
    IcePolicy = IceGatheringPolicy.RelayOnly
};
```

Then the server's media rules shrink to:

- **Outbound UDP** from the call ports to the TURN server's address and port.
- **Inbound UDP** only for the TURN server's replies. A stateful firewall allows these as return traffic. A stateless filter, such as a network ACL, needs a rule allowing UDP from the TURN server's address to the call ports.

Relay-only calls send no Binding requests to `stun:` servers.

No inbound UDP from browsers is needed at all. The TURN server's own firewall is where browsers connect: its listening port and its relay port range. [TURN And Relay](/guides/turn-and-relay#run-coturn-for-development) covers configuring it.

The server's TURN client speaks UDP only. `turns:` URIs and TURN over TCP or TLS are not supported, so outbound UDP to the TURN server is required.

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
| Outbound UDP to the TURN server | When `IceServers` has a `turn:` entry | Yes |

A VM with a private interface address and a public address also needs `AdvertisedAddress` set to the public address. See [Network Scenarios](/guides/network-scenarios#cloud-vm-with-a-private-and-a-public-address).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `BindAddress` | `IPAddress` | `IPAddress.Any` | The local address each call's UDP socket binds to. |
| `Ports` | `UdpPortRange?` | `null` | The UDP ports a call may bind; the first free one is used. Null lets the operating system pick an ephemeral port. |
| `AdvertisedAddress` | `IPAddress?` | `null` | The address in the host candidate, which browsers send their checks to. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers. A `stun:host` or `turn:host` URI without a port uses 3478. |
| `IcePolicy` | `IceGatheringPolicy` | `All` | `RelayOnly` leaves out the host candidate, so no inbound UDP from browsers is needed. |

## Pitfalls

### Opening Only One UDP Port

Without `Ports`, a rule for a single UDP port, or a port forward on a router, covers at most one call, and only by chance. The next call binds a different port. Set `Ports` to the ports you open, open the ephemeral range, or use relay-only calls.

### A Range Too Small For Your Calls

With `Ports`, each call at once needs its own port. A call beyond the range's `Count` fails with `ice_failed`, and the problem's detail names the range. Widen the range, or lower `AudioCallHostOptions.MaxCalls` so extra callers get `busy` (409) instead.

### Opening Signaling But Not Media

The `POST /offer` succeeds and the browser gets an answer, so signaling looks fine. Then the call fails with `ice_failed`, because the checks never reach the UDP port: after about 16 seconds, or sooner when the browser has ended its candidates and every candidate pair has failed. In `chrome://webrtc-internals`, the candidate pairs stay in progress or fail. Open inbound UDP.

### Outbound UDP Blocked

A server that cannot send UDP cannot make calls, even through TURN. With relay-only, the call gathers no candidate and the `POST` fails with HTTP 500 and `ice_failed`.

### The Wrong Address Advertised

An open firewall does not help when the host candidate carries an address the browser cannot reach, such as the `127.0.0.1` the defaults advertise. Set `AdvertisedAddress`. See [Troubleshooting](/getting-started/troubleshooting).

## Next

- [Network Scenarios](/guides/network-scenarios): which address or relay your network needs.
- [TURN And Relay](/guides/turn-and-relay): run a TURN server and set up relay-only calls.
- [Containers](/guides/containers): publish a port range from a container, or use the host network or TURN.
- [Debugging A Call](/guides/debugging-a-call): find where a call stopped.
