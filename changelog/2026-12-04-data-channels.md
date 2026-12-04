# Data Channels

On 2026-12-04 HPD-RealtimeMedia gained `HPD-Media.Sctp`, SCTP over DTLS with negotiated WebRTC data channels, and a peer connection that carries them. The DTLS provider gained an application-data mode for it. This entry lists what changed and how to move code across. It is for developers upgrading code written against the [RTP Stream Restarts](/changelog/2026-11-30-rtp-stream-restarts) release.

## Why It Changed

**Media servers expect data channels.** LiveKit opens its `_reliable` and `_lossy` channels on every client's connection, as negotiated channels with fixed stream ids, and carries messages, chat, and phone digits on them. The library had no SCTP, and its DTLS handshake closed its association once it had exported the SRTP keys, so nothing could run over DTLS afterwards.

**SCTP over DTLS needs the association kept open.** WebRTC data channels run SCTP inside DTLS application data (RFC 8261). The handshake contract gained a request to keep the association open and a transport for its application data, and the BouncyCastle provider implements it.

## Changed Behavior

| Before | After |
| --- | --- |
| The DTLS association ended with the handshake: `ISecureHandshake` exported keys and stopped reading the path | With `SecureHandshakeOptions.ApplicationData` true, the association stays open; `SecureHandshakeResult.ApplicationData` is an `ISecureApplicationDataTransport` that carries application data until its owner disposes it (sending close_notify). Without it, the handshake behaves as before. |
| A peer connection's descriptions had audio m-lines only | With `WebRtcPeerConnectionOptions.EnableDataChannelSection` true, offers carry an `m=application ... UDP/DTLS/SCTP webrtc-datachannel` section with `a=sctp-port` and `a=max-message-size`, a remote offer's data channel section is accepted, and an SCTP association starts once the section is negotiated and DTLS is up. Off by default. |
| `HPD-Media.WebRTC` referenced no SCTP package | It references `HPD-Media.Sctp` |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `SctpAssociation`, `SctpAssociationOptions`, `SctpAssociationState`, `SctpAssociationException` | `HPD-Media.Sctp` | One SCTP association (RFC 9260) over a secure application-data transport, with partial reliability (RFC 3758) and stream reset (RFC 6525). |
| `DataChannel`, `DataChannelOptions`, `DataChannelMessage`, `DataChannelMessageKind`, `DataChannelState` | `HPD-Media.Sctp` | Negotiated data channels (RFC 8831): both sides open the same stream id with the same options. DCEP (RFC 8832) is not used. |
| `SecureHandshakeOptions.ApplicationData`, `SecureHandshakeResult.ApplicationData`, `ISecureApplicationDataTransport`, `SecureApplicationDataReceiveResult`, `SecureApplicationDataCloseKind` | `HPD-Media.Transport` | The application-data mode of a DTLS handshake. |
| `BouncyCastleDtlsSrtpHandshake` application-data mode | `HPD-Media.Dtls.BouncyCastle` | Keeps reading the path for DTLS records after the handshake, which also answers a retransmitted final flight; the peer's close_notify or a fatal alert ends it with that reason. |
| `WebRtcPeerConnectionOptions.EnableDataChannelSection`, `Sctp`, `SctpPort`, `MaxMessageSize` | `HPD-Media.WebRTC` | The data channel section and the association's settings. `SctpPort` 5000 and `MaxMessageSize` 256 KiB by default. |
| `WebRtcPeerConnection.Sctp`, `OpenDataChannelAsync`, `DataChannel`, `WebRtcDataChannelSection` | `HPD-Media.WebRTC` | The association, a negotiated channel on it, and what became of the section in the latest exchange. |
| Log events 5600 to 5699, 5750, and 5751 | `HPD-Media.Sctp`, `HPD-Media.WebRTC` | The association and its channels; the peer connection starting SCTP, or data channels being unavailable. See [Metrics And Events](/reference/metrics-and-events). |
| `hpd.sctp.retransmissions`, `hpd.sctp.data.dropped` | `HPD-Media.Sctp` | Retransmitted DATA chunks, and messages dropped by `reason`. |

## Move Code Across

**Your own `ISecureHandshake`.** Nothing breaks: a provider that ignores `SecureHandshakeOptions.ApplicationData` and returns no `ApplicationData` works for media as before. A peer connection with data channels then logs event 5751, `Peer connection: data channels are unavailable`, and opens none. To carry data channels, keep the association open when the option is set and return an `ISecureApplicationDataTransport`.

```csharp
using HPD.Media.Transport;

static bool CarriesDataChannels(SecureHandshakeResult result) => result.ApplicationData is not null;
```

## Next

- [Data Channels](/guides/data-channels): negotiated channels, reliability, back-pressure, and closing.
- [WebRtcPeerConnection](/reference/peer-connection#data-channels): data channels on the connection.
- [LiveKit Rooms](/guides/livekit-rooms#send-and-receive-data): data messages and DTMF in LiveKit rooms over these channels.
- [Changelog](/changelog/): every release that changed the API.
