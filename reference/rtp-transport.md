# RtpTransport

Every public member of `RtpTransport`, the media-neutral RTP transport that WebRTC, SIP, and LiveKit audio run on, and of its senders, receivers, and options. This page is for developers who send and receive RTP over a path of their own, or who read the figures a call's transport reports.

| Type | Kind | Summary |
| --- | --- | --- |
| `RtpTransport` | class | One media path: a BUNDLE group, or one SIP media section. It owns the path, the keys, the SSRCs and sequence numbers, RTCP, retransmission, the pacer, and the demultiplexer. |
| `RtpTransportOptions` | record | Configures a transport; validated by `Create`. |
| `RtpSender`, `RtpSenderInit` | class, record | The sending half of a media section: its SSRC, encodings, and codec. |
| `RtpReceiver`, `RtpReceiverInit` | class, record | The receiving half: the packets routed to it, as leases. |
| `RtpTransportParameters` | record | The negotiated state `Apply` takes: header extensions, and each sender's and receiver's codec, direction, and media identifier. |
| `RtpCodecParameters`, `RtpRtcpFeedback` | record, record struct | A codec as W3C describes it: payload type, MIME type, clock rate, channels, fmtp line, and RTCP feedback. |
| `RtpEncodingParameters`, `RtpSendParameters` | records | The W3C encodings and send parameters a sender reports and accepts. |
| `RtpHeaderExtension`, `RtpHeaderExtensionDirection` | record, enum | A negotiated header extension: identifier, URI, and direction. |
| `RtpKeying` | class | How packets are protected: `None`, `Sdes(material)`, or `Srtp(factory)`. |
| `RtpLatchingOptions`, `RtpInactivityOptions`, `RtpRemoteChange` | records | Symmetric-RTP latching, the media timeout, and a change of the remote address. |
| `RtpTransportAlert` | enum | `MediaTimeout` and `KeyExpired`. |
| `RtpOutgoingPayload`, `RtpIncomingPacket`, `RtpExtensionValues`, `RtpAudioLevel` | structs | One payload to send, one received packet, and the per-packet extension values. |
| `RtpTransportStatistics`, `RtpSenderStatistics`, `RtpReceiverStatistics` | record structs | The counters of the transport, a sender, and a receiver. |
| `RtpPacerOptions`, `RtpRtcpOptions`, `RtpRetransmissionOptions`, `RtpUnknownSsrcOptions` | records | The options of the pacer, RTCP, the retransmission store, and unknown-SSRC holding. |
| `RtpMediaKind`, `RtpPacketPriority` | enums | `Audio` and `Video`; and `Audio`, `Retransmission`, `Video`, and `Padding`. |

All of them are in `HPD.Media.RtpTransport`, in the `HPD-Media.RtpTransport` package, which `HPD-Audio.Rtp` and `HPD-Media.WebRTC` bring. The package references no SDP, WebRTC, audio, or DTLS project: negotiated parameters arrive as typed values, and keys as `RtpKeying`. A call exposes its transport as `Transport` on `RtpCall`, and a peer connection as `WebRtcPeerConnection.Transport`. The namespace and the type share a name, so code inside the `HPD.Media` namespace needs `using RtpTransport = HPD.Media.RtpTransport.RtpTransport;`.

## How It Fits Together

```text:no-line-numbers
RtpTransport                      one per media path
 +-- Senders[]                    RtpSender: SSRC, sequence numbers,
 |                                encodings, retransmission store
 +-- Receivers[]                  RtpReceiver: a bounded packet queue
 +-- Demultiplexer                mid, SSRC table, payload type,
 |                                unknown SSRCs held
 +-- Pacer                        audio first, then retransmissions
 +-- Egress                       header extensions, SRTP, path
 +-- RTCP                         SR, RR, SDES, BYE, feedback
 +-- Keying and latching          None, SDES, SRTP; SIP latching
```

A sender writes the RTP header around each payload you give it, so the sender owns the SSRC and the per-SSRC sequence number. The packet goes through the pacer, then the egress writer adds the negotiated header extensions and protects it, then the path sends it. A packet that arrives is unprotected once per remote SSRC, routed to a receiver by the demultiplexer, and queued there for `ReadAsync`. One egress loop runs per transport, no code of yours runs on it, and nothing is allocated per packet on the send or receive path.

## Create A Transport

`Create` validates the options and starts the transport's loops. This program creates one on a UDP path, adds an audio sender and receiver, applies the negotiated codec, and sends one payload:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Media.RtpTransport;
using HPD.Media.Transport;

var socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
socket.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var path = new UdpDatagramPath(socket, new IPEndPoint(IPAddress.Loopback, 40000));

await using RtpTransport transport = RtpTransport.Create(new RtpTransportOptions
{
    Path = path,
    Keying = RtpKeying.None
});

RtpSender sender = transport.AddSender(new RtpSenderInit { Kind = RtpMediaKind.Audio });
RtpReceiver receiver = transport.AddReceiver(new RtpReceiverInit { Kind = RtpMediaKind.Audio });

var pcmu = new RtpCodecParameters { PayloadType = 0, MimeType = "audio/PCMU", ClockRate = 8000 };
transport.Apply(new RtpTransportParameters
{
    Senders = [new RtpSenderParameters { Sender = sender, Codec = pcmu }],
    Receivers = [new RtpReceiverParameters { Receiver = receiver, Codecs = [pcmu] }]
});

var payload = new RtpOutgoingPayload
{
    Payload = new byte[160],            // 20 ms of PCMU
    Timestamp = 0,
    Marker = true
};
await sender.SendAsync(payload);
Console.WriteLine($"sent {sender.Statistics.PacketCount} packet on SSRC {sender.Ssrc}");
```

`Create` throws `ArgumentException` (or `ArgumentNullException`, `ArgumentOutOfRangeException`) naming the option for a value it cannot use. Dispose the transport with `DisposeAsync` after the pipelines and senders that use it: it sends the closing RTCP BYE for every SSRC, within 250 ms and only when something was sent (RFC 3550 section 6.3.7), stops its loops, and completes every receiver. It does not dispose the paths. For audio on top of a transport, see [Audio Pipeline](/guides/audio-pipeline).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Path` | `IDatagramPath` | required | The path RTP is sent on. |
| `ReadPath` | `bool` | true | Whether the transport reads `Path` itself, from creation to dispose. False when the path's owner reads it, as a peer connection does so that it can route DTLS, and passes each SRTP or SRTCP datagram to `ProcessDatagram`. |
| `RtcpPath` | `IDatagramPath?` | null | A separate RTCP path (the RTP port plus 1); null multiplexes RTCP on `Path` (RFC 5761). Must not be `Path`, and needs `ReadPath`. The transport sends its reports and the closing BYE on it and does not dispose it. |
| `Keying` | `RtpKeying?` | null | The packet protection, or null while keys are pending: packets that arrive meanwhile are held up to `EarlyMediaCapacity` and replayed when the first keying arrives. `RtpKeying.None` sends in the clear. |
| `CanonicalName` | `string?` | null | The RTCP CNAME of every sender, one per transport (RFC 8834 section 4.9): 1 to 255 bytes of UTF-8 with no whitespace or control characters. Null picks a random one (RFC 7022). |
| `MaxPacketSize` | `int` | 1200 | The largest RTP packet the transport sends, protection included, 256 to 9000. The default leaves room for the IPv6, UDP, and TURN headers under a 1280-byte path. |
| `Rtcp` | `RtpRtcpOptions` | `new()` | `Interval` (the mean report interval, 5 s), `SessionBandwidth` (1,000,000 bits per second, of which RTCP uses 5%), and `ReducedMinimum` (false). |
| `Pacer` | `RtpPacerOptions` | `new()` | The queues and the budget of the pacer. See [The Pacer](#the-pacer). |
| `AudioRetransmission` | `RtpRetransmissionOptions` | 10 s, 512 packets | How long and how many sent audio packets the store keeps for NACKs. |
| `VideoRetransmission` | `RtpRetransmissionOptions` | 1 s, 2048 packets | The same for video; no video sender exists in this release. |
| `Latching` | `RtpLatchingOptions?` | null | Symmetric-RTP latching; needs `ILatchingDatagramPath` paths that report every source. Only SIP sets it. |
| `Inactivity` | `RtpInactivityOptions?` | null | The media timeout: `Initial` 30 s, `Ongoing` 15 s when set. Only SIP sets it. |
| `UnknownSsrc` | `RtpUnknownSsrcOptions` | `new()` | How RTP of SSRCs nothing names yet is held: `HoldTime` 1 s, `MaxHeldPackets` 64. |
| `ReceiveCapacity` | `int` | 256 | Packets each receiver buffers for its reader before it drops the oldest. |
| `EarlyMediaCapacity` | `int` | 64 | Datagrams that arrive before keying and are replayed after it. |
| `RemoteChanged` | `Action<RtpRemoteChange>?` | null | Each change of the address the transport sends to, with `InitialLatch`, `Switch`, `RtcpFollowsRtp`, or `Signaled`. Must not block. |
| `Alert` | `Action<RtpTransportAlert>?` | null | `MediaTimeout` and `KeyExpired`, each once until it clears. Must not block. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind pacing, RTCP timing, latching windows, and the media timeout. |
| `LoggerFactory` | `ILoggerFactory?` | null | Logs under `HPD.Media.RtpTransport.RtpTransport` (events 5800 to 5899) and `HPD.Media.RtpTransport.RtpDemultiplexer`; never a packet. Null logs nothing. |
| `MeterFactory` | `IMeterFactory?` | null | The meter of the `hpd.rtp.*` instruments and `hpd.webrtc.unknown_ssrc.dropped`; null uses the process-wide `HPD.RealtimeMedia` meter. |

## RtpTransport Members

| Member | Kind | Summary |
| --- | --- | --- |
| `Create(options)` | static method | Creates a transport and starts it. |
| `AddSender(init)` | method | Adds a sender: the sending half of a media section. |
| `AddReceiver(init)` | method | Adds a receiver: the receiving half. Packets reach it once `Apply` names its payload types. |
| `RemoveSender(sender)`, `RemoveReceiver(receiver)` | methods | Remove one. A removed sender ends its SSRC with an RTCP BYE; a removed receiver completes and loses its SSRCs. |
| `Apply(parameters)` | method | Applies the negotiated state; takes effect from the next packet and never restarts the transport. |
| `MapRemoteSsrc(ssrc, receiver)` | method | Routes a remote SSRC to a receiver as signaling says, and replays its held packets. |
| `FindReceiver(remoteSsrc)` | method | The receiver a remote SSRC is routed to, or null. |
| `UpdateKeyingAsync(keying, ct)` | method | Switches to new SRTP keys: the first keying, a DTLS re-handshake, or an SDES re-offer. |
| `ReplacePathAsync(connect, ct)` | method | Moves the transport to a new path, as after an ICE restart, without new keying; the old path is disposed. |
| `UpdateRemote(rtp, rtcp)` | method | Applies a new signaled remote; null, an unspecified address, or port 0 suspends sending. Latching and the media timeout start over. |
| `ProcessDatagram(datagram, length, source)` | method | Feeds one SRTP or SRTCP datagram the path's owner read, for a transport created with `ReadPath` false. |
| `DisposeAsync()` | method | Sends BYE, stops the loops, and completes every receiver. |
| `Senders`, `Receivers` | properties | In the order they were added. |
| `Path`, `RemoteEndPoint`, `RemoteRtcpEndPoint` | properties | The path now, and where RTP and RTCP send now, or null while sending is suspended or the path does not latch. |
| `CanonicalName`, `MaxPacketSize` | properties | The CNAME and the largest packet. |
| `KeyingGeneration` | property | 0 while keys are pending, then 1 and up with each `UpdateKeyingAsync`. |
| `Statistics` | property | The transport's counters. See [Statistics](#statistics). |

`Apply` throws `ArgumentException` when a sender or receiver does not belong to the transport, an extension identifier or URI repeats, or RTCP is not multiplexed and the transport has no RTCP path, and `InvalidOperationException` when a sender that already sent media negotiates a codec with another clock rate: call `RtpSender.ReplaceSsrc` first (RFC 9429 section 5.11).

## Senders

A sender is the W3C `RTCRtpSender` of one media section. It owns its SSRC and, per SSRC, the sequence numbers: they start at a random value and carry on across renegotiations.

| `RtpSenderInit` member | Type | Default | Effect |
| --- | --- | --- | --- |
| `Kind` | `RtpMediaKind` | required | `Audio`. `Video` throws `NotSupportedException("video media is not supported")`. |
| `Ssrc` | `uint?` | null | The SSRC to send with; null picks a random one that differs from the transport's others. |
| `Encodings` | `IReadOnlyList<RtpEncodingParameters>?` | null | The encodings, validated as W3C `addTransceiver` does. More than one throws `NotSupportedException("simulcast is not supported")`; a `ScalabilityMode` throws `NotSupportedException("scalability modes are not supported")`. |
| `Clock` | `IRtpSenderClock?` | null | Where sender reports take their RTP timestamp from, so the NTP and RTP timestamps of a report name the same instant. `SetClock` changes it later. |

| `RtpSender` member | Meaning |
| --- | --- |
| `Kind`, `Ssrc` | The media kind, and the SSRC the sender sends and reports with. |
| `SendAsync(payload, ct)` | Writes the RTP header around one payload, queues the packet by its priority, and returns once it is queued. The payload is copied before the call returns. |
| `MaxPayloadSize` | The largest payload `SendAsync` takes: `MaxPacketSize` minus the 12-byte RTP header, minus the extension block the negotiated extensions can need, minus the SRTP expansion of the current keying. |
| `SendsAudioLevel` | Whether the negotiated extensions include `ssrc-audio-level` for sending. |
| `NegotiatedCodec` | The codec `Apply` gave the sender, or null before one. |
| `GetParameters()`, `SetParameters(parameters)` | W3C `getParameters` and `setParameters`: `Active` and `MaxBitrate` change within what was negotiated, and never trigger renegotiation. |
| `ReplaceSsrc(newSsrc)` | Moves the sender to a new SSRC and a new sequence number, as RFC 9429 section 5.11 requires when the codec's clock rate changes. The old SSRC ends with an RTCP BYE and the retransmission store starts over. The signaling that names the SSRC is yours to update. |
| `SetClock(clock)`, `SetObserver(observer)` | The sender-report clock, and who hears that `Apply` is about to stop the sender. |
| `Statistics` | `PacketCount`, `OctetCount`, `PacketsSuppressed`, `RetransmittedPackets`, `RetransmissionsSkipped`, `NacksReceived`, `PictureLossIndicationsReceived`, `FullIntraRequestsReceived`, `RembReceived`, `RoundTripTime`, and `RemoteReport`. |

`RtpOutgoingPayload` holds the `Payload`, the RTP `Timestamp`, the `Marker`, the `Extensions` (`RtpExtensionValues`, with `AudioLevel`), the `Priority`, and an optional `PayloadType`. A payload is dropped and counted in `PacketsSuppressed` while the encoding is inactive or the negotiated direction does not send, without taking a sequence number. `SendAsync` throws `ArgumentException` for a payload larger than `MaxPayloadSize`, a payload type that is not negotiated, or a priority the sender may not queue, and `InvalidOperationException` before `Apply` negotiated something for the sender. A packet that carries a header extension of its own is not accepted: you give extension values, never extension bytes.

`SetParameters` throws `InvalidOperationException` for a stale transaction identifier, a changed number of encodings, re-ordered encodings, a changed rid, or a codec that is not negotiated.

## Receivers

A receiver is the W3C `RTCRtpReceiver` of one media section. `ReadAsync` returns an `RtpIncomingPacket`, a lease on a pooled buffer, or null once the receiver completed.

| `RtpReceiver` member | Meaning |
| --- | --- |
| `Kind`, `Mid` | The media kind, and the media identifier of its section under BUNDLE, or null. |
| `ReadAsync(ct)` | The next packet. One reader at a time. |
| `RemoteSsrcs` | The SSRCs the transport routes here now: the remote description's, signaling's, and those learned from packets. |
| `IsCompleted` | The receiver ended: it was removed, or the transport was disposed. |
| `RemoteSenderReport` | The last RTCP sender report from one of its sources: NTP and RTP timestamps, for synchronization. |
| `Statistics` | `PacketsReceived`, `BytesReceived`, `PacketsDropped`, `PacketsLost`, and `SenderReportsReceived`. `PacketsLost` keeps what it had when its sources go (a BYE, removal, or disposal). |

An `RtpIncomingPacket` has the RTP `Header`, the `Payload` without padding, the raw `ExtensionData`, the `Extensions` the transport understood (the audio level), and the `ArrivalTime` by the transport's `TimeProvider`. Dispose it to return the buffer; disposing twice is harmless.

## Parameters

`Apply` takes an `RtpTransportParameters`:

| Member | Type | Meaning |
| --- | --- | --- |
| `HeaderExtensions` | `IReadOnlyList<RtpHeaderExtension>` | The negotiated extensions: identifier (1 to 255), `Uri`, and `Direction` (`SendReceive`, `SendOnly`, `ReceiveOnly`). One identifier space for the transport (RFC 9143 section 12), and every URI once. |
| `AllowMixedHeaderExtensions` | `bool` | Whether `a=extmap-allow-mixed` was negotiated. |
| `RtcpMux` | `bool` | Whether RTCP shares the media path. True by default. |
| `ReducedSizeRtcp` | `bool` | Whether `rtcp-rsize` was negotiated. |
| `Senders` | `IReadOnlyList<RtpSenderParameters>` | Per sender: `Sender`, `CanSend`, `Codec`, `AuxiliaryCodecs` (telephone-event and comfort noise), and `Mid`. |
| `Receivers` | `IReadOnlyList<RtpReceiverParameters>` | Per receiver: `Receiver`, `CanReceive`, `Codecs` (the payload types it accepts), `Mid`, and `RemoteSsrcs`. |

`RtpCodecParameters` is the W3C codec: `PayloadType` (0 to 127), `MimeType` (such as `audio/opus`), `ClockRate`, `Channels`, `SdpFmtpLine`, and `RtcpFeedback` (`RtpRtcpFeedback.Nack` and others). `RtpEncodingParameters` has `Rid`, `Active`, `MaxBitrate`, `MaxFramerate`, `ScaleResolutionDownBy`, `ScalabilityMode`, and `Codec`, with the meaning W3C WebRTC gives them. For audio, `ScaleResolutionDownBy`, `MaxFramerate`, and `ScalabilityMode` on an encoding are stripped, and a single encoding's rid is removed.

`RtpAudioMediaMap.CreateTransportParameters(sender, receiver)` builds these from a negotiated audio map; see [SDP Negotiation](/guides/sdp-negotiation#build-the-media-map).

## Header Extensions

The transport writes and reads the header extensions it was given (RFC 8285), and no others: `ssrc-audio-level` (`RtpHeaderExtension.AudioLevelUri`, RFC 6464), written from the `RtpAudioLevel` in each payload's `Extensions`, and the media identifier (`RtpHeaderExtension.MidUri`, RFC 9143 section 15), which the transport writes itself and reads for routing.

- **Form.** The one-byte form is used when every element fits it. The two-byte form is used only when an element needs it and `AllowMixedHeaderExtensions` is true; otherwise the element is left out and counted in `Statistics.ExtensionElementsOmitted` (RFC 8285 section 6).
- **Reading.** Unknown extensions are ignored (RFC 8834 section 4.1). An identifier-0 element with a length above 0 ends parsing and keeps the earlier elements, and identifier 15 in the one-byte form ends parsing (RFC 8285 sections 4.1.2 and 4.2).
- **Answers.** The negotiation that produces the parameters follows RFC 8285 section 7: a direction qualifier on an offered extension is answered in reverse, identifiers 4096 to 4351 are renumbered into the valid range, and identifiers outside 1 to 255 and 4096 to 4351 are not answered.

## Packet Size

`MaxPacketSize` is the largest packet the transport sends, 1200 bytes by default. `RtpSender.MaxPayloadSize` is what that leaves for the payload after the RTP header, the extension block, and the SRTP authentication tag of the current keying. The audio pipeline sizes its packet time from it. Opus and G.711 packets of 20 ms are well under it.

## The Pacer

The pacer has four priority queues, served in this order: `Audio`, `Retransmission`, `Video`, `Padding`. Each queue is bounded by bytes; on overflow the oldest packet is dropped and counted in `Statistics.PacerDroppedPackets` and `hpd.rtp.pacer.dropped` (event 5851).

- **Audio is never limited.** An audio packet is released at once, ahead of everything else, so audio timing does not depend on the pacer.
- **Other classes use a leaky bucket.** `RtpPacerOptions.InitialRate` (2,000,000 bits per second by default) is the budget rate, and `MaxBurst` (40 ms by default) the burst it allows. In this release only retransmissions use it. `hpd.rtp.pacer.queue_bytes` reports the bytes waiting.
- **Queue sizes.** `AudioQueueBytes` and `RetransmissionQueueBytes` are 256 KiB, `VideoQueueBytes` 4 MiB, and `PaddingQueueBytes` 64 KiB; each is at least 4096.

## Retransmission

A sender keeps the plaintext of what it sent, up to `AudioRetransmission.MaxAge` and `MaxPackets` (10 s and 512 packets for audio). A generic NACK (RFC 4585) for a packet the store still holds queues it at `Retransmission` priority, and the packet is written and protected again on the way out: the same SSRC, sequence number, and payload, with fresh extensions and a newly computed SRTP tag from the same key and index. A packet is resent at most once per 100 ms. `Sender.Statistics.RetransmittedPackets` and `hpd.rtp.retransmitted` count them.

## Demultiplexing

The transport routes each received RTP packet to a receiver by, in order (RFC 9143 section 9.2):

1. The media identifier, when the packet carries it. A MID no section has discards the packet (event 5823); a newer MID updates the SSRC's binding.
2. The SSRC table: the remote description's `a=ssrc` lines, `MapRemoteSsrc`, and SSRCs learned from earlier packets.
3. The payload type, when exactly one receiver could take it.

A known SSRC whose payload type is not in its section is discarded. A SIP transport has one receiver and routes by SSRC or latching. RTP that nothing names is held for `UnknownSsrc.HoldTime` and replayed once something names it (event 5822), or dropped and counted in `Statistics.DroppedUnknownSsrcPackets`. The transport keeps an SRTP context for at most 256 remote SSRCs per direction, and only for SSRCs whose packets authenticated, so forged SSRCs never take a slot.

## RTCP

One RTCP compound covers every sender and receiver of the transport, with one CNAME and, under BUNDLE, the MID SDES item (RFC 3550 sections 6.2 and 6.3, RFC 8834 section 4.9):

- **Timing.** The interval is randomized between 0.5 and 1.5 times the calculated one, reconsidered as members join and leave, and the first report comes after half of it. `Rtcp.Interval` is the mean, 5 s by default.
- **Contents.** A sender report for each sending SSRC, report blocks for each remote source (at most 31 per report, with more reports when needed), and SDES. With `rtcp-rsize` negotiated the compounds are reduced-size.
- **A sender that stops sending** falls back to receiver reports after two report intervals (RFC 3550 section 6.3.8).
- **BYE** goes out for every SSRC on dispose, except when more than 50 members are known or when nothing was ever sent (RFC 3550 section 6.3.7).
- **Received RTCP.** A sender report goes to the receiver of its sender SSRC, report blocks to the sender of the reported SSRC, and NACKs to the sender. PLI, FIR, and REMB are parsed and counted per sender; audio has no consumer for them. Unknown packet types are ignored, and the known parts of the compound are still processed. At most 64 remote sources are tracked (event 5831).

## Keying And Latching

| Keying | Source |
| --- | --- |
| `RtpKeying.None` | No protection. |
| `RtpKeying.Sdes(material)` | SRTP keys from signaling (RFC 4568), with `UpdateKeyingAsync` covering a re-INVITE rekey and a grace of 2 s for the previous keys. |
| `RtpKeying.Srtp(factory)` | SRTP from a protector factory. A peer connection hands its transport this keying when DTLS completes, and again on every DTLS re-handshake. |

The SRTP replay window is set by the protector factory, per media kind: 64 for audio, with 1024 as the most the SRTP implementation takes (RFC 3711 section 3.3.2 sets 64 as a minimum).

`Latching` sends to the address the peer's valid packets come from, and `Inactivity` raises `RtpTransportAlert.MediaTimeout` when no RTP arrives. Both apply to any transport, but only SIP sets them: SIP has no consent mechanism, so the media timeout is the only way to detect a far end that never sends BYE. WebRTC and LiveKit transports set neither, because RTP silence is a normal state there (a muted track, `replaceTrack(null)`, DTX, an absent LiveKit publisher) and ICE consent freshness (RFC 7675) is their liveness signal. See [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) for the latching rules.

## Statistics

`RtpTransport.Statistics` is a snapshot; each read builds a new one.

| Member | Meaning |
| --- | --- |
| `ReceivedRtpPackets`, `ReceivedRtcpPackets` | Packets accepted and authenticated. |
| `SentRtpPackets`, `SentRtcpPackets` | Packets sent, resends excluded; `RetransmittedPackets` counts the resends. |
| `DroppedRtpPackets` | Authenticated RTP packets dropped afterward: not routable, a payload type the section does not take, an address latching does not accept, or a full receive queue. |
| `DroppedUnknownSsrcPackets`, `HeldUnknownSsrcPackets` | RTP packets of unknown SSRCs dropped, and held now. |
| `RejectedSrtpPackets` | SRTP and SRTCP packets that failed authentication or the replay check. |
| `SendDroppedPackets`, `PacerDroppedPackets` | Packets not sent (before keys existed, after the transport ended, or that failed protection), and packets the pacer dropped for a full queue, the oldest first. |
| `ExtensionElementsOmitted` | Header extension elements left out because the two-byte form was not negotiated. |
| `UnknownRtcpPackets` | RTCP packets of a type the transport does not know; they are ignored. |
| `RemoteSwitches`, `PacketsFromUnexpectedSource` | With latching: how many times the destination changed, and packets from another address than the current remote. |
| `EarlyMediaDropped` | Datagrams that arrived before keying and did not fit `EarlyMediaCapacity`. |

## Refusals

| Where | Refused | Error |
| --- | --- | --- |
| `AddSender` or `AddReceiver` with `Kind = Video` | video media | `NotSupportedException("video media is not supported")` |
| More than one encoding in `Encodings` or `SetParameters` | simulcast | `NotSupportedException("simulcast is not supported")` |
| `ScalabilityMode` on an encoding | scalable video coding | `NotSupportedException("scalability modes are not supported")` |
| A two-byte-only header extension element without `extmap-allow-mixed` | that element | Left out and counted; not an error |

Video is not yet supported. `RtpMediaKind.Video` exists as a value, and the refusals are the whole of what the transport does with it.

## Logs And Metrics

The transport logs under `HPD.Media.RtpTransport.RtpTransport` and `HPD.Media.RtpTransport.RtpDemultiplexer`, events 5800 to 5899: start and stop, path and remote changes, keys, senders and receivers, applied parameters, unknown SSRCs, BYE, omitted extension elements, and pacer drops. Nothing is logged per packet. It counts on the `HPD.RealtimeMedia` meter: `hpd.rtp.pacer.queue_bytes` (an up-down counter, with the pacer queues' bytes), `hpd.rtp.pacer.dropped` and `hpd.rtp.retransmitted` (counters, tagged `hpd.rtp.priority` where it applies), and `hpd.webrtc.unknown_ssrc.dropped`. [Metrics And Events](/reference/metrics-and-events#hpd-media-rtptransport) lists every event.

## Related

- [Audio Pipeline](/guides/audio-pipeline): audio on a transport's sender and receiver.
- [RTP And RTCP](/guides/rtp-and-rtcp): the packets, reports, and pacer in context.
- [WebRtcPeerConnection](/reference/peer-connection): the peer connection that owns a transport.
- [SIP Media](/guides/sip-media): the transport SIP calls build, with SDES, latching, and a media timeout.
- [Call Model](/concepts/call-model): where the transport sits under a call.
