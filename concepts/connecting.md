# Connecting

This page explains how a call finds a network path to the browser, keeps it, and moves it: ICE, candidates, STUN checks, TURN, consent, and restart. It is for readers who want to know why a call connects or fails with `ice_failed`.

## What Needs Solving

Two peers that want to exchange media rarely know how to reach each other. Each sits behind a router, a NAT, a container bridge, or a VPN, and the address a machine sees on its own interface is often not one anyone else can send to.

So each side lists the addresses it might be reachable at, the two sides swap those lists through signaling, and then they test pairs of addresses until one works. The test has to be authenticated, so a stranger cannot hijack the path. When no direct pair works, a relay server in the middle forwards the traffic.

Once media flows, each side must keep checking that the other still wants it, or a call to a closed tab never ends. When a network changes mid-call, the peers need a new path without starting over.

## How HPD-RealtimeMedia Solves It

`WebRtcCall` runs full ICE (RFC 8445) on one UDP socket per call. The socket binds `BindAddress` on an ephemeral port, or on the first free port in `Ports` when you set a range. ICE checks, STUN requests to `stun:` servers, DTLS, RTP, RTCP, and TURN traffic over UDP all share it. A relay reached over TCP or TLS has its own connection to the TURN server.

### Candidates

A candidate is one address the call can be reached at. A call gathers its own candidates before it writes its description, so the SDP carries all of them and ends with `a=end-of-candidates`. It gathers three kinds:

| Candidate | Where it comes from |
| --- | --- |
| Host (`typ host`) | The bound address, or `AdvertisedAddress` when set. When the bound address is the wildcard `IPAddress.Any` and no `AdvertisedAddress` is set, the call advertises `127.0.0.1`. |
| Server-reflexive (`typ srflx`) | The public address and port a NAT maps the call's socket to, learned by sending a STUN Binding request to each `stun:` entry in `IceServers` from that same socket. One per server that answers within 3 seconds. Gathered only with `IcePolicy` `All`, and left out when the mapped address and port equal the host candidate's. |
| Relay (`typ relay`) | An allocation on a `turn:` or `turns:` entry in `IceServers`. The call keeps the first relay that allocates over each transport to the TURN server, so it holds at most three: UDP, TCP, and TLS. |

Because the STUN request leaves from the ICE socket, datagrams the browser sends to the server-reflexive candidate reach the socket that runs checks and media. Whether they get through the NAT depends on the NAT; [Network Scenarios](/guides/network-scenarios) lists what each deployment needs.

The browser's candidates arrive in its offer, or later through `AddRemoteCandidateAsync` (trickle). Chrome signals its host address as an mDNS name ending in `.local`. The call has no mDNS resolver, so it rejects those candidates and applies the rest.

A third kind of remote candidate is learned, not signaled. When an authenticated check arrives from an unknown address, the call adds that address as a peer-reflexive candidate. This is how the call reaches Chrome despite its mDNS name: Chrome's check reaches the server, and the server learns Chrome's address from it.

### Connectivity Checks

A check is a STUN Binding request (RFC 8489) sent from one candidate to another. Every check and every response carries three attributes, and the call ignores any that lack them:

| Attribute | What it proves |
| --- | --- |
| `USERNAME` | The sender knows both sides' ICE username fragments, `remoteUfrag:localUfrag`. |
| `MESSAGE-INTEGRITY` | The sender knows the receiver's ICE password from the SDP. |
| `FINGERPRINT` | The datagram is STUN, not media that happens to look like it. |

The call answers authenticated checks with signed responses. It also sends its own checks, paced 50 ms apart, and ignores any response that is unauthenticated or comes from a different address than the check went to. A valid incoming check triggers a check of its own on the same pair.

```text:no-line-numbers
Direct pair

  HPD socket                                       Browser
  203.0.113.7:51000                                198.51.100.4:62000
      |  Binding request  USERNAME, M-I, FINGERPRINT   |
      | ---------------------------------------------> |
      |  Binding success  M-I, FINGERPRINT             |
      | <--------------------------------------------- |

Relayed pair

  HPD socket           TURN server                  Browser
  10.0.0.5:51000       turn.example.com:3478        198.51.100.4:62000
      |  ChannelData(check)  |                             |
      | -------------------> |  check from relayed address |
      |                      | --------------------------> |
      |                      |  response to relayed addr   |
      |  ChannelData(resp.)  | <-------------------------- |
      | <------------------- |                             |
```

Through the relay, the browser only ever sees the relayed address, and the checks inside the ChannelData are the same authenticated checks.

### Roles And Nomination

One side of the call is controlling and decides which pair to use; the other is controlled. `WebRtcCall.AnswerAsync` makes the call ICE-controlled, so when HPD answers a browser, the browser decides. `WebRtcCall.OfferAsync` makes it controlling.

- **Controlling.** Once a pair's check succeeds, the call checks the best succeeded pair again with `USE-CANDIDATE`, and selects it when that check succeeds.
- **Controlled.** The call selects the pair the peer nominated with `USE-CANDIDATE`, once its own check on that pair has also succeeded.

An ICE-lite peer, one whose description carries `a=ice-lite`, sends no checks and only answers them. Facing one, the call is controlling whatever its offer/answer role, nominates as above, and treats a pair as working from its own checks alone (RFC 8445 sections 6.1.1 and 8.1).

"Best" means a direct pair before a relayed one, a relay over UDP before one over TCP and TCP before TLS, then the higher remote priority. If both sides claim the same role, a random tie-breaker settles it and one side switches, answering with a 487 role-conflict error where needed. When no pair is selected within 16 seconds, the call fails with `ice_failed`. It fails sooner when the browser has ended its candidates (RFC 8838), with `a=end-of-candidates` in its description or an empty trickled candidate, and every candidate pair has failed: there is nothing left to try. With no pair at all it still waits the 16 seconds, because a peer-reflexive candidate can arrive.

### Consent Freshness

A connected call keeps asking the peer for consent to send (RFC 7675). It sends a signed check on the selected pair every 0.8 to 1.2 times a 3-second interval. Only an authenticated response to one of those checks refreshes consent. An incoming check from the peer does not count: it shows the peer is sending, not that it still wants to receive.

| Time without fresh consent | Path state | Call state |
| --- | --- | --- |
| 8 seconds | Degraded | `Disconnected` |
| Consent returns | Ready | `Connected` |
| 16 seconds | Failed | `Failed`, with `Failure` set to `IceFailed` |

Failed is final: the call stops sending and its inbound audio completes. This is also how a call ends when the browser goes away without hanging up, such as a closed tab whose page sent no `DELETE /offer` and whose connection sent no DTLS close: the server's call ends as `Failed` with `ice_failed` once consent expires, and its `End` is `CallEnd.Failed`. A client that hangs up through signaling, or that closes its DTLS association with `close_notify` or a fatal alert, ends the call at once with `CallEnd.RemoteHungUp` instead. [Failure Reasons](/reference/failure-reasons#ice-failed) lists the other causes.

### ICE Restart

A restart moves a running call to a new path. The peer sends a new offer with new ICE credentials, for example after Chrome's `pc.restartIce()`. Through the endpoint that offer is a `POST` with the same `pc_id`; on a bare call it goes to `RenegotiateAsync`.

The call rotates its own credentials, answers with them, and runs ICE again on the same socket while media keeps flowing on the old pair. When a new pair is selected, the call's peer connection moves media to it without a new DTLS handshake, so the SRTP keys carry on. The call reports `Connecting` during the restart and `Connected` after it. If the restart finds no pair, the call stays on the old path while consent holds.

The call starts no restart on its own; the peer's new offer drives it. The tests verify a restart through a TURN relay over TCP; a restart over a relay in Chrome has not been verified. See [Restart And Recovery](/guides/restart-and-recovery).

### TURN

When a `turn:` entry is set, the call allocates a relay on its own ICE socket, so checks and media really go through it. With `turn:host?transport=tcp` the call reaches the TURN server over its own TCP connection, and with `turns:` over TLS, which validates the server's certificate against the URL's host name (SNI). Only the leg to the TURN server changes: the relay talks UDP to the browser's candidates (RFC 5766 section 2.1). The TURN client uses long-term credentials from `Username` and `Credential`, refreshes the allocation in the background, and relays media as ChannelData. A relay whose TCP or TLS connection drops, or whose refreshes keep failing until it expires, is removed, and the call stops using its pairs.

The client binds a ChannelData channel to each remote candidate, which also installs the TURN permission for that address. So the relay forwards only from candidates the browser signaled, and nothing is learned peer-reflexively through it. The browser must signal a server-reflexive or relay candidate, which takes an entry in its `iceServers`.

The relay candidate carries `raddr 0.0.0.0 rport 0`, so it does not reveal the host behind it. With `IcePolicy = IceGatheringPolicy.RelayOnly`, the call gathers and pairs only relay candidates: it leaves out its host candidate and never answers or learns from anything that arrives directly, even when no relay allocated:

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

The tests verify that such a call connects through a TURN server with no `typ host` in its SDP. [TURN And Relay](/guides/turn-and-relay) covers running a TURN server.

## Where To Learn More

- [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445): Interactive Connectivity Establishment (ICE).
- [RFC 8489](https://www.rfc-editor.org/rfc/rfc8489): Session Traversal Utilities for NAT (STUN).
- [RFC 8656](https://www.rfc-editor.org/rfc/rfc8656): Traversal Using Relays around NAT (TURN).
- [RFC 7064](https://www.rfc-editor.org/rfc/rfc7064) and [RFC 7065](https://www.rfc-editor.org/rfc/rfc7065): the `stun:`, `turn:`, and `turns:` URL forms.
- [RFC 7675](https://www.rfc-editor.org/rfc/rfc7675): STUN usage for consent freshness.
- [RFC 8838](https://www.rfc-editor.org/rfc/rfc8838): Trickle ICE.

## Next

- [Network Scenarios](/guides/network-scenarios): what each deployment needs for a call to connect.
- [TURN And Relay](/guides/turn-and-relay): TURN servers, credentials, and relay-only calls.
- [Securing](/concepts/securing): what happens on the path once ICE selects it.
- [Restart And Recovery](/guides/restart-and-recovery): restarting ICE and recovering lost calls.
