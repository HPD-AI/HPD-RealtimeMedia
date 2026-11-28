# Hang-Up And Network Fixes

On 2026-11-28 HPD-RealtimeMedia added a signaling hang-up, UDP port ranges, server-reflexive candidates gathered from the call's own socket, end-of-candidates handling, SDP connection data, and lazy loading of libopus. This entry lists what was added and removed and how to move code across. It is for developers upgrading code written against the [One Call Model](/changelog/2026-11-27-call-model) release.

## Why It Changed

**A hang-up the server hears.** A browser that hung up sent nothing, so the server's call ran on until ICE consent expired, about 16 seconds later, and then ended as `Failed` with `ice_failed`. Every ordinary hang-up looked like a network failure. The signaling contract now has a third operation, `DELETE {pattern}`, and the TypeScript client's `close()` sends it, so the call ends at once with `AudioCallEnd.RemoteHungUp`.

**Ports a firewall can open.** Each call bound a port the operating system picked, with no way to pin a port or a range. A firewall had to open the whole ephemeral range, and a container could not publish the call's port. `Ports` takes a `UdpPortRange`, and each call binds the first free port in it.

**Server-reflexive candidates that work.** A `stun:` entry in `IceServers` gathered nothing in a call. The lower-level gatherer, when set, sent its STUN request from a separate socket, so the candidate carried a port that did not reach the ICE socket. The factory now sends the Binding request from the ICE socket itself, and a call gathers the candidate for every `stun:` entry.

**Failing fast on a dead call.** `EndRemoteCandidatesAsync` recorded the end of the peer's candidates and changed nothing else, so a call with no working pair always waited the full 16 seconds. With RFC 8838 end-of-candidates applied, a call fails as soon as every candidate pair has failed.

**SDP that other stacks accept.** The parser kept `c=` lines as raw attributes, and the writer put lines in its own order. WebRTC descriptions had no connection line, which some SDP stacks refuse. `c=` is now modeled as `SdpConnectionData`, the writer follows the RFC 8866 line order, and every m= section of a WebRTC description carries `c=IN IP4 0.0.0.0`.

**No native load on read.** Reading `RealtimeMediaDefaults.WebRtc` loaded libopus, even when the code then replaced `Codecs` with G.711. The defaults now load libopus only when a call first needs it.

## Removed

| Removed | Use instead |
| --- | --- |
| `IceDatagramPathOptions.ServerReflexiveCandidateGatherer` | Nothing to set: `FullIceDatagramPathFactory` gathers a server-reflexive candidate for each `stun:` entry in `IceServers`, with `GatheringPolicy` `All`. |
| `IIceServerReflexiveCandidateGatherer` | Nothing to implement. A STUN server that does not answer within 3 seconds, or does not resolve, adds nothing and no longer fails gathering. |
| `UdpStunServerReflexiveCandidateGatherer` | `IceServers` with a `stun:` entry. |
| `IceDatagramPathOptions.Trickle` | Nothing: no factory read it. |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `DELETE {pattern}`, operation `HangUp` | `HPD-RealtimeMedia.AspNetCore` | `MapWebRtcAudioCalls` maps `POST`, `PATCH`, and `DELETE`. The body is `{"pc_id"}`; 204 once the call has ended with `RemoteHungUp` and been removed; 400 `invalid_request`; 404 `unknown_call`. |
| `WebRtcAudioCallEndpoint.HandleHangUpAsync` | `HPD-Audio.WebRTC` | Ends a call through its host with `AudioCallEnd.RemoteHungUp`. |
| `WebRtcHangUpRequest` | `HPD-Audio.WebRTC` | The hang-up body, also in `WebRtcAudioCallJsonContext`. |
| `UdpPortRange` | `HPD-Media.Transport` | An inclusive port range: `UdpPortRange(first, last)`, `First`, `Last`, `Count`, and `BindUdpSocket(address)`, which binds the first free port. |
| `RtpAudioCallOptions.Ports` | `HPD-Audio.Rtp` | The ports a call's socket may use. When every port is in use, creating the call fails with `IceFailed`, naming the range. |
| `IceDatagramPathOptions.Ports` | `HPD-Media.WebRTC` | The same for an ICE factory, which throws `IOException` when every port is in use. Setting it with a nonzero `BindEndPoint` port throws `ArgumentException`. |
| `SdpConnectionData`, `SdpAddressType` | `HPD-Media.Sdp` | A `c=` line: `AddressType` (`IP4`, `IP6`), `Address`, `Ttl`, and `AddressCount`. |
| `SdpSessionDescription.Connection`, `SdpMediaSection.Connection` | `HPD-Media.Sdp` | Session-level and media-level connection data. |
| `SdpMediaSection.PortCount` | `HPD-Media.Sdp` | The count of an `m=audio 49170/2 ...` line. |
| `RtpAudioCodec.IsAvailable` | `HPD-Audio.Rtp` | A `Func<bool>`, true by default. A codec that returns false is left out of offers and answers, and `Combine` skips it. |
| `hangUp`, `WebRtcHangUpRequest`, `SignalingOptions.keepalive` | `@hpd/realtime-media-client` | The generated hang-up operation and its body, and a `keepalive` flag passed to `fetch`. |

## Changed Behavior

| Before | After |
| --- | --- |
| Signaling contract `2.0.0`, two operations, 16 conformance fixtures | Contract `2.1.0`, three operations (`SendOffer`, `SendCandidates`, `HangUp`), 18 conformance fixtures. A `2.0.0` client keeps working; it just never hangs up. |
| `RealtimeAudioCall.close()` sent nothing to the server | `close()` sends `DELETE` with the call id and `keepalive` first, waits at most 2 seconds for the reply, ignores `unknown_call` and network errors, never rejects, then closes the peer connection |
| The server's call ended about 16 seconds after the browser closed, as `Failed` with `ice_failed` | With the TypeScript client, it ends at once as `RemoteHungUp`. Clients that send no `DELETE`, pipecat's among them, still end through consent expiry. |
| Each call bound an ephemeral port; no option pinned it | Without `Ports`, the same. With `Ports`, the first free port in the range. |
| A `stun:` entry gathered nothing in a call | It gives a `typ srflx` candidate, from the call's own socket, when `IcePolicy` is `All` and the mapped address and port differ from the host candidate's |
| A call with no working pair failed after `FailedTimeout` (16 seconds) | After the peer's end-of-candidates, an empty trickled candidate or `a=end-of-candidates`, it fails as soon as every pair has failed. With no pair at all it still waits. |
| `WebRtcAudioCall.AddRemoteCandidateAsync` ignored an empty candidate | It ends the remote candidates for the current ICE generation |
| WebRTC descriptions had no `c=` line | Every m= section carries `c=IN IP4 0.0.0.0` |
| `c=` lines parsed as `SdpAttribute` entries named `c` | Parsed into `Connection`; a `c` attribute in a description to write is refused with `InvalidSyntax` |
| `RtpAudioCodec` was a sealed class | A sealed record, so presets adjust with `with { ... }` |
| `RealtimeMediaDefaults.Codecs` was Opus then PCMU when libopus loaded, PCMU alone otherwise, and reading it (or `WebRtc`) loaded libopus | Always Opus then PCMU; the Opus entry loads libopus when a call first writes its description, and is unavailable where libopus does not load. Reading `WebRtc` or `Codecs` loads nothing; `OpusVersion` still loads it. |
| `OfferAsync` and `AnswerAsync` threw `ArgumentException` for an empty `Codecs` | They throw it when no codec in `Codecs` is available |

## Move Code Across

**A server-reflexive gatherer.** Remove `ServerReflexiveCandidateGatherer` and any wrapper you wrote around `IIceServerReflexiveCandidateGatherer`. Keep the `stun:` entries in `IceServers`:

```csharp
using System.Net;
using HPD.Media.WebRTC;

var options = new IceDatagramPathOptions
{
    Mode = IceMode.Full,
    BindEndPoint = new IPEndPoint(IPAddress.Any, 0),
    IceServers = new[] { new IceServerOptions { Uri = new Uri("stun:stun.example.com:3478") } }
};
```

**`Trickle`.** Delete the assignment.

**A pinned port range done another way.** Set `Ports` and open the same range in the firewall:

```csharp
using HPD.Audio.WebRTC;
using HPD.Media.Transport;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Ports = new UdpPortRange(50000, 50099)
};
```

**CORS.** A cross-origin page needs `DELETE` in the allowed methods: `.WithMethods("POST", "PATCH", "DELETE")`.

**A web framework other than ASP.NET Core.** Route `DELETE` on the signaling path to `HandleHangUpAsync`, reading the body with `WebRtcAudioCallJsonContext.Default.WebRtcHangUpRequest`, and answer 204. See [Other Web Frameworks](/guides/other-web-frameworks).

**Code that expected `ice_failed` on every hang-up.** With the TypeScript client, a hang-up ends as `RemoteHungUp`. Update alerts and logs that counted `ice_failed` as a normal end.

**A hand-written client.** Send `DELETE` with `{"pc_id": "..."}` to the endpoint when the user hangs up, and treat 404 `unknown_call` as success.

**Generated clients.** Regenerate from the `2.1.0` contract to get `hangUp`.

## Next

- [Signaling API](/reference/signaling-api#delete-offer): the hang-up request and its refusals.
- [Firewalls And Ports](/guides/firewalls-and-ports#limit-calls-to-a-port-range): `Ports` and what to open.
- [Network Scenarios](/guides/network-scenarios): when STUN, a port range, or TURN fits.
- [Codecs](/guides/codecs): the defaults and lazy libopus loading.
