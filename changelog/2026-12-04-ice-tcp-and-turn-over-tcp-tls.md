# ICE-TCP And TURN Over TCP/TLS

On 2026-12-04 HPD-RealtimeMedia began reaching TURN servers over TCP and TLS, parsing every RFC 7064 and RFC 7065 server URL, and running ICE over TCP to peers that listen for it. Relay-only calls became strict, and a remote ICE-lite peer makes this side controlling. This entry lists what changed and how to move code across. It is for developers upgrading code written against the [RTP Stream Restarts](/changelog/2026-11-30-rtp-stream-restarts) release.

## Why It Changed

**TURN URLs with a transport were misread.** A URL such as `turn:203.0.113.5:3478?transport=udp`, the form LiveKit and most TURN services hand out, kept the query on the port, so the whole text became the host name and no relay was allocated. Validation checked only the scheme, so such a URL was accepted and failed silently.

**TURN reached its server over UDP only.** `turns:` entries and `turn:...?transport=tcp` gathered nothing, so a server on a network that blocks outbound UDP had no relay at all. The TURN client now speaks UDP, TCP, and TLS to the TURN server; the relayed transport stays UDP.

**Some networks leave only TCP.** A self-hosted LiveKit server listens for ICE over TCP (`rtc.tcp_port`, 7881) and has its TURN off by default, so where outgoing UDP is blocked ICE-TCP is the only path to it. The ICE agent now runs the active side of RFC 6544: it connects to the peer's `tcp passive` candidates and frames STUN, DTLS, and media on the connection per RFC 4571.

## Changed Behavior

| Before | After |
| --- | --- |
| `IceServerOptions.Uri` was accepted with any `stun:`, `stuns:`, `turn:`, or `turns:` scheme | It is parsed by `IceServerUri` when the options are validated. A URL it does not parse is refused with the reason: `//` after the scheme, user information, a path, an IPv6 address without brackets, a port outside 1 to 65535, a query on `stun:`, a transport other than `udp` or `tcp`, or `turns:` with `?transport=udp`. The `WebRtc:IceServers` setting fails the same way, naming the key. |
| `turn:host:port?transport=udp` resolved the whole text as the host | The host, port, and transport are read as RFC 7065 says; default ports 3478 and 5349 |
| `turns:` and `turn:...?transport=tcp` gave no relay | They allocate a relay over TLS or TCP. A call keeps the first relay that allocates over each transport to the server, at most three, ranked UDP, then TCP, then TLS. |
| `UdpTurnRelayAllocation` | Renamed `TurnRelayAllocation`, with the same `AllocateAsync` parameters; the URL picks UDP, TCP, or TLS. Over TCP and TLS the allocation lives as long as its connection: a lost connection reports `TurnAllocationEventKind.ConnectionLost` and `IsExpired`. |
| `IceGatheringPolicy.RelayOnly` left out the host candidate and answered nothing that arrived directly | It gathers and pairs only relay candidates and never answers or learns from a direct check, even when no relay allocated |
| A peer with `a=ice-lite` was treated as a full agent | This side is controlling whatever its offer/answer role, nominates, and treats a pair as working from its own checks |
| Remote `tcp` candidates were always ignored | They are still ignored with ICE-TCP off (the default for browser calls). With `IceTcpPolicy.Enabled`, `tcp passive` candidates are paired with a local `tcp active` candidate; `tcp active` and `tcp so` are ignored. |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `IceServerUri`, `IceServerScheme`, `IceServerTransport` | `HPD-Media.WebRTC` | Parses and checks a STUN or TURN URL. |
| `IceServerOptions.Tls`, `TurnTlsOptions` | `HPD-Media.WebRTC` | TLS settings of a `turns:` server: SNI and platform certificate validation by default, `RemoteCertificateValidation` for a private certificate authority. |
| `TurnStreamFraming`, `TurnStreamFrameStatus` | `HPD-Media.WebRTC` | STUN and ChannelData framing on a TCP or TLS connection to a TURN server. |
| `IceTcpPolicy` | `HPD-Media.WebRTC` | `Disabled` or `Enabled`; set on `IceDatagramPathOptions.TcpPolicy`, `WebRtcAudioCallOptions.IceTcp`, `WebRtcPeerConnectionOptions.IceTcp`, `LiveKitAudioCallOptions.IceTcp`, and `LiveKitRoomOptions.IceTcp`. Disabled by default except on LiveKit rooms. Relay-only excludes it. |
| `WebRtc:IceTcp` | `HPD-RealtimeMedia.AspNetCore` | The setting for `WebRtcAudioCallOptions.IceTcp`. |
| `LiveKit:Network:IceTcp` | `HPD-RealtimeMedia.Hosting` | The setting for `LiveKitAudioCallOptions.IceTcp`. |
| `IceTcpType`, `IceCandidate.TcpType`, `IceTcpFraming`, `IceTcpFrameStatus` | `HPD-Media.WebRTC` | The `tcptype` of a candidate, and RFC 4571 framing. |
| `IceCandidatePairTransport`, `WebRtcPeerConnection.SelectedPairTransport` | `HPD-Media.WebRTC` | How the selected pair's media travels: `Udp`, `Tcp`, `RelayUdp`, `RelayTcp`, or `RelayTls`. |
| `WebRtcPeerConnection.IceTcpDroppedPackets` | `HPD-Media.WebRTC` | Outbound packets dropped because an ICE-TCP connection did not drain. |
| `IIceDatagramPathFactory.SetRemoteIceLiteAsync`, `WebRtcMediaGeneration.RemoteIceLite` | `HPD-Media.WebRTC` | Tell the ICE agent the peer is ICE-lite. The interface member is new, so an implementation of your own must add it. |
| Log events 5700 to 5706 and 5738 to 5748 | `HPD-Media.WebRTC` | TURN relays over TCP and TLS, and ICE-TCP connections. See [Metrics And Events](/reference/metrics-and-events). |
| `hpd.webrtc.ice_tcp.pairs` | `HPD-Media.WebRTC` | ICE-TCP pairs by `outcome`: `selected`, `connect_failed`, `check_failed`, `closed`, `unused`, `lost`. |

## Move Code Across

**A TURN URL that validation refuses.** Write it in an RFC 7065 form. Move credentials out of the URL into `Username` and `Credential`, drop `//`, and put an IPv6 address in brackets.

```csharp
using HPD.Media.WebRTC;

IceServerOptions[] servers =
[
    new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478?transport=udp"), Username = "u", Credential = "p" },
    new IceServerOptions { Uri = new Uri("turns:turn.example.com:443?transport=tcp"), Username = "u", Credential = "p" }
];

foreach (IceServerOptions server in servers)
{
    if (!IceServerUri.TryParse(server.Uri, out _, out string? error))
    {
        Console.WriteLine($"{server.Uri}: {error}");
    }
}
```

**Code that allocates a relay itself.** Rename `UdpTurnRelayAllocation` to `TurnRelayAllocation`. Handle `TurnAllocationEventKind.ConnectionLost` when the URL is TCP or TLS.

**Your own `IIceDatagramPathFactory`.** Add `SetRemoteIceLiteAsync(bool iceLite, CancellationToken cancellationToken)`. An ICE-lite factory throws `InvalidOperationException` when `iceLite` is true; a full agent records it and is controlling from the next connect or restart.

**A relay-only deployment that relied on direct checks being answered.** None are answered now. Make sure a TURN server is reachable, or use `IceGatheringPolicy.All`.

## Next

- [TURN And Relay](/guides/turn-and-relay): server URLs, TCP and TLS, and relay-only calls.
- [ICE Agent](/guides/ice-agent): the agent's options, remote ICE-lite, and ICE-TCP.
- [Firewalls And Ports](/guides/firewalls-and-ports): what to open for TCP and TLS relays and for ICE-TCP.
- [Changelog](/changelog/): every release that changed the API.
