# LiveKit Rooms And Calls

The public types of LiveKit calls in `HPD-Calls.LiveKit` (namespace `HPD.Calls.LiveKit`) and the server API client in `HPD-Media.LiveKit` (namespace `HPD.Media.LiveKit`), with every member, option, and default.

| Type | Kind | What it is |
| --- | --- | --- |
| `LiveKitRooms` | class, `ILiveKitRooms`, `IAsyncDisposable` | One route's rooms: those joined at start, kept joined, and those joined on demand. |
| `ILiveKitRooms` | interface | `Rooms` and `JoinAsync`; what hosting registers for joining on demand. |
| `LiveKitRoom` | class, `IAsyncDisposable` | One membership of this side in a room, with its calls and events. |
| `LiveKitCall` | class, `RtpCall` | A call with one participant of a room. |
| `LiveKitParticipant` | record | A participant as the application sees it. |
| `LiveKitOptions` | record | The route: server, credentials, identity, rooms, selection, visibility, SIP, and media. |
| `LiveKitJoinOptions` | record | One room joined on demand. |
| `LiveKitSipOptions` | record | Placing phone calls through LiveKit SIP. |
| `LiveKitCallOptions` | record, `RtpCallOptions` | The calls' media and the room's peer connection. |
| `LiveKitParticipantSelection` | record | Which participants become calls. |
| `LiveKitDialer` | class, `ICallDialer` | Places phone calls through LiveKit SIP. |
| `LiveKitServerClient` | class, `IDisposable` | The server API and user tokens (`HPD.Media.LiveKit`). |
| `LiveKitDataMessage`, `LiveKitChatMessage`, `LiveKitTranscription` | records | A data message, a chat message, and a transcription received in a room (`HPD.Media.LiveKit`). |

Enumerations: `LiveKitTrackVisibility` (`Private`, `Room`), `LiveKitRoomState` (`Joining`, `Joined`, `Reconnecting`, `Left`), `LiveKitConfiguredRoomStatus`, and from `HPD.Media.LiveKit`: `LiveKitParticipantKind` (`Standard`, `Ingress`, `Egress`, `Sip`, `Agent`, `Connector`, `Bridge`, `Unknown`), `LiveKitConnectionQuality` (`Poor`, `Good`, `Excellent`, `Lost`), `LiveKitTrackRefusal` (`Encrypted`), `LiveKitDataChannelKind` (`Reliable`, `Lossy`), `LiveKitDisconnectReason`, and `LiveKitJoinFailure`.

## LiveKitRooms

```csharp
public LiveKitRooms(CallHost host, LiveKitOptions options, LiveKitServerClient? server = null);
```

The constructor validates `options` (`ArgumentException` naming the option). With no `server` and the API key and secret set, the rooms create a server client of their own and dispose it with themselves. Hosting creates one per `AddLiveKit` and registers it as `LiveKitRooms` and `ILiveKitRooms`, keyed by route name as well.

| Member | Meaning |
| --- | --- |
| `Options` | The options. |
| `Server` | The server API client, or null without the API key and secret (SIP participants' phone legs then stay when their calls end, and cannot be transferred). |
| `RouteName` | `Options.RouteName`. |
| `IsRunning` | Started and not stopped. |
| `Rooms` | The rooms joined now, configured and on demand. |
| `ConfiguredRooms` | A `LiveKitConfiguredRoom` per configured room, in configuration order. |
| `StartAsync(ct)` | Logs the startup warnings, joins every configured room concurrently, and returns once each was tried once. A room that failed keeps being joined in the background. Idempotent; throws `ObjectDisposedException` after a stop. |
| `JoinAsync(room, options, ct)` | Joins a room, or returns it when it is joined. Throws `LiveKitJoinException` when the server refuses or cannot be reached, `InvalidOperationException` with no token and no API key or when no Opus codec is available, and `ObjectDisposedException` after a stop. |
| `StopAsync(ct)` | Stops retrying, ends every call with `HostStopped`, and leaves every room. Idempotent. |
| `DisposeAsync()` | `StopAsync`, then disposes a server client the rooms created. |

### LiveKitConfiguredRoom

`LiveKitConfiguredRoom(Name, Status, Room, FailedAttempts, FailingSince, LastError)`: the room, its status, the joined `LiveKitRoom` or null, failed joins since it was last joined, when it stopped being joined or lost its session (null while joined and connected), and why the last join failed or membership ended.

| `LiveKitConfiguredRoomStatus` | Meaning |
| --- | --- |
| `NotStarted` | The rooms have not started. |
| `Joining` | The first join is in progress. |
| `Joined` | Joined. |
| `Reconnecting` | Joined and recovering a lost session. |
| `Retrying` | Joining failed, or the membership ended; it is joined again after a back-off. |
| `Left` | Left on purpose (the application left it, or it emptied with `LeaveWhenEmpty`); not joined again. |
| `TakenOver` | Another client joined with this side's identity; not joined again. |
| `Stopped` | The rooms stopped. |

## LiveKitRoom

| Member | Meaning |
| --- | --- |
| `Name`, `Sid` | The room name and its server id (`RM_...`). |
| `RouteName` | The route of its calls. |
| `LocalParticipant` | This side in the room. |
| `Participants` | The other participants, calls or not. |
| `Calls` | The room's calls that have not ended. |
| `State` | `LiveKitRoomState`. |
| `DataEnabled` | Whether the room carries LiveKit data (`LiveKitOptions.Data`, or `LiveKitJoinOptions.Data` for the join): data messages, chat, transcriptions, and DTMF with phone participants. |
| `Disconnect` | How the membership ended (`LiveKitRoomDisconnect`: `Kind`, `Reason`, `Action`, `Message`), or null while it lasts. |
| `ReadEventsAsync(ct)` | The room's events, to any number of readers; each starts with the events after it started, holds 256, and drops its oldest when behind. Ends after `Left`. |
| `SetAttributesAsync(attributes, ct)` | Merges this side's attributes (an empty value removes one) and returns once the server accepted them. Throws `LiveKitRequestException` when the server refuses, `ObjectDisposedException` after leaving. |
| `SendDataAsync(payload, topic, to, reliable, ct)` | Sends a data message (LiveKit `UserPacket`) to everyone, or to the identities in `to`; receivers see this side as the sender. Reliable (the default) returns once the message is in the send buffer; lossy returns at once and may drop it. Throws `ArgumentException` for a message larger than the server accepts or an empty identity, `InvalidOperationException` when the room carries no data or its channels could not be opened, `ObjectDisposedException` after leaving. See [Data](#data). |
| `LeaveAsync(ct)`, `DisposeAsync()` | Leaves: every call ends `HungUp`, then the membership ends. Idempotent. |

The events `ReadEventsAsync` yields:

| Event | When |
| --- | --- |
| `LiveKitRoomParticipantJoinedEvent(Participant, AlreadyPresent)` | A participant is in the room: present at join, or joined later. |
| `LiveKitRoomParticipantChangedEvent(Participant)` | Its name, metadata, or attributes changed, or it rejoined with a new `Sid`. |
| `LiveKitRoomParticipantLeftEvent(Participant, Reason)` | It left, with the server's `LiveKitDisconnectReason`. A participant that publishes nothing and leaves within the server's 3 s batch window is reported only by this event, without a joined event. |
| `LiveKitActiveSpeakersChangedEvent(Speakers)` | Active speakers changed: `LiveKitSpeaker(ParticipantSid, Identity, Level, Active)`. |
| `LiveKitConnectionQualityChangedEvent(Updates)` | Connection quality changed: `LiveKitParticipantQuality(ParticipantSid, Identity, Quality, Score)`. |
| `LiveKitDataReceivedEvent(Message)` | A data message that is not a call's: from a participant that is not a call, or from the server API (no sender). |
| `LiveKitChatMessageReceivedEvent(Message)` | A chat message (`LiveKitChatMessage`). |
| `LiveKitTranscriptionReceivedEvent(Transcription)` | A transcription (`LiveKitTranscription`). |
| `LiveKitSipDtmfReceivedEvent(SenderIdentity, SenderSid, Code, Digit)` | A `sip_dtmf` packet that is not a phone call's digit: from a participant that is not a call, or whose call is not a phone call. |
| `LiveKitRoomStateChangedEvent(State, Disconnect)` | The room's state changed; the last has `Left` and `Disconnect`. |

## LiveKitCall

A `LiveKitCall` is a `Call` (see [Call](/reference/call)) whose `Route` is the route name and whose id is `lk:{room}:{identity}`, or the dial request's id for a placed call. It has no public constructor.

| Member | Meaning |
| --- | --- |
| `Room` | The `LiveKitRoom`. |
| `Participant` | The participant as they are now. |
| `ParticipantChanged` | `event Action<LiveKitParticipant>`: name, attributes, or metadata changed, or the participant rejoined. Runs on the call's own worker; an exception is logged and ignored. |
| `Speaking` | Whether the server's active speaker detection says the participant speaks. |
| `Quality` | `LiveKitConnectionQuality?`, null before the first report. |
| `TrackRefusal` | `LiveKitTrackRefusal?`: why the participant's microphone is not received, or null. |
| `SendDataAsync(payload, topic, reliable, ct)` | Sends a data message to the participant only. Throws as `LiveKitRoom.SendDataAsync` does, and `CallException` with `InvalidState` once the call ended. |
| `ReadDataAsync(ct)` | The data messages the participant sends, to this side or to everyone, from the moment the reader starts until the call ends. Any number of readers; each holds 256 unread and drops its oldest beyond that. |
| `DroppedDataMessages` | Messages dropped because a `ReadDataAsync` reader fell behind. |
| `Dtmf.CanSend` | True when the participant is a phone participant (a SIP participant, or a dialed call's phone leg) and the room carries data. |
| `CanTransfer` | The participant is a SIP participant, or the call was placed through LiveKit SIP, and the route has the server API. |
| `TransferAsync(target, ct)` | Transfers the phone leg (blind, through LiveKit SIP) and returns once the call ended `Transferred`. Throws `ArgumentException` for a target that is not a number or a `tel:`, `sip:`, or `sips:` URI, `InvalidOperationException` without the server API, and `CallException` when the call cannot be transferred (`InvalidState`) or the transfer failed. See [Phone Calls Through LiveKit SIP](/guides/livekit-sip#transfer-a-call). |
| `Statistics` | The round-trip time from the RTCP of the call's own track. The packets received, dropped, and lost from the participant's track across track changes, are `Audio.Statistics`. The room's two bitrates are on `Statistics`. See [Bandwidth](#bandwidth). |

DTMF with a phone participant travels as LiveKit SIP `sip_dtmf` packets on the reliable data channel: `Dtmf.ReadAsync` yields each with `DtmfSource.DataChannel` and no duration, and `Dtmf.SendAsync` sends one packet per digit, waiting the tone duration plus 50 ms after each. See [Phone Calls Through LiveKit SIP](/guides/livekit-sip#dtmf).

Inbound and outbound frames are 16-bit PCM at 48000 Hz, mono. `Audio.Playback.Accuracy` is `Sent`. `Audio.Inbound` and `Audio.Outbound` exist for the call's whole life; while the room recovers a lost session the call is `Disconnected`, outbound frames are dropped and reported as not played, and the call is `Connected` again once the room recovers; after a full rejoin, once it sends on its republished track.

When the RFC 8083 circuit breaker stops the room's peer connection, the room always rejoins on a new peer connection and never resumes, no sooner than the trip's `TriggeringInterval`. The call is `Disconnected` meanwhile, as in any recovery. A repeated stop for the same peer starts nothing, a stop during a resume fails it so that the next attempt rejoins, and when `ReconnectTimeout` passes first the room ends as `ReconnectFailed` and its calls fail with `connection_lost`.

## Bandwidth

A LiveKit room runs on one peer connection, and every call in the room shares it. The bandwidth estimate belongs to that connection, not to a call, so every call in a room reports the same value.

`LiveKitRoomConnection.Bandwidth` (in `HPD.Media.LiveKit`) is the room connection's read of it:

```csharp
public RtpBandwidthEstimate? Bandwidth { get; }
```

It returns the `RtpTransport.Bandwidth` of the room's current peer connection, or null while the room has no usable peer: the peer connection is connecting, failed, or closed. It is null before the room connects and between the two peers of a full rejoin, and it is not null while the peer is connected or disconnected (recovering by ICE restart). `RtpBandwidthEstimate` is described in [RtpTransport](/reference/rtp-transport#the-estimate).

A `LiveKitCall` fills two members of `Statistics` from it:

| `CallStatistics` member | Value |
| --- | --- |
| `TargetBitrate` | The estimate's `TargetBitrate`, or null while `Bandwidth` is null. |
| `AvailableBitrate` | The estimate's `TargetBitrate` only when its `State` is not `NoFeedback`, otherwise null. |

LiveKit negotiates transport-wide congestion control for video only (livekit-server v1.14.1), so on a room that carries audio alone no congestion feedback arrives from the server: `State` stays `NoFeedback`, `TargetBitrate` is only the start rate bounded by the senders' allocations (see [The Estimate](/reference/rtp-transport#the-estimate)), and `AvailableBitrate` is null. What the server sends instead is NACKs for the audio the call publishes, which the transport answers with resends.

## LiveKitParticipant

`LiveKitParticipant(Identity, Sid, Name, Kind, Attributes, Metadata)`. `Identity` is stable across the participant's reconnects; `Sid` (`PA_...`) changes when they rejoin. `Attribute(name)` returns an attribute or null. `LiveKitParticipant.From(LiveKitParticipantInfo)` converts the room client's view.

`LiveKitSipAttributes` names the attributes LiveKit SIP sets on a phone participant: `PhoneNumber` (`sip.phoneNumber`), `TrunkPhoneNumber` (`sip.trunkPhoneNumber`), `CallStatus` (`sip.callStatus`), `CallId` (`sip.callID`), `TrunkId` (`sip.trunkID`), `HostName` (`sip.hostname`). `LiveKitSipCallStatus` holds the `sip.callStatus` values: `Dialing`, `Ringing`, `Automation`, `Active`, `HangUp` (`dialing`, `ringing`, `automation`, `active`, `hangup`).

## Data

With data on, each room's peer connection carries an `m=application` section and opens LiveKit's negotiated channels `_reliable` (stream 100, ordered, retransmitted) and `_lossy` (stream 101, unordered, never retransmitted), with no DCEP. One SCTP message is one LiveKit `DataPacket`. Data messages from a call's participant go to that call's `ReadDataAsync`, and a phone participant's `sip_dtmf` packets to its call's `Dtmf.ReadAsync`; everything else, chat messages and transcriptions included, arrives as a room event. A message addressed to other identities is dropped.

| Behavior | Value |
| --- | --- |
| Largest message | The server's `a=max-message-size`, counting LiveKit's framing; 65535 bytes at LiveKit server 1.13.11 ([LiveKit Verification](/reference/compatibility#livekit-verification)). Larger throws `ArgumentException`. |
| Reliable numbering | Each reliable packet carries a sequence number from 1; receivers drop a publisher's repeats. |
| Kept for a replay | The last 256 reliable packets, up to 1 MiB. |
| While the room recovers | Reliable sends are queued and numbered, up to 256 packets or 1 MiB, then wait; lossy sends are dropped. |
| After a resume | Every kept packet above the server's last received sequence is sent again, in order (event 5469). |
| After a full rejoin | Fresh channels on the new peer connection; queued packets go out on them, numbered again from 1 (event 5471). |
| A channel closes while the room is joined | The room rejoins (event 5468). |

`LiveKitDataMessage(Payload, Topic, SenderIdentity, SenderSid, Channel, DestinationIdentities, Id)`: `SenderIdentity` and `SenderSid` are null for a message sent through the server API; `DestinationIdentities` is empty for a message sent to everyone.

`LiveKitChatMessage(Id, Timestamp, EditedAt, Text, Deleted, Generated, SenderIdentity, SenderSid)`: an edit or a deletion names the message it changes by `Id`; `Generated` marks a message an agent generated from speech.

`LiveKitTranscription(TranscribedParticipantIdentity, TrackSid, Segments, SenderIdentity, SenderSid)`, with `LiveKitTranscriptionSegment(Id, Text, StartTime, EndTime, Final, Language)`: a later segment with the same `Id` replaces an earlier one.

## LiveKitOptions

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Url` | `Uri` | required | The server: `wss`, `ws`, `https`, or `http`, optionally with a path prefix. |
| `ApiKey`, `ApiSecret` | `string?` | null | Sign access tokens and server API requests. Set both or neither; `Rooms` and `Sip` need them. `ApiSecret` is never logged or printed by `ToString`. |
| `RouteName` | `string` | `"livekit"` (`DefaultRouteName`) | The calls' `Route`, in logs, metrics, and health checks; the dialer's route. |
| `Identity` | `string?` | null | A fixed identity for every membership; null for `IdentityPrefix` and eight random hex digits per membership. |
| `IdentityPrefix` | `string` | `"hpd-agent"` (`DefaultIdentityPrefix`) | The prefix of generated identities. |
| `Name` | `string?` | null | This side's display name. |
| `Kind` | `LiveKitParticipantKind` | `Agent` | The kind minted tokens declare: `Agent` or `Standard`. |
| `Metadata`, `Attributes` | `string?`, `IReadOnlyDictionary<string, string>?` | null | What minted tokens carry. |
| `Rooms` | `IReadOnlyList<string>` | empty | Rooms joined by `StartAsync`, each kept joined. |
| `Participants` | `LiveKitParticipantSelection` | `Standard` and `Sip` | Which participants become calls. |
| `TrackVisibility` | `LiveKitTrackVisibility` | `Private` | Who may subscribe to each call's track. |
| `LeaveWhenEmpty` | `bool` | false | Whether a configured room is left when its last call ends. |
| `Data` | `bool` | true | Whether rooms carry LiveKit data: data messages, chat, transcriptions, and DTMF with phone participants. Off, phone calls have no DTMF, and a route that dials logs a startup warning (event 5570). |
| `ReconnectTimeout` | `TimeSpan` | one minute | How long a lost session may take to recover before the membership ends with `ConnectionLost`; also how long a configured room may stay unjoined before the health check is Unhealthy. |
| `TokenTimeToLive` | `TimeSpan` | six hours | The lifetime of minted tokens. |
| `JoinTimeout` | `TimeSpan` | 10 s | Connecting and the server's join response together. |
| `PublishTimeout` | `TimeSpan` | 10 s | How long publishing a call's track may wait for the server. |
| `RemoveSipOnHangUp` | `bool` | true | Whether a SIP participant is removed from the room (hanging up the phone leg) when its call ends here. Needs the API key and secret. |
| `Sip` | `LiveKitSipOptions?` | null | Dialing through LiveKit SIP; null for none. |
| `Calls` | `LiveKitCallOptions` | required | The calls' media; `RealtimeMediaDefaults.LiveKit` supplies it. |
| `ConfigureWebSocket` | `Action<ClientWebSocketOptions>?` | null | Adjusts the signal WebSocket. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | Token lifetimes, retries, timeouts. |
| `LoggerFactory`, `MeterFactory` | | null | Logs and metrics; hosting fills both from the app. |

`Validate()` checks every option and throws `ArgumentException` or `ArgumentOutOfRangeException` naming it.

### LiveKitJoinOptions

Every member left null comes from `LiveKitOptions`: `Token` (a token to join with instead of minting one; it must name the room; never printed), `Identity`, `Name`, `Attributes`, `Metadata`, `Participants`, `TrackVisibility`, `LeaveWhenEmpty` (null means true for a room joined on demand), and `Data`.

### LiveKitSipOptions

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `TrunkId` | `string` | required | The LiveKit SIP outbound trunk (`ST_...`). |
| `From` | `string?` | null | The caller number; null for the trunk's. |
| `RingingTimeout` | `TimeSpan` | 60 s | How long a call or a transfer target may ring; at most 10 minutes. |
| `DialRoomPrefix` | `string` | `"hpd-call"` (`DefaultDialRoomPrefix`) | Rooms for dialed calls are `{prefix}-{call id}`. |
| `DialRoomEmptyTimeout` | `TimeSpan` | one minute | The empty timeout of rooms the dialer creates; at least one second. |

### LiveKitParticipantSelection

| Member | Meaning |
| --- | --- |
| `Kinds` | `IReadOnlyList<LiveKitParticipantKind>`, default `Standard` and `Sip`. |
| `Predicate` | `Func<LiveKitParticipant, bool>?`, default null. Runs on the room's event loop when a participant appears or changes, until it becomes a call; must be fast and must not call back into the room. |
| `Selects(participant)` | Whether the kind is selected and the predicate passes. |

### LiveKitCallOptions

A record derived from `RtpCallOptions` (see [Call Options](/guides/call-options)), so the jitter buffer, pacing, inbound capacity, ports, and addresses are set as on other RTP calls. `BindAddress`, `Ports`, and `AdvertisedAddress` configure the room's one peer connection, which carries every call of the room. `TelephoneEvents` is not used.

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Dtls` | `Func<DtlsRole, ISecureHandshake>` | required | The DTLS handshake; `RealtimeMediaDefaults.LiveKit` supplies BouncyCastle. |
| `Certificate` | `X509Certificate2?` | null | The DTLS certificate; null for a self-signed ECDSA P-256 one per membership. |
| `SrtpProfiles` | `IReadOnlyList<SrtpProtectionProfile>` | AEAD AES-128-GCM, then AES-128-CM-HMAC-SHA1-80 | In preference order. |
| `IceServers` | `ReadOnlyMemory<IceServerOptions>` | empty | STUN and TURN servers used after the ones the LiveKit server sends with each join. |
| `IcePolicy` | `IceGatheringPolicy` | `All` | `RelayOnly` relays through TURN; the room also relays when the server asks (`force_relay`). |
| `GatheringTimeout` | `TimeSpan` | 5 s | How long gathering from STUN and TURN servers may take. |
| `IceTcp` | `IceTcpPolicy` | `Enabled` | Whether the room's peer connection also runs ICE over TCP to the server's `tcp passive` candidates. See [ICE-TCP](/guides/ice-tcp#livekit-rooms). |
| `Dtx` | `bool` | true | Whether subscribers may use Opus DTX on the calls' tracks; false declares `TF_NO_DTX`. |

`Codecs` must include Opus: LiveKit forwards audio without transcoding, so rooms offer and accept Opus only. `RealtimeMediaDefaults.LiveKit` returns a new instance on each read with Opus at 32000 bit/s (`OpusBitrate`); `RealtimeMediaDefaults.OpusCodec(bitrate)` makes another bitrate, 6000 to 510000. Reading it loads no native library; libopus loads when a room first joins.

## LiveKitDialer

`new LiveKitDialer(LiveKitRooms rooms)` throws `InvalidOperationException` when the route has no `Sip` options or no server API. `Routes` is the route name. `DialAsync(request, ct)` places a call and returns it admitted and `Connecting`; see [Phone Calls Through LiveKit SIP](/guides/livekit-sip). Constants: `RoomParameter` (`livekit.room`), `ParameterPrefix` (`livekit.`), `IdentityPrefix` (`sip-`). Hosting registers one as a dialer of the route when `Sip:TrunkId` is set.

## LiveKitServerClient

```csharp
public LiveKitServerClient(LiveKitServerOptions options);
```

| Member | Meaning |
| --- | --- |
| `Options` | The `LiveKitServerOptions`: `Url`, `ApiKey`, `ApiSecret` (required), `RequestTimeout` (10 s), `MaxAttempts` (3, 1 to 10), `RetryDelay` (200 ms), `HttpClient`, `TimeProvider`, `LoggerFactory`, `MeterFactory`. |
| `CreateToken(LiveKitTokenRequest)` | A user's access token for one room. |
| `CreateRoomAsync`, `DeleteRoomAsync`, `ListRoomsAsync`, `ListParticipantsAsync`, `GetParticipantAsync`, `RemoveParticipantAsync`, `UpdateParticipantAsync`, `MutePublishedTrackAsync`, `UpdateSubscriptionsAsync`, `SendDataAsync`, `UpdateRoomMetadataAsync` | RoomService. |
| `CreateSipParticipantAsync`, `TransferSipParticipantAsync` | SIP. |
| `Dispose()` | Releases the `HttpClient` it created; a client from `HttpClient` is left alone. |

Failures throw `LiveKitServerException` (`Method`, `Code`, `ServerMessage`, `StatusCode`, `Metadata`). [LiveKit Server API](/guides/livekit-server-api) covers each method, the token request, errors, and retries.

## LiveKitJoinException

Thrown when joining a room fails. `Failure` is a `LiveKitJoinFailure`; `StatusCode` is the HTTP status the server answered with, or null.

| `LiveKitJoinFailure` | Meaning |
| --- | --- |
| `Unauthorized` | The token is missing, malformed, expired, signed with an unknown key, or lacks the join grant (HTTP 401 or 403). |
| `RoomNotFound` | The room does not exist and the token may not create it (404). |
| `ServerLimit` | A server or room limit was reached (429 or 503). |
| `Refused` | The server refused the join, answered with a leave request, or broke the signal protocol. |
| `Unreachable` | The server could not be reached, or did not answer in time. |

## Related

- [LiveKit Rooms](/guides/livekit-rooms): the behavior behind these members.
- [Configuration Schema](/reference/configuration-schema#livekit): the `LiveKit` keys that build `LiveKitOptions`.
- [Hosting Extensions](/reference/hosting-extensions#addlivekit): `AddLiveKit` and what it registers.
- [Metrics And Events](/reference/metrics-and-events): the LiveKit log events, metrics, and spans.
