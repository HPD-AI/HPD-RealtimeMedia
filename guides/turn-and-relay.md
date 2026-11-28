# TURN And Relay

This guide configures a TURN server for HPD-RealtimeMedia calls, forces calls through it with relay-only, and runs coturn for development. It is for anyone whose server cannot be reached directly by the browser.

## When To Use This

Use TURN when the server sits behind NAT it does not control, such as a home router, or when neither side can reach the other directly. When the server has an address the browser can reach, `AdvertisedAddress` is simpler; [Network Scenarios](/guides/network-scenarios) says which case you are in.

The server gathers its relay candidate only from `turn:` entries. A `stun:` entry gives a server-reflexive candidate, the public address a NAT maps the call's socket to, which gets through some NATs but not a symmetric NAT or blocked UDP. It does not replace TURN.

## Add A TURN Server

Put the server in `IceServers`:

```csharp
using HPD.Audio.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478"), Username = "u", Credential = "p" }
    }
};
```

During gathering the call allocates a relay on its own UDP socket, so ICE checks and media pass through the relay. The answer then carries a host candidate and a relay candidate. The call uses the first `turn:` entry that allocates and stops there: one relay per call.

`IceServerOptions` is in `HPD.Media.WebRTC`:

| Member | Type | Meaning |
| --- | --- | --- |
| `Uri` | `Uri` | `turn:host:port`. The port defaults to 3478. |
| `Username` | `string?` | The long-term credential user name. Required for TURN. |
| `Credential` | `string?` | The password. Required for TURN. |
| `Realm` | `string?` | The realm, when already known. |
| `Nonce` | `string?` | The nonce, when already known. |

Leave `Realm` and `Nonce` unset in most cases. The first Allocate then goes out unauthenticated, the server answers with a 401 challenge carrying its realm and nonce, and the call retries with them. When both are set, the first Allocate is authenticated with them.

## Relay-Only Calls

To send everything through the relay and keep the server's address out of the SDP, add `IcePolicy = IceGatheringPolicy.RelayOnly`:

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

With relay-only:

- The SDP carries only the relay candidate, written with `raddr 0.0.0.0 rport 0`, and no `typ host` candidate.
- The call forms no direct candidate pairs, and anything that arrives directly is neither answered nor learned from.
- The browser's candidates are still used: the relay reaches them on the call's behalf.

Relay-only limits only the local candidates. It hides the server's host address from the browser and from anyone who sees the signaling.

## Give The Browser A TURN Server Too

The relay forwards only traffic from addresses the server has permitted, and the server permits each remote candidate the browser signals. Chrome signals its host address as an mDNS `.local` name, which HPD ignores, and nothing can be learned from checks through a relay. So the browser must signal a server-reflexive or relay candidate, which takes an entry in its `iceServers`:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({
  endpoint: '/offer',
  iceServers: [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }],
});
```

The client passes `iceServers` to the browser's `RTCPeerConnection`. It has no relay-only option; to force the browser through TURN as well, create the peer connection yourself:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({
  endpoint: '/offer',
  iceServers: [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }],
  createPeerConnection: configuration => new RTCPeerConnection({ ...configuration, iceTransportPolicy: 'relay' }),
});
```

Chrome in relay mode has not been verified against HPD.

## What Is Supported

The server's TURN client implements these parts of TURN (RFC 8656):

| Feature | Supported |
| --- | --- |
| TURN over UDP | Yes |
| Long-term credentials, with the 401 challenge and retry | Yes |
| Password prepared with SASLprep (RFC 4013) | Yes |
| MESSAGE-INTEGRITY required on every success response to an authenticated request | Yes |
| 438 stale nonce: retry once with the server's new nonce | Yes |
| Permissions, installed by binding a channel to each peer | Yes |
| ChannelData for checks and media, padded or unpadded | Yes |
| Background refresh of the allocation, permissions, and channel bindings | Yes |
| `turns:` URIs | No; the entry allocates nothing |
| TURN over TCP or TLS | No |
| Send and Data indications | No; channels only |
| More than one relay per call | No |
| SHA-256 passwords (RFC 8489) | No |

The allocation refreshes itself one minute before it expires, but not before half its lifetime, using the lifetime the server grants. Permissions and channel bindings are refreshed every four minutes. These intervals are not configurable through `WebRtcAudioCallOptions`.

## Run coturn For Development

The relay paths were tested against coturn (the `coturn/coturn` image). For a development server, set:

| Setting | Value |
| --- | --- |
| Listening port | UDP 3478, matching `turn:host:3478` |
| Authentication | Long-term credentials |
| User | A user name and password; pass them as `Username` and `Credential` |
| Realm | Any realm, for example `hpd.test`; HPD learns it from the 401 challenge |
| Relay ports | A UDP range that both the server and the browser can reach |

Check coturn's own documentation for the option names. The tests also ran coturn with `--stale-nonce=2`, which expires nonces after two seconds to exercise the 438 retry; leave it out otherwise.

Run coturn, the server, and any test peer on one network. Docker Desktop on macOS puts NAT between the host and its containers, which breaks TURN permissions, so the coturn tests ran with every peer inside one Docker network.

## What Was Verified

- A relay-only audio call between two HPD peers through coturn, on Linux, with each relay permitting only the other relay's address. ChannelData both ways, refresh and re-binding, the stale-nonce retry, and a refused wrong password also passed against coturn.
- A relay-only `WebRtcAudioCall` through the test suite's TURN server, with no `typ host` in either SDP and every packet the relay saw coming from the other relay.
- Chrome in relay mode has not been verified. ICE restart over a relay has not been verified either.

## Pitfalls

### TURN Server Unreachable

With `RelayOnly` and no TURN server that allocates, the call gathers no candidate. `AnswerAsync` throws `ice_failed`, and through the endpoint the `POST` returns HTTP 500 with the message `No local ICE candidate was gathered; with relay-only, check the TURN server.` Without relay-only, the call still answers with its host candidate. If the browser cannot reach that address, the call fails later with `ice_failed` on `call.Failure`.

### Wrong Or Missing Credentials

An entry without `Username` and `Credential`, or with a password SASLprep refuses, allocates nothing. A wrong password is refused by the server. Both look like an unreachable server: no relay candidate. Check that the user name, password, and realm match the TURN server's configuration.

### UDP Only

The server reaches the TURN server over UDP only. If the server has no outbound UDP, TURN cannot help it. If only the browser's network blocks UDP, give the browser a TURN server it reaches over TCP or TLS; the relay reaches HPD over UDP.

### Extra Parts In The URI

Write the URI as `turn:host:port` and nothing more. The host and port are read from the text after `turn:`, so a query such as `?transport=udp` becomes part of the host name and the server is not found.

## Next

- [Network Scenarios](/guides/network-scenarios): which networks need TURN, and what the browser needs.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP traffic a call sends and what to open.
- [Connecting](/concepts/connecting): how ICE, candidates, and TURN fit together.
- [Restart And Recovery](/guides/restart-and-recovery): keeping a call alive across network changes.
