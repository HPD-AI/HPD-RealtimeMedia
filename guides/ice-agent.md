# ICE Agent

This guide drives the ICE layer directly: creating an ICE factory, gathering candidates, connecting to a selected path, watching consent, and restarting. It is for engineers who start an [RTP audio session](/guides/rtp-audio-session) on a path of their own or need ICE settings the peer connection does not expose.

## When To Use This

A [`WebRtcPeerConnection`](/reference/peer-connection), and so every `WebRtcAudioCall`, creates one `FullIceDatagramPathFactory` and sets eleven of its options (`Mode`, `BindEndPoint`, `Ports`, `AdvertisedAddress`, `Role`, `GatheringPolicy`, `TcpPolicy`, `IceServers`, `GatheringTimeout`, `LoggerFactory`, `MeterFactory`). It drives the factory for you: trickle, connecting, consent, and ICE restarts. Use the factory yourself when you need the rest: the consent timeouts, the check pacing, an mDNS resolver, ICE path events, or an `IDatagramPath` for your own media. [Connecting](/concepts/connecting) explains candidates, checks, roles, and consent.

The ICE types are in `HPD.Media.WebRTC`:

| Type | What it does |
| --- | --- |
| `PublicHostFullIceDatagramPathFactory` | Full ICE on one UDP socket, gathering only the host candidate (and, with `TcpPolicy` on, the `tcp active` one). |
| `FullIceDatagramPathFactory` | The same agent, plus server-reflexive candidates from `stun:` servers and TURN relay candidates, one per transport to the TURN server. UDP relays share the one socket; TCP and TLS relays each have their own connection. This is what `WebRtcPeerConnection` uses. |
| `IceLiteDatagramPathFactory` | ICE-lite, with `Mode = IceMode.IceLite`: answers checks and waits to be nominated, never sending checks of its own. |

All three implement `IIceDatagramPathFactory`.

## Create A Factory And Gather

The constructor binds the UDP socket, inside `Ports` when you set it, and creates the local ICE credentials, `LocalCredentials`. Read candidate events until `LocalCandidateGatheringComplete`, with a timeout:

```csharp
using System.Net;
using HPD.Media.WebRTC;

public static class IceGathering
{
    public static async Task<(FullIceDatagramPathFactory Ice, List<IceCandidate> Candidates)> CreateAsync(
        IceDatagramPathOptions options,
        TimeSpan gatheringTimeout,
        CancellationToken cancellationToken = default)
    {
        var ice = new FullIceDatagramPathFactory(options);
        var candidates = new List<IceCandidate>();
        using var gathering = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        gathering.CancelAfter(gatheringTimeout);
        try
        {
            while (await ice.ReadCandidateEventAsync(gathering.Token) is { } candidateEvent &&
                candidateEvent.Kind != IceCandidateEventKind.LocalCandidateGatheringComplete)
            {
                if (candidateEvent.Kind == IceCandidateEventKind.LocalCandidateDiscovered)
                {
                    candidates.Add(candidateEvent.Candidate);
                }
            }
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            // Gathering ran past the timeout; describe what was found.
        }
        catch
        {
            await ice.DisposeAsync();
            throw;
        }

        return (ice, candidates);
    }

    public static IceDatagramPathOptions Answering() => new()
    {
        Mode = IceMode.Full,
        BindEndPoint = new IPEndPoint(IPAddress.Any, 0),
        Role = IceRole.Controlled
    };
}
```

Put `LocalCredentials` and the candidates in your description ([SDP Negotiation](/guides/sdp-negotiation#describe-the-local-side)). Each event's `SignalingCandidate` holds the candidate as a `candidate:` line, ready to send if you trickle.

The host candidate is `AdvertisedAddress` when set, otherwise the bound address; a wildcard bind with no `AdvertisedAddress` advertises loopback (`127.0.0.1` or `::1`). `PublicHostFullIceDatagramPathFactory` queues its events in the constructor, and also offers `TryReadCandidateEvent` to read one without waiting. `FullIceDatagramPathFactory` gathers its server-reflexive and relay candidates on the first `ReadCandidateEventAsync`.

## Connect

Install the peer's credentials, say whether the peer is ICE-lite, add its candidates, and connect. Copied from what `WebRtcPeerConnection` does with a completed generation:

```csharp
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class IceConnecting
{
    public static async Task<IDatagramPath> ConnectAsync(
        IIceDatagramPathFactory ice,
        WebRtcMediaGeneration generation,
        CancellationToken cancellationToken = default)
    {
        await ice.SetRemoteCredentialsAsync(generation.RemoteIceCredentials, cancellationToken);

        // a=ice-lite in the peer's description: the peer sends no checks, so this side is controlling.
        await ice.SetRemoteIceLiteAsync(generation.RemoteIceLite, cancellationToken);

        WebRtcMediaDescription remote = generation.RemoteDescription.MediaDescriptions.Span[0];
        foreach (IceCandidate candidate in remote.IceCandidates.ToArray())
        {
            await ice.AddRemoteCandidateAsync(candidate, cancellationToken);
        }

        // a=end-of-candidates in the description: no more candidates come for this generation.
        if (remote.SdpMedia.EndOfCandidates)
        {
            await ice.EndRemoteCandidatesAsync(cancellationToken);
        }

        // Throws InvalidOperationException when no pair is selected within FailedTimeout,
        // or once every pair has failed after the peer's end-of-candidates.
        return await ice.ConnectAsync(cancellationToken);
    }
}
```

`ConnectAsync` runs the connectivity checks and returns the selected path. It does not wait for gathering: checks start as soon as candidate pairs exist, and server-reflexive and relay candidates gathered while they run are paired as they arrive, so a slow or unreachable STUN or TURN server never delays connecting over candidates that already work. It throws `InvalidOperationException` when remote credentials are missing, when another connect is running, when no pair is selected within `FailedTimeout`, or when every pair has failed after the peer ended its candidates. Candidates added while it runs join the checks, and a peer's authenticated check from an unknown address adds a peer-reflexive candidate.

`SetRemoteIceLiteAsync(true)` records that the peer is ICE-lite (`a=ice-lite` at session level, read as `WebRtcParsedSessionDescription.IceLite` and `WebRtcMediaGeneration.RemoteIceLite`). A lite peer only answers checks, so the full agent is controlling whatever its `Role`, nominates with `USE-CANDIDATE`, and treats a pair as valid from its own checks alone (RFC 8445 sections 6.1.1 and 8.1). It applies from the next `ConnectAsync` or `RestartAsync`. On an `IceLiteDatagramPathFactory` it throws `InvalidOperationException`, because two lite agents cannot connect.

`AddRemoteCandidateAsync` does not throw for a candidate it cannot use. It reports a `CandidateRejected` event with a `RejectReason`: `InvalidSyntax`, `UnsupportedTransport` (a transport other than UDP, or a TCP candidate other than `tcp passive` with `TcpPolicy` on), `Duplicate`, or `MdnsResolutionFailed`. Accepted candidates report `RemoteCandidateAccepted`. Read these from `ReadCandidateEventAsync` after gathering. When a TURN relay's TCP or TLS connection drops, or the relay expires, the factory reports `LocalCandidateRemoved` for its candidate and stops using it; see [TURN And Relay](/guides/turn-and-relay#when-a-connection-drops).

`EndRemoteCandidatesAsync` records that the peer has sent all its candidates for the current ICE generation (RFC 8838) and reports `RemoteEndOfCandidatesAccepted`. From then on, `ConnectAsync` fails as soon as every candidate pair has failed, instead of waiting for `FailedTimeout`. With no pair at all it keeps waiting until `FailedTimeout`, since a peer-reflexive candidate can still arrive. You can call it before or during `ConnectAsync`; a restart starts a generation whose candidates are open again. `WebRtcPeerConnection` calls it for an empty trickled candidate and for `a=end-of-candidates` in a remote description.

## Watch The Path

The path starts `Ready`. It sends a consent check every 0.8 to 1.2 times `KeepAliveInterval`, and only an authenticated response refreshes consent:

| Path state | When |
| --- | --- |
| `Ready` | On selection, and again when consent returns. |
| `Degraded` | No consent for `DegradedTimeout`. |
| `Failed` | No consent for `FailedTimeout`. Sends throw `InvalidOperationException` and receives complete. |
| `Closed` | The path was disposed. |

`WebRtcPeerConnection` maps these to its `Connected`, `Disconnected`, and `Failed` states, and `WebRtcAudioCall` to the call's. Read the changes like this:

```csharp
using HPD.Media.Transport;

public static class PathWatch
{
    public static async Task WatchAsync(IDatagramPath path, CancellationToken cancellationToken = default)
    {
        while (await path.ReadStateChangeAsync(cancellationToken) is { } change)
        {
            Console.WriteLine($"{change.At:O} {change.State}: {change.Reason}");
            if (change.State is PathState.Failed or PathState.Closed)
            {
                return;
            }
        }
    }
}
```

The path answers the peer's checks and sees consent responses only inside `ReceiveAsync`, and returns only non-STUN datagrams. Something must keep reading it, with buffers of at least 548 bytes (smaller ones throw `ArgumentException`). An `RtpAudioSession` does this from the moment it starts.

`ReadPathEventAsync` on the factory reports finer events as `IcePathEventKind`: `CheckingStarted`, `CandidatePairSucceeded`, `CandidatePairNominated`, `SelectedPairChanged`, `Ready`, `Degraded`, `Failed`, `Closed`, `RestartStarted`, and `RestartCompleted`.

## Restart

`RestartAsync` takes the peer's new credentials in an `IceRestartRequest`, rotates `LocalCredentials` before it returns, and connects again on the same socket:

```csharp
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class IceRestart
{
    // remote: the new credentials from the peer's restart offer.
    public static (IceCredentials NewLocal, Task<IDatagramPath> NewPath) Restart(
        IIceDatagramPathFactory ice,
        IceCredentials remote,
        CancellationToken cancellationToken = default)
    {
        Task<IDatagramPath> next = ice.RestartAsync(
            new IceRestartRequest { RemoteCredentials = remote, RestartId = remote.UsernameFragment },
            cancellationToken).AsTask();

        // RestartAsync has already rotated the local credentials: put these in your answer.
        return (ice.LocalCredentials, next);
    }
}
```

While the new checks run, the old path keeps receiving the old pair's datagrams, so media continues until the new pair is selected. `RestartStarted` and `RestartCompleted` are both reported when the credentials rotate, before the new checks; `Ready` follows when the new pair is selected. A restart gathers server-reflexive and relay candidates again, from the servers in `IceServers`. With an `RtpAudioSession` running on a path of your own, call `RestartAsync` inside `ReplacePathAsync` instead, as [RTP Audio Session](/guides/rtp-audio-session#move-to-a-new-path) shows, so the session switches paths and disposes the old one.

A `WebRtcPeerConnection` restarts for you, from either side: `CreateOfferAsync(iceRestart: true)` offers new credentials, and a remote offer with new credentials is restarted once answered. It keeps media on the old pair until the new one is selected, then releases the old path; its media streams stay the same. Before a restart, `SetIceServers` replaces its STUN and TURN servers, such as with fresh short-lived TURN credentials, and the restart gathers from the new ones. See [ICE Restart](/reference/peer-connection#ice-restart).

`RestartAsync` throws `ArgumentException` for a blank ufrag, password, or `RestartId`, without rotating anything, and `InvalidOperationException` when `EnableIceRestart` is false.

## Gather A Server-Reflexive Candidate

For each `stun:` entry in `IceServers`, `FullIceDatagramPathFactory` sends a STUN Binding request (RFC 8489) from the ICE socket itself. The address and port the STUN server reports become a `typ srflx` candidate, so datagrams sent to that address reach the socket that runs checks and media. `WebRtcAudioCall` passes its `IceServers` through, so a call gathers these candidates too.

```csharp
using System.Net;
using HPD.Media.WebRTC;

public static class ServerReflexive
{
    public static IceDatagramPathOptions Options() => new()
    {
        Mode = IceMode.Full,
        BindEndPoint = new IPEndPoint(IPAddress.Any, 0),
        Role = IceRole.Controlled,
        IceServers = new[]
        {
            new IceServerOptions { Uri = new Uri("stun:stun.example.com:3478") }
        }
    };
}
```

Gathering reports a `typ srflx` candidate after the host candidate, one for each server that answers, with `raddr` and `rport` naming the host candidate. The details:

- Only `GatheringPolicy = IceGatheringPolicy.All` gathers it; `HostOnly` and `RelayOnly` skip it.
- A mapped address and port equal to the host candidate's, as on a machine with a public address, is not a new candidate and is left out.
- Requests are retransmitted from 250 ms, doubling, for up to 3 seconds. A server that never answers, or whose name does not resolve, adds nothing; gathering goes on to the relay.
- `stun:host` without a port uses 3478. `stuns:` entries are skipped.

## ICE Over TCP

With `TcpPolicy = IceTcpPolicy.Enabled`, a full agent also runs ICE over TCP (RFC 6544, active side). Gathering adds one `tcp active` host candidate, with port 9 in its `candidate:` line, and each remote `tcp passive` candidate is paired with it. A check on such a pair opens the TCP connection within `DegradedTimeout`, then sends its checks over it; a selected TCP pair carries everything on that connection with RFC 4571 framing, and the connections of pairs not selected are closed. UDP pairs rank above TCP pairs, and TCP pairs above relays.

```csharp
using System.Net;
using HPD.Media.WebRTC;

public static class TcpIce
{
    public static IceDatagramPathOptions Options() => new()
    {
        Mode = IceMode.Full,
        BindEndPoint = new IPEndPoint(IPAddress.Any, 0),
        Role = IceRole.Controlling,
        TcpPolicy = IceTcpPolicy.Enabled
    };
}
```

Remote `tcp active` and `tcp so` candidates are rejected with `UnsupportedTransport`: this side never listens. ICE-lite agents and `GatheringPolicy = IceGatheringPolicy.RelayOnly` never use TCP. A lost selected connection counts as lost consent on its pair. `WebRtcPeerConnection.SelectedPairTransport` reports the selected pair's transport as an `IceCandidatePairTransport`: `Udp`, `Tcp`, `RelayUdp`, `RelayTcp`, or `RelayTls`. See [ICE-TCP](/guides/ice-tcp).

## Resolve mDNS Candidates

Chrome signals its host address as a `.local` name. With no `MdnsResolver`, the factory rejects those candidates with `MdnsResolutionFailed`, which is what a call does. At this layer you can set one:

```csharp
using System.Net;
using HPD.Media.WebRTC;

public static class MdnsOptions
{
    public static IceDatagramPathOptions Options() => new()
    {
        Mode = IceMode.Full,
        BindEndPoint = new IPEndPoint(IPAddress.Any, 0),
        Role = IceRole.Controlled,
        MdnsResolver = new SystemNetIceMdnsResolver()
    };
}
```

`SystemNetIceMdnsResolver` resolves through `Dns`, so it works only where the platform resolver answers `.local` names. Resolving Chrome's candidates this way has not been verified.

## Options

`IceDatagramPathOptions`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Mode` | `IceMode` | required | `Full` or `PublicHostFull` for full ICE; `IceLite` answers only. |
| `BindEndPoint` | `IPEndPoint` | required | The UDP socket's address and port; port 0 picks an ephemeral one. The port must be 0 when `Ports` is set. |
| `Ports` | `UdpPortRange?` | null | The UDP ports the socket may use. The factory binds the first free port and throws `IOException`, naming the range, when every port is in use. |
| `AdvertisedAddress` | `IPAddress?` | null | The host candidate's address. Same address family as `BindEndPoint`. |
| `Role` | `IceRole` | `Controlled` | `Controlling` for the offerer, `Controlled` for the answerer. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | Each `stun:` entry gives a server-reflexive candidate. `turn:` and `turns:` entries give relay candidates: the first relay that allocates over each transport to the server, UDP, TCP, and TLS, ranked in that order. Only `FullIceDatagramPathFactory` uses them. |
| `GatheringPolicy` | `IceGatheringPolicy` | `All` | `HostOnly` skips server-reflexive and relay. `RelayOnly` gathers and pairs only relay candidates and never answers or learns from a direct check, even with no relay. See [TURN And Relay](/guides/turn-and-relay#relay-only-calls). |
| `TcpPolicy` | `IceTcpPolicy` | `Disabled` | `Enabled` also runs ICE over TCP to remote `tcp passive` candidates. See [ICE Over TCP](#ice-over-tcp). |
| `MeterFactory` | `IMeterFactory?` | null | The meter of `hpd.webrtc.ice_tcp.pairs`; null uses the process-wide `HPD.RealtimeMedia` meter. |
| `EnableMdnsCandidateResolution` | `bool` | true | False rejects `.local` candidates outright. |
| `MdnsResolver` | `IIceMdnsResolver?` | null | Resolves `.local` candidates; null rejects them. |
| `MdnsResolutionTimeout` | `TimeSpan` | 2 s | Per resolution attempt. |
| `MdnsResolutionRetryCount` | `int` | 0 | Attempts after the first. |
| `EnableIceRestart` | `bool` | true | False makes `RestartAsync` throw. |
| `CheckInterval` | `TimeSpan` | 50 ms | Pacing between connectivity checks. |
| `KeepAliveInterval` | `TimeSpan` | 3 s | Mean interval between consent checks on the selected path. |
| `DegradedTimeout` | `TimeSpan` | 8 s | Without consent, the path turns `Degraded`. Also how long one pair's check is retried. |
| `FailedTimeout` | `TimeSpan` | 16 s | Without consent, the path turns `Failed`. Also how long `ConnectAsync` runs, unless the peer ended its candidates and every pair failed. Must exceed `DegradedTimeout`. |
| `GatheringTimeout` | `TimeSpan` | 5 s | How long `FullIceDatagramPathFactory` may spend on STUN and TURN servers, all queried at once. Host candidates never wait for it. |
| `LoggerFactory` | `ILoggerFactory?` | null | Logs gathering and relays under `HPD.Media.WebRTC.FullIceDatagramPathFactory`, events 5150-5199 and 5700-5799; see [Metrics And Events](/reference/metrics-and-events#hpd-media-webrtc). Null logs nothing. |

The constructor throws `ArgumentException` for options it cannot use: a non-positive interval or timeout, `FailedTimeout` not above `DegradedTimeout`, a mismatched `AdvertisedAddress` family, `Ports` together with a nonzero `BindEndPoint` port, an `IceServers` URL that `IceServerUri` does not parse, or `Tls` on an entry that is not `turns:`. The message gives the reason, such as `The ICE server URL 'turn://turn.example.com' has '//' after the scheme, ...`; [URL Forms](/guides/turn-and-relay#url-forms) lists what parses. It throws `IOException` when every port in `Ports` is in use.

## Pitfalls

### Connecting Without Reading

Between `ConnectAsync` returning and your media starting, nobody answers the peer's checks, and they can time out. Start the `RtpAudioSession`, or a read loop, as soon as `ConnectAsync` returns.

### Both Sides Controlling

The offerer should be `Controlling` and the answerer `Controlled`. If both claim the same role, the tie-breaker settles it, but set the roles right.

### Expecting TURN From PublicHostFullIceDatagramPathFactory

Only `FullIceDatagramPathFactory` allocates a relay or asks a STUN server. `PublicHostFullIceDatagramPathFactory` ignores `IceServers`.

## Next

- [RTP Audio Session](/guides/rtp-audio-session): run RTP and RTCP on the path.
- [Peer Connection](/reference/peer-connection): the bundled connection that drives this factory.
- [SDP Negotiation](/guides/sdp-negotiation): carry credentials and candidates in the offer and answer.
- [ICE-TCP](/guides/ice-tcp): when media travels over TCP.
