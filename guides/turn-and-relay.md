# TURN And Relay

This guide configures a TURN server for HPD-RealtimeMedia calls, forces calls through it with relay-only, and runs coturn for development. It is for anyone whose server cannot be reached directly by the browser.

## When To Use This

Use TURN when the server sits behind NAT it does not control, such as a home router, or when neither side can reach the other directly. When the server has an address the browser can reach, `AdvertisedAddress` is simpler; [Network Scenarios](/guides/network-scenarios) says which case you are in.

The server gathers relay candidates only from `turn:` and `turns:` entries. A `stun:` entry gives a server-reflexive candidate, the public address a NAT maps the call's socket to, which gets through some NATs but not a symmetric NAT or blocked UDP. It does not replace TURN.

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

During gathering the call allocates a relay on its own UDP socket, so ICE checks and media pass through the relay. The answer then carries a host candidate and a relay candidate.

`IceServerOptions` is in `HPD.Media.WebRTC`:

| Member | Type | Meaning |
| --- | --- | --- |
| `Uri` | `Uri` | The server's URL, in one of the forms below. |
| `Username` | `string?` | The long-term credential user name. Required for TURN. |
| `Credential` | `string?` | The password. Required for TURN. |
| `Realm` | `string?` | The realm, when already known. |
| `Nonce` | `string?` | The nonce, when already known. |
| `Tls` | `TurnTlsOptions?` | TLS settings of a `turns:` server; null uses the platform's certificate validation. |

Leave `Realm` and `Nonce` unset in most cases. The first Allocate then goes out unauthenticated, the server answers with a 401 challenge carrying its realm and nonce, and the call retries with them. When both are set, the first Allocate is authenticated with them.

## URL Forms

The URL follows RFC 7064 for STUN and RFC 7065 for TURN. `IceServerUri.Parse` reads it the same way the call does:

| URL | Transport to the server | Default port |
| --- | --- | --- |
| `stun:host[:port]` | UDP | 3478 |
| `turn:host[:port]` | UDP | 3478 |
| `turn:host[:port]?transport=udp` | UDP | 3478 |
| `turn:host[:port]?transport=tcp` | TCP | 3478 |
| `turns:host[:port]` | TLS | 5349 |
| `turns:host[:port]?transport=tcp` | TLS | 5349 |

The host is a name, an IPv4 address, or an IPv6 address in brackets, such as `turn:[2001:db8::1]:3478`. These forms are what LiveKit and most TURN services hand out, for example `turn:203.0.113.5:3478?transport=udp` and `turns:turn.example.com:443?transport=tcp`.

Any other form is refused when the options are validated, with the reason in the message: `//` after the scheme, user information such as `user@host`, a path, an IPv6 address without brackets, a port outside 1 to 65535, a query on `stun:`, a transport other than `udp` or `tcp`, and `turns:` with `?transport=udp` (TURN over DTLS is not supported). `stuns:` URLs are accepted and skipped: no candidate comes from them.

## TURN Over TCP And TLS

Use `?transport=tcp` or `turns:` when the server's network blocks outbound UDP, or when only TCP port 443 leaves it:

```csharp
using HPD.Audio.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    IceServers = new[]
    {
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478?transport=udp"), Username = "u", Credential = "p" },
        new IceServerOptions { Uri = new Uri("turn:turn.example.com:3478?transport=tcp"), Username = "u", Credential = "p" },
        new IceServerOptions { Uri = new Uri("turns:turn.example.com:443?transport=tcp"), Username = "u", Credential = "p" }
    }
};
```

TCP and TLS carry only the traffic between the call and the TURN server (RFC 5766 section 2.1). The relay still talks UDP to the browser's candidates. Each relay over TCP or TLS has its own connection, and the connection is the relay's lifetime. Allocation, permissions, channel bindings, refreshes, and the credential challenge work the same on every transport.

Every server is queried at once within `GatheringTimeout`. The call keeps the first relay of each transport, so it holds at most three: one over UDP, one over TCP, one over TLS. Their candidates rank UDP over TCP over TLS (RFC 8445 section 5.1.2.2), so the call checks the UDP relay first and falls back to TCP, then TLS. Each relay candidate carries `relay-protocol udp`, `tcp`, or `tls` among its attributes.

### TLS Certificates

The TLS connection sends the URL's host as the server name (SNI) and validates the certificate against the platform's trusted roots and that name. For a private certificate authority, or a test certificate, set `Tls`:

```csharp
using System.Net.Security;
using HPD.Media.WebRTC;

var server = new IceServerOptions
{
    Uri = new Uri("turns:turn.internal.example:5349"),
    Username = "u",
    Credential = "p",
    Tls = new TurnTlsOptions
    {
        RemoteCertificateValidation = (sender, certificate, chain, errors) =>
            errors == SslPolicyErrors.None || IsOurPrivateCa(chain)
    }
};

static bool IsOurPrivateCa(System.Security.Cryptography.X509Certificates.X509Chain? chain) => false; // your check
```

Only `turns:` entries take `Tls`; setting it on any other entry is refused at validation. The callback replaces the platform's decision, so check the certificate in it rather than returning true.

### When A Connection Drops

When the TCP or TLS connection to the server closes, the relay is gone. The ICE factory logs it as a warning (event 5704), reports the relay candidate with `IceCandidateEventKind.LocalCandidateRemoved`, and stops using it. When the selected pair went through that relay, the factory also reports an `IcePathEventKind.Failed` path event and the path's receives complete. A relay that keeps failing its refreshes until it expires is removed the same way (event 5705, or event 5706 at Debug for a relay no selected pair used). Relays over TCP and TLS that no selected pair uses are still read, so they stay refreshed for a later ICE restart. A standalone `TurnRelayAllocation` reports the loss as a `TurnAllocationEventKind.ConnectionLost` event, and `IsExpired` turns true.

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
- The call forms no direct candidate pairs, and anything that arrives directly is neither answered nor learned from. This holds even when no relay allocated: the call then has no pair at all.
- The browser's candidates are still used: the relay reaches them on the call's behalf.
- No ICE-TCP candidate is offered or paired, even with `IceTcp` on (event 5748). To reach a peer over TCP without a relay, see [ICE-TCP](/guides/ice-tcp).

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
| TURN over TCP (`turn:` with `?transport=tcp`) and TLS (`turns:`) to the server | Yes; the relayed transport is UDP |
| TLS with SNI and platform certificate validation, or a custom callback | Yes |
| Long-term credentials, with the 401 challenge and retry | Yes |
| Password prepared with SASLprep (RFC 4013) | Yes |
| MESSAGE-INTEGRITY required on every success response to an authenticated request | Yes |
| 438 stale nonce: retry once with the server's new nonce | Yes |
| Permissions, installed by binding a channel to each peer | Yes |
| ChannelData for checks and media, padded or unpadded | Yes |
| Background refresh of the allocation, permissions, and channel bindings | Yes |
| TURN over DTLS (`turns:` with `?transport=udp`) | No; refused at validation |
| TCP relayed transport (RFC 6062) | No |
| Send and Data indications | No; channels only |
| One relay per transport to the server | Yes; at most three per call |
| SHA-256 passwords (RFC 8489) | No |

The allocation refreshes itself one minute before it expires, but not before half its lifetime, using the lifetime the server grants. Permissions and channel bindings are refreshed every four minutes. These intervals are not configurable through `WebRtcAudioCallOptions`.

## Run coturn For Development

The relay paths were tested against coturn (the `coturn/coturn` image). For a development server, set:

| Setting | Value |
| --- | --- |
| Listening port | UDP and TCP 3478, matching `turn:host:3478` and `turn:host:3478?transport=tcp` |
| TLS listening port | TCP 5349 with a certificate and key, matching `turns:host:5349` |
| Authentication | Long-term credentials |
| User | A user name and password; pass them as `Username` and `Credential` |
| Realm | Any realm, for example `hpd.test`; HPD learns it from the 401 challenge |
| Relay ports | A UDP range that both the server and the browser can reach |

Check coturn's own documentation for the option names. The tests also ran coturn with `--stale-nonce=2`, which expires nonces after two seconds to exercise the 438 retry; leave it out otherwise.

Run coturn, the server, and any test peer on one network. Docker Desktop on macOS puts NAT between the host and its containers, which breaks TURN permissions, so the coturn relay tests ran with every peer inside one Docker network. Allocation over TCP and TLS needs no route to the relayed addresses, so it also works through a container's published ports.

## What Was Verified

- A relay-only audio call between two HPD peers through coturn, on Linux, with each relay permitting only the other relay's address. ChannelData both ways, refresh and re-binding, the stale-nonce retry, and a refused wrong password also passed against coturn.
- A relay-only `WebRtcAudioCall` through the test suite's TURN server, with no `typ host` in either SDP and every packet the relay saw coming from the other relay.
- Against the test suite's TURN server over TCP and over TLS: relay-only connections through a TCP relay and through a TLS relay, ChannelData padded both ways, an ICE restart through a TCP relay, the UDP relay chosen when all three transports allocate, a refused untrusted certificate, and the relay removed when the connection drops.
- Against coturn over TCP and TLS, through published ports on macOS: allocation, a permission, a channel binding, a refresh, the delete, and a refused wrong password. Media through coturn over TCP or TLS has not been verified.
- Chrome in relay mode has not been verified.

## Pitfalls

### TURN Server Unreachable

With `RelayOnly` and no TURN server that allocates, the call gathers no candidate. `AnswerAsync` throws `ice_failed`, and through the endpoint the `POST` returns HTTP 500 with the message `No local ICE candidate was gathered; with relay-only, check the TURN server.` Without relay-only, the call still answers with its host candidate. If the browser cannot reach that address, the call fails later with `ice_failed` on `call.Failure`.

### Wrong Or Missing Credentials

An entry without `Username` and `Credential`, or with a password SASLprep refuses, allocates nothing. A wrong password is refused by the server. Both look like an unreachable server: no relay candidate. Check that the user name, password, and realm match the TURN server's configuration.

### No Outbound UDP

With `?transport=tcp` or `turns:` the server reaches the TURN server without UDP, but the TURN server still needs UDP to the browser's candidates. If the browser's network also blocks UDP, give the browser a TURN server it reaches over TCP or TLS too.

### A Refused URL

A URL in another form, such as `turn://turn.example.com`, fails validation when the options are first used: creating the call or `new FullIceDatagramPathFactory(...)` throws `ArgumentException`, and `AddWebRtc(section)` throws with the key, such as `WebRtc:IceServers:0:Url: 'turn://turn.example.com' has '//' after the scheme, ...`. Write it in one of the [URL forms](#url-forms).

### Untrusted Certificate

A `turns:` server whose certificate the platform does not trust allocates nothing; gathering logs event 5702 and goes on with the other servers. Install the certificate authority, or set `Tls.RemoteCertificateValidation`.

## Next

- [Network Scenarios](/guides/network-scenarios): which networks need TURN, and what the browser needs.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP traffic a call sends and what to open.
- [Connecting](/concepts/connecting): how ICE, candidates, and TURN fit together.
- [Restart And Recovery](/guides/restart-and-recovery): keeping a call alive across network changes.
