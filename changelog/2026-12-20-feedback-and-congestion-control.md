# Feedback And Congestion Control

On 2026-12-20 HPD-RealtimeMedia gained the two loops a network needs: repair and rate. The RTP transport under every route now asks for lost packets, sends and reads transport-wide congestion control feedback, estimates the bandwidth of its path, paces to the estimate, and stops when RFC 8083's circuit breaker says the path cannot carry what is sent. This release is breaking, as every release before 1.0 may be: it changes what a WebRTC offer carries, what the transport puts on the wire, and four public names. This entry lists every change, wire changes first, and how to move code across. It is for developers upgrading from [Realtime Media 3.0](/changelog/2026-12-20-realtime-media-3).

## Why It Changed

**A path has a capacity, and a call that ignores it hurts itself.** Audio at 32 kbit/s rarely fills a path, but the same transport carries video later, and video needs a rate that follows the path. The transport now measures the path from the feedback the peer sends, shares the result among its senders, and follows it with the pacer and the Opus encoder.

**Loss has two repairs.** A peer that negotiates `nack` gets a request for each packet it lost, resent byte for byte or on an RTX stream. Chrome's offer, as libwebrtc builds it, carries no `nack` for Opus, so toward Chrome the repair of audio stays Opus in-band forward error correction and concealment. A current Chrome release has not been checked against these docs.

**A closed connection should end the call.** A peer that closes its DTLS association ends the call at once, where it waited for consent to expire. Whether a browser sends the close when its tab goes away has not been checked against a current Chrome release.

## Wire Changes

| Before | After |
| --- | --- |
| A WebRTC offer carried `a=rtcp-fb:<pt> nack` and no congestion feedback | An offer also carries `a=rtcp-fb:<opus pt> transport-cc` and the `a=extmap` of `http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01`. An answer keeps them only when the offer carried them. Toward Chrome, both directions carry transport-wide feedback. The golden SDP changes by those lines, and `abs-send-time` is answered when offered. |
| RTP packets carried the audio level and the media identifier | With transport-wide feedback negotiated, every RTP packet except a resend on the media SSRC also carries the transport-wide sequence number, and RTPFB format 15 feedback flows every 50 to 100 ms in both directions |
| The transport sent no NACK | It sends a generic NACK (RTPFB format 1) on loss to a peer that negotiated `nack` for a receiving codec: LiveKit subscriber legs and HPD peers. Chrome's offer has none for Opus. |
| A repeated NACK for a packet was ignored within 100 ms of its resend | It is ignored within one round trip of the last resend (100 ms before a round trip is known) |
| A resend was rebuilt around the stored payload at egress | A resend on the media SSRC is byte for byte the original, including its transport values, protected again under the same SRTP index. An RTX packet (RFC 4588) is sent instead when RTX is negotiated; the connection answers an offered RTX format and never offers one for audio. |
| RTCP went out on the regular report timer | Early feedback follows RFC 4585 section 3.5.2, all RTCP shares one rate account, and NACK, PLI, and FIR go before congestion feedback. Reduced-size RTCP (RFC 5506) is used for early feedback only, with a fall back to compound packets when three NACK rounds get no answer. A receive-only leg sends an RFC 3611 RRTR and answers one with a DLRR. |
| The pacer's budget rate was 2 Mbit/s, used only by retransmissions | The pacing rate follows the bandwidth estimate, and audio's bytes count against it. An audio-only transport sends no padding or probe packets, and its audio timing is unchanged. |
| The Opus encoder ran at its configured bitrate | It follows the allocator's share of the estimate, between its minimum (6 kbit/s below 16 kHz, 12 kbit/s above) and its configured rate |
| A transport sent whatever the path would take | The circuit breaker can stop a transport. A SIP call ends with BYE `Reason: Q.850;cause=42` and the failure `media_congested`, also during a hold. A WebRTC call fails with `media_congested`. A LiveKit room rejoins on a new peer connection, never resumes, and waits at least the trip's triggering interval. |
| A peer that closed its DTLS association was noticed by consent expiry, up to 16 s later, unless data channels were on | The DTLS association is read from the handshake on, and a peer's `close_notify` or fatal alert ends a WebRTC call at once as a remote hang-up (`CallEnd.RemoteHungUp`, no failure) |

SIP descriptions are unchanged: plain RTP/AVP, no feedback, and no header extensions. LiveKit audio carries NACK and no congestion feedback, because LiveKit negotiates `transport-cc` for video only.

## Changed API

| Before | After |
| --- | --- |
| `RtpReceiverParameters.RemoteSsrcs` (a list of SSRCs) | `RemoteSources`, a list of `RtpRemoteSource(Ssrc, RtxSsrc, Rid)`. `WebRtcTransceiverNegotiation.RemoteSsrcs` became `RemoteSources` too. `RtpReceiver.RemoteSsrcs`, the SSRCs routed now, is unchanged. |
| `RtpPacerOptions.InitialRate` (2 Mbit/s) | Removed. The start rate is `RtpCongestionOptions.StartBitrate`, 300 kbit/s, bounded by what the senders asked of the allocator. Audio is unpaced, so it is unaffected. `MaxQueueTime` (2 s) is new. |
| `AudioStatistics(ReceivedPackets, DroppedPackets, LostPackets)` | Two trailing parameters, `long? AvailableBitrate` and `long? TargetBitrate`. Every construction site changes, a positional pattern included. |
| The metric `hpd.webrtc.unknown_ssrc.dropped` | `hpd.rtp.unknown_ssrc.dropped`. No other name keeps the old string. |
| `CallFailure` ended at `MediaNotSupported`; the signaling contract was 3.0.0; `@hpd/realtime-media-client` was 0.2.0 | `CallFailure.MediaCongested` (`media_congested`); contract 3.1.0 with 29 conformance fixtures, the new reason added without changing a path, an operation, or a shape; `@hpd/realtime-media-client` 0.2.1 |
| `RtpHeaderExtensionCapability.Standard` offered the audio level and the media identifier | It also offers the draft-01 transport sequence number, and answers (never offers) `transport-wide-cc-02` and `abs-send-time`. `RtpHeaderExtensionCapability.AnswerOnly` is new. |

Nothing is kept under the old names.

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `HPD-Media.Congestion`: `CongestionController`, `BitrateAllocator`, `RtcpCircuitBreaker`, `BandwidthState`, `BandwidthLimit`, `CircuitBreakerArming`, `CircuitBreakerReason`, `CircuitBreakerAction` | `HPD-Media.Congestion` | The bandwidth estimate, the allocator, and the breaker, as computation over injected time. The package references only `HPD-Media.Diagnostics`, and `HPD-Media.RtpTransport` references it. |
| `RtpTransportOptions.Congestion` (`RtpCongestionOptions`, `RtpCircuitBreakerOptions`), `RtpTransport.Bandwidth`, `BandwidthChanged`, `CircuitBreakerTrip`, `ReportIceRoundTrip`, `ReserveRtxSsrc`; `RtpBandwidthEstimate`, `RtpFeedbackMechanism`, `RtpCircuitBreakerTrip` | `HPD-Media.RtpTransport` | The estimate and what it rests on, the breaker's verdict, and the round trip of the selected ICE pair. |
| `RtpTransportAlert.CircuitBreaker`; `RtpTransportStatistics.PaddingPacketsSent`, `PaddingBytesSent`, `ProbeClustersSent`, `FeedbackPacketsSent`, `FeedbackPacketsReceived`, `FeedbackPacketsDropped`, `TransportFeedbackLate`, `ReducedSizeFallback`, `RtxPacketsReceived`, `PaddingPacketsReceived`, `RtxPacketsDropped` | `HPD-Media.RtpTransport` | The breaker's alert and the counters of feedback, padding, probes, and RTX. |
| `RtpSenderInit.Allocation` (`RtpAllocationParameters`), `RtpSender.Allocation`, `SetAllocationParameters`, `QueuedDuration`, `PacketOverheadBytes`, `RtxSsrc`; `RtpEncodingParameters.Priority` (`RtpPriority`) and `RtxSsrc`; `RtpSenderParameters.Rtx` (`RtpRtxParameters`); `RtpSenderAllocation`, `RtpEncodingAllocation` | `HPD-Media.RtpTransport` | What a sender asks of the allocator and what it gets, and RTX for a sender. |
| `RtpReceiver.RepairHorizon`, `RequestKeyFrame`, `RequestDecoderRefresh`, `KeyFrameReceived`, `KeyFrameNeeded`; `RtpIncomingPacket.IsRecovered`; `RtpReceiverStatistics.NacksSent`, `NackRequests`, `PictureLossIndicationsSent`, `FullIntraRequestsSent`, `RecoveredPackets`, `RecoveredDuplicatesDropped`; `RtpSenderStatistics.RtxPacketsSent`, `KeyFrameRequestsServed`, `KeyFrameRequestsCoalesced`; `RtpKeyFrameReason`, `RtpKeyFrameRequest` | `HPD-Media.RtpTransport` | Repair requests and key frame requests, and their counters. |
| `IRtpSenderObserver.BitrateAllocated` and `KeyFrameRequested`, with default bodies; `RtpRtcpFeedback` constants for each SDP token; `RtpHeaderExtensionKind`, `RtpHeaderExtension.Kind` and the URI constants | `HPD-Media.RtpTransport` | What a sender's owner hears, the feedback tokens, and the header extension registry. |
| `RtcpCongestionControlFeedbackReader` and `Writer` (RFC 8888); `RtcpExtendedReportReader` and `Writer` (RFC 3611 RRTR and DLRR) | `HPD-Media.Rtcp.Feedback`, `HPD-Media.Rtcp` | The wire forms of congestion control feedback and of the receive-only round trip. |
| `IAudioEncoderRateControl`, implemented by the Opus encoder | `HPD-Audio.Codecs`, `HPD-Audio.Codecs.Opus` | The rate an encoder follows from its allocation. |
| `WebRtcTransportOptions.Congestion` and `FeedbackMechanism` (`WebRtcFeedbackMechanism`); `WebRtcPeerConnection.AvailableOutgoingBitrate`, `DtlsTransportState` (`WebRtcDtlsTransportState`); `WebRtcPeerConnectionEventKind.RemoteClosed` and `CircuitBreakerStopped`, and `WebRtcPeerConnectionEvent.DtlsClose` and `CircuitBreakerTrip` | `HPD-Media.WebRTC` | The estimate and feedback choice of a connection, and the peer's DTLS close. |
| `LiveKitRoomConnection.Bandwidth` | `HPD-Media.LiveKit` | The room's peer connection's estimate, or null while it has no connected peer. |
| `CallFailure.MediaCongested`; `AudioStatistics.AvailableBitrate` and `TargetBitrate` | `HPD-Calls` | The breaker's failure, and the two bitrates of a call. A LiveKit call reports its room's. |
| The metrics `hpd.rtp.bandwidth.target`, `hpd.rtp.bandwidth.pacing`, `hpd.rtp.rtt`, `hpd.rtp.nack.sent`, `hpd.rtp.nack.received`, `hpd.rtp.rtx.sent`, `hpd.rtp.rtx.received`, `hpd.rtp.padding.bytes`, `hpd.rtp.probe.clusters`, `hpd.rtp.feedback.sent`, and `hpd.rtp.circuit_breaker.tripped`, and the events 7000 to 7049, 5852 to 5859, 5753, 5754, 5760, 5761, and 5064 | `HPD-Media.RtpTransport`, `HPD-Media.Congestion` | What the transport measures and what it decides. [Metrics And Events](/reference/metrics-and-events) lists the tags. |

## Departures From The Standards

HPD departs from a standard in four places on purpose: reduced-size congestion feedback sent alone (RFC 5506 section 4.2.1), the breaker armed on the first report on SIP (RFC 8083 section 4), libwebrtc's constants and burst in place of the GCC draft's, and feedback every 50 to 100 ms in place of every 30 ms for audio. [Feedback And Congestion Control](/guides/feedback-and-congestion-control#departures-from-the-standards) gives the reasons.

## Move Code Across

1. **Rename `RemoteSsrcs` where you build `RtpReceiverParameters`.** Give `RemoteSources = [new RtpRemoteSource(ssrc)]` in place of `RemoteSsrcs = [ssrc]`, and read `RemoteSources` on a transceiver's `Negotiation`.
2. **Drop `InitialRate` from `RtpPacerOptions`.** Set `RtpTransportOptions.Congestion` (or `WebRtcTransportOptions.Congestion`) with a `StartBitrate` when you need another start rate.
3. **Rename the metric** `hpd.webrtc.unknown_ssrc.dropped` to `hpd.rtp.unknown_ssrc.dropped` in dashboards and alerts.
4. **Add the two bitrates** where you construct or deconstruct `AudioStatistics`, or read its members by name, which needs no change.
5. **Handle `CallFailure.MediaCongested`** where you switch over every failure, and `media_congested` where a client switches over every `reason`. Update `@hpd/realtime-media-client` to 0.2.1 and regenerate clients from `hpd-realtime-media-v3.json`, now version 3.1.0.
6. **Expect a DTLS close to end the call at once.** A handler that waited out the consent timeout for a peer that closed its DTLS association sees `CallEnd.RemoteHungUp` immediately.
7. **Replace a peer connection whose breaker stopped.** Code that owns a `WebRtcPeerConnection` reads `WebRtcPeerConnectionEventKind.CircuitBreakerStopped` (with `CircuitBreakerTrip`) from `ReadEventAsync`, and builds a new connection no sooner than the trip's `TriggeringInterval`. A `WebRtcCall` and a `SipCall` fail with `MediaCongested`, and a LiveKit room rejoins by itself.

## Next

- [Feedback And Congestion Control](/guides/feedback-and-congestion-control): what each route negotiates, the circuit breaker, and the Opus rate.
- [RtpTransport](/reference/rtp-transport): the estimate, the allocator, the breaker, and repair, member by member.
- [Metrics And Events](/reference/metrics-and-events): the new instruments and event ids.
- [Realtime Media 3.0](/changelog/2026-12-20-realtime-media-3): the call model this release builds on.
