# WebRtcPeerConnection

Every public member of `WebRtcPeerConnection`, the bundled WebRTC peer connection for audio and video, and the types around it. This page is for developers who run their own signaling, several streams on one connection, or a media server, below `WebRtcCall`. The connection carries a kind of media when its `Codecs` list codecs of that kind (see [Audio And Video](#audio-and-video)).

| Type | Kind | Summary |
| --- | --- | --- |
| `WebRtcPeerConnection` | class | One ICE path, one DTLS association, SRTP per SSRC, and any number of audio and video transceivers (RFC 8829 JSEP, RFC 8843 BUNDLE, RFC 5764 DTLS-SRTP). |
| `WebRtcPeerConnectionOptions` | record | Configures a connection; validated by `Create`. |
| `WebRtcTransceiver` | class | One m-line: its mid, directions, `Sender` and `Receiver`, codec preferences, and negotiation. |
| `WebRtcTransceiverInit` | record | Describes a transceiver to add: `Kind`, `Direction`, `SendEncodings`, and more. |
| `WebRtcTransceiverNegotiation` | class | The latest completed exchange for one transceiver. |
| `RtpCodecCapabilities`, `RtpCodecCapability` | records | The codecs the connection offers and accepts, as W3C capabilities. |
| `RtpHeaderExtensionCapability` | record | A header extension the connection registers, once for the whole connection. |
| `WebRtcTransportOptions`, `WebRtcFeedbackMechanism` | record, enum | The options of the connection's [`RtpTransport`](/reference/rtp-transport): packet size, pacer, congestion control, the feedback mechanism offered, RTCP, and unknown-SSRC holding. |
| `WebRtcDtlsTransportState` | enum | The state of the DTLS transport: `New`, `Connecting`, `Connected`, `Closed`, `Failed`. |
| `WebRtcLocalOffer` | record struct | A local offer with its `OfferId`. |
| `WebRtcRemoteOfferResult` | record struct | What applying a remote offer did. |
| `WebRtcPeerConnectionEvent`, `WebRtcPeerConnectionEventKind` | struct, enum | One event, read in order with `ReadEventAsync`. |
| `WebRtcPeerConnectionState`, `WebRtcPeerConnectionFailure`, `WebRtcPeerConnectionException` | enum, enum, exception | The connection state, and why it failed. |
| `WebRtcDataChannelSection` | record | What became of the data channel m-line in the latest exchange. |
| `IceTcpPolicy`, `IceCandidatePairTransport` | enums | Whether ICE also runs over TCP, and how the selected pair's media travels. |
| `IWebRtcPacketProtectorFactoryProvider` | interface | Turns the keys DTLS exports into SRTP protectors. |
| `WebRtcSignalingJson` | static class | Reads and writes descriptions and candidates as browser-shaped JSON. |

All of them are in `HPD.Media.WebRTC`, in the `HPD-Media.WebRTC` package, which `HPD-RealtimeMedia` brings. `RtpMediaKind`, `RtpSender`, `RtpReceiver`, `RtpEncodingParameters`, and `RtpTransport` are in `HPD.Media.RtpTransport`. Every `WebRtcCall` runs on one of these connections with one transceiver, exposed as [`call.PeerConnection`](/reference/webrtc-call#peerconnection).

## How It Fits Together

```text:no-line-numbers
WebRtcPeerConnection
 +-- FullIceDatagramPathFactory     one ICE path, trickle, restarts
 +-- DTLS association               role from a=setup, fingerprint check
 |    +-- SCTP association          data channels, over DTLS application data
 +-- RtpTransport                   SRTP per SSRC, RTCP, NACK, pacer,
 |                                  demultiplexer, header extensions
 +-- Transceivers[]                 mid, direction, msid, codec preferences
 |    +-- Sender, Receiver          of the transport, one pair per m-line
 +-- Negotiation                    offers, answers, glare, offer ids
```

One receive loop reads the ICE path and sorts each datagram by its first byte (RFC 7983): DTLS goes to the association; SRTP and SRTCP go to the connection's [`RtpTransport`](/reference/rtp-transport), `connection.Transport`, which unprotects them, routes them to a transceiver's `Receiver`, and sends what the `Sender`s write, protected with each SSRC's context. DTLS hands the transport its keys once the handshake completes, and again on every re-handshake. An [`AudioPipeline`](/guides/audio-pipeline#run-on-a-peer-connection-transceiver) runs on a transceiver's `Sender` and `Receiver` and sees plaintext.

Every member is thread-safe. No code of yours runs on the connection's loops: everything it reports comes through `ReadEventAsync`.

## Create A Connection

`Create` validates the options, binds the ICE socket, and starts gathering: host candidates at once, server-reflexive and relay candidates as the STUN and TURN servers answer. The connection needs a DTLS handshake factory, an SRTP provider, the codecs its transceivers offer, and the SDP format rules that match them:

```csharp
using HPD.Media.Dtls.BouncyCastle;
using HPD.Media.Rtp.Audio.Sdp;
using HPD.Media.RtpTransport;
using HPD.Media.Srtp;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public sealed class SrtpProvider : IWebRtcPacketProtectorFactoryProvider
{
    // The library's SRTP for the keys DTLS exported (RFC 3711, RFC 7714), with the replay window the connection asks for (1024 packets).
    public IPacketProtectorFactory Create(SrtpProtectionMaterial material, int replayWindowSize) =>
        new SrtpPacketProtectorFactoryBuilder().Create(material, new SrtpPacketProtectionOptions { ReplayWindowSize = replayWindowSize });
}

public static class PeerConnections
{
    public static WebRtcPeerConnection Create(ReadOnlyMemory<IceServerOptions> iceServers) =>
        WebRtcPeerConnection.Create(new WebRtcPeerConnectionOptions
        {
            Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls(),
            Srtp = new SrtpProvider(),
            Codecs = new RtpCodecCapabilities
            {
                Audio =
                [
                    new RtpCodecCapability
                    {
                        Kind = RtpMediaKind.Audio,
                        MimeType = "audio/opus",
                        ClockRate = 48000,
                        Channels = 2,
                        SdpFmtpLine = "minptime=10;useinbandfec=1",
                        RtcpFeedback = [RtpRtcpFeedback.Nack],
                        PayloadType = 111
                    },
                    new RtpCodecCapability
                    {
                        Kind = RtpMediaKind.Audio,
                        MimeType = "audio/PCMU",
                        ClockRate = 8000,
                        RtcpFeedback = [RtpRtcpFeedback.Nack],
                        PayloadType = 0
                    }
                ]
            },
            FormatRules = AudioSdpFormatRules.Default,
            IceServers = iceServers
        });
}
```

`Create` throws `ArgumentException` (or `ArgumentNullException`, `ArgumentOutOfRangeException`) naming the option for a value it cannot use, and `IOException` when every port in `Ports` is in use. Dispose the connection with `DisposeAsync`: its streams end, ICE stops and releases TURN allocations, the socket closes, and `Closed` is the last event.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Dtls` | `Func<DtlsRole, ISecureHandshake>` | required | Creates the DTLS-SRTP handshake for the role the first exchange decides (RFC 5763 section 5). `BouncyCastleDtlsSrtpHandshake.ForCalls()` is the library's. |
| `Srtp` | `IWebRtcPacketProtectorFactoryProvider` | required | Turns the exported keys into packet protectors. |
| `Codecs` | `RtpCodecCapabilities` | required | The codecs every transceiver offers and accepts, in preference order (`Audio` and `Video`, lists of `RtpCodecCapability`; `Video` is empty by default). Payload types are numbered by the connection (a `PayloadType` you set is kept when free) and stay stable. At least one audio codec that is not telephone-event, comfort noise, RED, FEC, or RTX. `WebRtcTransceiver.SetCodecPreferences` orders or narrows them per transceiver. |
| `HeaderExtensions` | `IReadOnlyList<RtpHeaderExtensionCapability>` | `RtpHeaderExtensionCapability.Standard` | The header extensions the connection registers, once for the whole connection: `Standard` offers `ssrc-audio-level`, `sdes:mid`, and the draft-01 transport sequence number, and answers (never offers) `transport-wide-cc-02` and `abs-send-time`. One identifier space, kept across renegotiations. See [Header Extensions](#header-extensions). |
| `Transport` | `WebRtcTransportOptions` | `new()` | The options of the connection's [`RtpTransport`](/reference/rtp-transport): `MaxPacketSize`, `Pacer`, `Congestion`, `FeedbackMechanism`, `Rtcp`, `UnknownSsrc`, `AudioReceiveCapacity`, and `VideoReceiveCapacity`. It has no `Inactivity`: see [Liveness](#liveness). See [Transport Options](#transport-options). |
| `FormatRules` | `SdpFormatRules` | required | The per-format SDP rules the negotiation uses, keyed by encoding name. `AudioSdpFormatRules.Default` is the audio set, and `AudioSdpFormatRules.WithRtx` adds the RTX rules. |
| `Certificate` | `X509Certificate2?` | null | The DTLS certificate. Null creates a self-signed ECDSA P-256 certificate the connection owns and disposes. |
| `SrtpProfiles` | `IReadOnlyList<SrtpProtectionProfile>` | `AeadAes128Gcm`, `Aes128CmHmacSha1_80` | The SRTP profiles the handshake offers, in preference order. At least one. |
| `BindAddress` | `IPAddress` | `IPAddress.Any` | The address the ICE socket binds. |
| `Ports` | `UdpPortRange?` | null | The UDP ports the ICE socket may use. |
| `AdvertisedAddress` | `IPAddress?` | null | The address host candidates advertise. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers in the [URL forms](/guides/turn-and-relay#url-forms) `IceServerUri` parses, TURN over UDP, TCP, and TLS. `SetIceServers` replaces them later. |
| `IcePolicy` | `IceGatheringPolicy` | `All` | `RelayOnly` gathers and pairs only relay candidates. See [Relay-Only And ICE-Lite Peers](#relay-only-and-ice-lite-peers). |
| `IceTcp` | `IceTcpPolicy` | `Disabled` | `Enabled` also runs ICE over TCP to the peer's `tcp passive` candidates (RFC 6544, active side). `RelayOnly` excludes it. See [ICE-TCP](#ice-tcp). |
| `GatheringTimeout` | `TimeSpan` | 5 s | How long gathering from the STUN and TURN servers may take; `WaitForGatheringCompleteAsync` completes when every server answered or this time passed. Connectivity checks never wait for it. Must be positive. |
| `Polite` | `bool` | true | Whether this side yields when a remote offer collides with its own. See [Glare](#glare). |
| `EnableDataChannelSection` | `bool` | false | Carries data channels: a data channel m-line in local offers, a peer's one accepted, and an SCTP association once both sides negotiated it. The DTLS provider must support `SecureHandshakeOptions.ApplicationData`. See [Data Channels](#data-channels). |
| `Sctp` | `SctpAssociationOptions` | `new()` | The association's timers and buffers; the connection sets its ports, message sizes, clock, logger, and meter. See [Data Channels](/guides/data-channels#options). |
| `SctpPort` | `int` | 5000 | The `a=sctp-port` of that m-line (RFC 8841), 1 to 65535. |
| `MaxMessageSize` | `long` | 262144 | The `a=max-message-size` of that m-line: the largest data channel message this side accepts. |
| `CanonicalName` | `string?` | null | The RTCP CNAME written in `a=ssrc` lines and carried in the RTCP SDES of the connection's transport: 1 to 255 visible ASCII characters, or null for a random one per connection (RFC 7022). |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind held-packet expiry and retransmission limits. |
| `LoggerFactory` | `ILoggerFactory?` | null | Logs under `HPD.Media.WebRTC.WebRtcPeerConnection` (events 5710-5799) and gathering under `HPD.Media.WebRTC.FullIceDatagramPathFactory`. Null logs nothing. |
| `MeterFactory` | `IMeterFactory?` | null | The meter of `hpd.rtp.*`, `hpd.webrtc.ice_tcp.pairs`, and the SCTP counters; null uses the process-wide `HPD.RealtimeMedia` meter. |

### Transport Options

`WebRtcTransportOptions` is the part of `RtpTransportOptions` a peer connection does not own:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxPacketSize` | `int` | 1200 | The largest RTP packet sent, SRTP protection included; 256 to 9000. |
| `Pacer` | `RtpPacerOptions` | `new()` | The pacer's queue sizes, `MaxBurst`, and `MaxQueueTime`. Its rate follows the bandwidth estimate. |
| `Congestion` | `RtpCongestionOptions` | `new()` | The start (300 kbit/s, capped at twice the sum of the senders' maximum allocations), minimum (5 kbit/s), and maximum bitrate of the target, and the circuit breaker. The breaker arms from the first media packet sent. See [Congestion Control](/reference/rtp-transport#congestion-control). |
| `FeedbackMechanism` | `WebRtcFeedbackMechanism` | `TransportCc` | The congestion feedback the connection offers. `TransportCc` writes `a=rtcp-fb:<pt> transport-cc` on the codecs that list it and the draft-01 transport sequence number extension. `CongestionControlFeedback` offers RFC 8888 (`a=rtcp-fb:<pt> ack ccfb` on each codec) in its place, with no transport sequence number extension. |
| `Rtcp` | `RtpRtcpOptions` | `new()` | The report interval and the session bandwidth. |
| `UnknownSsrc` | `RtpUnknownSsrcOptions` | `new()` | How RTP of SSRCs nothing names yet is held and dropped. |
| `AudioReceiveCapacity` | `int` | 256 | How many received packets each audio receiver buffers; 1 to 65,536. |
| `VideoReceiveCapacity` | `int` | 2048 | The same for a video receiver. |

`FeedbackMechanism` governs what an offer carries. An answer keeps the mechanism the peer offered, transport-wide feedback first when it offers both and the connection did not negotiate one before. The connection logs the choice for the bundle (event 5760).

## Members

| Member | Kind | Summary |
| --- | --- | --- |
| `Create(options)` | static method | Creates a connection and starts gathering. |
| `AddTransceiver(init)` | method | Adds a transceiver and asks for negotiation. |
| `RequestNegotiation()` | method | Asks for a new offer without a change of your own. |
| `CreateOfferAsync(iceRestart, ct)` | method | Creates an offer of every transceiver; with `iceRestart`, new ICE credentials. |
| `SetRemoteAnswerAsync(sdp, offerId, ct)` | method | Applies the answer to the pending offer. |
| `SetRemoteOfferAsync(sdp, ct)` | method | Applies a peer's offer. |
| `CreateAnswerAsync(ct)` | method | Answers the applied remote offer. |
| `RollbackLocalOfferAsync(ct)` | method | Rolls the pending local offer back. |
| `AddRemoteCandidateAsync(candidate, ct)` | method | Adds a trickled remote candidate. |
| `EndRemoteCandidatesAsync(ct)` | method | Ends the remote candidates of the current ICE generation. |
| `MapRemoteSsrc(ssrc, mid)` | method | Routes a remote SSRC to a transceiver as signaling says. |
| `OpenDataChannelAsync(channel, ct)` | method | Opens a negotiated data channel. |
| `SetIceServers(iceServers)` | method | Replaces the STUN and TURN servers for the next ICE restart. |
| `ReadEventAsync(ct)` | method | Reads the next event, or null once closed and drained. |
| `WaitForGatheringCompleteAsync(ct)` | method | Waits until gathering finished. |
| `WaitForConnectedAsync(ct)` | method | Waits until ICE connected and DTLS keyed every stream. |
| `DisposeAsync()` | method | Closes the connection. |
| `State`, `Failure` | properties | `New`, `Connecting`, `Connected`, `Disconnected`, `Failed`, `Closed`; and why it failed. |
| `DtlsTransportState` | property | The W3C DTLS transport state: `New`, `Connecting`, `Connected`, `Closed` (the peer sent `close_notify` or a fatal alert, or this connection closed), or `Failed`. `State` does not follow it. |
| `AvailableOutgoingBitrate` | property | The bit rate the connection can send at, in bit/s (W3C `availableOutgoingBitrate`): the transport's target over RTP header, payload, and SRTP tag. Null before congestion feedback has arrived, and on a connection that negotiated no feedback. |
| `Transport` | property | The connection's [`RtpTransport`](/reference/rtp-transport): every transceiver's `Sender` and `Receiver`, the statistics, and the pacer. |
| `Handshake` | property | The completed DTLS handshake (`SecureHandshakeResult?`: `LocalRole`, `NegotiatedSrtpProfile`), null before DTLS completes. |
| `LocalDtlsRole`, `LocalIceRole` | properties | The roles the first exchange set, null before it. |
| `CanonicalName` | property | The RTCP CNAME of `a=ssrc`: `WebRtcPeerConnectionOptions.CanonicalName`, or the random one. |
| `Transceivers` | property | Every transceiver in m-line order, stopped ones included. |
| `NegotiationState`, `CurrentGeneration` | properties | `Stable`, `HaveLocalOffer`, `HaveRemoteOffer`, or `Closed`; and the latest completed exchange as a `WebRtcMediaGeneration`. |
| `DataChannel` | property | The data channel section's latest negotiation, or null. |
| `LocalIceCredentials`, `LocalCandidates` | properties | The ICE credentials in force and the candidates gathered so far. |
| `LocalEndPoint`, `RemoteEndPoint` | properties | The selected pair's endpoints, null before ICE connects. |
| `SelectedPairTransport` | property | How the selected pair's media travels: `Udp`, `Tcp` (ICE-TCP), `RelayUdp`, `RelayTcp`, or `RelayTls`; null before ICE connects. It changes when an ICE restart selects another pair. |
| `IceTcpDroppedPackets` | property | Outbound packets dropped because an ICE-TCP connection did not drain; its send queue is bounded in bytes. |
| `Sctp` | property | The SCTP association that carries data channels, or null without `EnableDataChannelSection`. |

The SRTP, unknown-SSRC, and RTCP counters are on `Transport.Statistics` (`RejectedSrtpPackets`, `DroppedUnknownSsrcPackets`, `HeldUnknownSsrcPackets`, and more); see [RtpTransport](/reference/rtp-transport#statistics).

## Transceivers

A transceiver is one m-line, the W3C `RTCRtpTransceiver`. `AddTransceiver` gives it the next media identifier, `"0"`, `"1"`, and so on; mids this side allocates are never reused, even after a transceiver stops. Its `Sender` and `Receiver` are an `RtpSender` and an `RtpReceiver` of `connection.Transport`; the sender picks a random SSRC unique in the connection unless `LocalSsrc` is set. `AddTransceiver` raises `NegotiationNeeded`.

| `WebRtcTransceiverInit` member | Type | Default | Effect |
| --- | --- | --- | --- |
| `Kind` | `RtpMediaKind` | required | `Audio` or `Video`. A kind without codecs in `Codecs` throws `NotSupportedException`. |
| `Direction` | `SdpMediaDirection` | `SendRecv` | The direction this side wants: `SendRecv`, `SendOnly`, `RecvOnly`, or `Inactive`. |
| `StreamIds` | `IReadOnlyList<string>` | empty | The stream ids of `a=msid` (RFC 8830); `-` when empty. Written only with a `TrackId`. |
| `TrackId` | `string?` | null | The track id of `a=msid`, or none. A media server can match a published track by it. |
| `SendEncodings` | `IReadOnlyList<RtpEncodingParameters>?` | null | The sender's encodings, as in W3C `addTransceiver`. One encoding at most: more throw `NotSupportedException("simulcast is not supported")`, and `ScalabilityMode` throws `NotSupportedException("scalability modes are not supported")`. |
| `LocalSsrc` | `uint?` | null | The SSRC to send with; null picks one. `AddTransceiver` throws `ArgumentException` when another transceiver uses it. |

On a `WebRtcTransceiver`, `Mid`, `Kind`, `Msid`, and the `Sender` and `Receiver` are fixed. `Direction` can be set: on a negotiated transceiver it raises `NegotiationNeeded`; on one a pending remote offer added, it decides how `CreateAnswerAsync` answers. `CurrentDirection` is the negotiated direction, null before an exchange covered the transceiver. `SetStreams(streamIds)` sets the `a=msid` streams of what this side sends, as W3C `setStreams` does. `SetCodecPreferences(codecs)` orders or narrows the codecs of this transceiver's next descriptions, from the connection's `Codecs`. `Stop()` ends its sender and receiver and rejects its m-line (port 0) from the next description on; the m-section is then recycled. `IsStopping` and `IsStopped` say where it is; `IsStopped` is also true when the peer rejected it. `IsRemoteOffered` says a remote offer created it, and `CanAccept` whether the pending offer's m-line for it can be accepted (a usable DTLS setup and a codec in common with the connection's `Codecs`). `RejectionReason` is `NoCommonCodec` for an m-line this side answered with port 0 for lack of a codec.

`Negotiation` holds the latest exchange: `LocalSection` and `RemoteSection` (the two m-lines), `LocalRole` (`Offerer` or `Answerer`), `Direction`, `Generation`, `Extensions` (the negotiated `RtpHeaderExtension` list), `Codec` (the codec the sender sends with), `RemoteSources` (the peer's `RtpRemoteSource` list: each SSRC with its RTX SSRC when `a=ssrc-group:FID` pairs them), `CanReceive`, and `CanSend`. Build the audio media map from it, as [Audio Pipeline](/guides/audio-pipeline#run-on-a-peer-connection-transceiver) shows.

## Offers And Answers

Descriptions are Unified Plan with `a=group:BUNDLE`, `a=rtcp-mux`, `a=ice-options:trickle`, session-level `a=extmap-allow-mixed` in an offer, one m-line per transceiver with its direction, `a=msid`, `a=ssrc` with the CNAME (and the msid) for each sending transceiver, the `a=extmap` lines of the registered header extensions, and `a=rtcp-fb` lines for the feedback each codec lists: `nack`, and `transport-cc` (or `ack ccfb` with `CongestionControlFeedback`). A section with a sending transceiver whose answer negotiated RTX also carries `a=ssrc-group:FID` for the media SSRC and its RTX SSRC. Candidates gathered so far are written into the description; later ones are trickled.

### Offer

```csharp
using HPD.Media.RtpTransport;
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class Offering
{
    // exchange: sends the offer SDP with its id through your signaling and returns the answer SDP.
    public static async Task<WebRtcTransceiver> OfferAsync(
        WebRtcPeerConnection connection,
        Func<string, long, Task<string>> exchange,
        CancellationToken cancellationToken = default)
    {
        WebRtcTransceiver transceiver = connection.AddTransceiver(new WebRtcTransceiverInit
        {
            Kind = RtpMediaKind.Audio,
            Direction = SdpMediaDirection.SendRecv,
            StreamIds = ["agent"],
            TrackId = "voice"
        });

        WebRtcLocalOffer offer = await connection.CreateOfferAsync(cancellationToken: cancellationToken);
        string answer = await exchange(offer.Description.Sdp, offer.OfferId);

        WebRtcSessionStatus status = await connection.SetRemoteAnswerAsync(answer, offer.OfferId, cancellationToken);
        if (status != WebRtcSessionStatus.Success)
        {
            throw new InvalidOperationException($"The answer was not applied ({status}).");
        }

        return transceiver;
    }
}
```

`CreateOfferAsync` throws `InvalidOperationException` when an offer or a remote offer is outstanding (one negotiation runs at a time) or when there is nothing to offer. Each offer's `OfferId` is one more than the last; send it with the offer when your signaling numbers descriptions. `SetRemoteAnswerAsync` applies the answer per m-line: the codecs, fmtp (such as Opus `usedtx` and `stereo`), header extension identifiers, NACK, direction, and remote SSRCs. A remote description is checked first (RFC 9429 sections 5.10 and 5.11, RFC 9143 sections 9.1.1 and 12), and an invalid one is not applied (event 5752). It returns `StaleAnswer` for an answer to an older offer than the latest and `DuplicateAnswer` for a repeated one, both ignored; `InvalidState` without a pending offer; `InvalidDescription`; or `Closed`. Pass `offerId: null` when your signaling does not number offers.

After the first exchange, ICE connects and DTLS runs. The side that offered first is ICE controlling. On the first exchange the offer says `a=setup:actpass`, and an answer with `a=setup:passive` makes the offering side the DTLS client.

`RollbackLocalOfferAsync` drops the pending local offer, as when its answer will never come; a later answer to it is stale. It returns false when no offer is pending, and asks for negotiation again.

### Answer

```csharp
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class Answering
{
    // Accepts every audio m-line of the peer's offer that shares a codec, and returns the answer SDP.
    public static async Task<string> AnswerAsync(
        WebRtcPeerConnection connection,
        string offerSdp,
        CancellationToken cancellationToken = default)
    {
        WebRtcRemoteOfferResult result = await connection.SetRemoteOfferAsync(offerSdp, cancellationToken);
        if (result.Status != WebRtcSessionStatus.Success)
        {
            throw new InvalidOperationException($"The offer was not applied ({result.Status}).");
        }

        foreach (WebRtcTransceiver added in result.Added)
        {
            if (added.CanAccept)
            {
                added.Direction = SdpMediaDirection.SendRecv;
            }
        }

        WebRtcSessionDescription answer = await connection.CreateAnswerAsync(cancellationToken);
        return answer.Sdp;
    }
}
```

`SetRemoteOfferAsync` updates the transceivers of m-lines it knows, matches an offered m-section to a transceiver you added, creates a transceiver for each new media m-line it has codecs for (in `Added`), stops the transceivers of m-lines the peer rejected, and answers an m-line without a codec in common with port 0 (`RejectionReason` `NoCommonCodec`; not an exception). A new transceiver is answered `Inactive` unless you set its `Direction` before `CreateAnswerAsync`. `Status` is `Success`, `Glare`, `InvalidDescription`, `InvalidState`, or `Closed`; `IceRestart` says the offer restarts ICE.

`CreateAnswerAsync` answers each audio m-line with its transceiver's direction, the codecs both sides share in the peer's payload types, and the peer's extension identifiers, and rejects every other m-line. The answer carries `a=extmap-allow-mixed` only when the offer did, and it answers a direction qualifier on an offered extension in reverse (RFC 8285 section 7). It takes the DTLS client role (`a=setup:active`) for an `actpass` offer. It throws `InvalidOperationException` when no remote offer is applied or no m-line can be accepted. The answering side is ICE controlled, unless the peer is ICE-lite.

### Negotiation Needed

`AddTransceiver`, `Stop`, a direction change on a negotiated transceiver, a polite rollback, `RollbackLocalOfferAsync`, and `RequestNegotiation` each ask for a new offer. The connection raises one `NegotiationNeeded` event at once when no negotiation is running, or one when the running negotiation ends; every request made in between is coalesced into that event. Answer it with `CreateOfferAsync`. Call `RequestNegotiation` when signaling asks for a re-offer without a change of your own.

### Glare

A remote offer that arrives while this side's offer is pending collides with it. A polite connection (`Polite = true`, the default) rolls its own offer back, applies the remote one, and raises `NegotiationNeeded` once that exchange ends, so its change is offered again. An impolite connection keeps its offer: `SetRemoteOfferAsync` returns `Glare` and changes nothing. Make exactly one side of each pair polite. Event 5718 logs each collision.

## Events

`ReadEventAsync` returns the connection's events in order, and null once the connection closed and every event was read. Read them from one loop; the connection keeps the latest 256 unread events and drops older ones.

| `Kind` | Meaning | Set members |
| --- | --- | --- |
| `LocalCandidate` | A local candidate to trickle. | `Candidate` |
| `LocalCandidatesComplete` | Gathering ended: no more local candidates come from it. Raised once per gathering: the first, and each ICE restart that gathers again. | `Candidate` with an empty `Candidate` string |
| `LocalCandidateRemoved` | A local candidate is gone: its TURN relay's connection was lost or the relay expired. | `Candidate`, `Message` |
| `NegotiationNeeded` | A change needs a new offer. | |
| `IceConnected` | ICE selected a pair; DTLS starts. | `LocalEndPoint`, `RemoteEndPoint` |
| `Connected` | DTLS-SRTP keyed every stream; media flows. | `DtlsRole` |
| `Disconnected` | ICE consent checks are failing. | `Message` |
| `Reconnected` | ICE consent recovered. | |
| `Failed` | The connection failed. | `Failure`, `Message` |
| `IceRestartStarted` | An ICE restart began; media stays on the old pair. | |
| `IceRestartCompleted` | The restart selected a new pair and media moved to it. | `LocalEndPoint`, `RemoteEndPoint` |
| `IceRestartFailed` | The restart found no pair; media stays on the old one while its consent holds. | `Message` |
| `Closed` | The connection closed. The last event. | |
| `RemoteClosed` | The peer ended the DTLS association: it sent `close_notify` or a fatal alert. Not a failure: `State` does not change. Raised at most once, never for this side's own disposal. | `DtlsClose` (`CloseNotify` or `Alert`), `Message` |
| `CircuitBreakerStopped` | The RFC 8083 circuit breaker stopped the connection's `Transport`: no RTP is sent any more, though ICE consent may keep `State` `Connected`. Raised at most once; a restart on the same 5-tuple waits at least the trip's triggering interval, so replace the connection. | `CircuitBreakerTrip` (`RtpCircuitBreakerTrip?`: reason, action, `TriggeringInterval`), `Message` |

This loop trickles candidates and answers negotiation requests:

```csharp
using System.Buffers;
using HPD.Media.WebRTC;

public static class ConnectionEvents
{
    // sendCandidate: one candidate as JSON; sendEndOfCandidates and sendOffer: your signaling's messages.
    public static async Task RunAsync(
        WebRtcPeerConnection connection,
        Func<ReadOnlyMemory<byte>, Task> sendCandidate,
        Func<Task> sendEndOfCandidates,
        Func<WebRtcLocalOffer, Task> sendOffer,
        CancellationToken cancellationToken = default)
    {
        while (await connection.ReadEventAsync(cancellationToken) is { } next)
        {
            switch (next.Kind)
            {
                case WebRtcPeerConnectionEventKind.LocalCandidate:
                    var json = new ArrayBufferWriter<byte>();
                    WebRtcSignalingJson.WriteIceCandidate(next.Candidate, json);
                    await sendCandidate(json.WrittenMemory);
                    break;
                case WebRtcPeerConnectionEventKind.LocalCandidatesComplete:
                    await sendEndOfCandidates();
                    break;
                case WebRtcPeerConnectionEventKind.NegotiationNeeded:
                    await sendOffer(await connection.CreateOfferAsync(cancellationToken: cancellationToken));
                    break;
                case WebRtcPeerConnectionEventKind.Failed:
                    Console.WriteLine($"failed: {next.Failure} ({next.Message})");
                    break;
            }
        }
    }
}
```

`RemoteClosed` is how the connection reports a peer that hung up: the DTLS transport reads for the peer's close from the moment the handshake completes, whether or not a data channel exists. A `WebRtcCall` ends as a remote hang-up on it, and a LiveKit room treats it as a media failure and recovers.

`WaitForConnectedAsync` completes on `Connected` and throws `WebRtcPeerConnectionException` when the connection fails first; its `Failure` is `IceFailed` (no working candidate pair), `DtlsFailed` (the handshake failed, the peer's certificate did not match its `a=fingerprint`, or no SRTP keys could be derived), or `ConsentExpired` (RFC 7675). The DTLS fingerprint check always runs.

## Trickle ICE

Trickle runs end to end (RFC 8838). Connectivity checks start as soon as candidate pairs exist; nothing waits for gathering, so a slow or unreachable STUN or TURN server never delays connecting over candidates that already work. Gathering is not cancelled by connecting either: server-reflexive and relay candidates that arrive after ICE connected are still raised as `LocalCandidate` events, then one `LocalCandidatesComplete`. They are paired while checks still run, and later ICE restarts use them. `WaitForGatheringCompleteAsync` completes when gathering finished: every server answered, or `GatheringTimeout` passed.

Each `LocalCandidate` carries a `WebRtcIceCandidate`: `Candidate` (the `candidate:` line), `SdpMid` (the mid that tags the bundle, the first m-line not rejected), `SdpMLineIndex` (0), and `UsernameFragment`, the ICE username fragment of the generation the candidate belongs to. Candidates gathered before a description was written are in that description rather than trickled.

`AddRemoteCandidateAsync` takes the peer's candidates, as W3C `RTCIceCandidateInit` carries them. It accepts any mid of the bundle: every m-line shares the one ICE transport. An `a=` prefix is removed. A candidate that arrives before the description it belongs to, or during this side's ICE restart, is held until it can be used. A candidate whose `UsernameFragment` (or `ufrag` attribute) names a retired ICE generation is dropped and logged (event 5735), so a late candidate from before a restart is never paired. A candidate the connection does not pair, or one that does not parse, is ignored and logged at Debug (event 5735), as RFC 8839 section 5.1 asks: a transport other than UDP and TCP, a `tcp active` or `tcp so` candidate, or any `tcp` candidate while `IceTcp` is `Disabled` or `IcePolicy` is `RelayOnly`. It never throws for a candidate's content.

Candidate lines in a remote description are treated the same way: an unusable `a=candidate` line is ignored rather than refusing the description, and the rest applies. `WebRtcMediaDescription.IgnoredCandidateCount` counts them per m-line (a `tcp passive` candidate is kept there, since the description does not know the policy), and the connection logs the total once per applied description, `tcp passive` candidates it does not pair included (event 5737).

An empty candidate, or `end-of-candidates`, ends the remote candidates, as `EndRemoteCandidatesAsync` does: from then on connecting fails as soon as every pair has failed, instead of after the ICE failed timeout. A restart opens a new generation whose candidates are open again.

### Candidate JSON

`WebRtcSignalingJson.WriteIceCandidate` and `TryParseIceCandidate` use the browser's field names. `usernameFragment` is written when the candidate has one and read when present; an empty or null value reads as none:

```json
{"candidate": "candidate:1 1 udp 2130706431 192.0.2.10 54321 typ host", "sdpMid": "0", "sdpMLineIndex": 0, "usernameFragment": "Xb3q"}
```

`candidate` must not be empty in either direction, so send end-of-candidates as a message of your own and call `EndRemoteCandidatesAsync` for it. The HTTP signaling of `WebRtcCallEndpoint` is a different contract, with `sdp_mid` and `sdp_mline_index` and no username fragment; see [Signaling API](/reference/signaling-api).

## Media Streams

`transceiver.Sender` and `transceiver.Receiver` are the transceiver's `RtpSender` and `RtpReceiver`, on `connection.Transport`. The receiver delivers this transceiver's RTP in plaintext, already authenticated, as packet leases (`ReadAsync`); the sender takes encoded payloads (`Send`) and writes the RTP header, the sequence number, and the negotiated header extensions around them. The transport reads the RTCP about each source, answers NACKs, and sends NACKs and congestion feedback. One reader and one writer at a time, as an `AudioPipeline` uses them. [RtpTransport](/reference/rtp-transport) lists their members.

Run an `AudioPipeline` on a transceiver with `Sender = transceiver.Sender` and `Receivers = [transceiver.Receiver]`; the transport owns the SSRC (`transceiver.Sender.Ssrc`, the one `a=ssrc` announces), the RTCP CNAME, and the keys; [Audio Pipeline](/guides/audio-pipeline#run-on-a-peer-connection-transceiver) has the code. The transceiver survives ICE restarts: the connection moves the transport to the new pair.

| Where | What it counts |
| --- | --- |
| `connection.Transport.Statistics` | `ReceivedRtpPackets`, `ReceivedRtcpPackets`, `SentRtpPackets`, `SentRtcpPackets`, `RetransmittedPackets`, `DroppedRtpPackets`, `DroppedUnknownSsrcPackets`, `HeldUnknownSsrcPackets`, `RejectedSrtpPackets`, `SendDroppedPackets`, `PacerDroppedPackets`, and more. |
| `transceiver.Sender.Statistics` | The sender's packets and octets, `NacksReceived`, `RetransmittedPackets`, `RoundTripTime`, and the peer's `RemoteReport`. |
| `transceiver.Receiver.Statistics` | `PacketsReceived`, `BytesReceived`, `PacketsDropped`, `PacketsLost`, `SenderReportsReceived`, `NacksSent`, `RecoveredPackets`, and more. |

Media that arrives before DTLS completes, up to `EarlyMediaCapacity` datagrams (64), is kept and replayed once keyed. The transport keeps an SRTP context for at most 256 remote SSRCs per direction, and only for SSRCs whose packets authenticated, so forged SSRCs never take a slot.

## Routing And Unknown SSRCs

The transport routes RTP to a transceiver's receiver by, in order (RFC 9143 section 9.2):

1. The `sdes:mid` header extension, when the packet carries it. A MID no section has discards the packet (event 5823).
2. The SSRC table: `a=ssrc` lines of the remote description, `MapRemoteSsrc` mappings, and SSRCs learned from earlier packets.
3. The payload type, when exactly one receiver could take it.

RTCP compounds are split per packet: a sender report goes to the receiver of its sender SSRC, report blocks and NACKs to the sender of the reported SSRC, and SDES and BYE by SSRC.

RTP that none of these name is held, because RTP can arrive before the answer that names its SSRC. Once a description or `MapRemoteSsrc` names the SSRC, its held packets are replayed in order (event 5822). Packets not named within `HoldTime` are dropped, counted in `Transport.Statistics.DroppedUnknownSsrcPackets` and on `hpd.rtp.unknown_ssrc.dropped`, and logged once per expiry sweep (event 5821).

| `RtpUnknownSsrcOptions` member | Type | Default | Effect |
| --- | --- | --- | --- |
| `HoldTime` | `TimeSpan` | 1 s | How long a packet of an unknown SSRC waits for a description or mapping, 0 to 1 minute. |
| `MaxHeldPackets` | `int` | 64 | Packets held at most, all SSRCs together, oldest dropped first; 0 to 4096. 0 holds nothing. |

Set them through `WebRtcPeerConnectionOptions.Transport` (`WebRtcTransportOptions.UnknownSsrc`).

`MapRemoteSsrc(ssrc, mid)` routes a remote SSRC to a transceiver as signaling says, for a media server whose downstream RTP carries no MID and whose description names the SSRC late. It returns false when no transceiver has the mid, or it is stopped.

## ICE Restart

The connection restarts ICE itself, from either side:

- **Local.** `CreateOfferAsync(iceRestart: true)` writes new ICE credentials into the offer. The restart begins when `SetRemoteAnswerAsync` applies the answer. A restart before the first exchange completed is an ordinary offer.
- **Remote.** A peer's offer with a new username fragment or password reports `IceRestart` from `SetRemoteOfferAsync`, and `CreateAnswerAsync` answers with new local credentials and begins the restart.

A restart that is still running settles before the next one begins. Each restart gathers server-reflexive and relay candidates again and trickles them with the new username fragment. Media stays on the old pair while the new checks run; when the restart selects a new pair, media moves to it, the old path is released, and the DTLS association and SRTP contexts carry on. The events are `IceRestartStarted`, then `IceRestartCompleted` or `IceRestartFailed`; a failed restart leaves media on the old pair while its consent holds. A restart before ICE first connected starts connecting afresh.

### Replace The ICE Servers

`SetIceServers(iceServers)` replaces the STUN and TURN servers, such as with fresh short-lived TURN credentials from your signaling. Candidates gathered so far stay in use. It takes effect at the next ICE restart, local or remote, which gathers server-reflexive and relay candidates from the new servers, trickles them with the restart's username fragment, then raises one `LocalCandidatesComplete`; `WaitForGatheringCompleteAsync` then waits for that gathering. Relays from the replaced servers are released as the restart goes: a UDP relay on a server the restart allocates on again is deleted before the new allocation (one allocation per 5-tuple, RFC 8656 section 7.2) unless the selected pair uses it, and TCP and TLS relays carry media until the restart selects a pair, then are released. Each released relay raises `LocalCandidateRemoved`.

```csharp
using HPD.Media.WebRTC;

public static class IceServerRefresh
{
    public static Task<WebRtcLocalOffer> RestartWithAsync(WebRtcPeerConnection connection, IceServerOptions turn)
    {
        connection.SetIceServers(new[] { turn });
        return connection.CreateOfferAsync(iceRestart: true);
    }
}
```

`SetIceServers` validates the servers up front and throws `ArgumentException` when a server is null or its URL does not parse, naming which, and `ObjectDisposedException` after the connection closed. Credentials are never logged; event 5736 logs the number of servers at Information.

## Header Extensions

The connection registers its RTP header extensions (RFC 8285) once, in `WebRtcPeerConnectionOptions.HeaderExtensions`, with one identifier space for the whole bundle. The default, `RtpHeaderExtensionCapability.Standard`, offers three extensions and answers two more:

| URI | Use |
| --- | --- |
| `urn:ietf:params:rtp-hdrext:ssrc-audio-level` (`RtpHeaderExtension.AudioLevelUri`) | The level of sent audio (RFC 6464), for a media server's active-speaker detection. |
| `urn:ietf:params:rtp-hdrext:sdes:mid` (`RtpHeaderExtension.MidUri`) | The m-line of a packet (RFC 9143 section 15): written on sent RTP, read for routing. |
| `http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01` (`TransportSequenceNumberUri`) | The transport-wide sequence number every RTP packet carries, which transport-wide congestion control feedback is built from. Offered; with `FeedbackMechanism` set to `CongestionControlFeedback` it is not offered. |
| `http://www.webrtc.org/experiments/rtp-hdrext/transport-wide-cc-02` (`TransportSequenceNumberV2Uri`) | The same number with a feedback request. `AnswerOnly`: answered when a peer offers it alone; draft-01 wins when a peer offers both. |
| `http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time` (`AbsoluteSendTimeUri`) | `AnswerOnly`: answered when a peer offers it, and never offered. |

Each `RtpHeaderExtensionCapability` names a `Uri`, the media `Kinds` it applies to, a `Direction`, and `AnswerOnly` (accepted when a peer offers it, never offered by this side). An identifier stays the same across renegotiations. An offer carries session-level `a=extmap-allow-mixed`, and sent RTP uses the one-byte form unless an element needs the two-byte form, which only a description that negotiated `extmap-allow-mixed` allows; an element the peer did not allow is left out and counted in `Transport.Statistics.ExtensionElementsOmitted` (RFC 8285 section 6). An answer follows RFC 8285 section 7: the answer uses the identifier of the offer, a direction qualifier on an offered extension is answered in reverse, identifiers 4096 to 4351 are renumbered into the valid range, and identifiers outside 1 to 255 and 4096 to 4351 are not answered. `transceiver.Negotiation.Extensions` lists what the exchange agreed, and `transceiver.Sender.SendsAudioLevel` says whether the sender writes the level.

An `AudioPipeline` on the transceiver measures the audio level of each frame before encoding it, with `RtpAudioLevelMeter`, and every packet of that frame carries it:

- **Level.** The root mean square of every sample of the frame, all channels, relative to the overload point (32768 for 16-bit PCM), converted with 20·log10, clamped to -127 to 0 dB, and rounded to whole decibels (RFC 6465 appendix A). It is sent as -dBov from 0 to 127: a full-scale square wave is 0, a full-scale sine wave 3, half scale 9, digital silence 127.
- **Voice flag (the V bit).** Set when the frame is louder than 50 -dBov (`VoiceThreshold`) and its zero-crossing rate, counted on the first channel, is below 0.25 per sample (`MaxVoiceZeroCrossingRate`). Speech keeps its energy in the low formants; hiss crosses zero on about every other sample.

Telephone events carry no level. `RtpAudioLevel` is in `HPD.Media.RtpTransport`; `RtpAudioLevelMeter` is in `HPD.Audio.Rtp`.

## NACK, Retransmission, And Feedback

A codec capability that lists `RtpRtcpFeedback.Nack` is offered and accepted with `a=rtcp-fb:<pt> nack` (RFC 4585 generic NACK), and the connection's own Opus lists `transport-cc` as well. When the exchange agrees to `nack`, the connection works in both directions:

- **Resending.** Each sender keeps its recently sent packets in plaintext, up to 10 seconds and 512 packets for audio (`RtpTransportOptions.AudioRetransmission`), and a generic NACK from the peer resends each listed packet it still holds, once per round trip. `Sender.Statistics.NacksReceived` and `RetransmittedPackets` count them, and `hpd.rtp.retransmitted` counts them across senders.
- **Requesting.** Each receiver whose codec negotiated `nack` asks for the packets it misses, as soon as the gap shows and again every `max(round trip, 40 ms)` until its repair horizon. `Receiver.Statistics.NacksSent` and `RecoveredPackets` count them. A peer that does not negotiate `nack` gets none: Chrome offers no `nack` for Opus, so toward Chrome the repair of lost audio is Opus in-band forward error correction (when negotiated) and decoder concealment in the jitter buffer.
- **RTX.** With `FormatRules` set to `AudioSdpFormatRules.WithRtx`, which `WebRtcCall` and LiveKit rooms use, an offered RTX format (RFC 4588) whose `apt` names a chosen codec is answered, and resends then go out on the RTX SSRC. The connection never offers RTX for audio. `AudioSdpFormatRules.Default`, which SIP also uses, has no RTX rules.
- **Congestion feedback.** With `transport-cc` and the transport sequence number negotiated, both directions carry transport-wide feedback every 50 to 100 ms, and `AvailableOutgoingBitrate` becomes non-null once the first feedback arrives. See [Feedback And Congestion Control](/guides/feedback-and-congestion-control).

## Audio And Video

Codecs are `RtpCodecCapability` values, which extend `RtpCodec` with `Kind`, `CanEncode`, and `CanDecode` (both true by default). A section lists the codecs of its direction: a codec that cannot be encoded is not offered for sending only. Video codecs are offered with RTX (`a=ssrc-group:FID`). Payload types are numbered from 96 to 127, then 35 to 63, and keep their meaning once agreed or used by the peer.

| Where | What happens |
| --- | --- |
| `AddTransceiver` with a kind that has no codecs | `NotSupportedException`. |
| A remote offer's m-section without a codec in common, such as any video section when `Codecs.Video` is empty | Answered with port 0 and `RejectionReason` `NoCommonCodec`; no exception. |
| More than one entry in `SendEncodings` | `NotSupportedException("simulcast is not supported")`. |
| `ScalabilityMode` on an encoding | `NotSupportedException("scalability modes are not supported")`. |

The connection moves RTP packets. To encode and decode video on a transceiver, run a [`VideoPipeline`](/reference/video-pipeline) on its sender and receiver. A [`WebRtcCall`](/reference/webrtc-call) does this for you.

## CNAME

`CanonicalName` is the RTCP CNAME (RFC 3550 section 6.5.1) of every source the connection sends, and every `a=ssrc ... cname:` line carries it: `WebRtcPeerConnectionOptions.CanonicalName`, or a random one per connection (RFC 7022). The transport writes it into the RTCP SDES of every sender, with one RTCP compound for all of the transport's senders and receivers, so the SDES CNAME in RTCP equals the one in the SDP with nothing to pass.

## Liveness

A connection detects a gone peer by ICE consent freshness (RFC 7675), which its ICE agent runs: it reports `Disconnected` after 8 seconds without consent and fails with `IceFailed` after 16. RTP silence is a normal state here, because of a muted track, `replaceTrack(null)`, or DTX, so `WebRtcTransportOptions` has no `Inactivity` and the transport sets no media timeout. A peer that closes its DTLS association with `close_notify` or a fatal alert is noticed at once, as the `RemoteClosed` event, because the connection reads the DTLS association from the handshake on. A peer that stops without a close is still noticed by consent expiry, 16 seconds later.

When the circuit breaker stops the transport's RTP, the connection raises `CircuitBreakerStopped` once (event 5761) and keeps its `State`: ICE consent continues, so the connection can stay `Connected` while it carries no media. The stop is final for the transport, so replace the connection. A `WebRtcCall` fails with `media_congested` on the event, and a LiveKit room rejoins. See [Feedback And Congestion Control](/guides/feedback-and-congestion-control#the-circuit-breaker).

## Relay-Only And ICE-Lite Peers

`IcePolicy = IceGatheringPolicy.RelayOnly` gathers and pairs only relay candidates, the W3C `iceTransportPolicy: "relay"`: the host address is never revealed, and direct checks are never answered. `Create` succeeds without a TURN server, but no pair can form; a `WebRtcCall` refuses to start with no candidate. See [TURN And Relay](/guides/turn-and-relay#relay-only-calls).

When the remote description has `a=ice-lite` at session level (RFC 8445 section 6.1.1), the connection is ICE controlling whatever its offer/answer role, nominates the pair itself, and treats a pair as valid from its own checks without waiting for checks from the peer. The connection itself is always a full ICE agent.

## ICE-TCP

With `IceTcp = IceTcpPolicy.Enabled`, the connection offers a `tcp active` host candidate (port 9 in the SDP) and pairs it with each remote `tcp passive` candidate (RFC 6544, active side; it never listens). A check on such a pair opens the TCP connection; a selected pair carries STUN, DTLS, and media on it with RFC 4571 framing. UDP pairs rank above TCP pairs, and TCP pairs above relays. Writes never block: the send queue holds 256 KiB of RTP and RTCP packets, with 32 KiB of headroom kept for control traffic, and when the connection does not drain, packets beyond it are dropped and counted in `IceTcpDroppedPackets`. Relay-only and ICE-lite never use TCP. See [ICE-TCP](/guides/ice-tcp).

## Data Channels

With `EnableDataChannelSection`, local offers carry `m=application ... UDP/DTLS/SCTP webrtc-datachannel` with `a=sctp-port` and `a=max-message-size` (RFC 8841), in the bundle, and a peer's offer with that section is accepted; without it, a peer's data channel m-line is rejected. `DataChannel` reports what the latest exchange made of the section: `Mid`, `Accepted` (a non-zero port), `RemoteSctpPort`, and `RemoteMaxMessageSize` (null means 64 KiB).

Once the section is negotiated on both sides and DTLS is up, the connection runs DTLS with `SecureHandshakeOptions.ApplicationData` and starts an SCTP association (`Sctp`) on its application data (RFC 8261); both sides initiate, and a collision resolves to one association. `OpenDataChannelAsync(new DataChannelOptions { Id = ..., Label = ... })` opens a negotiated channel (RFC 8831): the peer opens the same id with the same options. It may be called before connecting; the channel receives at once, and the task completes when the association is established. It throws `InvalidOperationException` when data channels are off or the id is in use, and `SctpAssociationException` when the association ended or could not be set up. The peer's `a=max-message-size` limits what is sent. An ICE restart keeps the association (its congestion state starts over); disposing the connection aborts it and sends DTLS `close_notify`. A DTLS provider without application data leaves data channels unavailable (event 5751) and audio unaffected. [Data Channels](/guides/data-channels) covers the channels.

Against a LiveKit server, whose SCTP is pion/sctp, the association behaves as follows. The server answers `a=max-message-size:65535`, so sends are limited to 65535 bytes. Both sides send INIT, and the collision resolves to one association. When this side leaves the room, the server aborts the association, which logs event 5602 (`SctpAssociationAbortedByPeer`, Warning) during the leave; it is harmless there.

## Logs And Metrics

The connection logs under `HPD.Media.WebRTC.WebRtcPeerConnection`, events 5710 to 5737, 5750 to 5754, 5760, and 5761: transceivers, offers and answers, glare, negotiation requests, ICE and DTLS outcomes, consent, restarts, ICE server changes, ignored remote candidates, rejected remote descriptions, the start of SCTP, the peer's DTLS close (5753), the congestion mechanism negotiated for the bundle (5760), and the circuit breaker's stop (5761). Its transport logs under `HPD.Media.RtpTransport.RtpTransport` and `HPD.Media.RtpTransport.RtpDemultiplexer`, events 5800 to 5899: senders and receivers, keys, unknown SSRCs, BYE, the pacer, RTX, and the circuit breaker; its congestion controller, allocator, and breaker log under `HPD.Media.Congestion.*` (events 7000 to 7049). ICE-TCP logs under `HPD.Media.WebRTC.FullIceDatagramPathFactory` (events 5738 to 5748), and the SCTP association under `HPD.Media.Sctp.SctpAssociation` (5600 to 5630). Nothing is logged per packet; ICE passwords, TURN credentials, certificates, fingerprints, and keys never appear, and addresses appear only at Debug, except in event 5741, the selected ICE-TCP pair, at Information. It counts dropped unknown-SSRC packets on `hpd.rtp.unknown_ssrc.dropped`, the pacer, repair, and congestion control on the `hpd.rtp.*` instruments ([Metrics And Events](/reference/metrics-and-events#the-hpd-rtp-instruments)), ICE-TCP pairs by outcome on `hpd.webrtc.ice_tcp.pairs`, and SCTP retransmissions and dropped messages on `hpd.sctp.retransmissions` and `hpd.sctp.data.dropped`. [Metrics And Events](/reference/metrics-and-events#hpd-media-webrtc-peer-connection) lists every event.

::: info
The peer connection is verified between two HPD peers in the test suite: several transceivers each way with their own SSRCs, the header extensions under SRTP, NACK retransmission, glare, offer ids, unknown-SSRC holding, ICE restarts, TURN relays, ICE-TCP, and data channels. Against LiveKit server 1.13.11 ([LiveKit Verification](/reference/compatibility#livekit-verification)), through the LiveKit room client, it carried audio over UDP, through the server's TURN, and over ICE-TCP, and LiveKit's `_reliable` and `_lossy` data channels, across a resume and a full rejoin. It is not verified against a browser on its own, and data channels are not verified against a browser.
:::

## Related

- [WebRtcCall](/reference/webrtc-call): the call that runs on one transceiver of a connection.
- [Audio Pipeline](/guides/audio-pipeline#run-on-a-peer-connection-transceiver): run audio on a transceiver's sender and receiver.
- [RtpTransport](/reference/rtp-transport): the transport the connection owns.
- [Restart And Recovery](/guides/restart-and-recovery#restart-from-the-server): ICE restarts from either side.
- [ICE Agent](/guides/ice-agent): the ICE factory the connection drives.
- [Data Channels](/guides/data-channels): channels, reliability, and back-pressure.
