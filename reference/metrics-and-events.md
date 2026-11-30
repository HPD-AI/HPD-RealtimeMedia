# Metrics And Events

Every metric instrument, the call setup span, every log event, and every health check the library reports. The log event tables are generated from the `[LoggerMessage]` attributes in the source.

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
| `hpd.webrtc.unknown_ssrc.dropped` | Counter | `{packet}` | none | When a `WebRtcPeerConnection` drops authenticated RTP packets because no description, mapping, MID extension, or payload type named their SSRC within `UnknownSsrc.HoldTime`. |

## The Meter

Every instrument is on the meter `HPD.RealtimeMedia` (`AudioCallDiagnostics.MeterName`). With an `IMeterFactory` (hosting passes the app's), the meter comes from it; without one, a process-wide meter is used. `AudioCallMetrics.Get(meterFactory)` returns the host's instruments, and `AudioCallDiagnostics.GetMeter(meterFactory)` the meter, for code that adds its own. `hpd.webrtc.unknown_ssrc.dropped` comes from `WebRtcPeerConnectionOptions.MeterFactory`, or the process-wide meter when it is null; a `WebRtcAudioCall` passes none, so a listener on the meter name `HPD.RealtimeMedia` sees it either way.

The histograms advise these bucket boundaries:

| Instrument | Boundaries, in seconds |
| --- | --- |
| `hpd.call.setup.duration` | 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120 |
| `hpd.call.duration` | 1, 5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200 |

## Tag Values

Tags hold bounded values only; call ids, numbers, and addresses never appear in them.

| Tag | Values |
| --- | --- |
| `route` | The call's `Route`: `webrtc`, a carrier name such as `twilio`, `sip:` and a trunk name, or `sip`. Trunk names come from configuration. |
| `direction` | `inbound` or `outbound`. |
| `end` | `hung_up`, `remote_hung_up`, `failed`, `handler_faulted`, `host_stopped`, `rejected`, `transferred`. |
| `failure` | `none`, or the failure's wire name, such as `remote_busy` or `no_answer`; [Failure Reasons](/reference/failure-reasons) lists them. |
| `outcome` | `connected`, the failure's wire name, or `closed` for a call that ended before connecting without a failure. |
| `reason` on `hpd.calls.refused` | `host_full`, `trunk_limit`, `auth`, `no_trunk`, `rejected`, `invalid_stream`, `caller_not_allowed`, `no_media_ports` (`AudioCallRefusalReasons`). |
| `reason` on `hpd.carrier.webhooks.rejected` | `invalid_signature`, `invalid_token`, `invalid_media_signature`, `call_mismatch`, `no_start`, `busy`, `rejected`. |
| `endpoint` | The SIP endpoint's `Name`. |
| `trunk` | The trunk's `Name`. |
| `limited` | `true` when the source was over its authentication limit, `false` for failed credentials. |
| `carrier` | The carrier's name, such as `twilio`. |

## The Call Setup Span

| Member | Value |
| --- | --- |
| Activity source | `HPD.RealtimeMedia` (`AudioCallDiagnostics.ActivitySourceName`) |
| Name | `call.setup` (`AudioCallDiagnostics.CallSetupActivityName`), kind `Internal` |
| Runs | From the host's admission of the call (after a dial, its admission) until it connects or fails |
| Tags | `hpd.call.id`, `hpd.call.route`, `hpd.call.direction`, and at the end `hpd.call.outcome` (the `outcome` values above) |
| Status | `Ok` when connected, `Error` with the outcome otherwise |
| Context | `AudioCall.SetupActivityContext`, for links from the application's own spans |

The span never becomes the parent of what runs after the admission.

## Log Scopes

| Scope | Keys | Around |
| --- | --- | --- |
| The host's call scope | `CallId`, `Route`, `Direction` | Each call's handler and the host's messages about it |
| A WebRTC call's scope | `CallId`, `Route` | The call's own messages from its media and signaling work |

## Event Id Ranges

| Ids | Package | Categories |
| --- | --- | --- |
| 1000-1199 | `HPD-Audio.Calls` | `HPD.Audio.Calls.AudioCallHost` |
| 2000-2999 | `HPD-Media.Sip` | `HPD.Media.Sip.SipStack`, `SipLimiter`, `SipRegistration`, `SipOptionsPinger`, `SipUdpTransport`, `SipTlsTransport`, `SipTransactionLayer`, `SipDialogLayer`, `SipDialog`, `SipSerialExecutor`, `SipInviteSession`, `SipReliableProvisionals`, `SipSessionTimer`, `SipRefer`, `SipTrace` (each prefixed `HPD.Media.Sip.`) |
| 3000-3299 | `HPD-Audio.Sip` | `HPD.Audio.Sip.SipEndpoint`, `HPD.Audio.Sip.SipAudioCall` |
| 4000-4199 | `HPD-Audio.Carriers` | `HPD.Audio.Carriers.CarrierCallEndpoint`, `HPD.Audio.Carriers.CarrierAudioCall` |
| 4200-4399 | `HPD-Audio.Carriers.Twilio` | `HPD.Audio.Carriers.Twilio.TwilioCarrier` |
| 5000-5199 | `HPD-Audio.WebRTC`, `HPD-Media.WebRTC` | `HPD.Audio.WebRTC.WebRtcAudioCallEndpoint`, `HPD.Audio.WebRTC.WebRtcAudioCall`, `HPD.Media.WebRTC.FullIceDatagramPathFactory` |
| 5200-5399 | `HPD-Audio.Rtp` | `HPD.Audio.Rtp.RtpAudioSession` |
| 5700-5709 | `HPD-Media.WebRTC` (TURN over TCP and TLS) | `HPD.Media.WebRTC.FullIceDatagramPathFactory` |
| 5710-5799 | `HPD-Media.WebRTC` (peer connection) | `HPD.Media.WebRTC.WebRtcPeerConnection` |
| 6000-6099 | `HPD-RealtimeMedia.Hosting` | `HPD.RealtimeMedia.Hosting.AudioCalls` |
| 6100-6199 | `HPD-RealtimeMedia.AspNetCore` | `HPD.RealtimeMedia.AspNetCore.CarrierRoutes` |

Every id is unique across the packages. Phone numbers, URIs, and caller identities appear at Information only when `LogCallerIdentity` is set, and otherwise only at Debug and below. Passwords, digest responses, tokens, auth tokens, keys, and signatures never appear.

## Log Events

The placeholders in braces are the structured values of each message. "Set by caller" marks an event whose level depends on `LogCallerIdentity`: Information when it is set, Debug otherwise.

### HPD-Audio.Calls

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

### HPD-Audio.Sip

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
| 3060 | `SipRingNeedsAdmittedHandlerStart` | Error | SIP endpoint {Endpoint}: the incoming call decision returned Ring, but the host starts handlers only once a call connects (HandlerStart = Connected), so nothing could answer the ringing call. The INVITE (SIP Call-ID {SipCallId}) is refused with 500. Set AudioCallHostOptions.HandlerStart to Admitted to ring calls and answer them from the handler, or return Answer. |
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

### HPD-Audio.Carriers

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

### HPD-Audio.Carriers.Twilio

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

### HPD-Audio.WebRTC

Ids 5000 to 5063, 24 events.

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
| 5059 | `WebRtcIceRestartStarted` | Information | WebRTC call {CallId}: the peer restarted ICE; audio stays on the old path until the new one connects. |
| 5060 | `WebRtcIceRestartCompleted` | Debug | WebRTC call {CallId}: the ICE restart moved the call to a new path. |
| 5061 | `WebRtcIceRestartFailed` | Warning | WebRTC call {CallId}: the ICE restart found no working path; the call stays on its old path while consent holds. |
| 5062 | `WebRtcRenegotiated` | Debug | WebRTC call {CallId}: renegotiated (receiving {CanReceive}, sending {CanSend}). |
| 5063 | `WebRtcAnswerApplied` | Debug | WebRTC call {CallId}: negotiated audio (receiving {CanReceive}, sending {CanSend}); connecting. |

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

Ids 5710 to 5737, 28 events, all in the category `HPD.Media.WebRTC.WebRtcPeerConnection`: transceivers, offers and answers, glare and negotiation requests, ICE connection and restarts, DTLS, consent, ICE server changes, ignored remote candidates, and unknown SSRCs. Nothing is logged per packet: an unknown SSRC is logged once when its first packet is held (event 5727) and once per expiry sweep when its packets are dropped (event 5728). ICE passwords, TURN credentials, certificates, fingerprints, and keys never appear; addresses appear only at Debug.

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
| 5727 | `WebRtcUnknownSsrcHeld` | Debug | Peer connection: RTP from unknown SSRC {Ssrc} (payload type {PayloadType}) is held until a description or mapping names it. |
| 5728 | `WebRtcUnknownSsrcDropped` | Debug | Peer connection: {Count} RTP packets of unknown SSRC {Ssrc} were dropped; nothing named the SSRC in time. |
| 5729 | `WebRtcHeldRtpReplayed` | Debug | Peer connection: {Count} held RTP packets of SSRC {Ssrc} replayed to m-line {Mid}. |
| 5730 | `WebRtcRemoteSsrcMapped` | Debug | Peer connection: remote SSRC {Ssrc} mapped to m-line {Mid} by signaling. |
| 5731 | `WebRtcPeerConsentDegraded` | Debug | Peer connection: ICE consent checks are failing; disconnected until they recover. |
| 5732 | `WebRtcPeerConsentRecovered` | Debug | Peer connection: ICE consent recovered. |
| 5733 | `WebRtcPeerConsentExpired` | Debug | Peer connection: ICE consent expired; the connection failed. |
| 5734 | `WebRtcPeerConnectionClosed` | Debug | Peer connection closed: {TransceiverCount} transceivers, {DroppedUnknown} RTP packets of unknown SSRCs dropped, {Retransmitted} packets retransmitted. |
| 5735 | `WebRtcRemoteCandidateIgnored` | Debug | Peer connection: a remote candidate is ignored ({Reason}). |
| 5736 | `WebRtcIceServersReplaced` | Information | Peer connection: ICE servers replaced ({ServerCount} servers); the next ICE restart gathers from them. |
| 5737 | `WebRtcRemoteCandidatesIgnored` | Debug | Peer connection: {Count} candidate lines of the remote description are ignored (a transport other than UDP, or they do not parse); the rest applies. |

`{Role}` in events 5721 and 5722 is the `DtlsRole`, `Client` or `Server`; in event 5720 it is the `IceRole`. `{Initiator}` in event 5724 is `local` for `CreateOfferAsync(iceRestart: true)` and `remote` for a peer's restart offer. Events 5722, 5723, and 5726 carry the exception. `{Reason}` in event 5735 says why one trickled candidate is ignored: its transport is not UDP, it does not parse, or it belongs to a retired ICE generation. Event 5737 counts the `a=candidate` lines of one applied remote description that were ignored.

### HPD-Audio.Rtp

Ids 5200 to 5210 and 5300, 12 events. Ids 5200 to 5299 report the session's lifecycle, keying, and path; ids 5300 to 5399 report its media pipeline. Nothing is logged per packet: event 5300 is written once per resynchronization.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 5200 | `RtpSessionStarted` | Debug | RTP audio session started on {LocalEndPoint} (receiving {CanReceive}, sending {CanSend}). |
| 5201 | `RtpSessionKeyingFailed` | Debug | RTP audio session on {LocalEndPoint}: keying failed; the session did not start. |
| 5202 | `RtpSessionStopped` | Debug | RTP audio session stopped: {ReceivedPackets} RTP packets received, {DroppedPackets} dropped, {ReceivedRtcpPackets} RTCP received, {SentRtcpPackets} RTCP sent. |
| 5203 | `RtpSessionPathReplaced` | Debug | RTP audio session moved to a new path from {LocalEndPoint} to {RemoteEndPoint}. |
| 5204 | `RtpSessionPathReplaceFailed` | Debug | RTP audio session: connecting a new path failed; the old path stays in use. |
| 5205 | `RtpSessionRemoteChanged` | Debug | RTP audio session: the {Stream} remote changed from {OldRemote} to {NewRemote} ({Reason}). |
| 5206 | `RtpSessionMediaMapUpdated` | Debug | RTP audio session: renegotiated media applied (receiving {CanReceive}, sending {CanSend}). |
| 5207 | `RtpSessionMediaMapRejected` | Debug | RTP audio session: renegotiated media changes the sending codec; it needs a new session. |
| 5208 | `RtpSessionKeysUpdated` | Debug | RTP audio session switched to new SRTP keys. |
| 5209 | `RtpSessionMediaTimeout` | Warning | RTP audio session: no RTP arrived for {Timeout}; the peer is presumably gone. |
| 5210 | `RtpSessionKeyExpired` | Warning | RTP audio session: an SRTP master key reached its lifetime; new keys must be exchanged. |
| 5300 | `RtpSessionStreamResynchronized` | Debug | RTP audio session: the remote stream restarted its sequence numbers or timestamps on the same SSRC; the jitter buffer resynchronized ({Resyncs} so far). |

### HPD-RealtimeMedia.Hosting

Ids 6000 to 6005, 6 events.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 6000 | `Started` | Information | Audio calls started: {FrontEnds} route(s), call limit {MaxCalls}. |
| 6001 | `Stopped` | Information | Audio calls stopped; {Remaining} call(s) ended by the host. |
| 6002 | `FrontEndStarted` | Debug | Route {FrontEnd} started. |
| 6003 | `FrontEndStopped` | Debug | Route {FrontEnd} stopped. |
| 6004 | `FrontEndStartFailed` | Error | Route {FrontEnd} failed to start; the routes already started are stopped. |
| 6005 | `FrontEndStopFailed` | Error | Route {FrontEnd} failed to stop. |

### HPD-RealtimeMedia.AspNetCore

Ids 6100 to 6100, 1 event.

| Id | Name | Level | Message |
| --- | --- | --- | --- |
| 6100 | `WebSocketMiddlewareMissing` | Error | A media socket for the carrier '{Carrier}' was refused: the WebSocket middleware is missing. Call app.UseWebSockets() before app.MapAudioCalls(); carrier calls cannot carry audio until then. |

## Health Checks

`AddHealthChecks().AddAudioCalls(params string[] tags)` registers:

| Check | Healthy | Degraded | Unhealthy (the registration's failure status) | Data |
| --- | --- | --- | --- | --- |
| `audio-calls-host` | Otherwise | At 90% or more of `MaxCalls` | The host is stopped | `activeCalls`, `maxCalls` when set |
| `sip-{name}`, one per SIP endpoint | The endpoint runs, its registration trunks are registered, its pinged trunks answer | A registration trunk is not registered, or a trunk with `OptionsPing` is down | Before the endpoint starts and after it stops | `trunks`, `registrationTrunks`, `registeredTrunks`, `pingedTrunks`, `unreachableTrunks`, `trunkCalls` |

The names are `AudioCallsHealthChecksBuilderExtensions.HostCheckName` and `SipCheckPrefix` plus the endpoint's name. The data holds counts only.

## Related

- [Observability](/guides/observability): logging setup, an OpenTelemetry pipeline, and dashboards.
- [Deploy A Phone Service](/guides/deploy-a-phone-service#fix-the-startup-warnings): the startup warnings and their fixes.
- [Failure Reasons](/reference/failure-reasons): the failure wire names in `failure` and `outcome`.
- [AudioCallHost](/reference/audio-call-host): what the host records for each call.
