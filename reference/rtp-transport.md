# RtpTransport

Every public member of `RtpTransport`, the media-neutral RTP transport that WebRTC, SIP, and LiveKit calls run on and that [`VideoPipeline`](/reference/video-pipeline) sends video over, and of its senders, receivers, and options, including its feedback, congestion control, and repair. This page is for developers who send and receive RTP over a path of their own, or who read the figures a call's transport reports.

| Type | Kind | Summary |
| --- | --- | --- |
| `RtpTransport` | class | One media path: a BUNDLE group, or one SIP media section. It owns the path, the keys, the SSRCs and sequence numbers, RTCP, retransmission, the pacer, and the demultiplexer. |
| `RtpTransportOptions` | record | Configures a transport; validated by `Create`. |
| `RtpSender`, `RtpSenderInit` | class, record | The sending half of a media section: its SSRC, encodings, and codec. |
| `RtpReceiver`, `RtpReceiverInit` | class, record | The receiving half: the packets routed to it, as leases. |
| `RtpTransportParameters` | record | The negotiated state `Apply` takes: header extensions, and each sender's and receiver's codec, direction, and media identifier. |
| `RtpCodecParameters`, `RtpRtcpFeedback` | record, record struct | A codec as W3C describes it: payload type, MIME type, clock rate, channels, fmtp line, and RTCP feedback. |
| `RtpEncodingParameters`, `RtpSendParameters` | records | The W3C encodings and send parameters a sender reports and accepts. |
| `RtpHeaderExtension`, `RtpHeaderExtensionKind`, `RtpHeaderExtensionDirection` | record, enums | A negotiated header extension: identifier, URI, kind, and direction. |
| `RtpCongestionOptions`, `RtpCircuitBreakerOptions` | records | The start, minimum, and maximum bitrate of the congestion controller, and when the circuit breaker arms. |
| `RtpBandwidthEstimate`, `RtpFeedbackMechanism` | record struct, enum | The transport's estimate of the path it sends on, and the congestion feedback it rests on. |
| `RtpAllocationParameters`, `RtpSenderAllocation`, `RtpEncodingAllocation`, `RtpPriority` | record, structs, enum | What a sender asks of the bitrate allocator, what it was given, and its share priority. |
| `RtpCircuitBreakerTrip` | record struct | What the circuit breaker did last. |
| `RtpRtxParameters`, `RtpRemoteSource` | record structs | The RTX format a sender negotiated, and a remote source with its RTX SSRC. |
| `IRtpSenderObserver`, `RtpKeyFrameRequest`, `RtpKeyFrameRequestKind`, `RtpKeyFrameReason` | interface, record struct, enums | What a sender's owner hears (a stop, an allocation, a key frame request), and why a receiver needs a key frame. |
| `RtpKeying` | class | How packets are protected: `None`, `Sdes(material)`, or `Srtp(factory)`. |
| `RtpLatchingOptions`, `RtpInactivityOptions`, `RtpRemoteChange` | records | Symmetric-RTP latching, the media timeout, and a change of the remote address. |
| `RtpTransportAlert` | enum | `MediaTimeout`, `KeyExpired`, and `CircuitBreaker`. |
| `RtpOutgoingPayload`, `RtpSendResult`, `RtpIncomingPacket` | struct, enum, struct | One payload to send, what `Send` did with it, and one received packet. |
| `RtpExtensionValues`, `RtpAudioLevel`, `RtpVideoOrientation`, `RtpPlayoutDelay` | structs | The per-packet extension values. |
| `RtpTransportStatistics`, `RtpSenderStatistics`, `RtpReceiverStatistics` | record structs | The counters of the transport, a sender, and a receiver. |
| `RtpPacerOptions`, `RtpRtcpOptions`, `RtpRetransmissionOptions`, `RtpUnknownSsrcOptions` | records | The options of the pacer, RTCP, the retransmission store, and unknown-SSRC holding. |
| `RtpMediaKind`, `RtpPacketPriority` | enums | `Audio` and `Video`; and `Audio`, `Retransmission`, `Video`, and `Padding`. |

All of them are in `HPD.Media.RtpTransport`, in the `HPD-Media.RtpTransport` package, which `HPD-Audio.Rtp` and `HPD-Media.WebRTC` bring. The package references no SDP, WebRTC, audio, or DTLS project: negotiated parameters arrive as typed values, and keys as `RtpKeying`. It references `HPD-Media.Congestion`, the package of the bandwidth controller, the bitrate allocator, and the circuit breaker, whose enums (`BandwidthState`, `BandwidthLimit`, `CircuitBreakerArming`, `CircuitBreakerReason`, `CircuitBreakerAction`) are in `HPD.Media.Congestion`. A call exposes its transport as `Transport` on `RtpCall`, and a peer connection as `WebRtcPeerConnection.Transport`. The namespace and the type share a name, so code inside the `HPD.Media` namespace needs `using RtpTransport = HPD.Media.RtpTransport.RtpTransport;`.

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
 +-- Congestion control           controller, allocator, breaker
 +-- Keying and latching          None, SDES, SRTP; SIP latching
```

A sender writes the RTP header around each payload you give it, so the sender owns the SSRC and the per-SSRC sequence number. The packet goes through the pacer, is numbered when it leaves it, then the egress writer adds the negotiated header extensions (the transport-wide sequence number among them) and protects it, then the path sends it. A packet that arrives is unprotected once per remote SSRC, routed to a receiver by the demultiplexer, and queued there for `ReadAsync`. One egress loop runs per transport, no code of yours runs on it, and nothing is allocated per packet on the send or receive path.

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
RtpSendResult result = sender.Send(payload);
Console.WriteLine($"{result} on SSRC {sender.Ssrc}");
```

`Create` throws `ArgumentException` (or `ArgumentNullException`, `ArgumentOutOfRangeException`) naming the option for a value it cannot use. Dispose the transport with `DisposeAsync` after the pipelines and senders that use it: it sends the closing RTCP BYE for every SSRC, within 250 ms and only when something was sent (RFC 3550 section 6.3.7), stops its loops, and completes every receiver. It does not dispose the paths. For audio on top of a transport, see [Audio Pipeline](/guides/audio-pipeline); for video, [Send And Receive Video](/guides/send-and-receive-video).

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Path` | `IDatagramPath` | required | The path RTP is sent on. |
| `ReadPath` | `bool` | true | Whether the transport reads `Path` itself, from creation to dispose. False when the path's owner reads it, as a peer connection does so that it can route DTLS, and passes each SRTP or SRTCP datagram to `ProcessDatagram`. |
| `RtcpPath` | `IDatagramPath?` | null | A separate RTCP path (the RTP port plus 1); null multiplexes RTCP on `Path` (RFC 5761). Must not be `Path`, and needs `ReadPath`. The transport sends its reports and the closing BYE on it and does not dispose it. |
| `Keying` | `RtpKeying?` | null | The packet protection, or null while keys are pending: packets that arrive meanwhile are held up to `EarlyMediaCapacity` and replayed when the first keying arrives. `RtpKeying.None` sends in the clear. |
| `CanonicalName` | `string?` | null | The RTCP CNAME of every sender, one per transport (RFC 8834 section 4.9): 1 to 255 bytes of UTF-8 with no whitespace or control characters. Null picks a random one (RFC 7022). |
| `MaxPacketSize` | `int` | 1200 | The largest RTP packet the transport sends, protection included, 256 to 9000. The default leaves room for the IPv6, UDP, and TURN headers under a 1280-byte path. |
| `Rtcp` | `RtpRtcpOptions` | `new()` | `Interval` (the mean report interval, 5 s), `SessionBandwidth` (1,000,000 bits per second, of which RTCP uses 5%; a higher target rate or received media rate replaces it), and `ReducedMinimum` (false). |
| `Pacer` | `RtpPacerOptions` | `new()` | The queues, the burst, and the queue-time limit of the pacer. The rate is the congestion controller's. See [The Pacer](#the-pacer). |
| `Congestion` | `RtpCongestionOptions` | `new()` | The start, minimum, and maximum bitrate and the circuit breaker. See [Congestion Control](#congestion-control). |
| `AudioRetransmission` | `RtpRetransmissionOptions` | 10 s, 512 packets | How long and how many sent audio packets the store keeps for NACKs. |
| `VideoRetransmission` | `RtpRetransmissionOptions` | 3 s, 2048 packets | The same for video. |
| `Latching` | `RtpLatchingOptions?` | null | Symmetric-RTP latching; needs `ILatchingDatagramPath` paths that report every source. Only SIP sets it. |
| `Inactivity` | `RtpInactivityOptions?` | null | The media timeout: `Initial` 30 s, `Ongoing` 15 s when set. Only SIP sets it. |
| `UnknownSsrc` | `RtpUnknownSsrcOptions` | `new()` | How RTP of SSRCs nothing names yet is held: `HoldTime` 1 s, `MaxHeldPackets` 64. |
| `AudioReceiveCapacity` | `int` | 256 | Packets each audio receiver buffers for its reader before it drops the oldest. |
| `VideoReceiveCapacity` | `int` | 2048 | The same for each video receiver: one large keyframe is hundreds of packets. |
| `EarlyMediaCapacity` | `int` | 64 | Datagrams that arrive before keying and are replayed after it. |
| `RemoteChanged` | `Action<RtpRemoteChange>?` | null | Each change of the address the transport sends to, with `InitialLatch`, `Switch`, `RtcpFollowsRtp`, `Signaled`, or `SignaledRemoteHeard`. Must not block. |
| `Alert` | `Action<RtpTransportAlert>?` | null | `MediaTimeout`, `KeyExpired`, and `CircuitBreaker`, each once until it clears; a circuit breaker stop never clears. It runs outside every lock of the transport and must not block. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind pacing, RTCP timing, latching windows, and the media timeout. |
| `LoggerFactory` | `ILoggerFactory?` | null | Logs under `HPD.Media.RtpTransport.RtpTransport` (events 5800 to 5899) and `HPD.Media.RtpTransport.RtpDemultiplexer`; never a packet. Null logs nothing. |
| `MeterFactory` | `IMeterFactory?` | null | The meter of the `hpd.rtp.*` instruments; null uses the process-wide `HPD.RealtimeMedia` meter. |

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
| `ReportIceRoundTrip(roundTrip)` | method | Gives the transport the round trip of the selected ICE pair. The owner of the path reports it, from the pair's connectivity or consent checks. See [Round Trip Time](#round-trip-time). |
| `ReserveRtxSsrc(sender)` | method | Draws the SSRC of a sender's RTX stream before RTX is negotiated, so the description that negotiates it can name it in `a=ssrc-group:FID`. A sender that has one keeps it. |
| `ProcessDatagram(datagram, length, source)` | method | Feeds one SRTP or SRTCP datagram the path's owner read, for a transport created with `ReadPath` false. |
| `DisposeAsync()` | method | Sends BYE, stops the loops, and completes every receiver. |
| `Senders`, `Receivers` | properties | In the order they were added. |
| `Path`, `RemoteEndPoint`, `RemoteRtcpEndPoint` | properties | The path now, and where RTP and RTCP send now, or null while sending is suspended or the path does not latch. |
| `CanonicalName`, `MaxPacketSize` | properties | The CNAME and the largest packet. |
| `KeyingGeneration` | property | 0 while keys are pending, then 1 and up with each `UpdateKeyingAsync`. |
| `Statistics` | property | The transport's counters. See [Statistics](#statistics). |
| `Bandwidth` | property | An `RtpBandwidthEstimate` snapshot of what the transport estimates of the path. See [Congestion Control](#congestion-control). |
| `BandwidthChanged` | event | Raised with the new `RtpBandwidthEstimate` when the state, the limit, or the feedback mechanism changed, or the target moved by 5% (at least 1 kbit/s). |
| `CircuitBreakerTrip` | property | An `RtpCircuitBreakerTrip?`: what the circuit breaker did last, or null while it did nothing. |

`BandwidthChanged` is raised on a pool thread, outside every lock of the transport, and never after the transport was disposed. Several changes before it runs are delivered as the latest one, and a handler that throws is logged while the transport carries on.

`Apply` throws `ArgumentException` when a sender or receiver does not belong to the transport, an extension identifier or URI repeats, or RTCP is not multiplexed and the transport has no RTCP path.

When a sender that already queued or sent media gets a codec with another clock rate, `Apply` moves it to a new SSRC, as `RtpSender.ReplaceSsrc` does (RFC 9429 section 5.11). Read `RtpSender.Ssrc` afterwards if your signaling names it.

## Senders

A sender is the W3C `RTCRtpSender` of one media section. It owns its SSRC and, per SSRC, the sequence numbers: they start at a random value and carry on across renegotiations.

| `RtpSenderInit` member | Type | Default | Effect |
| --- | --- | --- | --- |
| `Kind` | `RtpMediaKind` | required | `Audio` or `Video`. |
| `Ssrc` | `uint?` | null | The SSRC to send with; null picks a random one that differs from the transport's others. |
| `Encodings` | `IReadOnlyList<RtpEncodingParameters>?` | null | The encodings, validated as W3C `addTransceiver` does. More than one throws `NotSupportedException("simulcast is not supported")`; a `ScalabilityMode` throws `NotSupportedException("scalability modes are not supported")`. |
| `Clock` | `IRtpSenderClock?` | null | Where sender reports take their RTP timestamp from, so the NTP and RTP timestamps of a report name the same instant. The transport calls `TryGetRtpTimestamp(timestamp, out rtpTimestamp)` with a timestamp of its `TimeProvider` (`RtpSender.TimeProvider`). `SetClock` changes it later. |
| `Allocation` | `RtpAllocationParameters?` | null | What the sender asks of the bitrate allocator; null takes the defaults of its kind. See [The Bitrate Allocator](#the-bitrate-allocator). |

| `RtpSender` member | Meaning |
| --- | --- |
| `Kind`, `Ssrc` | The media kind, and the SSRC the sender sends and reports with. |
| `Send(payload)` | Writes the RTP header around one payload and queues the packet by its priority. It never waits, copies the payload before it returns, and returns `RtpSendResult.Queued` (which does not promise delivery) or `Suppressed`. |
| `CanSend` | Whether `Send` would queue a payload now: something is negotiated for sending, the encoding is active, the circuit breaker does not hold the sender, and the transport has keys. |
| `MaxPayloadSize` | The largest payload `Send` takes: `MaxPacketSize` minus the 12-byte RTP header, the extension block that a sender of this kind can need, the SRTP expansion of the current keying, and, with RTX negotiated, the 2 bytes of the original sequence number. |
| `SendsAudioLevel`, `SendsVideoOrientation` | Whether the negotiated extensions include `ssrc-audio-level`, or `urn:3gpp:video-orientation`, for sending. |
| `NegotiatedCodec` | The codec `Apply` gave the sender, or null before one. |
| `GetParameters()`, `SetParameters(parameters)` | W3C `getParameters` and `setParameters`: `Active` and `MaxBitrate` change within what was negotiated, and never trigger renegotiation. |
| `ReplaceSsrc(newSsrc)` | Moves the sender to a new SSRC and a new sequence number, as RFC 9429 section 5.11 requires when the codec's clock rate changes. The old SSRC ends with an RTCP BYE and the retransmission store starts over. The signaling that names the SSRC is yours to update. |
| `SetClock(clock)`, `SetObserver(observer)` | The sender-report clock, and the `IRtpSenderObserver` that hears the sender's events. |
| `RtxSsrc` | The SSRC of the sender's RTX stream, or 0 while RTX is not negotiated. `RtpEncodingParameters.RtxSsrc` carries it too. |
| `Allocation` | The `RtpSenderAllocation` the allocator gave the sender last, or null before the first allocation. |
| `SetAllocationParameters(allocation)` | Changes what the sender asks of the allocator after the sender was made, for an owner that learns its encoder's range later. |
| `QueuedDuration` | The time the sender's queued packets, RTX included, need at the pacer's current rate. Audio is never queued, so it is zero for an audio sender. |
| `PacketOverheadBytes` | The bytes every packet carries besides its payload: the 12-byte RTP header, the header-extension block that a sender of this kind can need, and the SRTP expansion of the current keying. The allocator counts them in its rates. |
| `RetransmittedBitrate` | The bits per second resent over the last 5 seconds: what a video encoder takes from its allocation before it encodes. |
| `DiscardQueued()` | Removes what the sender has waiting in the pacer, resends included, without skipping sequence numbers. It returns false and removes nothing while a keyframe is queued. Send a keyframe next. |
| `CurrentEncoding` | The sender's encoding as it is now, without starting a `GetParameters` transaction. |
| `KeyFrameCoalesceInterval` | A static `TimeSpan`, 300 ms: the least time after a keyframe has left during which a picture loss indication is dropped. A longer round trip lengthens it. |
| `Statistics` | `PacketCount`, `OctetCount`, `PacketsSuppressed`, `RetransmittedPackets`, `RetransmissionsSkipped`, `RtxPacketsSent`, `NacksReceived`, `PictureLossIndicationsReceived`, `FullIntraRequestsReceived`, `KeyFrameRequestsServed`, `KeyFrameRequestsCoalesced`, `RembReceived`, `RoundTripTime`, and `RemoteReport`. |

`IRtpSenderObserver` has three members, and the last two have default bodies that do nothing:

| Member | Called when |
| --- | --- |
| `SendingStopping()` | The sender is sending and the next `Apply` stops it (no send direction, or no codec). |
| `KeyFrameRequested(RtpKeyFrameRequest)` | The peer asked a video sender for a key frame and the request is to be served. A PLI is dropped while a keyframe is queued, and for `KeyFrameCoalesceInterval` or a round trip, whichever is longer, after one left. A FIR with a new sequence number is always served. Audio senders never raise it. |
| `BitrateAllocated(in RtpSenderAllocation)` | The allocator gave the sender another share: a pause changed, or a rate moved by 5% (at least 1 kbit/s). The current allocation is delivered when the observer is set. |

`KeyFrameRequested` and `BitrateAllocated` run on a pool thread, outside every lock of the transport, never after the sender was removed or the transport disposed. Several allocations made before the call runs are delivered as the latest.

`RtpOutgoingPayload` holds the `Payload`, the RTP `Timestamp`, the `Marker`, the `Extensions` (`RtpExtensionValues`), `IsKeyFrame`, the `Priority`, and an optional `PayloadType`. Set `IsKeyFrame` on every packet of a video keyframe: while one waits in the pacer, a picture loss indication is dropped and `DiscardQueued` does nothing. While `CanSend` is false, `Send` returns `Suppressed`, counts the payload in `PacketsSuppressed`, and takes no sequence number. `Send` throws `ArgumentException` for a payload larger than `MaxPayloadSize`, a payload type that is not negotiated, or a priority the sender may not queue, `InvalidOperationException` before `Apply` negotiated something for the sender, and `ObjectDisposedException` once the sender is gone. A packet that carries a header extension of its own is not accepted: you give extension values, never extension bytes.

`RtpEncodingParameters` also has `Priority` (`RtpPriority`, `Low` by default) and the read-only `RtxSsrc`. `SetParameters` throws `InvalidOperationException` for a stale transaction identifier, a changed number of encodings, re-ordered encodings, a changed rid, or a codec that is not negotiated.

## Receivers

A receiver is the W3C `RTCRtpReceiver` of one media section. `ReadAsync` returns an `RtpIncomingPacket`, a lease on a pooled buffer, or null once the receiver completed.

| `RtpReceiver` member | Meaning |
| --- | --- |
| `Kind`, `Mid` | The media kind, and the media identifier of its section under BUNDLE, or null. |
| `ReadAsync(ct)` | The next packet. One reader at a time. |
| `RemoteSsrcs` | The SSRCs the transport routes here now: the remote description's, signaling's, and those learned from packets. |
| `RepairHorizon` | How long a missing packet is worth requesting: NACK retries for a packet end this long after its gap was found. One second by default (`DefaultRepairHorizon`), above 0 and at most one minute. An audio pipeline sets it to its jitter buffer's maximum delay, and a video pipeline to 3 s. |
| `StopRepairBefore(ssrc, sequenceNumber)` | Stops asking for the missing packets of a media SSRC before that number, because what needed them is decoded or given up. One that arrives anyway is delivered. |
| `RoundTripTime` | The round trip the transport measured, or null while it has no fresh measurement. |
| `RequestKeyFrame(reason)` | Asks the sender for a key frame with one PLI, at most every 200 ms or every round trip when longer. It is not repeated: ask again while the picture needs one. Returns false when nothing was sent: the last one is too recent, the peer did not negotiate `nack pli` for a codec the receiver takes, the receiver has no media source yet, or it ended. Never sends a FIR. |
| `RequestDecoderRefresh()` | Asks for a decoder refresh point with a FIR, when `ccm fir` was negotiated. It is repeated every 200 ms (or round trip) until `KeyFrameReceived` or for 10 s. Each new request takes the next FIR sequence number and a repetition keeps its number. |
| `KeyFrameReceived()` | Tells the receiver that a key frame arrived: a FIR that stands ends. |
| `KeyFrameNeeded` | An event raised with an `RtpKeyFrameReason` when the receiver cannot repair its way to a key frame: `RepairOverflow`, when more than 1000 packets are missing. Audio does nothing with it. |
| `IsCompleted` | The receiver ended: it was removed, or the transport was disposed. |
| `RemoteSenderReport` | The last RTCP sender report from one of its sources: NTP and RTP timestamps, for synchronization. |
| `Statistics` | `PacketsReceived`, `BytesReceived`, `PacketsDropped`, `PacketsLost`, `SenderReportsReceived`, `NacksSent` (W3C `nackCount`), `NackRequests`, `PictureLossIndicationsSent`, `FullIntraRequestsSent`, `RecoveredPackets`, and `RecoveredDuplicatesDropped`. `PacketsLost` keeps what it had when its sources go (a BYE, removal, or disposal). |

An `RtpIncomingPacket` has the RTP `Header`, the `Payload` without padding, the raw `ExtensionData`, the `Extensions` the transport understood (the audio level, the video orientation, and the playout delay), the `ArrivalTime` by the transport's `TimeProvider`, and `IsRecovered`, true for a packet the transport recovered from an RTX packet. A recovered packet carries the original's header, but its arrival time is the retransmission's, so it is no sample of the network's jitter. Dispose it to return the buffer; disposing twice is harmless.

## Parameters

`Apply` takes an `RtpTransportParameters`:

| Member | Type | Meaning |
| --- | --- | --- |
| `HeaderExtensions` | `IReadOnlyList<RtpHeaderExtension>` | The negotiated extensions: identifier (1 to 255), `Uri`, and `Direction` (`SendReceive`, `SendOnly`, `ReceiveOnly`). One identifier space for the transport (RFC 9143 section 12), and every URI once. |
| `AllowMixedHeaderExtensions` | `bool` | Whether `a=extmap-allow-mixed` was negotiated. |
| `RtcpMux` | `bool` | Whether RTCP shares the media path. True by default. |
| `ReducedSizeRtcp` | `bool` | Whether `rtcp-rsize` was negotiated. |
| `Senders` | `IReadOnlyList<RtpSenderParameters>` | Per sender: `Sender`, `CanSend`, `Codec`, `AuxiliaryCodecs` (telephone-event and comfort noise), `Mid`, and `Rtx`. |
| `Receivers` | `IReadOnlyList<RtpReceiverParameters>` | Per receiver: `Receiver`, `CanReceive`, `Codecs` (the payload types it accepts, RTX formats included), `Mid`, and `RemoteSources`. |

`RtpSenderParameters.Rtx` is an `RtpRtxParameters(PayloadType, RtxTime)`, or null for none. With it, and with `nack` negotiated on the sender's codec, the sender answers a NACK with an RTX packet on its own RTX SSRC; without it, with a resend on the media SSRC. RTX never travels in `AuxiliaryCodecs`. `RtpReceiverParameters.RemoteSources` is a list of `RtpRemoteSource(Ssrc, RtxSsrc, Rid)`: the media SSRCs the remote description names, each with the SSRC of its RTX stream when `a=ssrc-group:FID` pairs them. An RTX SSRC is no media source of its own, so it never appears in the list of media SSRCs.

`RtpCodecParameters` is the W3C codec with a number: it adds `PayloadType` (0 to 127) to `RtpCodec`, which has `MimeType` (such as `audio/opus`), `ClockRate`, `Channels`, `SdpFmtpLine`, and `RtcpFeedback`. `IsRtx` says whether the format is RTX (RFC 4588), and `TryGetRtxParameters` reads its `apt` and `rtx-time` from the fmtp line. `RtpRtcpFeedback` has constants for the SDP tokens: `Nack`, `PictureLossIndication` (`nack pli`), `FullIntraRequest` (`ccm fir`), `TransportCc`, `ReceiverEstimatedMaximumBitrate` (`goog-remb`), and `CongestionControlFeedback` (`ack ccfb`). `RtpEncodingParameters` has `Rid`, `Active`, `MaxBitrate`, `MaxFramerate`, `ScaleResolutionDownBy`, `ScalabilityMode`, and `Codec` (an `RtpCodec`), with the meaning W3C WebRTC gives them. For audio, `ScaleResolutionDownBy`, `MaxFramerate`, and `ScalabilityMode` on an encoding are stripped, and a single encoding's rid is removed.

`RtpAudioMediaMap.CreateTransportParameters(sender, receiver)` builds these from a negotiated audio map; see [SDP Negotiation](/guides/sdp-negotiation#build-the-media-map). `RtpVideoMediaMap.CreateTransportParameters(sender, receiver)` does the same for [video](/reference/video-pipeline#media-map).

## Header Extensions

The transport writes and reads the header extensions it was given (RFC 8285), and no others. `RtpHeaderExtension.Kind` resolves each URI to an `RtpHeaderExtensionKind`; a URI with no kind is kept in the list but never written or read.

| Kind | URI constant | Written by |
| --- | --- | --- |
| `AudioLevel` | `RtpHeaderExtension.AudioLevelUri` (RFC 6464) | An audio sender, from the `RtpAudioLevel` in each payload's `Extensions`. |
| `VideoOrientation` | `VideoOrientationUri` (3GPP TS 26.114) | A video sender, from `Extensions.VideoOrientation`: a clockwise rotation of 0, 90, 180, or 270 degrees. |
| `PlayoutDelay` | `PlayoutDelayUri` | A video sender, from `Extensions.PlayoutDelay`: the least and most playout delay asked of the receiver, in 10 ms steps up to 40,950 ms. |
| `Mid` | `RtpHeaderExtension.MidUri` (RFC 9143 section 15) | The transport; it also reads it for routing. |
| `TransportSequenceNumber` | `TransportSequenceNumberUri` (draft-holmer-rmcat-transport-wide-cc-extensions-01) | The transport, on every RTP packet it sends. |
| `TransportSequenceNumberV2` | `TransportSequenceNumberV2Uri` (`transport-wide-cc-02`) | The transport, with its periodic feedback request. |
| `AbsoluteSendTime` | `AbsoluteSendTimeUri` | The transport. |
| `Rid`, `RepairedRid` | `RidUri`, `RepairedRidUri` (RFC 8852) | Reserved for stream routing by rid; the registry holds them and the demultiplexer has the slot. |

The values that describe the media (the audio level, the video orientation, and the playout delay) are the sender's: they travel in `RtpExtensionValues`. The values that describe the moment of sending (the media identifier, the transport sequence number, the absolute send time, the stream identifiers) belong to the transport, which writes them after the pacer releases the packet and before SRTP. A sender cannot set them. When both transport sequence number URIs are negotiated, the transport uses draft-01 and ignores `transport-wide-cc-02`.

A resend on the media SSRC is the one exception: it goes out byte for byte as the original, the transport values included. It is protected again under the same SRTP index, and a changed header under the same key and index would reuse an AES-GCM nonce (RFC 7714 section 8.1).

- **Form.** The one-byte form is used when every element fits it. The two-byte form is used only when an element needs it and `AllowMixedHeaderExtensions` is true; otherwise the element is left out and counted in `Statistics.ExtensionElementsOmitted` (RFC 8285 section 6).
- **Reading.** Unknown extensions are ignored (RFC 8834 section 4.1). An identifier-0 element with a length above 0 ends parsing and keeps the earlier elements, and identifier 15 in the one-byte form ends parsing (RFC 8285 sections 4.1.2 and 4.2).
- **Answers.** The negotiation that produces the parameters follows RFC 8285 section 7: a direction qualifier on an offered extension is answered in reverse, identifiers 4096 to 4351 are renumbered into the valid range, and identifiers outside 1 to 255 and 4096 to 4351 are not answered. The direction decides, per kind, whether the transport may send and whether it may receive.

## Packet Size

`MaxPacketSize` is the largest packet the transport sends, 1200 bytes by default. `RtpSender.MaxPayloadSize` is what that leaves for the payload. The audio pipeline sizes its packet time from it, and the video pipeline splits each frame into payloads of at most that size. Opus and G.711 packets of 20 ms are well under it.

## The Pacer

The pacer has four priority queues, served in this order: `Audio`, `Retransmission`, `Video`, `Padding`. Each queue is bounded by bytes; on overflow the oldest packet is dropped and counted in `Statistics.PacerDroppedPackets` and `hpd.rtp.pacer.dropped` (event 5851).

- **Packets are numbered when they leave.** The sequence number is written when the pacer releases a packet. A new media packet that a full queue drops still uses up a number, so the peer sees a loss. Packets that `DiscardQueued` or a removed sender takes out leave no gap.
- **Audio is never limited.** An audio packet is released at once, ahead of everything else, so audio timing does not depend on the pacer. Its bytes are counted against the budget, so the estimate and the budget agree.
- **The rate is the controller's.** The pacing rate is `max(minimum allocatable, target) x factor`, with a factor of 1.1 once congestion feedback is in use and 2.5 before (`RtpBandwidthEstimate.PacingBitrate`). There is no rate option: `RtpPacerOptions` has no `InitialRate`, and before feedback the rate is the target, which starts at `Congestion.StartBitrate` within the allocator's bounds, times 2.5.
- **Other classes use a leaky bucket.** `MaxBurst` (40 ms by default, at most 63,000 bytes) is the burst it allows, and the debt it may carry is capped at 500 ms. Within a class, packets are served round-robin by SSRC, first in first out for each SSRC, and audio retransmissions go before video retransmissions. `hpd.rtp.pacer.queue_bytes` reports the bytes waiting.
- **The queue-time limit.** `MaxQueueTime` (2 s by default) bounds how long the queue may take to drain. When it could not drain in time, the rate rises to `queued / (limit - average queue time)` so that it does. `RtpSender.QueuedDuration` is the share of that time a sender's own packets need.
- **Padding and probes.** The pacer asks for padding only when its queue is empty and the target is not congested, at most 5 ms of the padding rate at a time, and for probe clusters at the rates the controller sets. The egress loop builds them outside the pacer's lock: first a stored packet re-sent as RTX when RTX is negotiated, then padding-only packets (the RTP padding bit, at most 255 bytes). Without RTX, padding shares the media SSRC and waits for the end of a video frame. A transport with audio senders only never pads or probes: `Statistics.PaddingPacketsSent` stays zero.
- **Queue sizes.** `AudioQueueBytes` and `RetransmissionQueueBytes` are 256 KiB, `VideoQueueBytes` 4 MiB, and `PaddingQueueBytes` 64 KiB; each is at least 4096.

## Retransmission

A sender keeps the plaintext of what it sent, up to `MaxPackets` of `AudioRetransmission` (512) or `VideoRetransmission` (2048), for the longest of `MaxAge` (10 s for audio, 3 s for video), three round trips, and the `rtx-time` a negotiated RTX format names. A generic NACK (RFC 4585) for a packet the store still holds queues it at `Retransmission` priority. A packet is resent at most once per round trip (100 ms before a round trip is known); a NACK that repeats sooner is skipped. Without RTX, the resend is the stored packet on the media SSRC, byte for byte the original. With RTX negotiated on the sender (`RtpSenderParameters.Rtx`) and `nack` on its codec, the resend is an RTX packet (RFC 4588).

- **An RTX packet** uses the sender's RTX SSRC (`RtpSender.RtxSsrc`), the RTX payload type, its own sequence counter, and the original timestamp, marker bit, and extensions, with the original sequence number in the first two bytes of its payload. The transport writes fresh transport values into it, so the congestion controller sees it. The RTX SSRC has the same CNAME as the media, is in the RTCP BYE, and sends its own reports. A collision of an RTX SSRC moves only the RTX stream. A stored packet is kept without its RTP padding.
- **The budget.** Resends and RTX packets together may carry at most the target rate times 500 ms over any sliding 500 ms window. A request over the budget counts in `RetransmissionsSkipped`, with the requests for packets no longer stored, resent within the last round trip, 2^15 or more sequence numbers behind the latest packet, or not sent yet. The limit is an HPD policy, not a standard.
- **Counters.** `Sender.Statistics.RetransmittedPackets` and `hpd.rtp.retransmitted` count the resends on the media SSRC, `RtxPacketsSent` and `hpd.rtp.rtx.sent` the RTX packets.

## Repair Requests

A receiver whose codec negotiated `nack` asks for the packets it misses. One tracker runs for each remote media SSRC; RTX SSRCs are never tracked, because NACKs go only for the original stream (RFC 4588 section 6).

- **When.** The first request goes out at once, on the packet that reveals the gap. Retries follow every `max(round trip, 40 ms)` (100 ms before a round trip is known) until `RtpReceiver.RepairHorizon` after the gap was found, and at most 25 requests per packet.
- **Limits.** The list holds at most 1000 missing packets and spans at most 10,000 sequence numbers. When it overflows, the list is cleared and `KeyFrameNeeded` is raised with `RepairOverflow`.
- **Recovered packets.** An original or an RTX packet that arrives removes its entry. A packet recovered by RTX is delivered with `IsRecovered` true and does not feed interarrival jitter. A recovered duplicate is dropped without concealment (`RecoveredDuplicatesDropped`).
- **Receiver reports.** A recovered packet does not count as received in the reception report, so the loss a receiver report states is the loss that retransmission is answering, and a sender without congestion feedback still learns of it. A late original, or a resend on the media SSRC, does count.
- **Counters.** `RtpReceiverStatistics.NacksSent` counts the NACK messages (W3C `nackCount`) and `NackRequests` the packets they name. `hpd.rtp.nack.sent` counts the messages.

NACKs, picture loss indications, and full intra requests go out before congestion feedback within the transport's RTCP budget, and a NACK is sent as early feedback (see [RTCP](#rtcp)). A video receiver asks for key frames with `RequestKeyFrame` and `RequestDecoderRefresh`; [`VideoPipeline`](/reference/video-pipeline) does so itself. Audio does nothing with `KeyFrameNeeded`.

## Demultiplexing

The transport routes each received RTP packet to a receiver by, in order (RFC 9143 section 9.2):

1. The media identifier, when the packet carries it. A MID no section has discards the packet (event 5823); a newer MID updates the SSRC's binding.
2. The SSRC table: the remote description's `a=ssrc` lines, `MapRemoteSsrc`, and SSRCs learned from earlier packets.
3. The payload type, when exactly one receiver could take it.

A known SSRC whose payload type is not in its section is discarded. A SIP transport has one receiver and routes by SSRC or latching. RTP that nothing names is held for `UnknownSsrc.HoldTime` and replayed once something names it (event 5822), or dropped and counted in `Statistics.DroppedUnknownSsrcPackets` and `hpd.rtp.unknown_ssrc.dropped`. The transport keeps an SRTP context for at most 256 remote SSRCs per direction, and only for SSRCs whose packets authenticated, so forged SSRCs never take a slot.

RTX packets are unwrapped before the demultiplexer, so held and replayed packets are already unwrapped. An RTX SSRC belongs to a media SSRC by, in order: the signaled `a=ssrc-group:FID` pair (`RtpRemoteSource.RtxSsrc`); an RTX payload type that only one section has; the same CNAME plus an original sequence number that matches an outstanding NACK (RFC 4588 section 5.3); otherwise the packet is held. After its RTP padding is stripped, an RTX packet with an empty payload is padding: it is recorded for congestion feedback and neither delivered nor an error. An RTX packet with a one-byte payload, with an unknown RTX payload type, or that nothing could associate is dropped and counted in `Statistics.RtxPacketsDropped` (event 5854). Every other RTX packet is restored to the original's SSRC, sequence number, and payload type, and delivered with `IsRecovered` true.

## RTCP

One RTCP compound covers every sender and receiver of the transport, with one CNAME and, under BUNDLE, the MID SDES item (RFC 3550 sections 6.2 and 6.3, RFC 8834 section 4.9):

- **Timing.** The interval is randomized between 0.5 and 1.5 times the calculated one, reconsidered as members join and leave, and the first report comes after half of it. `Rtcp.Interval` is the mean, 5 s by default.
- **Contents.** A sender report for each sending SSRC (and for each RTX SSRC), report blocks for each remote source (at most 31 per report, with more reports when needed), and SDES. With `rtcp-rsize` negotiated, only early feedback is reduced-size; the regular reports stay compound.
- **One account.** Regular reports, early feedback, and reduced-size packets all count against one RTCP bandwidth: 5% of the largest of `Rtcp.SessionBandwidth`, the current target rate, and the rate of the media the transport receives, so an endpoint that mostly receives video has feedback in proportion to it. Early feedback follows RFC 4585 section 3.5.2, and within the account NACK, PLI, and FIR go before congestion feedback, which merges into the next packet when the account is short.
- **Reduced-size fallback.** The transport stops sending reduced-size packets for the rest of the session (`Statistics.ReducedSizeFallback`, event 5852) when three consecutive NACK rounds for packets still in the peer's store produce no retransmission while the regular reports show the peer receiving our RTCP (RFC 5506 section 4.2.1). Congestion feedback alone is still sent reduced-size, which the RFC discourages; see [Departures From The Standards](/guides/feedback-and-congestion-control#departures-from-the-standards).
- **Receive-only legs.** A transport that sends nothing cannot measure a round trip from sender reports, so it sends an RFC 3611 receiver reference time block (RRTR) and answers a peer's RRTR with a DLRR block.
- **A sender that stops sending** falls back to receiver reports after two report intervals (RFC 3550 section 6.3.8).
- **BYE** goes out for every SSRC on dispose, except when more than 50 members are known or when nothing was ever sent (RFC 3550 section 6.3.7).
- **Received RTCP.** A sender report goes to the receiver of its sender SSRC, report blocks to the sender of the reported SSRC (an RTX SSRC's too), and NACKs to the sender. PLI, FIR, and REMB are parsed and counted per sender. A REMB that fails the draft's parse rules is counted as unknown, and a valid one goes to the congestion controller as the remote bitrate limit. Any RTCP from the peer resets the circuit breaker's RTCP timeout. Unknown packet types are ignored, and the known parts of the compound are still processed. At most 64 remote sources are tracked (event 5831).

### Round Trip Time

The transport uses one round trip time, from the first of these that has a sample from the last 10 s:

1. The sender report and receiver report round trip, when the transport sends (RFC 3550 section 6.4.1).
2. The ICE round trip, given with `ReportIceRoundTrip`.
3. The RRTR and DLRR round trip, on a receive-only leg (RFC 3611).
4. A default of 100 ms.

The NACK retry interval, the retransmission store's age, and the congestion controller use it. `RtpBandwidthEstimate.RoundTripTime` reports it, and `hpd.rtp.rtt` records it, tagged with the source, when its value or source changes. The signaling connection's round trip is not used.

## Congestion Control

Every transport runs a bandwidth estimate, a bitrate allocator, and a circuit breaker. The estimate follows what libwebrtc's send side does: a trendline delay detector with AIMD, a loss-based estimate, probing, an acknowledged-rate estimator, and the peer's REMB as a cap. It is a state machine over the transport's clock: the transport calls it with each packet sent, each feedback packet, and each report, and runs it every 25 ms while a sender exists. All rates are in bit/s over the RTP header, payload, and SRTP tag, excluding IP, UDP, and TURN, which is what W3C `availableOutgoingBitrate` reports.

### Feedback

The estimate needs congestion feedback to measure anything. The transport uses at most one mechanism for the whole BUNDLE group, and only one the answer negotiated:

| `RtpFeedbackMechanism` | Negotiated by | Receiving side sends |
| --- | --- | --- |
| `None` | Nothing | The estimate rests on RTCP reports alone, and `State` is `NoFeedback`. |
| `TransportCc` | `transport-cc` on a codec and the draft-01 transport sequence number extension | RTPFB feedback (format 15) every 50 to 100 ms. |
| `TransportCcV2` | The `transport-wide-cc-02` extension alone | Feedback only when asked: the sender writes a request about every 100 ms. |
| `CongestionControlFeedback` | `ack ccfb` and no `transport-cc` | RFC 8888 feedback (RTPFB format 11) every 50 to 100 ms. |

When an offer carries both `transport-cc` and `ack ccfb`, `transport-cc` wins; when it carries both transport sequence number URIs, draft-01 wins. Feedback needs the matching extension on the wire: every RTP packet except a resend on the media SSRC carries its transport sequence number, and the receiving side records the arrival of every authenticated RTP packet, RTX and padding included, in a 500 ms window. The transport never sends a feedback type the answer did not negotiate.

### The Estimate

`RtpTransport.Bandwidth` is an `RtpBandwidthEstimate`:

| Member | Meaning |
| --- | --- |
| `TargetBitrate` | The target for all senders together: the minimum of the delay-based estimate, the loss-based estimate, and the REMB cap, within the minimum and maximum. |
| `StableTargetBitrate` | The lowest target over the last second. |
| `PacingBitrate` | The rate the pacer runs at. |
| `PaddingBitrate` | The rate of padding: zero unless a sender asks for it and the target allows it. |
| `RoundTripTime` | The [round trip time](#round-trip-time) the controller uses. |
| `LossFraction` | The share of bytes lost in the congestion feedback of the last second, or without feedback in the last report blocks, from 0 to 1. With feedback it is a statistic only. |
| `State` | `BandwidthState`: `Increasing`, `Holding`, `Decreasing`, `Probing`, or `NoFeedback`. |
| `Limit` | `BandwidthLimit`: `Delay`, `Loss`, `RemoteLimit` (REMB), `Start`, or `Allocation`. |
| `FeedbackMechanism` | The `RtpFeedbackMechanism` the estimate uses. |

`State` is `NoFeedback` until the first congestion feedback arrives, and again when feedback stops while the transport sends. A transport starts its target at `Congestion.StartBitrate` (300 kbit/s), capped at twice the sum of its senders' maximum allocations, and the allocator bounds it: the target never exceeds twice the sum of the senders' maximum allocations, and `Limit` is `Start` until feedback says otherwise. A transport with one audio sender whose maximum is 64 kbit/s therefore holds 128 kbit/s with `NoFeedback`, and its pacing rate is that times the factor of 2.5. Until feedback arrives the target is no measurement of the path. After 500 ms of silence while sending, the controller holds the target; after one second it halves it once per second, down to the minimum, and it resumes from the held value when feedback returns.

The estimate reacts as libwebrtc's send side does. With congestion feedback, a model of the path tells the loss that the rate causes from the loss that is there anyway, so a path that loses 5% at random does not hold the rate down. With receiver reports only, up to 2% loss the target may rise, from 2% to 10% it holds, and above 10% it falls; a report older than 6 s is ignored.

While the target is below what the senders can use, a probe looks for more every 5 to 10 s. When the path drops and leaves a queue of more than 100 ms, the target goes well below the delivered rate until the queue is gone. A pause of the link or of the receiver does not count as a drop.

Probe clusters are never sent for audio alone, whose maximum allocation is below the start rate.

### The Bitrate Allocator

Each sender registers what it needs, and the allocator splits the target among them. `RtpAllocationParameters` has the defaults of the sender's kind, from `RtpAllocationParameters.Default`: an audio sender asks for at least 6 kbit/s, enforced (it is allocated even when the target cannot pay for every sender), and never takes more than its maximum; a video sender asks for 100 kbit/s, not enforced, and takes surplus up to twice its maximum. A video pipeline asks for its own range, set from the picture size.

| `RtpAllocationParameters` member | Meaning |
| --- | --- |
| `MinBitrate` | The lowest rate the sender works at. Below it the sender is paused, unless `EnforceMinimum` holds it. |
| `EnforceMinimum` | Whether the minimum is allocated even when the target cannot pay for every sender's. |
| `PriorityBitrate` | The rate the sender gets after every minimum is covered and before the rest is shared by priority, or null for `MinBitrate`. |
| `MaxBitrate` | The maximum of an encoding that sets none, or null for the kind's default. |
| `Elastic` | Whether the sender takes surplus above its maximum, up to twice the maximum. |

The maximum is the encoding's `MaxBitrate`, else the allocation's `MaxBitrate`, else the kind's default: `DefaultAudioMaxBitrate` (64,000) or `DefaultVideoMaxBitrate` (2,500,000). After the minimums and priority rates, the remainder is shared by the encodings' `Priority` weights: `VeryLow` 0.5, `Low` 1, `Medium` 2, `High` 4. The result is an `RtpSenderAllocation`: `Bitrate` (the sum of its encodings'), `Paused`, `EncodingCount`, and `GetEncoding(index)` returning an `RtpEncodingAllocation(Bitrate, Paused)`. It is on `RtpSender.Allocation` and is delivered to `IRtpSenderObserver.BitrateAllocated`. The allocator counts every byte of a packet, so an owner that sets an encoder's rate subtracts `PacketOverheadBytes` times its packet rate from `Bitrate`.

### The Circuit Breaker

The breaker is RFC 8083. It stops the transport's RTP when the peer's RTCP stops, when the peer receives nothing, or when the loss reports say the current send rate is far beyond what a TCP flow would get.

| Reason | `CircuitBreakerReason` | Trips when |
| --- | --- | --- |
| RTCP timeout (section 4.1) | `RtcpTimeout` | No RTCP of any kind arrives from the peer for three times the deterministic report interval (at least 5 s each). |
| Media timeout (section 4.2) | `MediaTimeout` | While the transport sends, five reports' worth of consecutive reports show a non-increasing extended highest sequence number for our SSRC. |
| Congestion (section 4.3) | `Congestion` | The rate of the last whole second exceeds ten times the throughput the reported loss and round trip time allow. |

`RtpCircuitBreakerOptions.Arming` says when the breaker starts to apply. `FirstMediaPacket` (the default) arms it from the first media packet sent: WebRTC and LiveKit use it, because RFC 8834 section 7.1 requires the breaker and RTCP is signaled there. `FirstReport` arms it from the first report block about a stream the transport sends: SIP uses it, because many SIP endpoints send no RTCP.

A trip is an `RtpCircuitBreakerTrip(Reason, Action, TriggeringInterval, ReducedBitrate)`, read with `CircuitBreakerTrip`. `CircuitBreakerAction.ReduceRate` is possible only for the congestion breaker, when the target can fall to a tenth and stay above every enforced minimum: the transport cuts to that rate and pauses non-audio encodings, and a second trip after another interval stops. When no tenfold cut is possible (audio at its floor, or G.711), the transport stops at once. `Stop` ends RTP on the transport, drops what is queued, and raises `RtpTransportAlert.CircuitBreaker` through `Alert`. Stopping is final for the transport. `TriggeringInterval` is the least time a restart on the same 5-tuple waits (RFC 8083 section 4.5). Each trip is counted in `hpd.rtp.circuit_breaker.tripped` with its reason, and logged (events 5857, 5858, and 7020).

With congestion feedback, a trip of the congestion breaker waits 2 s and has to still hold for the loss and round trip time the feedback shows then, because a report can arrive after the path has recovered. A cut ends once, for 2 s without a break, the feedback shows that the rate before it would not trip. Without feedback the reports decide alone, and the two timeouts never use it.

A call decides what a stop means for it: a SIP call and a WebRTC call end with `media_congested`, and a LiveKit room rejoins. A `WebRtcPeerConnection` reports the stop as its `CircuitBreakerStopped` event. See [Feedback And Congestion Control](/guides/feedback-and-congestion-control#the-circuit-breaker) for each route.

## Keying And Latching

| Keying | Source |
| --- | --- |
| `RtpKeying.None` | No protection. |
| `RtpKeying.Sdes(material)` | SRTP keys from signaling (RFC 4568), with `UpdateKeyingAsync` covering a re-INVITE rekey and a grace of 2 s for the previous keys. |
| `RtpKeying.Srtp(factory)` | SRTP from a protector factory. A peer connection hands its transport this keying when DTLS completes, and again on every DTLS re-handshake. |

The SRTP replay window is set by the protector factory. A `WebRtcPeerConnection` uses 1024 packets, the most the SRTP implementation takes; SDES keying uses 64 unless its options say otherwise (RFC 3711 section 3.3.2 sets 64 as a minimum).

`Latching` sends to the address the peer's valid packets come from, and `Inactivity` raises `RtpTransportAlert.MediaTimeout` when no RTP arrives. Both apply to any transport, but only SIP sets them: SIP has no consent mechanism, so the media timeout is the only way to detect a far end that never sends BYE. WebRTC and LiveKit transports set neither, because RTP silence is a normal state there (a muted track, `replaceTrack(null)`, DTX, an absent LiveKit publisher) and ICE consent freshness (RFC 7675) is their liveness signal. See [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) for the latching rules.

## Statistics

`RtpTransport.Statistics` is a snapshot; each read builds a new one.

| Member | Meaning |
| --- | --- |
| `ReceivedRtpPackets`, `ReceivedRtcpPackets` | Packets accepted and authenticated. |
| `SentRtpPackets`, `SentRtcpPackets` | Packets sent, resends excluded; `RetransmittedPackets` counts the resends for NACKs. |
| `DroppedRtpPackets` | Authenticated RTP packets dropped afterward: not routable, a payload type the section does not take, an address latching does not accept, or a full receive queue. |
| `DroppedUnknownSsrcPackets`, `HeldUnknownSsrcPackets` | RTP packets of unknown SSRCs dropped (`hpd.rtp.unknown_ssrc.dropped`), and held now. |
| `RejectedSrtpPackets` | SRTP and SRTCP packets that failed authentication or the replay check. |
| `SendDroppedPackets`, `PacerDroppedPackets` | Packets not sent (before keys existed, after the transport ended, that failed protection, or that were discarded by `DiscardQueued`, a new SSRC, or a removed sender), and packets the pacer dropped for a full queue. |
| `ExtensionElementsOmitted` | Header extension elements left out because the two-byte form was not negotiated. |
| `UnknownRtcpPackets` | RTCP packets of a type the transport does not know; they are ignored. |
| `RemoteSwitches`, `PacketsFromUnexpectedSource` | With latching: how many times the destination changed, and packets from another address than the current remote. |
| `EarlyMediaDropped` | Datagrams that arrived before keying and did not fit `EarlyMediaCapacity`. |
| `FeedbackPacketsSent`, `FeedbackPacketsReceived` | Congestion feedback packets sent (transport-cc or RFC 8888) and received and applied to the sender. |
| `TransportFeedbackLate` | Transport-cc feedback packets that arrived late: their feedback packet count was not above the newest. |
| `FeedbackPacketsDropped` | Feedback and repair requests the transport dropped because its buffer slab or request queue was full. Zero in normal operation. |
| `ReducedSizeFallback` | A `bool`: the transport stopped sending reduced-size RTCP for the rest of the session. |
| `RtxPacketsReceived`, `PaddingPacketsReceived`, `RtxPacketsDropped` | RTX packets received (padding-only ones included), the padding-only ones among them, and the RTX packets dropped after authentication. |
| `PaddingPacketsSent`, `PaddingBytesSent`, `ProbeClustersSent` | Padding and probe packets sent, their bytes before protection, and probe clusters whose first packet was sent. Always zero on a transport with audio senders only. |

## Refusals

| Where | Refused | Error |
| --- | --- | --- |
| More than one encoding in `Encodings` or `SetParameters` | simulcast | `NotSupportedException("simulcast is not supported")` |
| `ScalabilityMode` on an encoding | scalable video coding | `NotSupportedException("scalability modes are not supported")` |
| `RtpCongestionOptions.MaxBitrate` below `MinBitrate`, or `StartBitrate` outside the two | the congestion options | `ArgumentException` (or `ArgumentOutOfRangeException` for a bound out of range) naming the option |
| `goog-remb` on a receiving codec | answering a receiver estimated maximum bitrate request | Not answered: the transport does not generate REMB |
| A two-byte-only header extension element without `extmap-allow-mixed` | that element | Left out and counted; not an error |

The transport carries video: a [`WebRtcCall`](/reference/webrtc-call), a [`WebRtcPeerConnection`](/reference/peer-connection) with video codecs, and a transport your application creates all run it.

## Capture Times

`RtpCaptureTimeline`, one object for each call, maps what the call receives onto time since it connected, by the sender's clock. Call `Connected()` once, `CreateStream()` for each incoming stream, and `ResetRemote()` when the peer is replaced. Each `RtpCaptureStream` takes the stream's sender reports (`Observe(report, clockRate)`, from `RtpReceiver.TryGetRemoteSenderReport`), `Restart()` after a break, and `Map(rtpTimestamp, clockRate, out discontinuity)` returns the capture time, or null before the stream's first report. [`AudioPipelineOptions.CaptureTimeline`](/guides/audio-pipeline) and [`VideoPipelineOptions.CaptureTimeline`](/reference/video-pipeline#videopipelineoptions) use it.

## Logs And Metrics

The transport logs under `HPD.Media.RtpTransport.RtpTransport` and `HPD.Media.RtpTransport.RtpDemultiplexer`, events 5800 to 5899: start and stop, path and remote changes, keys, senders and receivers, applied parameters, unknown SSRCs, BYE, omitted extension elements, pacer drops, the reduced-size fallback, a callback that threw, RTX association, drops, and collisions, and the circuit breaker's cut, stop, and resume. Its congestion controller, allocator, and circuit breaker log under `HPD.Media.Congestion.*`, events 7000 to 7049. Nothing is logged per packet, and payloads and keys never appear.

It records on the `HPD.RealtimeMedia` meter, with no observable gauge:

| Instrument | Type | Unit | Tags | Recorded |
| --- | --- | --- | --- | --- |
| `hpd.rtp.bandwidth.target` | Histogram | `bit/s` | none | The target bitrate, each time `BandwidthChanged` is raised. |
| `hpd.rtp.bandwidth.pacing` | Histogram | `bit/s` | none | The pacing rate, under the same rule. |
| `hpd.rtp.rtt` | Histogram | `ms` | `hpd.rtp.rtt.source` | The round trip time, when it or its source changes. |
| `hpd.rtp.nack.sent`, `hpd.rtp.nack.received` | Counter | `{packet}` | none | Generic NACK packets queued for the receivers' losses, and received that named one of the senders. |
| `hpd.rtp.rtx.sent`, `hpd.rtp.rtx.received` | Counter | `{packet}` | none | Packets resent on an RTX stream, and authenticated packets that arrived on one. |
| `hpd.rtp.padding.bytes`, `hpd.rtp.probe.clusters` | Counter | `By`, `{cluster}` | none | Bytes of padding and probe packets sent, and probe clusters whose first packet was sent. |
| `hpd.rtp.feedback.sent` | Counter | `{packet}` | `hpd.rtp.feedback` | Congestion feedback packets sent. |
| `hpd.rtp.circuit_breaker.tripped` | Counter | `{trip}` | `hpd.rtp.circuit_breaker.reason` | Each time the breaker cut the rate or stopped the transport. |

`hpd.rtp.pacer.queue_bytes`, `hpd.rtp.pacer.dropped`, `hpd.rtp.retransmitted`, and `hpd.rtp.unknown_ssrc.dropped` count the pacer's queues and drops, the resends, and the packets of unknown SSRCs. [Metrics And Events](/reference/metrics-and-events#the-hpd-rtp-instruments) lists the tag values and every event.

## Related

- [Feedback And Congestion Control](/guides/feedback-and-congestion-control): what each route negotiates, the circuit breaker, and how the Opus rate follows the estimate.
- [Audio Pipeline](/guides/audio-pipeline): audio on a transport's sender and receiver.
- [Video Pipeline](/reference/video-pipeline): video on a transport's sender and receiver.
- [RTP And RTCP](/guides/rtp-and-rtcp): the packets, reports, and pacer in context.
- [WebRtcPeerConnection](/reference/peer-connection): the peer connection that owns a transport.
- [SIP Media](/guides/sip-media): the transport SIP calls build, with SDES, latching, and a media timeout.
- [Call Model](/concepts/call-model): where the transport sits under a call.
