# ICE-TCP

This guide explains when media travels over TCP instead of UDP, how to turn ICE-TCP on or off, and how to tell which path a connection selected. It is for anyone deploying where outgoing UDP may be blocked, such as a server that joins LiveKit rooms from a locked-down network.

## When To Use This

ICE normally checks UDP paths. Some networks block outgoing UDP but allow outgoing TCP. When the peer listens for ICE over TCP, as a LiveKit server does, ICE-TCP gives media a direct path through such a network without a TURN server.

| Peer | ICE-TCP | Why |
| --- | --- | --- |
| A LiveKit server | On for every room the LiveKit route joins | The server offers `tcp passive` candidates on its `rtc.tcp_port`, and a self-hosted server has TURN off by default |
| A browser (`WebRtcCall`) | Off by default | Browsers offer no passive TCP candidate to connect to |
| Your own peer on `WebRtcPeerConnection` | Off by default | Turn it on when the peer listens for ICE over TCP |

HPD-RealtimeMedia implements the active side of RFC 6544 only: it opens TCP connections and never listens for them.

## How It Works

With ICE-TCP on, the connection offers one `tcp active` host candidate. Its port is 9 in the SDP, as RFC 6544 section 4.5 says, because an active candidate accepts no connections. Each remote `tcp passive` candidate is paired with it. Remote `tcp active` and `tcp so` candidates are ignored, since this side never accepts a connection.

```text:no-line-numbers
  HPD (tcp active, port 9)               Peer (tcp passive, e.g. 7881)
  ------------------------               ------------------------------
  connect()  ------------------------>   accept
  STUN check, framed  <------------->    STUN response, framed
  once selected:
  DTLS, SRTP, SRTCP, framed  <------>    one TCP connection per pair
```

- **A check opens the connection.** A check on a TCP pair connects to the remote candidate first, within the ICE agent's `DegradedTimeout`, then sends its STUN Binding requests over that connection.
- **Framing.** Every STUN message, DTLS record, and RTP or RTCP packet on the connection carries a 16-bit length in front of it (RFC 4571, as RFC 6544 section 7.1 requires).
- **Ranking.** UDP pairs always rank above TCP pairs, and TCP pairs above relays. TCP carries media only where no UDP pair works. A TCP host candidate has type preference 90, below every UDP type.
- **One connection per pair.** The selected pair's connection carries all media. Connections of pairs that were not selected are closed.
- **Losing the connection.** When the selected connection closes, ICE treats it as lost consent on that pair, and the connection's usual recovery follows.
- **Back-pressure.** Writes never block. When the TCP connection does not drain, outbound audio beyond 128 queued packets is dropped and counted instead of growing a queue; STUN and DTLS get 32 packets of headroom beyond that.

Relay-only (`IceGatheringPolicy.RelayOnly`) excludes ICE-TCP: no TCP candidate is offered or paired, and event 5748 says so. ICE-lite agents never use TCP.

## Browser Calls

`WebRtcCallOptions.IceTcp` is `IceTcpPolicy.Disabled` by default. Turn it on only for a peer that offers `tcp passive` candidates:

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceTcp = IceTcpPolicy.Enabled
};
```

In configuration, the key is `WebRtc:IceTcp`:

```json
{
  "WebRtc": {
    "IceTcp": "Enabled"
  }
}
```

With ICE-TCP off, a remote `tcp` candidate is ignored: in a description it counts in the total that event 5737 logs, and a trickled one is logged at Debug (event 5735). Nothing is thrown.

## LiveKit Rooms

A LiveKit server accepts ICE over TCP on its `rtc.tcp_port` (7881 in LiveKit's default configuration) and offers `tcp passive` candidates for it. On a self-hosted server, LiveKit's built-in TURN is off by default, so when outgoing UDP is blocked, ICE-TCP is the only path to the server.

Every room the LiveKit route joins offers ICE-TCP by default; UDP pairs still win wherever UDP works. `LiveKitCallOptions.IceTcp` turns it off for a route, and so does the setting `LiveKit:Network:IceTcp`:

```json
{
  "LiveKit": {
    "Network": { "IceTcp": "Disabled" }
  }
}
```

With the room client on its own, `LiveKitRoomOptions.IceTcp` sets it (`IceTcpPolicy.Enabled` by default). [LiveKit Rooms](/guides/livekit-rooms) covers the route, and [Firewalls And Ports](/guides/firewalls-and-ports#livekit-rooms) what a LiveKit deployment needs open.

## Read The Selected Path

`WebRtcPeerConnection.SelectedPairTransport` says how media travels once ICE connects: `Udp`, `Tcp`, `RelayUdp`, `RelayTcp`, or `RelayTls` (`IceCandidatePairTransport`), or null before. It changes when an ICE restart selects another pair. `IceTcpDroppedPackets` counts the outbound packets dropped because a TCP connection did not drain. A browser call exposes its connection as `PeerConnection`:

```csharp
using HPD.Calls.WebRTC;
using HPD.Media.WebRTC;

public static class PathReport
{
    public static string Describe(WebRtcCall call)
    {
        WebRtcPeerConnection connection = call.PeerConnection;
        return connection.SelectedPairTransport switch
        {
            null => "not connected",
            IceCandidatePairTransport.Tcp => $"ICE-TCP, {connection.IceTcpDroppedPackets} packets dropped on back-pressure",
            IceCandidatePairTransport transport => transport.ToString()
        };
    }
}
```

## Logs And Metrics

ICE-TCP logs under `HPD.Media.WebRTC.FullIceDatagramPathFactory`, events 5738 to 5748: the active candidate offered, connections opened and failed, the TCP pair selected (Information, 5741), the selected connection lost (Warning, 5743), a stream out of sync (5744), back-pressure starting and ending (Warning 5745, Information 5746), and relay-only excluding ICE-TCP (5748). Nothing is logged per packet. [Metrics And Events](/reference/metrics-and-events) lists them.

The counter `hpd.webrtc.ice_tcp.pairs` (`{pair}`) counts TCP pairs by `outcome`:

| `outcome` | Meaning |
| --- | --- |
| `selected` | The pair was selected; media goes over its connection. |
| `connect_failed` | The check could not open the TCP connection. |
| `check_failed` | The connection opened, but the check failed or timed out. |
| `closed` | The connection closed, or went out of sync, while ICE was checking. |
| `unused` | The connection worked, but another pair was selected; it was closed. |
| `lost` | The selected pair's connection was lost later. |

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `WebRtcCallOptions.IceTcp` | `IceTcpPolicy` | `Disabled` | ICE-TCP for browser calls; setting `WebRtc:IceTcp`. |
| `WebRtcPeerConnectionOptions.IceTcp` | `IceTcpPolicy` | `Disabled` | ICE-TCP for a peer connection of your own. |
| `LiveKitCallOptions.IceTcp` | `IceTcpPolicy` | `Enabled` | ICE-TCP for the rooms a LiveKit route joins; setting `LiveKit:Network:IceTcp`. |
| `LiveKitRoomOptions.IceTcp` | `IceTcpPolicy` | `Enabled` | ICE-TCP for a LiveKit room connection you drive yourself. |
| `IceDatagramPathOptions.TcpPolicy` | `IceTcpPolicy` | `Disabled` | ICE-TCP for an ICE factory you drive yourself; see [ICE Agent](/guides/ice-agent#ice-over-tcp). |

## Pitfalls

### Expecting TCP Where UDP Works

A TCP pair is selected only when no UDP pair works. Seeing `Udp` in `SelectedPairTransport` on an open network is correct.

### Relay-Only Turns It Off

With `IcePolicy = IceGatheringPolicy.RelayOnly`, or a LiveKit server that sets `force_relay`, ICE-TCP is excluded. To reach a relay over TCP, use a TURN server with `turn:host?transport=tcp` or `turns:`; see [TURN And Relay](/guides/turn-and-relay#turn-over-tcp-and-tls).

### Audio Gaps On A Congested Connection

TCP delivers in order, so one lost segment holds back the packets behind it. When the connection stops draining, audio is dropped (events 5745 and 5746, `IceTcpDroppedPackets`) rather than delayed. ICE-TCP is a fallback path; prefer UDP wherever the network allows it.

::: info
ICE-TCP is verified against LiveKit server 1.13.11 in Docker ([LiveKit Verification](/reference/compatibility#livekit-verification)) with its UDP ports unreachable and TURN off: two HPD clients connected over ICE-TCP to the server's `rtc.tcp_port`, and audio crossed at 30 dB SNR or better both ways. It is not verified against a browser.
:::

## Next

- [Firewalls And Ports](/guides/firewalls-and-ports): what to open for direct, relayed, and LiveKit traffic.
- [TURN And Relay](/guides/turn-and-relay): relays over UDP, TCP, and TLS.
- [ICE Agent](/guides/ice-agent): ICE-TCP on a factory you drive yourself.
- [LiveKit Rooms](/guides/livekit-rooms): the rooms that use ICE-TCP by default.
