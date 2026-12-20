# Data Channels

This guide opens WebRTC data channels on a `WebRtcPeerConnection` and sends messages over them, reliably or not. It is for engineers who run their own signaling on the peer connection and need text or binary messages next to the audio.

## When To Use This

Use data channels when you drive [`WebRtcPeerConnection`](/reference/peer-connection) yourself and both sides agree on the channels out of band. They run SCTP over the connection's DTLS association (RFC 8261) as RFC 8831 describes, in the same bundle as the audio.

Only negotiated channels are supported (the W3C `negotiated: true` form): both sides open the same stream id with the same options, and nothing is sent to open them. DCEP (RFC 8832), where one side announces a channel in-band, is not implemented. Browser calls (`WebRtcCall`) carry no data channels: their peer connection has the data channel section off, and a browser's data channel m-line is rejected.

LiveKit rooms open LiveKit's own negotiated channels, `_reliable` (stream 100) and `_lossy` (stream 101), on every room's peer connection. Their calls and rooms send and read messages with `SendDataAsync` and `ReadDataAsync` instead of these types; see [LiveKit Rooms](/guides/livekit-rooms#send-and-receive-data).

## Turn On The Data Channel Section

Set `EnableDataChannelSection`. Local offers then carry `m=application 9 UDP/DTLS/SCTP webrtc-datachannel` with `a=sctp-port` and `a=max-message-size` (RFC 8841), and a peer's offer with that section is accepted. Once both sides negotiated it and DTLS is up, the connection starts one SCTP association (`Sctp`). Both sides initiate it, and a collision resolves to one association. An ICE restart keeps the association and its channels; disposing the connection aborts it and sends DTLS `close_notify`.

Open channels with `OpenDataChannelAsync`, before or after connecting. A channel receives at once; the task completes when the association is established:

```csharp
using HPD.Media.Sctp;
using HPD.Media.WebRTC;

public static class DataPeers
{
    public static readonly DataChannelOptions Chat = new() { Id = 1, Label = "chat" };
    public static readonly DataChannelOptions Telemetry = new() { Id = 2, Label = "telemetry", Ordered = false, MaxRetransmits = 0 };

    // audioOptions: your connection's options (DTLS, SRTP, audio formats), as on the WebRtcPeerConnection page.
    public static async Task<(WebRtcPeerConnection Connection, DataChannel Chat, DataChannel Telemetry)> CreateAsync(
        WebRtcPeerConnectionOptions audioOptions,
        CancellationToken cancellationToken = default)
    {
        WebRtcPeerConnection connection = WebRtcPeerConnection.Create(audioOptions with { EnableDataChannelSection = true });

        // Open before negotiating so nothing the peer sends first is lost.
        ValueTask<DataChannel> chat = connection.OpenDataChannelAsync(Chat, cancellationToken);
        ValueTask<DataChannel> telemetry = connection.OpenDataChannelAsync(Telemetry, cancellationToken);

        // ... exchange the offer and answer, as for audio ...

        return (connection, await chat, await telemetry);
    }
}
```

The peer opens ids 1 and 2 with the same options. `OpenDataChannelAsync` throws `InvalidOperationException` when data channels are off or the id is in use, and `SctpAssociationException` when the association ended or could not be set up. `DataChannel` on the connection says what the latest exchange made of the section: `Mid`, `Accepted`, `RemoteSctpPort`, and `RemoteMaxMessageSize`.

The DTLS provider must keep the association open for application data (`SecureHandshakeOptions.ApplicationData`). `BouncyCastleDtlsSrtpHandshake` does; with a provider that does not, the connection logs event 5751 and data channels stay unavailable while audio carries on.

## Send And Receive

```csharp
using System.Text;
using HPD.Media.Sctp;

public static class Chatting
{
    public static async Task EchoAsync(DataChannel channel, CancellationToken cancellationToken = default)
    {
        await channel.SendAsync("hello", cancellationToken);
        await channel.SendAsync(Encoding.UTF8.GetBytes("{\"state\":\"ready\"}"), DataChannelMessageKind.Binary, cancellationToken);

        await foreach (DataChannelMessage message in channel.ReadAsync(cancellationToken))
        {
            if (message.Kind == DataChannelMessageKind.Text)
            {
                await channel.SendAsync("echo: " + message.GetText(), cancellationToken);
            }
        }
    }
}
```

A text message is UTF-8 with PPID 51, a binary one PPID 53; an empty message goes as one zero byte with PPID 56 or 57, as RFC 8831 section 6.6 says, and arrives empty. `ReadAsync` returns messages oldest first and ends once the channel closed and every message was read; `TryRead` takes one without waiting. One reader at a time.

## Reliability

| `DataChannelOptions` | Delivery |
| --- | --- |
| Neither limit | Reliable: every message once, in order when `Ordered`. |
| `MaxRetransmits = n` | Each message is retransmitted at most `n` times, then abandoned (RFC 7496); 0 sends it once. |
| `MaxPacketLifeTime = t` | A message is abandoned once it has not been delivered within `t` (RFC 3758 timed reliability). |
| `Ordered = false` | Messages are delivered as they arrive, with either reliability. |

A channel has a retransmit limit or a lifetime, not both (`ArgumentException`). Abandoned messages are skipped with FORWARD TSN (RFC 3758), so the peer stops waiting for them. A channel with a limit is lossy (`IsLossy`).

## Back-Pressure

Sends copy the message into the channel's send buffer and return; the association sends it as the congestion and receive windows allow, round robin across channels.

- **Sending, reliable.** `SendAsync` waits while `BufferedAmount` is above `BufferedAmountHighWater` (1 MiB).
- **Sending, lossy.** At the limit the oldest unsent message is dropped and counted in `DroppedSentMessages`, as are abandoned ones.
- **Receiving, reliable.** At most `ReceiveCapacity` (256) messages wait for the reader. At the limit the association closes its receive window, so the peer stops sending until the reader catches up.
- **Receiving, lossy.** At the limit the oldest unread message is dropped and counted in `DroppedReceivedMessages`.

## Message Size

A send larger than the peer's `a=max-message-size` throws `ArgumentException`; a peer that states none accepts 64 KiB (RFC 8841), and 0 means no limit. This side accepts messages up to `WebRtcPeerConnectionOptions.MaxMessageSize` (256 KiB) and drops and counts larger ones. Messages larger than a packet are fragmented and reassembled.

## Close A Channel

`CloseAsync` sends what is queued, then resets the channel's outgoing stream (RFC 6525); the peer resets its own in turn, and the id can be reused. It completes when both directions are reset or the association ended. `DisposeAsync` starts closing without waiting. A peer that resets first closes the channel the same way, and reading ends after the last message. `State` goes `Connecting`, `Open`, `Closing`, `Closed`; `CloseReason` says why.

## Run SCTP Without A Peer Connection

`SctpAssociation` runs on the application data of any completed DTLS handshake that ran with `ApplicationData = true`. The association owns that transport and disposes it when it ends:

```csharp
using HPD.Media.Sctp;
using HPD.Media.Transport;

public static class OwnTransport
{
    public static async Task<DataChannel> StartAsync(SecureHandshakeResult handshake, long peerMaxMessageSize)
    {
        var association = new SctpAssociation(new SctpAssociationOptions { RemoteMaxMessageSize = peerMaxMessageSize });
        ValueTask<DataChannel> reliable = association.OpenNegotiatedAsync(new DataChannelOptions { Id = 0, Label = "reliable" });
        association.Start(handshake.ApplicationData!);
        return await reliable;
    }
}
```

`ShutdownAsync` ends the association gracefully (RFC 9260 section 9.2); `DisposeAsync` aborts it.

## Options

`SctpAssociationOptions` (on the peer connection: `WebRtcPeerConnectionOptions.Sctp`; the connection sets the ports, sizes, clock, logger, and meter from its own options):

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `LocalPort`, `RemotePort` | `ushort` | 5000 | The SCTP ports (`a=sctp-port`). On a peer connection, `SctpPort` and the peer's description set them. |
| `ReceiveBufferSize` | `int` | 1 MiB | The receive window this side advertises; at least 1500. |
| `MaxMessageSize` | `long` | 256 KiB | The largest message accepted. |
| `RemoteMaxMessageSize` | `long` | 64 KiB | The largest message the peer accepts; 0 for no limit. |
| `MaxPacketSize` | `int` | 1200 | The largest SCTP packet sent, 256 to 65535; the DTLS transport's limit lowers it. |
| `RtoInitial`, `RtoMin`, `RtoMax` | `TimeSpan` | 1 s, 1 s, 60 s | The retransmission timeout (RFC 6298 estimator). `RtoMin` must exceed `DelayedAckTime`. |
| `MaxRetransmissions` | `int` | 10 | Consecutive retransmission timeouts that end the association. This side sends no heartbeats: ICE consent watches the path. |
| `MaxInitRetransmissions` | `int` | 8 | INIT and COOKIE ECHO retransmissions before setup fails. |
| `CookieLifetime` | `TimeSpan` | 60 s | How long a state cookie stays valid. |
| `DelayedAckTime` | `TimeSpan` | 200 ms | The delayed acknowledgement time, at most 500 ms. |

A LiveKit room connection takes its association's options from `LiveKitRoomOptions.Sctp` instead, whose retransmission timeouts are those of WebRTC's own SCTP stack: `RtoInitial` 500 ms, `RtoMin` 400 ms, `RtoMax` 60 s.

`DataChannelOptions`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Id` | `ushort` | required | The stream id, 0 to 65534. |
| `Label` | `string` | required | For the application only; nothing is sent. |
| `Ordered` | `bool` | true | In-order delivery of what this side sends. |
| `MaxRetransmits` | `int?` | null | Retransmit limit; see [Reliability](#reliability). |
| `MaxPacketLifeTime` | `TimeSpan?` | null | Lifetime limit; see [Reliability](#reliability). |
| `BufferedAmountHighWater` | `long` | 1 MiB | The send buffer limit. |
| `ReceiveCapacity` | `int` | 256 | Received messages waiting for the reader, 1 to 65536. |

## Logs And Metrics

The association logs under `HPD.Media.Sctp.SctpAssociation`, events 5600 to 5630: established, shut down, aborts with their cause, setup failures, peer restarts, transport closure, channels opened and closed, and, at most once every five seconds, summaries of retransmissions, malformed packets, and dropped messages. The peer connection logs event 5750 when SCTP starts and 5751 when data channels are unavailable. Payloads are never logged. The counters `hpd.sctp.retransmissions` (`{chunk}`) and `hpd.sctp.data.dropped` (`{message}`, by `reason`: `no_channel`, `receive_queue_full`, `send_buffer_full`, `abandoned`, `too_large`, `unsupported_ppid`) are on the `HPD.RealtimeMedia` meter. See [Metrics And Events](/reference/metrics-and-events).

## Pitfalls

### Mismatched Channel Options

Negotiated channels open on both sides without a handshake, so nothing checks that the options match. Messages on a stream id the other side never opened are dropped and counted as `no_channel`.

### A DCEP Peer

A peer that opens channels in-band, as a browser's `createDataChannel` without `negotiated: true` does, sends DCEP messages (PPID 50). They are dropped as `unsupported_ppid` and no channel opens. Open the channel with `negotiated: true` and a fixed id on the peer.

### Large Messages On A Lossy Channel

A large message fragments into many packets; losing any one of them on a channel with `MaxRetransmits = 0` abandons the whole message. Keep lossy messages small.

::: info
Data channels are verified between two HPD peer connections in the test suite: reliable and lossy channels next to audio, over UDP and over an ICE-TCP pair, across an ICE restart, and the peer's message size limit; and the association under simulated loss, reordering, and duplication. Against LiveKit server 1.13.11 in Docker ([LiveKit Verification](/reference/compatibility#livekit-verification)), whose SCTP is pion/sctp, two HPD room clients exchanged 1000 reliable messages in order, 60 KiB ones among them, and lossy messages; the server states `a=max-message-size:65535`. They are not verified against a browser.
:::

## Next

- [WebRtcPeerConnection](/reference/peer-connection#data-channels): the connection members that carry data channels.
- [SRTP](/guides/srtp#derive-keys-from-dtls): the DTLS handshake and its application-data mode.
- [ICE-TCP](/guides/ice-tcp): data and audio over a TCP path.
