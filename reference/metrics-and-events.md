# Metrics And Events

Every metric instrument, span, log event, and health check the library reports. The log event tables are generated from the `[LoggerMessage]` attributes in the source.

| Instrument | Type | Unit | Tags | Recorded |
| --- | --- | --- | --- | --- |
| `hpd.calls.active` | UpDownCounter | `{call}` | `route`, `direction` | +1 when the host admits a call, -1 when it ends. |
| `hpd.calls.admitted` | Counter | `{call}` | `route`, `direction` | When the host admits a call. |
| `hpd.calls.refused` | Counter | `{call}` | `route`, `reason` | When a call is refused before admission. |
| `hpd.calls.ended` | Counter | `{call}` | `route`, `direction`, `end`, `failure` | When an admitted call ends. |
| `hpd.call.setup.duration` | Histogram | `s` | `route`, `direction`, `outcome` | When a call connects or fails, from its admission or dial. |
| `hpd.call.duration` | Histogram | `s` | `route`, `direction`, `end` | When a call closes, from its admission. |
| `hpd.call.audio.packets.lost` | Counter | `{packet}` | `route` | When a call ends, with the inbound packets it dropped. |
| `hpd.sip.trunk.registered` | ObservableGauge | `1` | `endpoint`, `trunk` | Observed: 1 while a registration trunk of a running endpoint is registered, else 0. |
| `hpd.sip.authentication.refused` | Counter | `{request}` | `endpoint`, `limited` | When an INVITE is refused for failed credentials or a rate-limited source. |
| `hpd.carrier.webhooks.rejected` | Counter | `{request}` | `carrier`, `reason` | When the carrier endpoint refuses a webhook or media socket. |
| `hpd.rtp.unknown_ssrc.dropped` | Counter | `{packet}` | none | When an `RtpTransport` drops authenticated RTP packets because no description, mapping, MID extension, or payload type named their SSRC within `UnknownSsrc.HoldTime`. |
| `hpd.rtp.pacer.queue_bytes` | UpDownCounter | `By` | `hpd.rtp.priority` | The bytes waiting in the pacer's retransmission, video, and padding queues of an `RtpTransport`; audio is never queued. |
| `hpd.rtp.pacer.dropped` | Counter | `{packet}` | `hpd.rtp.priority` | When the pacer drops packets because a class's queue is full, the oldest first. |
| `hpd.rtp.retransmitted` | Counter | `{packet}` | none | When an `RtpTransport` resends a packet for a generic NACK on the media SSRC. |
| `hpd.rtp.bandwidth.target` | Histogram | `bit/s` | none | The target bitrate of an `RtpTransport`, each time `BandwidthChanged` is raised. |
| `hpd.rtp.bandwidth.pacing` | Histogram | `bit/s` | none | The pacer's rate, each time `BandwidthChanged` is raised. |
| `hpd.rtp.rtt` | Histogram | `ms` | `hpd.rtp.rtt.source` | The round trip time the transport uses, when its value or its source changes. |
| `hpd.rtp.nack.sent` | Counter | `{packet}` | none | When an `RtpTransport` queues a generic NACK for its receivers' losses. |
| `hpd.rtp.nack.received` | Counter | `{packet}` | none | When a generic NACK names one of the transport's senders. |
| `hpd.rtp.rtx.sent` | Counter | `{packet}` | none | When an `RtpTransport` sends a packet on an RTX stream (RFC 4588). |
| `hpd.rtp.rtx.received` | Counter | `{packet}` | none | When an authenticated packet arrives on an RTX stream, repairs and padding alike. |
| `hpd.rtp.padding.bytes` | Counter | `By` | none | The bytes of padding and probe packets an `RtpTransport` sent. Zero on a transport with audio senders only. |
| `hpd.rtp.probe.clusters` | Counter | `{cluster}` | none | When the first packet of a probe cluster is sent. |
| `hpd.rtp.feedback.sent` | Counter | `{packet}` | `hpd.rtp.feedback` | When an `RtpTransport` sends a congestion feedback packet. |
| `hpd.rtp.circuit_breaker.tripped` | Counter | `{trip}` | `hpd.rtp.circuit_breaker.reason` | When the RFC 8083 circuit breaker cuts the send rate or stops the transport. |
| `hpd.webrtc.ice_tcp.pairs` | Counter | `{pair}` | `outcome` | When an ICE-TCP candidate pair settles: selected, failed to connect, failed its check, closed while checking, closed unused, or lost after selection. |
| `hpd.livekit.rooms` | UpDownCounter | `{room}` | `state` | +1 when a LiveKit room membership enters a state, -1 when it leaves it. |
| `hpd.livekit.reconnects` | Counter | `{attempt}` | `kind`, `outcome` | When an attempt to recover a lost LiveKit session ends. |
| `hpd.livekit.signal.rtt` | Histogram | `ms` | none | When a `pong_resp` answers a `ping_req` on the LiveKit signal connection. |
| `hpd.livekit.server.requests` | Counter | `{request}` | `method`, `outcome` | When a LiveKit server API call ends, after its retries. |
| `hpd.livekit.server.duration` | Histogram | `ms` | `method` | When a LiveKit server API call ends, with its duration including retries. |
| `hpd.livekit.data.messages` | Counter | `{message}` | `direction`, `channel` | When a LiveKit data packet is sent or received on a room's data channels. |
| `hpd.livekit.data.dropped` | Counter | `{message}` | `direction`, `channel`, `reason` | When LiveKit data packets are dropped, sent or received. |
| `hpd.sctp.retransmissions` | Counter | `{chunk}` | none | When an SCTP association retransmits DATA chunks. |
| `hpd.sctp.data.dropped` | Counter | `{message}` | `reason` | When an SCTP association drops data channel messages. |

## The Meter

Every instrument is on the meter `HPD.RealtimeMedia` (`CallDiagnostics.MeterName`). With an `IMeterFactory` (hosting passes the app's), the meter comes from it; without one, a process-wide meter is used. `CallMetrics.Get(meterFactory)` returns the host's instruments, and `CallDiagnostics.GetMeter(meterFactory)` the meter, for code that adds its own. The `hpd.rtp.*` instruments come from `RtpTransportOptions.MeterFactory` (for a peer connection, `WebRtcPeerConnectionOptions.MeterFactory`), and `hpd.webrtc.ice_tcp.pairs` from `WebRtcPeerConnectionOptions.MeterFactory`, the LiveKit instruments from `LiveKitOptions.MeterFactory` (or `LiveKitRoomOptions.MeterFactory` and `LiveKitServerOptions.MeterFactory`), and the SCTP instruments from `SctpAssociationOptions.MeterFactory`; each uses the process-wide meter when its factory is null, so a listener on the meter name `HPD.RealtimeMedia` sees them either way.

## The hpd.rtp Instruments

The `hpd.rtp.*` instruments describe the RTP transport under every WebRTC, SIP, and LiveKit call. There is no observable gauge among them: a callback gauge on the shared meter would root every transport for the life of the process. Every value is recorded where it changes, and recording allocates nothing.

- **The bandwidth histograms** record `RtpBandwidthEstimate.TargetBitrate` and `PacingBitrate` each time `RtpTransport.BandwidthChanged` is raised: when the state, the limit, or the feedback mechanism changed, or the target moved by 5% (at least 1 kbit/s). A transport records its start values first, before any feedback.
- **`hpd.rtp.rtt`** records the transport's ranked round trip time in milliseconds: the sender report round trip, else the ICE round trip, else the RFC 3611 round trip, else the 100 ms default. A source counts for 10 s after its last sample.
- **The repair counters** count messages and packets, not bytes. `hpd.rtp.nack.sent` counts the NACK messages a transport queued, and `hpd.rtp.retransmitted` and `hpd.rtp.rtx.sent` its two kinds of resend.
- **`hpd.rtp.padding.bytes` and `hpd.rtp.probe.clusters`** stay at zero on a transport that carries audio only, which never pads or probes.
- **`hpd.rtp.feedback.sent`** counts congestion feedback packets by the mechanism in use.
- **`hpd.rtp.circuit_breaker.tripped`** counts a cut and a stop each, with the breaker that tripped.

The histograms advise these bucket boundaries:

| Instrument | Boundaries, in seconds |
| --- | --- |
| `hpd.call.setup.duration` | 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120 |
| `hpd.call.duration` | 1, 5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200 |

## The hpd.video Instruments

A [video pipeline](/reference/video-pipeline) records these on the same meter, from `VideoPipelineOptions.MeterFactory`.

| Instrument | Type | Unit | Tags | Recorded |
| --- | --- | --- | --- | --- |
| `hpd.video.frames` | Counter | `{frame}` | `hpd.video.direction`, `hpd.video.outcome` | Frames received, decoded, rendered, and dropped; captured, encoded, sent, and dropped. |
| `hpd.video.keyframe.requests` | Counter | `{request}` | `hpd.video.direction`, `hpd.video.keyframe.reason` | Picture loss indications a receiving pipeline sends, and keyframe requests a sending one is told of. |
| `hpd.video.freeze.duration` | Histogram | `ms` | none | The length of each freeze of the delivered video. |
| `hpd.video.decode.duration` | Histogram | `ms` | none | The time of each decode call. |
| `hpd.video.encode.duration` | Histogram | `ms` | none | The time of each encode, up to its frame. |

## Tag Values

Tags hold bounded values only; call ids, numbers, and addresses never appear in them.

| Tag | Values |
| --- | --- |
| `route` | The call's `Route`: `webrtc`, a carrier name such as `twilio`, `sip:` and a trunk name, `sip`, or a LiveKit route's `RouteName` (`livekit` by default). Trunk and route names come from configuration. |
| `direction` | `inbound` or `outbound`. |
| `end` | `hung_up`, `remote_hung_up`, `failed`, `handler_faulted`, `host_stopped`, `rejected`, `transferred`. |
| `failure` | `none`, or the failure's wire name, such as `remote_busy` or `no_answer`; [Failure Reasons](/reference/failure-reasons) lists them. |
| `outcome` | `connected`, the failure's wire name, or `closed` for a call that ended before connecting without a failure. |
| `reason` on `hpd.calls.refused` | `host_full`, `trunk_limit`, `auth`, `no_trunk`, `rejected`, `invalid_stream`, `caller_not_allowed`, `no_media_ports` (`CallRefusalReasons`). |
| `reason` on `hpd.carrier.webhooks.rejected` | `invalid_signature`, `invalid_token`, `invalid_media_signature`, `call_mismatch`, `no_start`, `busy`, `rejected`. |
| `endpoint` | The SIP endpoint's `Name`. |
| `trunk` | The trunk's `Name`. |
| `limited` | `true` when the source was over its authentication limit, `false` for failed credentials. |
| `carrier` | The carrier's name, such as `twilio`. |
| `hpd.rtp.priority` | `audio`, `retransmission`, `video`, `padding`. |
| `hpd.rtp.rtt.source` | `sr_rr` (sender and receiver reports), `ice` (the selected pair's connectivity checks), `xr` (RFC 3611 RRTR and DLRR), `default` (no sample: 100 ms). |
| `hpd.rtp.feedback` | `transport_cc`, `transport_cc_v2`, `ccfb` (RFC 8888). |
| `hpd.rtp.circuit_breaker.reason` | `rtcp_timeout`, `media_timeout`, `congestion`. |
| `hpd.video.direction` | `receive`, `send`. |
| `hpd.video.outcome` | `received`, `decoded`, `rendered`, `dropped` on the receive side; `captured`, `encoded`, `sent`, `dropped` on the send side. |
| `hpd.video.keyframe.reason` | Receiving: `stream_start`, `missing_packets`, `missing_reference`, `unknown_parameter_set`, `broken_frame`, `buffer_cleared`, `repair_overflow`, `decode_failure`, `decoder_behind`, `application`, `stalled`. Sending: `picture_loss`, `full_intra_request`. |
| `outcome` on `hpd.webrtc.ice_tcp.pairs` | `selected`, `connect_failed`, `check_failed`, `closed`, `unused`, `lost`. |
| `state` on `hpd.livekit.rooms` | `connecting`, `connected`, `reconnecting`. |
| `kind` on `hpd.livekit.reconnects` | `resume`, `rejoin`. |
| `outcome` on `hpd.livekit.reconnects` | `success`, `failure`, or `timeout` when the recovery gave up after `ReconnectTimeout`. |
| `method` | The LiveKit server API method, such as `RoomService/CreateRoom` or `SIP/CreateSIPParticipant`. |
| `outcome` on `hpd.livekit.server.requests` | `ok`, `canceled`, or the Twirp error code, such as `not_found` or `unavailable`. |
| `direction` on `hpd.livekit.data.messages` and `hpd.livekit.data.dropped` | `sent`, `received`. |
| `channel` on `hpd.livekit.data.messages` and `hpd.livekit.data.dropped` | `reliable`, `lossy`. |
| `reason` on `hpd.livekit.data.dropped` | `send_buffer_full`, `unavailable` (a lossy send with the channel not open or the session being recovered), `receive_queue_full`, `duplicate`, `not_addressed`, `malformed`, `unsupported`, `rejoin`. |
| `reason` on `hpd.sctp.data.dropped` | `no_channel`, `receive_queue_full`, `send_buffer_full`, `abandoned`, `too_large`, `unsupported_ppid`. |

## The Call Setup Span

| Member | Value |
| --- | --- |
| Activity source | `HPD.RealtimeMedia` (`CallDiagnostics.ActivitySourceName`) |
| Name | `call.setup` (`CallDiagnostics.CallSetupActivityName`), kind `Internal` |
| Runs | From the host's admission of the call (after a dial, its admission) until it connects or fails |
| Tags | `hpd.call.id`, `hpd.call.route`, `hpd.call.direction`, and at the end `hpd.call.outcome` (the `outcome` values above) |
| Status | `Ok` when connected, `Error` with the outcome otherwise |
| Context | `Call.SetupActivityContext`, for links from the application's own spans |

The span never becomes the parent of what runs after the admission.

## LiveKit Spans

Every span is on the activity source `HPD.RealtimeMedia`, kind `Client`.

| Name | Runs | Tags |
| --- | --- | --- |
| `livekit.join` | From opening the signal connection until the join response is processed, or the join fails | `server.address`, then `livekit.room`, `livekit.room.sid`, `livekit.participant.sid` |
| `livekit.resume` | One resume attempt: reconnecting the signal connection until the ICE restart settled, or the attempt failed | `server.address`, `livekit.room`, `livekit.room.sid`, `livekit.participant.sid`, `livekit.reconnect.attempt` |
| `livekit.rejoin` | One full rejoin attempt: a new signal and peer connection until the tracks are published again, or the attempt failed | The same as `livekit.resume`; `livekit.participant.sid` is the new id on success |
| `livekit.server` | One server API call with all its attempts; display name `livekit.server {method}` | `rpc.system` (`twirp`), `rpc.service`, `rpc.method`, `server.address`, `livekit.room` when the call names a room |
| `livekit.publish` | Publishing a call's track until the server published it | `hpd.call.id`, `hpd.call.route`, `livekit.room`, `livekit.track.cid`, then `livekit.track.sid` |
| `livekit.dial` | Placing a call through LiveKit SIP until it is answered or ends | `hpd.call.id`, `hpd.call.route`, `livekit.room`, `livekit.sip.trunk_id`, `livekit.participant.identity`, `livekit.sip.call_id`, and `livekit.dial.outcome`: `answered`, `hung_up`, `no_answer`, `busy`, `unreachable`, `canceled`, another failure's name, or the Twirp code of a refused request |

`livekit.publish` and `livekit.dial` link to the call's `call.setup` span instead of becoming its children. A failed span has status `Error`.

## Log Scopes

| Scope | Keys | Around |
| --- | --- | --- |
| The host's call scope | `CallId`, `Route`, `Direction` | Each call's handler and the host's messages about it |
| A WebRTC call's scope | `CallId`, `Route` | The call's own messages from its media and signaling work |
| A LiveKit call's scope | `CallId`, `Route`, `Direction` | The call's own messages, such as its track, transfer, and dial lines |
| A LiveKit room's scope | `Room`, `RoomSid` | The room's messages in `HPD.Calls.LiveKit.LiveKitRoom`, and the room client's in `HPD.Media.LiveKit.LiveKitRoomConnection` (written `Room {Room} ({RoomSid})`) |

## Event Id Ranges

| Ids | Package | Categories |
| --- | --- | --- |
| 1000-1199 | `HPD-Calls` | `HPD.Calls.CallHost` |
| 2000-2999 | `HPD-Media.Sip` | `HPD.Media.Sip.SipStack`, `SipLimiter`, `SipRegistration`, `SipOptionsPinger`, `SipUdpTransport`, `SipTlsTransport`, `SipTransactionLayer`, `SipDialogLayer`, `SipDialog`, `SipSerialExecutor`, `SipInviteSession`, `SipReliableProvisionals`, `SipSessionTimer`, `SipRefer`, `SipTrace` (each prefixed `HPD.Media.Sip.`) |
| 3000-3299 | `HPD-Calls.Sip` | `HPD.Calls.Sip.SipEndpoint`, `HPD.Calls.Sip.SipCall` |
| 4000-4199 | `HPD-Calls.Carriers` | `HPD.Calls.Carriers.CarrierCallEndpoint`, `HPD.Calls.Carriers.CarrierCall` |
| 4200-4399 | `HPD-Calls.Carriers.Twilio` | `HPD.Calls.Carriers.Twilio.TwilioCarrier` |
| 5000-5199 | `HPD-Calls.WebRTC`, `HPD-Media.WebRTC` | `HPD.Calls.WebRTC.WebRtcCallEndpoint`, `HPD.Calls.WebRTC.WebRtcCall`, `HPD.Media.WebRTC.FullIceDatagramPathFactory` |
| 5200-5399 | `HPD-Audio.Rtp` | `HPD.Audio.Rtp.AudioPipeline` |
| 5400-5499 | `HPD-Media.LiveKit` | `HPD.Media.LiveKit.LiveKitSignalClient`, `HPD.Media.LiveKit.LiveKitRoomConnection`, `HPD.Media.LiveKit.LiveKitServerClient` |
| 5500-5599 | `HPD-Calls.LiveKit` | `HPD.Calls.LiveKit.LiveKitRoom` |
| 5600-5699 | `HPD-Media.Sctp` | `HPD.Media.Sctp.SctpAssociation` |
| 5700-5709 | `HPD-Media.WebRTC` (TURN over TCP and TLS) | `HPD.Media.WebRTC.FullIceDatagramPathFactory` |
| 5710-5737, 5750-5799 | `HPD-Media.WebRTC` (peer connection; 5753 and 5754 the DTLS association, 5760 congestion feedback, 5761 the circuit breaker's stop) | `HPD.Media.WebRTC.WebRtcPeerConnection` |
| 5738-5749 | `HPD-Media.WebRTC` (ICE-TCP) | `HPD.Media.WebRTC.FullIceDatagramPathFactory` |
| 5800-5899 | `HPD-Media.RtpTransport` (5852-5899 repair, RTX, and the circuit breaker) | `HPD.Media.RtpTransport.RtpTransport`, `HPD.Media.RtpTransport.RtpDemultiplexer` |
| 6000-6099 | `HPD-RealtimeMedia.Hosting` | `HPD.RealtimeMedia.Hosting.Calls` |
| 6100-6199 | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore.CarrierRoutes` |
| 7000-7049 | `HPD-Media.Congestion` | `HPD.Media.Congestion.CongestionController`, `HPD.Media.Congestion.BitrateAllocator`, `HPD.Media.Congestion.RtcpCircuitBreaker` |
| 7200-7299 | `HPD-Video.Pipeline` | `HPD.Video.Pipeline.VideoPipeline` |
| 7300-7349 | `HPD-Video.Codecs.Vpx` | `HPD.Video.Codecs.Vpx` |
| 7350-7399 | `HPD-Video.Codecs.OpenH264` | the `ILogger` you pass |

Every id is unique across the packages. Phone numbers, URIs, and caller identities appear at Information only when `LogCallerIdentity` is set, and otherwise only at Debug and below. Passwords, digest responses, tokens, auth tokens, keys, signatures, the LiveKit API secret, TURN credentials, and data channel payloads never appear. LiveKit participant identities and track ids do appear: they are not secrets.

## Log Events

The placeholders in braces are the structured values of each message. "Set by caller" marks an event whose level depends on `LogCallerIdentity`: Information when it is set, Debug otherwise.

### HPD-Calls

Ids 1000 to 1008, 9 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 1000 | `CallAdmitted` | Information | Call {CallId} admitted on route {Route} ({Direction}). |
| 1001 | `CallConnected` | Information | Call {CallId} on route {Route} connected after {SetupMilliseconds:F0} ms. |
| 1002 | `CallEnded` | Information | Call {CallId} on route {Route} ended: {End} after {DurationSeconds:F1} s. |
| 1003 | `CallEndedWithFailure` | Information | Call {CallId} on route {Route} ended: {End} ({Failure}) after {DurationSeconds:F1} s. |
| 1004 | `HandlerFailed` | Error | The handler for call {CallId} on route {Route} failed. |
| 1005 | `CallRefused` | Warning | Call {CallId} refused: the host already runs {MaxCalls} calls. |
| 1006 | `CallEndedCallbackFailed` | Warning | The CallEnded callback for call {CallId} failed. |
| 1007 | `HandlerFailedCallbackFailed` | Warning | The HandlerFailed callback for call {CallId} failed. |
| 1008 | `HandlerScopeDisposeFailed` | Warning | Disposing a call handler's scope failed. |

### HPD-Media.Sip

Ids 2000 to 2901, 67 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 2000 | `SipDialogHandlerFailed` | Warning | A SIP dialog handler failed. |
| 2001 | `SipRequestDispatchFailed` | Warning | Dispatching a SIP {Method} request (Call-ID {CallId}) failed; it is answered 500 unless already answered. |
| 2002 | `SipRequestHandlerFailed` | Warning | The SIP {Method} handler failed (Call-ID {CallId}); the request is answered 500 unless already answered. |
| 2003 | `SipResponseBuildFailed` | Warning | Building a SIP {StatusCode} response to {Method} (Call-ID {CallId}) failed. |
| 2004 | `SipStrayResponseAckFailed` | Warning | Acknowledging and ending a stray 2xx response (Call-ID {CallId}) failed. |
| 2005 | `SipResponseUndeliverable` | Warning | A response to SIP {Method} (Call-ID {CallId}) could not be delivered ({Failure}). |
| 2006 | `SipSessionWorkFailed` | Warning | Detached work of a SIP INVITE session failed. |
| 2007 | `SipInviteHandlerFailed` | Warning | The SIP INVITE handler failed (Call-ID {CallId}); the INVITE is answered 500 unless already answered. |
| 2010 | `SipRateLimitReached` | Warning | SIP rate limit reached for {RemoteAddress} ({LimitKind}); further hits from this source are counted silently for one minute. |
| 2030 | `SipStackStarted` | Debug | SIP stack started on {Listeners}. |
| 2031 | `SipStackStopping` | Debug | SIP stack stopping: {Registrations} registrations, {Sessions} sessions, {InFlightHandlers} handlers in flight. |
| 2100 | `SipRegistrationKeepAliveFailed` | Warning | SIP registration at {Domain}: the keep-alive to {RemoteEndPoint} failed ({Failure}); re-registering. |
| 2101 | `SipRegistrationFaulted` | Warning | SIP registration at {Domain} failed unexpectedly. |
| 2102 | `SipUnregistrationFailed` | Warning | SIP unregistration at {Domain} failed. |
| 2103 | `SipRegistrationFailingRepeatedly` | Warning | SIP registration at {Domain} has failed {FailureCount} times in a row (last status {StatusCode}); retrying in {RetryDelay}. |
| 2104 | `SipRegistrationKeepAliveNotStarted` | Warning | SIP registration at {Domain}: the keep-alive could not start. |
| 2110 | `SipRegistrationRetryScheduled` | Debug | SIP registration of {AddressOfRecord} failed with {StatusCode} ({FailureCount} in a row); retrying in {RetryDelay}. |
| 2111 | `SipRegistered` | Debug | SIP registration of {AddressOfRecord} accepted; the registrar granted {Granted}. |
| 2150 | `SipPeerDown` | Warning | SIP peer {Peer} is down: {FailureThreshold} OPTIONS pings failed in a row. |
| 2151 | `SipPeerHealthChanged` | Debug | SIP peer {Target} is now {Health}. |
| 2200 | `SipUdpMessageHandlerFailed` | Warning | SIP UDP listener {ListenerId}: the message handler failed; the listener keeps receiving. |
| 2201 | `SipTlsInboundHandshakeFailed` | Warning | SIP TLS listener {ListenerId}: the handshake with {RemoteEndPoint} failed. |
| 2202 | `SipTlsCertificateRejected` | Warning | SIP TLS: the certificate of {RemoteEndPoint} does not validate for '{TlsHost}'. |
| 2203 | `SipTlsOutboundHandshakeFailed` | Warning | SIP TLS: the handshake with {RemoteEndPoint} ('{TlsHost}') failed. |
| 2300 | `SipReceivedMessageDropped` | Error | A received SIP message was dropped because handling it failed. |
| 2301 | `SipUnmatchedResponseHandlerFailed` | Warning | The SIP transaction user failed on an unmatched {StatusCode} response (Call-ID {CallId}). |
| 2302 | `SipByeWatcherFailed` | Warning | A SIP BYE watcher failed (Call-ID {CallId}). |
| 2303 | `SipRequestUserFailed` | Warning | The SIP transaction user failed on a {Method} request (Call-ID {CallId}). |
| 2304 | `SipAckUserFailed` | Warning | The SIP transaction user failed on an ACK (Call-ID {CallId}). |
| 2305 | `SipCancelCallbackFailed` | Warning | A callback of a cancelled SIP INVITE failed (Call-ID {CallId}). |
| 2306 | `SipServerFailureUserFailed` | Warning | The SIP transaction user failed on a {Method} server transaction failure ({Failure}, Call-ID {CallId}). |
| 2310 | `SipTransactionTimedOut` | Debug | SIP {Method} transaction timed out (timer {Timer}, {Retransmissions} retransmissions, Call-ID {CallId}). |
| 2400 | `SipDialogResponseSendFailed` | Warning | Sending a SIP {StatusCode} response to {Method} (Call-ID {CallId}) failed. |
| 2401 | `SipForkOverDialogLimit` | Warning | SIP dialog set {CallId}: the dialog limit is reached; a forked {StatusCode} response is ignored. |
| 2402 | `SipDialogSetMalformedRecordRoute` | Warning | SIP dialog set {CallId}: a malformed Record-Route in a {StatusCode} response is ignored. |
| 2410 | `SipDialogMalformedRecordRoute` | Warning | SIP dialog {DialogId}: a malformed Record-Route in a {StatusCode} response is ignored. |
| 2411 | `SipAbandonedResponseFailed` | Warning | SIP dialog {DialogId}: applying the response of an abandoned request failed. |
| 2412 | `SipInsecureTargetRefreshIgnored` | Warning | SIP dialog {DialogId}: a non-SIPS Contact in a target refresh of a secure dialog is ignored. |
| 2420 | `SipExecutorWorkItemFailed` | Error | A SIP serial executor work item failed; the executor goes on with the next item. |
| 2421 | `SipExecutorExceptionHandlerFailed` | Error | The exception handler of a SIP serial executor failed. |
| 2500 | `SipSessionFault` | Error | A SIP INVITE session failed. |
| 2501 | `SipSessionDirectResponseFailed` | Warning | Sending a SIP {StatusCode} response to an INVITE (Call-ID {CallId}) failed. |
| 2502 | `SipSessionEventAfterEnd` | Warning | SIP INVITE session {CallId}: a {EventType} event was written after the session ended. |
| 2503 | `SipSessionUnusableBody` | Warning | SIP INVITE session {CallId}: an unusable body ({ContentType}) in a {StatusCode} response is ignored. |
| 2504 | `SipSessionAnswerRejected` | Warning | SIP INVITE session {CallId}: the description handler rejected the answer from fork {RemoteTag}: {Reason} |
| 2505 | `SipSessionAuthenticationFailed` | Warning | SIP INVITE session {CallId}: digest authentication for realm \"{Realm}\" failed ({Reason}, last status {StatusCode}). |
| 2506 | `SipSessionByeFailed` | Warning | SIP INVITE session {CallId}: the BYE failed. |
| 2510 | `SipSessionInviteChallenged` | Debug | SIP INVITE session {CallId}: the INVITE got {StatusCode}; retrying with digest credentials. |
| 2511 | `SipSessionInviteRetryScheduled` | Debug | SIP INVITE session {CallId}: the INVITE is sent again in {Delay}. |
| 2600 | `SipReliableProvisionalInvalidRSeq` | Warning | SIP session {CallId}: a reliable {StatusCode} without a valid RSeq is ignored. |
| 2601 | `SipReliableProvisionalMissingToTag` | Warning | SIP session {CallId}: a reliable {StatusCode} without a To tag is ignored. |
| 2602 | `SipReliableProvisionalOutOfOrder` | Warning | SIP session {CallId}: a reliable {StatusCode} out of order is ignored (expected RSeq {ExpectedRSeq}, got {RSeq}). |
| 2603 | `SipReliableProvisionalQueuedSendFailed` | Warning | SIP session {CallId}: a queued reliable provisional response could not be sent. |
| 2604 | `SipReliableProvisionalRetransmitFailed` | Warning | SIP session {CallId}: retransmitting a reliable provisional response failed. |
| 2605 | `SipReliableProvisionalNotAcknowledged` | Warning | SIP session {DialogId}: no PRACK for a reliable {StatusCode}. |
| 2606 | `SipPrackRejected` | Warning | SIP session {DialogId}: the PRACK for RSeq {RSeq} got {StatusCode}. |
| 2607 | `SipReliableProvisionalEndFailed` | Warning | SIP session: ending after a reliable provisional response failure failed. |
| 2650 | `SipSessionTimerMissingMinSE` | Warning | SIP session {CallId}: a 422 without Min-SE; the request is not retried (RFC 4028 section 6). |
| 2651 | `SipSessionTimerMalformedSessionExpires` | Warning | SIP session {CallId}: a malformed Session-Expires in a {StatusCode} response is ignored. |
| 2652 | `SipSessionExpired` | Warning | SIP session {DialogId}: the session timer expired ({Negotiation}); ending the session. |
| 2653 | `SipSessionTimerEndFailed` | Warning | SIP session: ending an expired session failed. |
| 2654 | `SipSessionRefreshRejected` | Warning | SIP session {DialogId}: the session refresh was rejected with {StatusCode}; the session ends at its expiration unless refreshed. |
| 2700 | `SipReferNotifyNotSipfrag` | Warning | SIP REFER {DialogId} id={SubscriptionId}: the NOTIFY body is not a sipfrag status line. |
| 2701 | `SipReferNotifyFailed` | Warning | SIP REFER {DialogId} id={SubscriptionId}: the NOTIFY failed; the subscription ends. |
| 2702 | `SipReferNotifyRejected` | Warning | SIP REFER {DialogId} id={SubscriptionId}: the NOTIFY got {StatusCode}; the subscription ends (RFC 6665 section 4.2.2). |
| 2900 | `SipMessage` | Trace | SIP {Direction} {Protocol} {RemoteEndPoint} (local {LocalEndPoint}, connection {ConnectionId}, error {Error}):\n{SipMessage} |
| 2901 | `SipTraceHandlerFailed` | Warning | The SIP trace handler failed; further failures are not reported. |

### HPD-Calls.Sip

Ids 3000 to 3255, 40 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 3000 | `SipEndpointStarted` | Information | SIP endpoint {Endpoint} started. Listeners: {Listeners}. Media: {Media}. Trunks: {Trunks}. Limits: {Limits}. |
| 3001 | `SipEndpointStopped` | Information | SIP endpoint {Endpoint} stopped. |
| 3010 | `SipEndpointCallsEndedUncleanly` | Warning | SIP endpoint {Endpoint}: ending its calls at shutdown did not finish cleanly. |
| 3011 | `SipEndpointShutdownStepFailed` | Warning | SIP endpoint {Endpoint}: {Step} failed at shutdown. |
| 3050 | `SipNoPublicAddress` | Warning | SIP endpoint {Endpoint}: {Where} is a wildcard or private address, trunk {Trunk} is on the public internet, and no public address is set. Calls will connect without audio; set PublicAddress. |
| 3051 | `SipPrivateAdvertisedAddress` | Warning | SIP endpoint {Endpoint}: the advertised media address {AdvertisedAddress} of {Owner} is private, carrier-grade NAT, or link-local, while trunk {Trunk} is on the public internet. Calls will connect without audio; set PublicAddress or AdvertisedAddress to the public address. |
| 3052 | `SipOpenToAnyCaller` | Warning | SIP endpoint {Endpoint}: AcceptCallsWithoutTrunk is on and the {Protocol} listener on {EndPoint} is not loopback. Anyone who reaches the port can call. |
| 3053 | `SipNoMediaPortRange` | Warning | SIP endpoint {Endpoint}: the media of {Owner} binds a wildcard address with no port range. Firewalls need a fixed range; set Ports. |
| 3054 | `SipTrunkTransportNotListening` | Warning | SIP endpoint {Endpoint}: trunk {Trunk} uses {Transport}, but no {Transport} listener is configured. Requests the trunk sends over {Transport} have nowhere to arrive, and responses over a connection the endpoint opened are lost when it closes. |
| 3060 | `SipRingNeedsAdmittedHandlerStart` | Error | SIP endpoint {Endpoint}: the incoming call decision returned Ring, but the host starts handlers only once a call connects (HandlerStart = Connected), so nothing could answer the ringing call. The INVITE (SIP Call-ID {SipCallId}) is refused with 500. Set CallHostOptions.HandlerStart to Admitted to ring calls and answer them from the handler, or return Answer. |
| 3061 | `SipRingNeedsAdmittedHandlerStartAgain` | Debug | SIP endpoint {Endpoint}: another Ring decision under HandlerStart = Connected; the INVITE (SIP Call-ID {SipCallId}) is refused with 500. |
| 3100 | `SipTrunkRegistered` | Information | SIP endpoint {Endpoint}: trunk {Trunk} registered. |
| 3101 | `SipTrunkUnregistered` | Information | SIP endpoint {Endpoint}: trunk {Trunk} unregistered. |
| 3102 | `SipTrunkRegistrationFailed` | Warning | SIP endpoint {Endpoint}: trunk {Trunk} did not register ({StatusCode}); retrying with backoff. |
| 3103 | `SipTrunkRegistrationLost` | Warning | SIP endpoint {Endpoint}: trunk {Trunk} lost its registration ({StatusCode}); retrying with backoff. |
| 3150 | `SipIncomingCallAdmitted` | Set by caller | SIP endpoint {Endpoint}: incoming call {CallId} (SIP Call-ID {SipCallId}) from {Caller} to {Called} on {Route}. |
| 3151 | `SipIncomingCallRefused` | Debug | SIP endpoint {Endpoint}: an INVITE (SIP Call-ID {SipCallId}) from {RemoteEndPoint} is refused with {StatusCode}. |
| 3152 | `SipIncomingCallDecisionTimedOut` | Warning | SIP endpoint {Endpoint}: the incoming call decision took longer than {DecisionTimeout}; the INVITE is answered 500. |
| 3153 | `SipIncomingCallDecisionFailed` | Warning | SIP endpoint {Endpoint}: the incoming call decision failed; the INVITE is answered 500. |
| 3154 | `SipMediaPortsExhausted` | Warning | SIP endpoint {Endpoint}: no media port is free; an incoming call is refused with 503. |
| 3155 | `SipSourceOverAuthenticationLimit` | Warning | SIP endpoint {Endpoint}: {RemoteAddress} is over its authentication limit ({MaxFailures} in {Window}); it gets 403 without a challenge. Further hits from it are counted silently for one minute. |
| 3156 | `SipIncomingCallDecided` | Debug | SIP endpoint {Endpoint}: the incoming call (SIP Call-ID {SipCallId}) is decided {Decision}. |
| 3157 | `SipIncomingCallAuthenticationRefused` | Debug | SIP endpoint {Endpoint}: an INVITE from {RemoteAddress} failed authentication ({Verification}). |
| 3200 | `SipOutboundCallPlaced` | Set by caller | SIP endpoint {Endpoint}: placing call {CallId} (SIP Call-ID {SipCallId}) from {Caller} to {Called} on {Route}. |
| 3201 | `SipOutboundCallRefused` | Debug | SIP endpoint {Endpoint}: a call on {Route} is refused before it is sent ({Reason}). |
| 3202 | `SipDigitsAfterAnswerFailed` | Warning | SIP endpoint {Endpoint}: sending digits after answer on call {CallId} failed. |
| 3210 | `SipReferRefused` | Warning | SIP endpoint {Endpoint}: a REFER on call {CallId} names a target the endpoint cannot call; it is refused with 400. |
| 3211 | `SipTransferCallNotPlaced` | Warning | SIP endpoint {Endpoint}: the new call of a transfer of call {CallId} could not be placed. |
| 3212 | `SipTransferFailed` | Warning | SIP endpoint {Endpoint}: the transfer of call {CallId} failed. |
| 3213 | `SipTransferDecisionFailed` | Warning | SIP endpoint {Endpoint}: the transfer decision for call {CallId} failed or took too long; the REFER is answered 500. |
| 3214 | `SipTransferAccepted` | Debug | SIP endpoint {Endpoint}: a transfer of call {CallId} is accepted; placing the new call. |
| 3215 | `SipReferRefusedDetail` | Debug | SIP endpoint {Endpoint}: why the REFER on call {CallId} was refused. |
| 3220 | `SipCallOperationFailed` | Debug | SIP endpoint {Endpoint}: {Operation} of call {CallId} failed. |
| 3221 | `SipCallEndedUncleanly` | Warning | SIP endpoint {Endpoint}: call {CallId} did not end cleanly. |
| 3250 | `SipCallSessionDisposeFailed` | Warning | SIP call {CallId}: disposing the session failed. |
| 3251 | `SipCallEventLoopFailed` | Error | SIP call {CallId}: the session event loop failed; the call is hung up. |
| 3252 | `SipCallRekeyThrottled` | Warning | SIP call {CallId}: SRTP keys expired again within {MinRekeyInterval} of the last rekey; not re-INVITEing again yet. |
| 3253 | `SipCallMediaReleaseFailed` | Warning | SIP call: releasing its media ports failed. |
| 3254 | `SipCallEarlyAnswerFailed` | Warning | SIP call {CallId}: completing the early answer failed. |
| 3255 | `SipCallMediaWorkFailed` | Warning | SIP call {CallId}: media work failed. |

### HPD-Calls.Carriers

Ids 4000 to 4102, 25 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 4000 | `CarrierEndpointCreated` | Information | Carrier endpoint serving {Carriers} under {Path}, public base {PublicBaseUrl}. |
| 4001 | `CarrierNoTokenKey` | Warning | No carrier TokenKey is set, so stream tokens are signed with a random key of this process: with several instances, a media socket that reaches another instance than its webhook is refused. Set the same TokenKey on every instance. |
| 4002 | `CarrierNoPublicBaseUrl` | Warning | No carrier PublicBaseUrl is set, so webhook signatures are checked against the URL each request arrived with: behind a proxy or tunnel that terminates TLS they fail. Set PublicBaseUrl, or restore the forwarded scheme and host; dialing needs PublicBaseUrl. |
| 4003 | `CarrierEndpointStopped` | Information | Carrier endpoint stopped; {CallCount} calls ended. |
| 4010 | `CarrierRequestRejected` | Warning | A request from carrier {Carrier} was refused: {Reason} (call {CallId}). |
| 4011 | `CarrierCallRefusedBusy` | Warning | Call {CallId} from carrier {Carrier} was refused: the host is full. |
| 4012 | `CarrierCallRejectedByApplication` | Debug | Call {CallId} from carrier {Carrier} was rejected by the application's answer. |
| 4013 | `CarrierWebhookAnswered` | Debug | Call {CallId} on carrier {Carrier} ({Direction}) from {From} to {To} connected to a media stream. |
| 4014 | `CarrierCallIdentity` | Information | Call {CallId} on carrier {Carrier} is from {From} to {To}. |
| 4020 | `CarrierStreamAttached` | Debug | The media stream of dialed call {CallId} on carrier {Carrier} started; the call is connected. |
| 4021 | `CarrierStreamForEndedCall` | Information | A media stream started for dialed call {CallId} on carrier {Carrier} after the call ended; the stream was closed. |
| 4022 | `CarrierStreamFormatMismatch` | Warning | The media stream of dialed call {CallId} on carrier {Carrier} is {Encoding} at {SampleRate} Hz with {ChannelCount} channels, which the call cannot carry; the call failed. |
| 4023 | `CarrierRefusedCallHangUpFailed` | Warning | Ending refused call {CallId} through the carrier {Carrier} failed. |
| 4024 | `CarrierRefusedCallHangUpRefused` | Warning | The carrier {Carrier} did not confirm ending refused call {CallId}. |
| 4025 | `CarrierDuplicateStream` | Warning | A second media stream started for call {CallId} on carrier {Carrier}; it was closed. |
| 4030 | `CarrierCallDialed` | Debug | Call {CallId} placed through carrier {Carrier} to {To}; it may ring for {RingingSeconds} s. |
| 4031 | `CarrierDialedCallFailed` | Information | Dialed call {CallId} on carrier {Carrier} ended before it was answered: {Failure}. |
| 4032 | `CarrierDialedCallEndedWithoutStream` | Information | The carrier {Carrier} ended dialed call {CallId} before its media stream started. |
| 4033 | `CarrierDialedCallTimedOut` | Information | Dialed call {CallId} on carrier {Carrier} had neither a media stream nor an outcome in time; it is cancelled. |
| 4034 | `CarrierDialRefusedBusy` | Warning | A call through carrier {Carrier} was not placed: the host already runs {MaxCalls} calls. |
| 4035 | `CarrierDialedCallNotAdmitted` | Warning | Call {CallId} placed through carrier {Carrier} was not admitted; it is ended at the carrier. |
| 4036 | `CarrierEarlyOutcomeKept` | Debug | An outcome for call {CallId} on carrier {Carrier} arrived before its dial finished; it is kept until then. |
| 4100 | `CarrierHangUpFailed` | Warning | Ending call {CallId} through the carrier {Carrier} failed. |
| 4101 | `CarrierHangUpRefused` | Warning | The carrier {Carrier} did not confirm ending call {CallId}; it refused or could not be reached. |
| 4102 | `CarrierStreamStopped` | Debug | The carrier stopped the media stream of call {CallId}. |

### HPD-Calls.Carriers.Twilio

Ids 4200 to 4207, 8 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 4200 | `TwilioCallStatusCallbackFailed` | Warning | The CallStatusChanged callback for Twilio call {CallSid} failed. |
| 4201 | `TwilioHangUpRefused` | Warning | Twilio refused to end call {CallSid}: HTTP {HttpStatus}, error code {TwilioErrorCode}. |
| 4202 | `TwilioHangUpFailed` | Warning | Ending Twilio call {CallSid} failed. |
| 4203 | `TwilioHangUpRetry` | Debug | Ending Twilio call {CallSid} failed on Twilio's side or in transport; retrying once. |
| 4204 | `TwilioCallPlaced` | Debug | Twilio created call {CallSid} to {To} ({Status}). |
| 4205 | `TwilioDialRefused` | Warning | Twilio did not create a call: HTTP {HttpStatus}, error code {TwilioErrorCode}. |
| 4206 | `TwilioCallStatusReceived` | Debug | Twilio reported call {CallSid} {Status}. |
| 4207 | `TwilioCallEnded` | Debug | Twilio ended call {CallSid} ({Status}). |

### HPD-Calls.WebRTC

Ids 5000 to 5064, 25 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5000 | `WebRtcOfferAnswered` | Debug | WebRTC offer answered: call {CallId} admitted. |
| 5001 | `WebRtcCallerIdentified` | Debug | WebRTC call {CallId} is from {Caller}. |
| 5002 | `WebRtcCallRestarted` | Information | WebRTC call {CallId} restarted by its client (restart_pc): the old call ended and a new one takes its id. |
| 5003 | `WebRtcOfferRenegotiated` | Debug | WebRTC call {CallId}: a new offer renegotiated the running call. |
| 5004 | `WebRtcOfferRefused` | Debug | WebRTC offer for {CallId} refused: {Failure}. |
| 5005 | `WebRtcOfferAfterStop` | Debug | WebRTC offer refused: the endpoint is stopped. |
| 5007 | `WebRtcHangUpReceived` | Debug | WebRTC call {CallId}: the client hung up. |
| 5008 | `WebRtcEndpointStopped` | Information | WebRTC endpoint stopped; {CallCount} running calls ended. |
| 5009 | `WebRtcCallAdmittedAfterStop` | Debug | WebRTC call {CallId} finished setting up after the endpoint stopped; it is ended. |
| 5050 | `WebRtcCandidatesGathered` | Debug | WebRTC call {CallId}: gathered {HostCount} host, {ServerReflexiveCount} server-reflexive, and {RelayCount} relay candidates in {ElapsedMilliseconds:F0} ms. |
| 5051 | `WebRtcGatheringTimedOut` | Debug | WebRTC call {CallId}: candidate gathering ran past {Timeout}; the description carries the {Count} candidates found. |
| 5052 | `WebRtcIceConnected` | Debug | WebRTC call {CallId}: ICE connected from {LocalEndPoint} to {RemoteEndPoint}. |
| 5053 | `WebRtcIceFailed` | Debug | WebRTC call {CallId}: ICE found no working candidate pair. |
| 5054 | `WebRtcDtlsFailed` | Warning | WebRTC call {CallId}: the DTLS-SRTP handshake failed ({Failure}). |
| 5055 | `WebRtcMediaStarted` | Debug | WebRTC call {CallId}: DTLS-SRTP keyed as the DTLS {Role}; media started. |
| 5056 | `WebRtcPathDegraded` | Debug | WebRTC call {CallId}: ICE consent checks are failing; the call is disconnected until they recover. |
| 5057 | `WebRtcPathRecovered` | Debug | WebRTC call {CallId}: ICE consent recovered. |
| 5058 | `WebRtcConsentExpired` | Debug | WebRTC call {CallId}: ICE consent expired; the call fails. |
| 5059 | `WebRtcIceRestartStarted` | Information | WebRTC call {CallId}: the peer restarted ICE; media stays on the old path until the new one connects. |
| 5060 | `WebRtcIceRestartCompleted` | Debug | WebRTC call {CallId}: the ICE restart moved the call to a new path. |
| 5061 | `WebRtcIceRestartFailed` | Warning | WebRTC call {CallId}: the ICE restart found no working path; the call stays on its old path while consent holds. |
| 5062 | `WebRtcRenegotiated` | Debug | WebRTC call {CallId}: renegotiated (receiving {CanReceive}, sending {CanSend}). |
| 5063 | `WebRtcAnswerApplied` | Debug | WebRTC call {CallId}: negotiated audio (receiving {CanReceive}, sending {CanSend}); connecting. |
| 5064 | `WebRtcCallCircuitBreakerStopped` | Warning | WebRTC call {CallId}: the circuit breaker stopped the media; the call fails. |

### HPD-Media.WebRTC

Ids 5150 to 5157 and 5700 to 5706, 15 events, all in the category `HPD.Media.WebRTC.FullIceDatagramPathFactory`. Ids 5150 to 5157 report candidate gathering; ids 5700 to 5706 report TURN relays over TCP and TLS and relays that are removed. Servers appear as scheme, host, and port; TURN user names and credentials never appear.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5150 | `IceServerUnresolved` | Warning | The ICE server {Server} could not be resolved; no candidate comes from it. |
| 5151 | `IceServerWrongFamily` | Warning | The ICE server {Server} has no {AddressFamily} address, the family of the ICE socket; it is skipped. |
| 5152 | `IceServerReflexiveGathered` | Debug | The STUN server {Server} mapped the ICE socket to {MappedEndPoint}. |
| 5153 | `IceTurnAllocated` | Debug | The TURN server {Server} allocated the relay {RelayEndPoint}. |
| 5154 | `IceServerRefused` | Warning | The ICE server {Server} answered with an error; for a TURN server, check its credentials. |
| 5155 | `IceServersUnanswered` | Warning | Candidate gathering ended after {ElapsedMilliseconds:F0} ms without an answer from {Servers}; it goes on with {GatheredCount} server candidates besides its host candidates. |
| 5156 | `IceTurnServerWithoutCredentials` | Warning | The TURN server {Server} has no username or credential; it is skipped. |
| 5157 | `IceServerFailed` | Warning | Querying the ICE server {Server} failed; gathering goes on without it. |
| 5700 | `TurnStreamRelayAllocated` | Debug | The TURN server {Server} allocated the relay {RelayEndPoint} over {Transport}. |
| 5701 | `TurnStreamConnectFailed` | Warning | Connecting to the TURN server {Server} over {Transport} failed ({Reason}); no relay comes from it. |
| 5702 | `TurnTlsAuthenticationFailed` | Warning | The TLS handshake with the TURN server {Server} failed; check its certificate, or trust a private CA with TurnTlsOptions.RemoteCertificateValidation. |
| 5703 | `TurnStreamRelayRefused` | Warning | The TURN server {Server} refused an allocation over {Transport}; check its credentials. |
| 5704 | `TurnStreamConnectionLost` | Warning | The {Transport} connection to the TURN server {Server} was lost ({Reason}); its relay {RelayEndPoint} and its candidate are removed. |
| 5705 | `TurnRelayExpired` | Warning | The relay {RelayEndPoint} on the TURN server {Server}, used by the selected pair, expired after its refreshes failed; its candidate is removed. |
| 5706 | `TurnUnusedRelayExpired` | Debug | The relay {RelayEndPoint} on the TURN server {Server}, which no selected pair uses, expired; its candidate is removed. |

`{Transport}` is `Udp`, `Tcp`, or `Tls`, the `IceServerTransport` between the call and the TURN server. Event 5702 carries the TLS exception.

### HPD-Media.WebRTC Peer Connection

Ids 5710 to 5726, 5730 to 5737, 5750 to 5754, 5760, and 5761, 32 events, all in the category `HPD.Media.WebRTC.WebRtcPeerConnection`: transceivers, offers and answers, glare and negotiation requests, ICE connection and restarts, DTLS, consent, ICE server changes, ignored remote candidates, rejected remote descriptions, the data channel association, the peer's close of the DTLS association, the congestion feedback negotiated for the bundle, and the circuit breaker's stop. Nothing is logged per packet. The events about unknown SSRCs are the transport's (events 5820 to 5822, below): an unknown SSRC is logged once when its first packet is held and once per expiry sweep when its packets are dropped. ICE passwords, TURN credentials, certificates, fingerprints, and keys never appear; addresses appear only at Debug.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5710 | `WebRtcTransceiverAdded` | Debug | Peer connection: transceiver {Mid} added ({Direction}, local SSRC {LocalSsrc}). |
| 5711 | `WebRtcTransceiverStopped` | Debug | Peer connection: transceiver {Mid} stopped; its m-line is rejected from the next description on. |
| 5712 | `WebRtcRemoteTransceiverOffered` | Debug | Peer connection: the remote offer adds audio m-line {Mid}; it is answered {Direction} unless accepted (common codec: {Acceptable}). |
| 5713 | `WebRtcOfferCreated` | Debug | Peer connection: offer {OfferId} created with {SectionCount} m-lines (ICE restart: {IceRestart}). |
| 5714 | `WebRtcPeerAnswerApplied` | Debug | Peer connection: the answer to offer {OfferId} is applied (media generation {Generation}). |
| 5715 | `WebRtcAnswerIgnored` | Debug | Peer connection: an answer to offer {OfferId} is ignored ({Status}); the latest offer is {LatestOfferId}. |
| 5716 | `WebRtcRemoteOfferApplied` | Debug | Peer connection: a remote offer with {SectionCount} m-lines is applied (ICE restart: {IceRestart}). |
| 5717 | `WebRtcAnswerCreated` | Debug | Peer connection: answer created (media generation {Generation}, {AcceptedCount} audio m-lines accepted). |
| 5718 | `WebRtcRemoteOfferGlare` | Debug | Peer connection: a remote offer collided with local offer {OfferId}; {Outcome}. |
| 5719 | `WebRtcNegotiationNeeded` | Debug | Peer connection: negotiation needed ({PendingRequests} requests coalesced). |
| 5720 | `WebRtcPeerIceConnected` | Debug | Peer connection: ICE connected from {LocalEndPoint} to {RemoteEndPoint} as the {Role} agent. |
| 5721 | `WebRtcDtlsConnected` | Debug | Peer connection: DTLS connected as the {Role} with {Profile}; SRTP keyed for every stream. |
| 5722 | `WebRtcPeerDtlsFailed` | Warning | Peer connection: DTLS failed as the {Role}: {Reason} |
| 5723 | `WebRtcPeerIceFailed` | Debug | Peer connection: ICE found no working candidate pair. |
| 5724 | `WebRtcPeerIceRestartStarted` | Information | Peer connection: ICE restart started by the {Initiator} side; media stays on the old path until the new one is selected. |
| 5725 | `WebRtcPeerIceRestartCompleted` | Debug | Peer connection: the ICE restart selected {RemoteEndPoint}; media moved to the new path. |
| 5726 | `WebRtcPeerIceRestartFailed` | Warning | Peer connection: the ICE restart found no working path; media stays on the old path while its consent holds. |
| 5730 | `WebRtcRemoteSsrcMapped` | Debug | Peer connection: remote SSRC {Ssrc} mapped to m-line {Mid} by signaling. |
| 5731 | `WebRtcPeerConsentDegraded` | Debug | Peer connection: ICE consent checks are failing; disconnected until they recover. |
| 5732 | `WebRtcPeerConsentRecovered` | Debug | Peer connection: ICE consent recovered. |
| 5733 | `WebRtcPeerConsentExpired` | Debug | Peer connection: ICE consent expired; the connection failed. |
| 5734 | `WebRtcPeerConnectionClosed` | Debug | Peer connection closed: {TransceiverCount} transceivers, {DroppedUnknown} RTP packets of unknown SSRCs dropped, {Retransmitted} packets retransmitted (RTP transport counters). |
| 5735 | `WebRtcRemoteCandidateIgnored` | Debug | Peer connection: a remote candidate is ignored ({Reason}). |
| 5736 | `WebRtcIceServersReplaced` | Information | Peer connection: ICE servers replaced ({ServerCount} servers); the next ICE restart gathers from them. |
| 5737 | `WebRtcRemoteCandidatesIgnored` | Debug | Peer connection: {Count} candidate lines of the remote description are ignored (a transport or TCP type this side does not pair, TCP with ICE-TCP off, or they do not parse); the rest applies. |
| 5750 | `WebRtcSctpStarted` | Debug | Peer connection: the data channel section is negotiated; SCTP starts over DTLS (local port {LocalPort}, remote port {RemotePort}, the peer accepts messages up to {RemoteMaxMessageSize} bytes). |
| 5751 | `WebRtcDataChannelsUnavailable` | Warning | Peer connection: data channels are unavailable: {Reason}. |
| 5752 | `WebRtcDescriptionRejected` | Debug | Peer connection: a remote description is invalid and is not applied: {Reason} |
| 5753 | `WebRtcDtlsRemoteClosed` | Information | Peer connection: the peer ended the DTLS association ({CloseKind}: {Reason}); the DTLS transport is closed. |
| 5754 | `WebRtcDtlsDrainFaulted` | Debug | Peer connection: reading the DTLS association stopped on an error and the association is not watched further. |
| 5760 | `WebRtcCongestionMechanismNegotiated` | Debug | WebRTC: congestion feedback negotiated for the bundle: {Mechanism}. |
| 5761 | `WebRtcCircuitBreakerStopped` | Warning | Peer connection: the circuit breaker stopped the RTP transport ({Reason}, triggering interval {IntervalMilliseconds} ms); the connection carries no media any more. |

`{Role}` in events 5721 and 5722 is the `DtlsRole`, `Client` or `Server`; in event 5720 it is the `IceRole`. `{Initiator}` in event 5724 is `local` for `CreateOfferAsync(iceRestart: true)` and `remote` for a peer's restart offer. Events 5722, 5723, and 5726 carry the exception. `{Reason}` in event 5735 says why one trickled candidate is ignored: it does not parse, it belongs to a retired ICE generation, it is a `tcp active` or `tcp so` candidate (this side only opens TCP connections), or it is a TCP candidate while ICE-TCP is disabled or the relay-only policy is on. Event 5737 counts the `a=candidate` lines of one applied remote description that were ignored for the same reasons. Event 5750 is written when the data channel section is negotiated and SCTP starts; event 5751 when data channels are on but cannot run, such as a DTLS provider that does not keep the association open for application data. Event 5752 is written when a remote description is invalid and is not applied (RFC 9429 sections 5.10 and 5.11, RFC 9143 sections 9.1.1 and 12); `{Reason}` names the rule it breaks.

### HPD-Audio.Rtp

Ids 5200, 5202, 5206, 5207, 5300, and 5301, 6 events, in the category `HPD.Audio.Rtp.AudioPipeline`. Ids 5200 to 5299 report the pipeline's lifecycle and renegotiated media; ids 5300 to 5399 report its media pipeline. Nothing is logged per packet: event 5300 is written once per resynchronization. What the pipeline's session logged about the path, the remote address, keys, and the media timeout is the transport's, below.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5200 | `AudioPipelineStarted` | Debug | Audio pipeline started (receiving {CanReceive}, sending {CanSend}, {ReceiverCount} receivers). |
| 5202 | `AudioPipelineStopped` | Debug | Audio pipeline stopped: {ReceivedPackets} RTP packets received, {DroppedPackets} dropped. |
| 5206 | `AudioPipelineMediaMapUpdated` | Debug | Audio pipeline: renegotiated media applied (receiving {CanReceive}, sending {CanSend}). |
| 5207 | `AudioPipelineMediaMapRejected` | Debug | Audio pipeline: renegotiated media changes the sending codec; it needs a new pipeline. |
| 5300 | `AudioPipelineStreamResynchronized` | Debug | Audio pipeline: the remote stream restarted its sequence numbers or timestamps on the same SSRC; the jitter buffer resynchronized ({Resyncs} so far). |
| 5301 | `AudioPipelinePacingFailed` | Warning | Audio pipeline: sending scheduled audio failed; it is tried again with the next tick. |

### HPD-Media.RtpTransport

Ids 5800 to 5859, 31 events, in the categories `HPD.Media.RtpTransport.RtpTransport` and `HPD.Media.RtpTransport.RtpDemultiplexer`: the transport's lifecycle, its path and remote address, keys, senders and receivers, the parameters applied to them, unknown SSRCs, BYE, omitted header extension elements, pacer drops, the reduced-size RTCP fallback, a callback that threw, RTX association, drops, and collisions, and the circuit breaker's cut, stop, and resume. Nothing is logged per packet.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5800 | `RtpTransportStarted` | Debug | RTP transport started on {LocalEndPoint} (keyed {Keyed}). |
| 5801 | `RtpTransportStopped` | Debug | RTP transport stopped: {ReceivedPackets} RTP packets received, {SentPackets} sent, {ReceivedRtcpPackets} RTCP received, {SentRtcpPackets} RTCP sent. |
| 5802 | `RtpTransportPathReplaced` | Debug | RTP transport moved to a new path from {LocalEndPoint} to {RemoteEndPoint}. |
| 5803 | `RtpTransportPathReplaceFailed` | Debug | RTP transport: connecting a new path failed; the old path stays in use. |
| 5804 | `RtpTransportRemoteChanged` | Debug | RTP transport: the {Stream} remote changed from {OldRemote} to {NewRemote} ({Reason}). |
| 5805 | `RtpTransportKeysUpdated` | Debug | RTP transport switched to new SRTP keys (generation {Generation}). |
| 5806 | `RtpTransportMediaTimeout` | Warning | RTP transport: no RTP arrived for {Timeout}; the peer is presumably gone. |
| 5807 | `RtpTransportKeyExpired` | Warning | RTP transport: an SRTP master key reached its lifetime; new keys must be exchanged. |
| 5808 | `RtpTransportPathSendFailed` | Debug | RTP transport: sending on the path failed ({Reason}); packets are dropped and counted until a send succeeds. |
| 5809 | `RtpTransportSendBeforeKeys` | Debug | RTP transport: packets are sent before keys exist; they are dropped and counted until the first keying. |
| 5810 | `RtpTransportSenderAdded` | Debug | RTP transport: added a {Kind} sender with SSRC {Ssrc}. |
| 5811 | `RtpTransportReceiverAdded` | Debug | RTP transport: added a {Kind} receiver. |
| 5812 | `RtpTransportSenderRemoved` | Debug | RTP transport: removed the sender with SSRC {Ssrc}. |
| 5813 | `RtpTransportSsrcReplaced` | Debug | RTP transport: a sender moved from SSRC {OldSsrc} to {NewSsrc} (RFC 9429 section 5.11). |
| 5814 | `RtpTransportParametersApplied` | Debug | RTP transport: negotiated parameters applied ({Extensions} header extensions, {Senders} senders, {Receivers} receivers). |
| 5820 | `RtpUnknownSsrcHeld` | Debug | RTP of SSRC {Ssrc} (payload type {PayloadType}) arrived before anything named it; held for a description or mapping. |
| 5821 | `RtpUnknownSsrcDropped` | Debug | {Count} RTP packets of SSRC {Ssrc} were dropped: nothing named the SSRC in time. |
| 5822 | `RtpHeldReplayed` | Debug | {Count} held RTP packets of SSRC {Ssrc} were routed to mid {Mid}. |
| 5823 | `RtpUnknownMidDiscarded` | Debug | RTP of SSRC {Ssrc} names a media identifier no section has; its packets are discarded (RFC 9143 section 9.2). |
| 5830 | `RtcpByeSent` | Debug | RTP transport sent the closing RTCP BYE for {Count} SSRCs. |
| 5831 | `RtcpSourceLimit` | Debug | RTP transport: a remote source was not tracked; the limit of {Limit} sources is reached. |
| 5850 | `RtpExtensionElementOmitted` | Debug | RTP transport: a header extension element needs the two-byte form, which extmap-allow-mixed did not negotiate; it is left out (RFC 8285 section 6). |
| 5851 | `RtpPacerDropped` | Warning | RTP transport: the pacer's {Priority} queue was full; {Count} packets were dropped. |
| 5852 | `RtcpReducedSizeFallback` | Warning | Reduced-size RTCP ended for this session: three NACK rounds got no retransmission while the peer showed it hears our RTCP (RFC 5506 section 4.2.1); early feedback goes out as compound packets. |
| 5853 | `RtpCallbackFailed` | Warning | RTP transport: the {Callback} callback threw {ExceptionType}; the transport carries on. |
| 5854 | `RtxPacketDropped` | Debug | RTP transport: an RTX packet was dropped (a payload of one byte, no RTX payload type, no original stream to associate it with, or a duplicate); counted in the statistics, logged once. |
| 5855 | `RtxAssociated` | Debug | RTP transport: RTX SSRC {RtxSsrc} repairs media SSRC {MediaSsrc} (RFC 4588 section 5.3). |
| 5856 | `RtxSsrcCollision` | Debug | RTP transport: a peer used our RTX SSRC {OldSsrc}; the RTX stream moved to {NewSsrc} and the media stream is unchanged (RFC 4588 section 4). |
| 5857 | `RtpCircuitBreakerStopped` | Warning | RTP transport: the circuit breaker ({Reason}) stopped RTP (RFC 8083); a restart on the same 5-tuple waits at least {TriggeringInterval}. |
| 5858 | `RtpCircuitBreakerCut` | Warning | RTP transport: the circuit breaker ({Reason}) cut the send rate to {ReducedBitrate} bit/s and paused the non-audio encodings (RFC 8083 section 4.3). |
| 5859 | `RtpCircuitBreakerResumed` | Debug | RTP transport: the reduced rate resolved the congestion; the circuit breaker's cut is lifted. |

### HPD-Media.Congestion

Ids 7000 to 7022, 9 events, in the categories `HPD.Media.Congestion.CongestionController`, `HPD.Media.Congestion.BitrateAllocator`, and `HPD.Media.Congestion.RtcpCircuitBreaker`: the bandwidth controller's state changes and route changes, a loss and a return of congestion feedback, the allocator pausing and resuming senders, and the circuit breaker arming, tripping, and recovering. Each is written once per change, never per packet or per feedback. The transport that owns them gives them its logger factory (`RtpTransportOptions.LoggerFactory`).

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 7000 | `CongestionStateChanged` | Debug | Congestion controller: state {State}, limit {Limit}, target {TargetBitrate} bit/s. |
| 7001 | `CongestionRouteChanged` | Debug | Congestion controller: the network route changed; the estimate restarts at {StartBitrate} bit/s. |
| 7002 | `CongestionFeedbackLost` | Debug | Congestion controller: no congestion feedback for {Silence} while sending; the target is held at {TargetBitrate} bit/s. |
| 7003 | `CongestionFeedbackHalved` | Debug | Congestion controller: no congestion feedback for {Silence}; the target halves to {TargetBitrate} bit/s. |
| 7004 | `CongestionFeedbackResumed` | Debug | Congestion controller: congestion feedback resumed at target {TargetBitrate} bit/s. |
| 7010 | `AllocatorPausedChanged` | Debug | Bitrate allocator: {Paused} of {Senders} senders are paused at target {TargetBitrate} bit/s. |
| 7020 | `CircuitBreakerTripped` | Warning | RTP circuit breaker tripped ({Reason}): {Action}; a restart on the same path should wait {RestartDelay}. |
| 7021 | `CircuitBreakerRecovered` | Debug | RTP circuit breaker: the reduced rate resolved the congestion; normal sending resumes. |
| 7022 | `CircuitBreakerArmed` | Debug | RTP circuit breaker armed ({Arming}). |

### HPD-Media.WebRTC ICE-TCP

Ids 5738 to 5748, 11 events, in the category `HPD.Media.WebRTC.FullIceDatagramPathFactory`, the ICE factory's own: the active candidate, each TCP connection a check opens, the selected connection, and back-pressure. Nothing is logged per frame: back-pressure is logged once when it starts (event 5745) and once when it ends (event 5746).

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5738 | `IceTcpCandidateOffered` | Debug | ICE-TCP: the active host candidate {Address} (port 9, RFC 6544) is offered; checks open connections from it to the peer's passive candidates. |
| 5739 | `IceTcpConnectFailed` | Debug | ICE-TCP: connecting to {RemoteEndPoint} failed ({Reason}); the pair failed. |
| 5740 | `IceTcpConnected` | Debug | ICE-TCP: connected from {LocalEndPoint} to {RemoteEndPoint}; checks run over it with RFC 4571 framing. |
| 5741 | `IceTcpPairSelected` | Information | ICE-TCP: the TCP pair {LocalEndPoint} -> {RemoteEndPoint} is selected; STUN, DTLS and media go over it, framed per RFC 4571. |
| 5742 | `IceTcpConnectionClosedWhileChecking` | Debug | ICE-TCP: the connection to {RemoteEndPoint} closed while ICE was checking ({Reason}); the pair failed. |
| 5743 | `IceTcpSelectedConnectionLost` | Warning | ICE-TCP: the selected connection to {RemoteEndPoint} was lost ({Reason}); consent on the pair is lost. |
| 5744 | `IceTcpOutOfSync` | Warning | ICE-TCP: {RemoteEndPoint} sent a frame that is not STUN, DTLS, RTP or RTCP; the stream is out of sync and the connection is closed. |
| 5745 | `IceTcpBackpressure` | Warning | ICE-TCP: the connection to {RemoteEndPoint} is not draining; outbound RTP and RTCP packets are dropped until it does. |
| 5746 | `IceTcpBackpressureRelieved` | Information | ICE-TCP: the connection to {RemoteEndPoint} drains again; {Dropped} outbound packets were dropped meanwhile. |
| 5747 | `IceTcpSelectedConnectionClosed` | Debug | ICE-TCP: the selected connection to {RemoteEndPoint} closed: {Sent} frames sent, {Dropped} outbound packets dropped on backpressure. |
| 5748 | `IceTcpExcludedByRelayOnly` | Debug | ICE-TCP is enabled, but the relay-only policy excludes it: no TCP candidate is offered or paired. |

### HPD-Media.LiveKit

Ids 5400 to 5499, in three categories: `HPD.Media.LiveKit.LiveKitSignalClient` (5400 to 5408: the signal connection, join failures, keepalive), `HPD.Media.LiveKit.LiveKitRoomConnection` (5420 to 5495: the membership, negotiation, tracks, permissions, data channels, participants, recovery), and `HPD.Media.LiveKit.LiveKitServerClient` (5496 to 5499: the server API). Room lines run inside the scope `Room {Room} ({RoomSid})`. Tokens, the API secret, TURN credentials, and data payloads never appear; identities and track ids do.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5400 | `LiveKitSignalConnecting` | Debug | LiveKit: connecting the signal connection to {Endpoint} (join request {JoinRequestBytes} bytes, compressed: {Compressed}). |
| 5401 | `LiveKitSignalConnected` | Debug | LiveKit: signal connection to {Endpoint} open; waiting for the join response. |
| 5402 | `LiveKitJoinFailed` | Warning | LiveKit: joining through {Endpoint} failed ({Failure}, HTTP {StatusCode}): {Reason} |
| 5403 | `LiveKitSignalClosed` | Information | LiveKit: the signal connection closed ({Reason}): {Detail} |
| 5404 | `LiveKitSignalProtocolError` | Warning | LiveKit: signal protocol error ({Reason}); the connection is closed: {Detail} |
| 5405 | `LiveKitPingTimeout` | Warning | LiveKit: no pong within {TimeoutSeconds} s; the signal connection is lost. |
| 5406 | `LiveKitKeepaliveStarted` | Debug | LiveKit: keepalive every {IntervalSeconds} s, timeout {TimeoutSeconds} s. |
| 5407 | `LiveKitSignalWriteFailed` | Debug | LiveKit: a {Request} request could not be written; the signal connection is closed. |
| 5408 | `LiveKitDroppedBeforeReconnect` | Debug | LiveKit: a {Message} message arrived before the reconnect response; dropped. |
| 5420 | `LiveKitJoined` | Information | LiveKit: joined room {Room} ({RoomSid}) as {Identity} ({ParticipantSid}); {OtherCount} other participants, server {ServerVersion} protocol {ServerProtocol}. |
| 5421 | `LiveKitLeaving` | Information | LiveKit: leaving the room. |
| 5422 | `LiveKitDisconnected` | Information | LiveKit: the room membership ended ({Kind}, server reason {Reason}): {Detail} |
| 5423 | `LiveKitServerLeave` | Information | LiveKit: the server asks to leave (action {Action}, reason {Reason}, can reconnect: {CanReconnect}). |
| 5424 | `LiveKitTokenRefreshed` | Debug | LiveKit: the server sent a refreshed token; it is kept for the next connection. |
| 5425 | `LiveKitEventsDropped` | Warning | LiveKit: the room event queue is full; {Dropped} events dropped so far. Read events faster or resynchronize from the snapshot. |
| 5426 | `LiveKitMediaState` | Debug | LiveKit: peer connection {State}. |
| 5427 | `LiveKitMediaFailed` | Warning | LiveKit: the peer connection failed ({Failure}): {Detail} |
| 5428 | `LiveKitIceServerSkipped` | Warning | LiveKit: an ICE server URL from the join response is skipped: {Reason} |
| 5429 | `LiveKitUnexpectedSignal` | Debug | LiveKit: signal message {Message} is not handled by this client and is ignored. |
| 5430 | `LiveKitRequestFailed` | Warning | LiveKit: the server refused a {Request} request ({Reason}): {Detail} |
| 5431 | `LiveKitSelectionFailed` | Warning | LiveKit: the audio subscription selector threw for {Identity}; the participant is treated as not selected. |
| 5432 | `LiveKitMetadataUpdateRequested` | Debug | LiveKit: updating this participant (request {RequestId}, {Attributes} attributes). |
| 5440 | `LiveKitOfferSent` | Debug | LiveKit: offer {OfferId} sent ({Transceivers} audio m-lines). |
| 5441 | `LiveKitAnswerApplied` | Debug | LiveKit: answer {OfferId} applied; {Mapped} m-lines carry remote tracks. |
| 5442 | `LiveKitAnswerIgnored` | Debug | LiveKit: answer {OfferId} ignored ({Status}). |
| 5443 | `LiveKitNegotiationFailed` | Warning | LiveKit: negotiation failed: {Detail} |
| 5444 | `LiveKitMediaSectionsRequired` | Debug | LiveKit: the server asks for {Audios} audio and {Videos} video receive sections; re-offering. |
| 5445 | `LiveKitVideoSectionsIgnored` | Warning | LiveKit: the server asks for {Videos} video receive sections; video subscription is not enabled, so none are added. |
| 5446 | `LiveKitRemoteOfferAnswered` | Debug | LiveKit: the server offered ({OfferId}); answered. |
| 5447 | `LiveKitRemoteCandidateRejected` | Debug | LiveKit: a trickled candidate is ignored: {Reason} |
| 5455 | `LiveKitSubscriptionUpdated` | Debug | LiveKit: {Action} {Count} audio tracks. |
| 5456 | `LiveKitRemoteTrackMapped` | Debug | LiveKit: track {TrackSid} of {Identity} arrives on m-line {Mid}. |
| 5457 | `LiveKitRemoteTrackUnmapped` | Debug | LiveKit: track {TrackSid} of {Identity} left m-line {Mid} ({Reason}). |
| 5458 | `LiveKitSubscriptionFailed` | Warning | LiveKit: subscribing to track {TrackSid} failed ({Error}). |
| 5459 | `LiveKitEncryptedTrackRefused` | Warning | LiveKit: track {TrackSid} of {Identity} is end-to-end encrypted ({Encryption}); it is not subscribed. |
| 5460 | `LiveKitPublishRequested` | Debug | LiveKit: publishing audio track {Cid} ({Name}). |
| 5461 | `LiveKitPublished` | Information | LiveKit: audio track {Cid} published as {TrackSid} on m-line {Mid}. |
| 5462 | `LiveKitPublishFailed` | Warning | LiveKit: publishing audio track {Cid} failed: {Detail} |
| 5463 | `LiveKitUnpublished` | Information | LiveKit: audio track {TrackSid} ({Cid}) unpublished (by the server: {ByServer}). |
| 5464 | `LiveKitTrackMuted` | Debug | LiveKit: audio track {TrackSid} muted: {Muted} (by the server: {ByServer}). |
| 5465 | `LiveKitPermissionsSent` | Debug | LiveKit: subscription permissions sent (all participants: {AllParticipants}, {Entries} entries). |
| 5466 | `LiveKitPermissionChanged` | Debug | LiveKit: permission to subscribe to track {TrackSid} is now {Allowed}. |
| 5467 | `LiveKitDataChannelOpen` | Debug | LiveKit: data channel {Label} (stream {StreamId}) is open; the server accepts messages up to {MaxMessageBytes} bytes (0: no limit). |
| 5468 | `LiveKitDataChannelClosed` | Warning | LiveKit: data channel {Label} closed while the membership lasts ({Reason}); the room is rejoined for fresh channels. |
| 5469 | `LiveKitDataReplayed` | Information | LiveKit: replayed {Packets} reliable data packet(s) above sequence {LastMessageSeq} after the session was recovered. |
| 5470 | `LiveKitDataReplayFailed` | Warning | LiveKit: replaying reliable data stopped after {Sent} of {Packets} packet(s): {Reason} |
| 5471 | `LiveKitDataFreshChannels` | Information | LiveKit: the full rejoin opens fresh data channels; {Queued} queued reliable packet(s) go out on them, {Forgotten} sent before the session was lost may not have reached the server. |
| 5472 | `LiveKitDataDropped` | Debug | LiveKit: {Count} {Direction} data packet(s) dropped so far ({Reason}). |
| 5473 | `LiveKitDataMalformed` | Warning | LiveKit: a data packet on {Channel} could not be decoded ({Count} so far): {Detail} |
| 5474 | `LiveKitDataUnsupported` | Debug | LiveKit: data packets of kind {Kind} are not supported and are ignored (reported once per kind). |
| 5475 | `LiveKitDataOldServer` | Warning | LiveKit: the server speaks protocol {Protocol}; negotiated data channels need 18 or later, so data may not flow. |
| 5476 | `LiveKitDataDeferred` | Debug | LiveKit: the session is being recovered; reliable data packets are queued for the replay. |
| 5480 | `LiveKitParticipantJoined` | Information | LiveKit: participant {Identity} ({ParticipantSid}, {Kind}) is in the room (present at join: {AlreadyPresent}). |
| 5481 | `LiveKitParticipantRejoined` | Information | LiveKit: participant {Identity} rejoined as {ParticipantSid} (was {PreviousSid}). |
| 5482 | `LiveKitParticipantLeft` | Information | LiveKit: participant {Identity} ({ParticipantSid}) left ({Reason}). |
| 5483 | `LiveKitParticipantUpdateDropped` | Trace | LiveKit: an update of {Identity} ({ParticipantSid}) at version {Version} is not newer than version {Current}; dropped. |
| 5484 | `LiveKitSessionLost` | Warning | LiveKit: the session is lost ({Reason}); recovering it, first by {Kind}. |
| 5485 | `LiveKitReconnectScheduled` | Information | LiveKit: {Kind} attempt {Attempt} in {DelayMilliseconds:F0} ms. |
| 5486 | `LiveKitReconnectAttemptFailed` | Warning | LiveKit: {Kind} attempt {Attempt} failed: {Detail} |
| 5487 | `LiveKitReconnected` | Information | LiveKit: the session is recovered by {Kind} after {Attempts} attempt(s) in {DurationMilliseconds:F0} ms. |
| 5488 | `LiveKitReconnectGaveUp` | Warning | LiveKit: the session could not be recovered within {TimeoutSeconds:0.#} s ({Attempts} attempt(s)). |
| 5489 | `LiveKitResumeAnswered` | Debug | LiveKit: the server resumed the session (last reliable sequence {LastMessageSeq}, {IceServers} ICE server URL(s)); state synchronized, restarting ICE. |
| 5490 | `LiveKitRejoined` | Information | LiveKit: rejoined the room as {ParticipantSid} (was {PreviousSid}); publishing {Tracks} track(s) again. |
| 5491 | `LiveKitTrackRepublished` | Information | LiveKit: audio track {Cid} published again as {TrackSid} (was {PreviousSid}) on m-line {Mid}. |
| 5492 | `LiveKitMediaDown` | Debug | LiveKit: media disconnected; the session is resumed in {DelayMilliseconds:F0} ms unless it recovers. |
| 5493 | `LiveKitRejoinRequired` | Information | LiveKit: the session cannot be resumed; the next attempt rejoins the room: {Reason} |
| 5494 | `LiveKitOfferRolledBack` | Debug | LiveKit: offer {OfferId} was outstanding when the session was lost; it is rolled back before the ICE restart. |
| 5495 | `LiveKitMediaRecovered` | Debug | LiveKit: media is connected again ({How}). |
| 5496 | `LiveKitServerCall` | Debug | LiveKit server API {Method} answered in {DurationMilliseconds:F0} ms (attempt {Attempt}). |
| 5497 | `LiveKitServerCallFailed` | Warning | LiveKit server API {Method} failed ({Code}, HTTP {Status}) after {Attempts} attempt(s): {Detail} |
| 5498 | `LiveKitServerCallRetry` | Information | LiveKit server API {Method} attempt {Attempt} failed ({Code}): retrying in {DelayMilliseconds:F0} ms. |
| 5499 | `LiveKitServerTokenMinted` | Trace | LiveKit server API: minted an admin token ({Grants}), valid for {Minutes} minutes. |

`{Kind}` in events 5484 to 5488 is `Resume` or `Rejoin`. `{Failure}` in event 5402 is the `LiveKitJoinFailure`. Event 5497 carries the Twirp code name and the HTTP status (empty when no answer arrived).

### HPD-Calls.LiveKit

Ids 5500 to 5570, all in the category `HPD.Calls.LiveKit.LiveKitRoom`: rooms joined, left, and retried, participants selected and refused, calls bound to participants, tracks, endings, the outbound gap during recovery, DTMF and data on calls, SIP leg removal, transfers, dialing, and the startup warnings 5540, 5541, 5551, and 5570. Call lines carry the call's scope (`CallId`, `Route`, `Direction`); room lines carry `Room` and `RoomSid`.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5500 | `LiveKitRoomJoined` | Information | LiveKit room {Room} ({RoomSid}) joined as {Identity} on route {Route}; {Participants} other participant(s). |
| 5501 | `LiveKitRoomLeft` | Information | LiveKit room {Room} left ({Kind}, {Reason}). |
| 5502 | `LiveKitRoomJoinFailed` | Warning | Joining LiveKit room {Room} failed ({Failure}): {Detail} |
| 5503 | `LiveKitRoomJoinRetry` | Information | Joining LiveKit room {Room} again in {DelayMilliseconds:F0} ms (attempt {Attempt}). |
| 5504 | `LiveKitRoomReconnecting` | Warning | LiveKit room {Room} lost its session; its {Calls} call(s) are disconnected while it recovers. |
| 5505 | `LiveKitRoomReconnected` | Information | LiveKit room {Room} recovered its session; its {Calls} call(s) are connected again. |
| 5506 | `LiveKitRoomLeavingEmpty` | Information | The last call of LiveKit room {Room} ended; leaving the room. |
| 5507 | `LiveKitPermissionsUpdated` | Debug | LiveKit room {Room}: track permissions set for {Calls} call(s) and {Recorders} recorder(s) (visibility {Visibility}). |
| 5508 | `LiveKitRoomRequestFailed` | Warning | LiveKit room {Room}: {Request} failed. |
| 5509 | `LiveKitAttributesUpdated` | Debug | LiveKit room {Room}: {Attributes} attribute(s) of this side updated. |
| 5510 | `LiveKitParticipantSelected` | Debug | Participant {Identity} ({Kind}) is selected; admitting call {CallId}. |
| 5511 | `LiveKitParticipantNotSelected` | Debug | Participant {Identity} ({Kind}) is not selected; it does not become a call. |
| 5512 | `LiveKitParticipantRefused` | Warning | Participant {Identity} refused: {Detail} No track is published for them; they stay refused until they leave and rejoin. |
| 5513 | `LiveKitCallBound` | Information | Call {CallId} is bound to participant {Identity} ({ParticipantSid}, {Kind}). |
| 5514 | `LiveKitCallTrackPublished` | Debug | Call {CallId}: track {Cid} published as {TrackSid} on m-line {Mid}. |
| 5515 | `LiveKitCallConnected` | Debug | Call {CallId}: the track is published and permitted for {Identity}; the call is connected. |
| 5516 | `LiveKitCallSetupFailed` | Warning | Call {CallId} could not start ({Failure}). |
| 5517 | `LiveKitCallAudioStarted` | Debug | Call {CallId}: receiving track {TrackSid} on m-line {Mid}. |
| 5518 | `LiveKitCallAudioStopped` | Debug | Call {CallId}: track {TrackSid} stopped arriving ({Reason}). |
| 5519 | `LiveKitCallParticipantLeft` | Information | Call {CallId}: participant {Identity} left ({Reason}); the call ends ({End}). |
| 5520 | `LiveKitCallsEndedWithRoom` | Information | LiveKit room {Room}: the membership ended ({Kind}, {Reason}); {Calls} call(s) end ({End}). |
| 5521 | `LiveKitCallTrackRefused` | Warning | Call {CallId}: track {TrackSid} is end-to-end encrypted ({Encryption}) and is not received; the call hears nothing from it. |
| 5522 | `LiveKitCallSubscriptionFailed` | Warning | Call {CallId}: subscribing to track {TrackSid} failed ({Error}). |
| 5523 | `LiveKitCallTrackUnpublishedByServer` | Warning | Call {CallId}: the server unpublished the call's track {TrackSid}; the call ends. |
| 5524 | `LiveKitParticipantChangedHandlerFailed` | Warning | Call {CallId}: a ParticipantChanged handler threw. |
| 5525 | `LiveKitCallReleased` | Debug | Call {CallId} ended ({End}): its track is unpublished and {Identity} is unsubscribed; they are not called again until they leave and rejoin. |
| 5526 | `LiveKitCallReleaseFailed` | Debug | Call {CallId}: releasing its track or subscription failed. |
| 5527 | `LiveKitCallOutboundPaused` | Debug | Call {CallId}: the room's media is down; playbacks are paused, and other outbound audio is dropped and counted, until it is back. |
| 5528 | `LiveKitCallOutboundResumed` | Information | Call {CallId}: outbound audio flows again and paused playbacks go on; {DroppedMilliseconds:F0} ms ({DroppedFrames} frames) written straight to the call meanwhile were dropped and are reported as not played. |
| 5529 | `LiveKitCallTrackRepublished` | Information | Call {CallId}: its track {Cid} was published again as {TrackSid} after the room rejoined; sending on m-line {Mid}. |
| 5530 | `LiveKitCallDtmfReceived` | Debug | Call {CallId}: a DTMF digit arrived from {Identity} on the data channel. |
| 5531 | `LiveKitCallDtmfIgnored` | Debug | A sip_dtmf packet from {Identity} was ignored: {Reason} |
| 5532 | `LiveKitCallDtmfSent` | Debug | Call {CallId}: sent {Digits} DTMF digit(s) to {Identity} as sip_dtmf packets. |
| 5533 | `LiveKitCallDataDropped` | Debug | Call {CallId}: {Count} data message(s) from {Identity} dropped so far because a ReadDataAsync reader fell behind. |
| 5540 | `LiveKitInsecureUrl` | Warning | LiveKit route {Route}: the URL {Url} is not encrypted (ws or http) and its host is not loopback; access tokens travel in clear. Use wss or https. |
| 5541 | `LiveKitRoomVisibilityShared` | Warning | LiveKit route {Route}: track visibility is Room and {Kinds} participant kinds are selected; every participant hears the calls of the others. |
| 5542 | `LiveKitRoomsStarting` | Information | LiveKit route {Route}: joining {Rooms} configured room(s) at {Url}. |
| 5543 | `LiveKitRoomsStopped` | Information | LiveKit route {Route}: left {Rooms} room(s). |
| 5544 | `LiveKitConfiguredRoomEnded` | Warning | LiveKit room {Room}: the membership ended ({Kind}, {Reason}); joining it again. |
| 5545 | `LiveKitConfiguredRoomTakenOver` | Error | LiveKit room {Room}: another client joined with this side's identity; the room is not joined again (give each instance its own Identity, or leave it unset). |
| 5546 | `LiveKitSipLegRemoved` | Information | Call {CallId}: SIP participant {Identity} removed from the room; its phone leg is hung up. |
| 5547 | `LiveKitSipLegRemoveFailed` | Warning | Call {CallId}: removing SIP participant {Identity} failed ({Code}); its phone leg may stay in the room: {Detail} |
| 5548 | `LiveKitTransferStarted` | Information | Call {CallId}: transferring SIP participant {Identity} to {Target}. |
| 5549 | `LiveKitTransferCompleted` | Information | Call {CallId}: the transfer of {Identity} completed ({Reason}); the call ends as transferred. |
| 5550 | `LiveKitTransferFailed` | Warning | Call {CallId}: the transfer of {Identity} failed ({Failure}, {Code}); the call goes on: {Detail} |
| 5551 | `LiveKitSipLegsStayWithoutCredentials` | Warning | LiveKit route {Route}: RemoveSipOnHangUp is on but no API key and secret are configured, so a SIP participant's phone leg stays in the room when its call ends here (and SIP participants cannot be transferred). Configure ApiKey and ApiSecret, or set RemoveSipOnHangUp to false. |
| 5552 | `LiveKitTransferLegLingered` | Debug | Call {CallId}: SIP participant {Identity} was still in the room {WaitMilliseconds:F0} ms after its transfer; the call ends as transferred. |
| 5553 | `LiveKitDialStarted` | Information | Call {CallId}: dialing {To} through LiveKit SIP trunk {TrunkId} into room {Room} as {Identity}. |
| 5554 | `LiveKitDialRoomCreated` | Debug | Call {CallId}: room {Room} created for the call (empty timeout {EmptyTimeoutSeconds:F0} s). |
| 5555 | `LiveKitDialRequested` | Information | Call {CallId}: LiveKit SIP placed the call ({SipCallId}); participant {Identity} ({ParticipantSid}) joined the room. |
| 5556 | `LiveKitDialStatus` | Information | Call {CallId}: SIP call status {Status}. |
| 5557 | `LiveKitDialAnswered` | Information | Call {CallId}: answered. |
| 5558 | `LiveKitDialFailed` | Warning | Call {CallId}: placing the call failed ({Failure}, {Code}): {Detail} |
| 5559 | `LiveKitDialConfigurationError` | Error | Call {CallId}: LiveKit refused to place the call ({Code}); check the route's SIP trunk id {TrunkId} and that the API key has the SIP call grant: {Detail} |
| 5560 | `LiveKitDialNotAnswered` | Warning | Call {CallId}: not answered within {TimeoutSeconds:F0} s (ringing timeout and grace); the call fails with no answer. |
| 5561 | `LiveKitDialRoomDeleted` | Debug | Call {CallId}: room {Room}, created for the call, deleted after the call. |
| 5562 | `LiveKitDialRoomKept` | Debug | Call {CallId}: room {Room} is kept after the call: {Reason}. |
| 5563 | `LiveKitDialRoomCleanupFailed` | Warning | Call {CallId}: cleaning up room {Room} after the call failed ({Code}); the server closes it after its departure timeout: {Detail} |
| 5564 | `LiveKitDialCanceled` | Information | Call {CallId}: hung up before LiveKit SIP was asked to place it; nothing was dialed. |
| 5565 | `LiveKitDialIdentityMismatch` | Warning | Call {CallId}: LiveKit SIP created participant {Actual}, not {Expected}; the call follows {Expected} and removes {Actual} when it ends. |
| 5570 | `LiveKitDataOffWithDialing` | Warning | LiveKit route {Route}: Data is off while Sip:TrunkId is set, so phone calls placed through LiveKit SIP cannot send or receive DTMF (LiveKit SIP carries DTMF only as data packets). Turn Data on. |

### HPD-Media.Sctp

Ids 5600 to 5630, all in the category `HPD.Media.Sctp.SctpAssociation`. Retransmissions (5610), discarded packets (5611), and drops (5630) are summaries written at most once every five seconds. Payloads never appear. On a LiveKit room, event 5602 appears when this side leaves: the server aborts the association then, and the warning is harmless.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5600 | `SctpAssociationEstablished` | Debug | SCTP association established (initiate collision: {Collision}; peer forward TSN: {ForwardTsn}, stream reset: {Reconfig}; packet size {PacketSize}). |
| 5601 | `SctpAssociationShutDown` | Debug | SCTP association shut down gracefully. |
| 5602 | `SctpAssociationAbortedByPeer` | Warning | SCTP association aborted by the peer: {Cause}. |
| 5603 | `SctpAssociationAborted` | Information | SCTP association aborted by this side: {Reason}. |
| 5604 | `SctpAssociationSetupFailed` | Warning | SCTP association could not be set up: {Reason}. |
| 5605 | `SctpAssociationRestarted` | Warning | SCTP association restarted by the peer; data in flight is dropped and stream sequence numbers start over. |
| 5606 | `SctpTransportClosed` | Information | SCTP association ended because its secure transport closed ({Kind}: {Reason}). |
| 5607 | `SctpStaleCookie` | Debug | SCTP: the peer reported a stale cookie ({StalenessMicroseconds} us); setup restarts with a cookie preservative. |
| 5608 | `SctpPeerError` | Debug | SCTP: the peer reported an error: {Cause}. |
| 5610 | `SctpRetransmissions` | Debug | SCTP: {Chunks} chunks retransmitted in {Seconds:F1} s ({Timeouts} retransmission timeouts, {FastRetransmits} fast retransmits); congestion window {Cwnd} bytes, RTO {RtoMs} ms. |
| 5611 | `SctpMalformedPackets` | Debug | SCTP: {Count} packets discarded in {Seconds:F1} s (bad checksum, wrong port or verification tag, or malformed chunks). |
| 5620 | `SctpDataChannelOpened` | Debug | SCTP: data channel {Id} ({Label}) opened (ordered: {Ordered}, max retransmits: {MaxRetransmits}, max lifetime: {MaxLifetime}). |
| 5621 | `SctpDataChannelClosed` | Debug | SCTP: data channel {Id} ({Label}) closed ({Reason}). |
| 5622 | `SctpDataChannelRemoteClose` | Debug | SCTP: the peer reset stream {Id}; data channel {Label} closes. |
| 5623 | `SctpStreamResetRefused` | Information | SCTP: the peer answered the reset of {StreamCount} streams with {Result}; their channels close on this side only. |
| 5630 | `SctpMessagesDropped` | Debug | SCTP: data messages dropped in {Seconds:F1} s: {NoChannel} on streams with no channel, {ReceiveQueueFull} from full lossy receive queues, {SendBufferFull} from full lossy send buffers, {Abandoned} abandoned (retransmit or lifetime limit), {TooLarge} too large, {UnsupportedPpid} with an unsupported PPID. |

### HPD-RealtimeMedia.Hosting

Ids 6000 to 6005, 6 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 6000 | `Started` | Information | Calls started: {FrontEnds} route(s), call limit {MaxCalls}. |
| 6001 | `Stopped` | Information | Calls stopped; {Remaining} call(s) ended by the host. |
| 6002 | `FrontEndStarted` | Debug | Route {FrontEnd} started. |
| 6003 | `FrontEndStopped` | Debug | Route {FrontEnd} stopped. |
| 6004 | `FrontEndStartFailed` | Error | Route {FrontEnd} failed to start; the routes already started are stopped. |
| 6005 | `FrontEndStopFailed` | Error | Route {FrontEnd} failed to stop. |

### HPD-RealtimeMedia.AspNetCore

Ids 6100 to 6100, 1 event.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 6100 | `WebSocketMiddlewareMissing` | Error | A media socket for the carrier '{Carrier}' was refused: the WebSocket middleware is missing. Call app.UseWebSockets() before app.MapCalls(); carrier calls cannot carry audio until then. |

### HPD-Video.Codecs.Vpx

Ids 7300 to 7308, 9 events. Each reports a lifecycle change or an error, never a frame or a payload.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 7300 | `VpxLibraryLoaded` | Debug | Loaded {Implementation}. |
| 7301 | `VpxLibraryRefused` | Warning | libvpx was not loaded: {Reason} |
| 7302 | `Vp8EncoderConfigured` | Debug | VP8 encoder configured: {Width}x{Height} at {FrameRate} frames per second, {Threads} threads. |
| 7303 | `Vp8ConfigurationRefused` | Warning | VP8 configuration refused: {Reason} |
| 7304 | `Vp8EncodeFailed` | Error | VP8 encoding started to fail: {Status}. |
| 7305 | `Vp8RatesRefused` | Warning | VP8 encoder refused {Bitrate} bit/s at {FrameRate} frames per second: {Status}. |
| 7306 | `Vp8DecodeFailed` | Debug | VP8 decoding failed ({Status}); waiting for a keyframe. |
| 7307 | `Vp8CodecClosed` | Debug | VP8 {Codec} closed. |
| 7308 | `Vp8DecodeSizeRefused` | Warning | VP8 keyframe of {Width}x{Height} is beyond the decode limits; refused. |

### HPD-Video.Codecs.OpenH264

Ids 7350 to 7359, 10 events. Each reports a lifecycle change or an error, never a frame or a payload.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 7350 | `LibraryLoaded` | Information | Loaded OpenH264 {Version}. |
| 7351 | `LibraryRefused` | Warning | The OpenH264 library was refused: {Reason} |
| 7352 | `EncoderConfigured` | Debug | H.264 encoder configured: {Width}x{Height} at {FrameRate} fps, {Mode}. |
| 7353 | `EncoderRefused` | Warning | H.264 encoder configuration refused: {Reason} |
| 7354 | `EncoderFailed` | Error | The OpenH264 encoder failed to {Operation}: {Status}. |
| 7355 | `KeyFrameForced` | Debug | An H.264 keyframe is being forced. |
| 7356 | `DecoderOpened` | Debug | H.264 decoder opened. |
| 7357 | `DecodeFailed` | Warning | H.264 decoding failed with state {State}; a keyframe is needed. |
| 7358 | `CodecClosed` | Debug | H.264 {Codec} closed. |
| 7359 | `StreamRefused` | Warning | H.264 stream refused before decoding: {Reason}. |

### HPD-Video.Pipeline

Ids 7200 to 7213 (receiving) and 7250 to 7260 (sending), 25 events. A packet or a frame is never logged.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 7200 | `VideoReceiveStarted` | Debug | Video pipeline: receiving started ({Playout} playout). |
| 7201 | `VideoReceiveStopped` | Debug | Video pipeline: receiving stopped after {Received} frames received and {Delivered} delivered. |
| 7202 | `VideoReceiveStreamStarted` | Debug | Video pipeline: receiving {Encoding} from SSRC {Ssrc} on payload type {PayloadType}. |
| 7203 | `VideoReceiveSizeChanged` | Debug | Video pipeline: the received picture is {Width}x{Height}. |
| 7204 | `VideoReceiveWaitingForKeyFrame` | Debug | Video pipeline: waiting for a keyframe ({Reason}). |
| 7205 | `VideoReceiveRecovered` | Debug | Video pipeline: the picture no longer needs a keyframe. |
| 7206 | `VideoReceiveNoPictureLossIndication` | Warning | Video pipeline: the peer did not negotiate 'nack pli' for payload type {PayloadType}; a lost picture returns only by retransmission or the peer's next keyframe. |
| 7207 | `VideoReceiveSizeRefused` | Warning | Video pipeline: the decoder does not take the stream's size ({Width}x{Height}); nothing is asked until a keyframe that may fit begins. |
| 7208 | `VideoReceiveStaleParameterSets` | Warning | Video pipeline: a keyframe without parameter sets waits, because a lost packet may have carried newer ones. |
| 7209 | `VideoReceiveNoDecoder` | Error | Video pipeline: no decoder for {Encoding}: {Reason} |
| 7210 | `VideoReceiveDecoderThrew` | Error | Video pipeline: the decoder threw {ExceptionType}; it is logged once until a frame decodes. |
| 7211 | `VideoReceiveSinkThrew` | Error | Video pipeline: the sink threw {ExceptionType}; it is logged once until a frame is taken. |
| 7212 | `VideoReceiveFailed` | Error | Video pipeline: receiving failed with {ExceptionType}. |
| 7213 | `VideoReceiveMediaMapUpdated` | Debug | Video pipeline: the media map was updated (receiving {CanReceive}). |
| 7250 | `VideoEncoderConfigured` | Information | Sending {Encoding} {Width}x{Height} at up to {FrameRate} frames per second. |
| 7251 | `VideoSendPaused` | Information | Video sending paused. |
| 7252 | `VideoSendResumed` | Information | Video sending resumed. |
| 7253 | `VideoEncoderRefused` | Error | No video encoder for {Width}x{Height}: {Reason} |
| 7254 | `VideoEncodeFailed` | Error | Video encoding started to fail: {Status}. |
| 7255 | `VideoSourceTooSmall` | Warning | A {Width}x{Height} video frame is too small to encode; such frames are dropped. |
| 7256 | `VideoFrameNotSent` | Debug | An encoded video frame was not sent whole; a keyframe follows. |
| 7257 | `VideoEncodeThrew` | Error | The video encoder threw. |
| 7258 | `VideoSendStarted` | Debug | Video sending started. |
| 7259 | `VideoSendStopped` | Debug | Video sending stopped: {FramesCaptured} frames written, {FramesSent} sent. |
| 7260 | `VideoSendFailed` | Error | Video pipeline: sending failed with {ExceptionType}. |

## Health Checks

`AddHealthChecks().AddCalls(params string[] tags)` registers:

| Check | Healthy | Degraded | Unhealthy (the registration's failure status) | Data |
| --- | --- | --- | --- | --- |
| `calls-host` | Otherwise | At 90% or more of `MaxCalls` | The host is stopped | `activeCalls`, `maxCalls` when set |
| `sip-{name}`, one per SIP endpoint | The endpoint runs, its registration trunks are registered, its pinged trunks answer | A registration trunk is not registered, or a trunk with `OptionsPing` is down | Before the endpoint starts and after it stops | `trunks`, `registrationTrunks`, `registeredTrunks`, `pingedTrunks`, `unreachableTrunks`, `trunkCalls` |
| `livekit`, or `livekit-{route}` for a LiveKit route not named `livekit` | Every configured room is joined | A configured room is joining, recovering its session, or retrying its join | Before the rooms start and after they stop, a configured room failing for `ReconnectTimeout` or longer, or one taken over by another client with the same identity | `configuredRooms`, `joinedRooms`, `pendingRooms`, `failingRooms`, `rooms`, `calls` |

The names are `CallsHealthChecksBuilderExtensions.HostCheckName`, `SipCheckPrefix` plus the endpoint's name, and `LiveKitCheckName(routeName)` (`LiveKitCheck` is `livekit`). Rooms joined on demand do not affect the LiveKit check. The data holds counts only.

## Related

- [Observability](/guides/observability): logging setup, an OpenTelemetry pipeline, and dashboards.
- [Deploy A Phone Service](/guides/deploy-a-phone-service#fix-the-startup-warnings): the startup warnings and their fixes.
- [Failure Reasons](/reference/failure-reasons): the failure wire names in `failure` and `outcome`.
- [CallHost](/reference/call-host): what the host records for each call.
