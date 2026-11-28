# ICE Agent

This guide drives the ICE layer directly: creating an ICE factory, gathering candidates, connecting to a selected path, watching consent, and restarting. It is for engineers who start an [RTP audio session](/guides/rtp-audio-session) by hand or need ICE settings `WebRtcAudioCall` does not expose.

## When To Use This

`WebRtcAudioCall` creates one `FullIceDatagramPathFactory` per call and sets six of its options (`Mode`, `BindEndPoint`, `AdvertisedAddress`, `Role`, `GatheringPolicy`, `IceServers`). Use the factory yourself when you need the rest: the consent timeouts, the check pacing, an mDNS resolver, a server-reflexive gatherer, ICE path events, or an `IDatagramPath` for your own media. [Connecting](/concepts/connecting) explains candidates, checks, roles, and consent.

The ICE types are in `HPD.Media.WebRTC`:

| Type | What it does |
| --- | --- |
| `PublicHostFullIceDatagramPathFactory` | Full ICE on one UDP socket, gathering only the host candidate. |
| `FullIceDatagramPathFactory` | The same agent, plus a server-reflexive candidate (when a gatherer is set) and a TURN relay candidate. This is what `WebRtcAudioCall` uses. |
| `IceLiteDatagramPathFactory` | ICE-lite, with `Mode = IceMode.IceLite`: answers checks and waits to be nominated, never sending checks of its own. |

All three implement `IIceDatagramPathFactory`.

## Create A Factory And Gather

The constructor binds the UDP socket and creates the local ICE credentials, `LocalCredentials`. Read candidate events until `LocalCandidateGatheringComplete`, with a timeout, as the call does:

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

Install the peer's credentials, add its candidates, and connect. Copied from what `WebRtcAudioCall` does with a completed generation:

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
        foreach (IceCandidate candidate in generation.RemoteDescription.MediaDescriptions.Span[0].IceCandidates.ToArray())
        {
            await ice.AddRemoteCandidateAsync(candidate, cancellationToken);
        }

        // Throws InvalidOperationException when no pair is selected within FailedTimeout.
        return await ice.ConnectAsync(cancellationToken);
    }
}
```

`ConnectAsync` runs the connectivity checks and returns the selected path. It throws `InvalidOperationException` when remote credentials are missing, when another connect is running, or when no pair is selected within `FailedTimeout`. Candidates added while it runs join the checks, and a peer's authenticated check from an unknown address adds a peer-reflexive candidate.

`AddRemoteCandidateAsync` does not throw for a candidate it cannot use. It reports a `CandidateRejected` event with a `RejectReason`: `InvalidSyntax`, `UnsupportedTransport` (only UDP is accepted), `Duplicate`, or `MdnsResolutionFailed`. Accepted candidates report `RemoteCandidateAccepted`. Read these from `ReadCandidateEventAsync` after gathering.

`EndRemoteCandidatesAsync` records the end of the peer's candidates and reports `RemoteEndOfCandidatesAccepted`; `ConnectAsync` still runs until a pair is selected or `FailedTimeout` passes.

## Watch The Path

The path starts `Ready`. It sends a consent check every 0.8 to 1.2 times `KeepAliveInterval`, and only an authenticated response refreshes consent:

| Path state | When |
| --- | --- |
| `Ready` | On selection, and again when consent returns. |
| `Degraded` | No consent for `DegradedTimeout`. |
| `Failed` | No consent for `FailedTimeout`. Sends throw `InvalidOperationException` and receives complete. |
| `Closed` | The path was disposed. |

`WebRtcAudioCall` maps these to `Connected`, `Disconnected`, and `Failed`. Read the changes like this:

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

While the new checks run, the old path keeps receiving the old pair's datagrams, so media continues until the new pair is selected. `RestartStarted` and `RestartCompleted` are both reported when the credentials rotate, before the new checks; `Ready` follows when the new pair is selected. With an `RtpAudioSession` running, call `RestartAsync` inside `ReplacePathAsync` instead, as [RTP Audio Session](/guides/rtp-audio-session) shows, so the session switches paths and disposes the old one.

`RestartAsync` throws `ArgumentException` for a blank ufrag, password, or `RestartId`, without rotating anything, and `InvalidOperationException` when `EnableIceRestart` is false.

## Gather A Server-Reflexive Candidate

`FullIceDatagramPathFactory` can ask a STUN server for the server's public address, through `ServerReflexiveCandidateGatherer`. `WebRtcAudioCall` does not set it, so a call gathers no server-reflexive candidate and this path is not exercised by `WebRtcAudioCall`. At this layer you set it yourself:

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
        },
        ServerReflexiveCandidateGatherer = new UdpStunServerReflexiveCandidateGatherer(TimeSpan.FromSeconds(3))
    };
}
```

Gathering then reports a `typ srflx` candidate after the host candidate, for each `stun:` entry that answers within the timeout (3 seconds by default). `RelayOnly` skips it.

::: warning The candidate's port is not the ICE socket's
`UdpStunServerReflexiveCandidateGatherer` sends its Binding request from a new socket it binds for that request, and closes that socket when it returns. The candidate carries that socket's mapped address and port, not the ICE socket's, so datagrams sent to it do not reach the ICE socket. Use it to learn the public address; to be reachable, use `AdvertisedAddress` or TURN ([Network Scenarios](/guides/network-scenarios)).
:::

A STUN server that does not answer, or whose name does not resolve, makes `ReadCandidateEventAsync` throw (`OperationCanceledException` or `SocketException`) before any candidate is returned. The gathering loop above treats that cancellation as a timeout and ends with no candidates. To skip such a server instead, wrap the gatherer:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Media.WebRTC;

// Skips a STUN server that does not answer or resolve, instead of failing gathering.
public sealed class SkippingGatherer(IIceServerReflexiveCandidateGatherer inner) : IIceServerReflexiveCandidateGatherer
{
    public async ValueTask<IceCandidate?> GatherAsync(
        IceServerOptions server,
        IPEndPoint localEndPoint,
        CancellationToken cancellationToken = default)
    {
        try
        {
            return await inner.GatherAsync(server, localEndPoint, cancellationToken);
        }
        catch (Exception ex) when ((ex is OperationCanceledException or SocketException) && !cancellationToken.IsCancellationRequested)
        {
            return null;
        }
    }
}
```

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
| `BindEndPoint` | `IPEndPoint` | required | The UDP socket's address and port; port 0 picks an ephemeral one. |
| `AdvertisedAddress` | `IPAddress?` | null | The host candidate's address. Same address family as `BindEndPoint`. |
| `Role` | `IceRole` | `Controlled` | `Controlling` for the offerer, `Controlled` for the answerer. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | `stun:` entries for the gatherer; the first `turn:` entry that allocates gives the relay. Only `FullIceDatagramPathFactory` uses them. |
| `GatheringPolicy` | `IceGatheringPolicy` | `All` | `HostOnly` skips the relay; `RelayOnly` skips host and server-reflexive. See [TURN And Relay](/guides/turn-and-relay). |
| `ServerReflexiveCandidateGatherer` | `IIceServerReflexiveCandidateGatherer?` | null | Gathers `typ srflx`; null gathers none. |
| `EnableMdnsCandidateResolution` | `bool` | true | False rejects `.local` candidates outright. |
| `MdnsResolver` | `IIceMdnsResolver?` | null | Resolves `.local` candidates; null rejects them. |
| `MdnsResolutionTimeout` | `TimeSpan` | 2 s | Per resolution attempt. |
| `MdnsResolutionRetryCount` | `int` | 0 | Attempts after the first. |
| `EnableIceRestart` | `bool` | true | False makes `RestartAsync` throw. |
| `CheckInterval` | `TimeSpan` | 50 ms | Pacing between connectivity checks. |
| `KeepAliveInterval` | `TimeSpan` | 3 s | Mean interval between consent checks on the selected path. |
| `DegradedTimeout` | `TimeSpan` | 8 s | Without consent, the path turns `Degraded`. Also how long one pair's check is retried. |
| `FailedTimeout` | `TimeSpan` | 16 s | Without consent, the path turns `Failed`. Also how long `ConnectAsync` runs. Must exceed `DegradedTimeout`. |
| `Trickle` | `bool` | true | Not read by the factories. |

The constructor throws for options it cannot use: a non-positive interval or timeout, `FailedTimeout` not above `DegradedTimeout`, a mismatched `AdvertisedAddress` family, or a server URI that is not `stun:`, `stuns:`, `turn:`, or `turns:`.

## Pitfalls

### Connecting Without Reading

Between `ConnectAsync` returning and your media starting, nobody answers the peer's checks, and they can time out. Start the `RtpAudioSession`, or a read loop, as soon as `ConnectAsync` returns.

### Both Sides Controlling

The offerer should be `Controlling` and the answerer `Controlled`. If both claim the same role, the tie-breaker settles it, but set the roles right.

### Expecting TURN From PublicHostFullIceDatagramPathFactory

Only `FullIceDatagramPathFactory` allocates a relay or asks a gatherer. `PublicHostFullIceDatagramPathFactory` ignores `IceServers`.

## Next

- [RTP Audio Session](/guides/rtp-audio-session): run DTLS, SRTP, and RTP on the path.
- [SDP Negotiation](/guides/sdp-negotiation): carry credentials and candidates in the offer and answer.
- [Connecting](/concepts/connecting): how candidates, checks, and consent work.
- [TURN And Relay](/guides/turn-and-relay): relay candidates and relay-only calls.
