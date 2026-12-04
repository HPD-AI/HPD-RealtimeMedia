# LiveKit Rooms

On 2026-12-04 HPD-RealtimeMedia began joining LiveKit rooms as a participant over its own WebRTC stack, turning each selected participant into an `AudioCall` that runs through the application's handler, exchanging data messages and DTMF in rooms, and placing phone calls through LiveKit SIP. The call model gained a failure reason and a DTMF source for it. This entry lists what changed and how to move code across. It is for developers upgrading code written against the [RTP Stream Restarts](/changelog/2026-11-30-rtp-stream-restarts) release.

## Why It Changed

**Voice agents run in LiveKit rooms.** Reaching a LiveKit room took LiveKit's own SDK and a native WebRTC library beside this one, with a second call model to bridge. `HPD-Media.LiveKit` is a native room client: the LiveKit signal protocol over `/rtc/v1`, a protobuf codec with no reflection, access tokens, and the server API. `HPD-Audio.LiveKit` builds calls on it, so a handler written for browser, carrier, and SIP calls answers LiveKit participants unchanged.

**A call can outlive the connection that carries it.** A LiveKit call depends on this side's room membership, not only on its media path. When the membership ends because the signal connection is lost and cannot be recovered, or another client takes the same identity, the participant may still be in the room, yet the call cannot go on. None of the existing failure reasons said that, so `AudioCallFailure` gained `ConnectionLost`.

**Digits can arrive as messages.** LiveKit carries the digits of a phone participant as data channel messages, not as RFC 4733 events or tones. `DtmfSource` gained `DataChannel` for digits that arrive that way.

## Changed Behavior

| Before | After |
| --- | --- |
| `AudioCallFailure` had eighteen values | It has nineteen: `ConnectionLost` (`connection_lost`) is a call whose connection to the service that carries it was lost and could not be recovered |
| The signaling contract's `AudioCallFailure` schema listed eighteen reasons, with 26 conformance fixtures | The contract, still version `2.3.0`, lists `connection_lost` too; `contracts/conformance/signaling.json` holds 27 fixtures, the new one a `connection_lost` refusal with HTTP 400. The TypeScript client's `AudioCallFailure` type includes `'connection_lost'`. |
| `DtmfSource` ended with `SipInfo` | It ends with `DataChannel`: a digit carried as a message on a media service's data channel, with no tone duration |
| `RealtimeMediaDefaults` held `WebRtc`, `Sip`, and `Codecs` | It also holds `LiveKit`, the call options of LiveKit rooms (BouncyCastle DTLS and Opus), `OpusCodec(int bitrate)`, and the `OpusBitrate` constant, 32000 |
| `HPD-RealtimeMedia` and `HPD-RealtimeMedia.Hosting` brought the WebRTC, carrier, and SIP call kinds | They also bring `HPD-Audio.LiveKit`, and through it `HPD-Media.LiveKit` |
| The health checks of `AddAudioCalls(tags)` were `audio-calls-host` and `sip-{name}` | Each LiveKit route adds `livekit`, or `livekit-{route}` for a route with another name |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `AddLiveKit(section, configure)`, `AddLiveKit(options)` | `HPD-RealtimeMedia.Hosting` | Adds a LiveKit route to `AddAudioCalls`: joins the configured rooms at start, retries a room that fails, and leaves every room at stop. The section binds `LiveKitSettings`. |
| `ILiveKitRooms`, `LiveKitRooms`, `LiveKitRoom` | `HPD-Audio.LiveKit` | The rooms of one route, joined from configuration or on demand with `JoinAsync`; each joined room turns its selected participants into calls. |
| `LiveKitAudioCall`, `LiveKitParticipant` | `HPD-Audio.LiveKit` | A call with one participant (route `livekit`, id `lk:{room}:{identity}`), on a private Opus track by default; `TransferAsync` for phone participants. |
| `LiveKitDialer` | `HPD-Audio.LiveKit` | Places phone calls through LiveKit SIP on the route's name; `IAudioCallDialer` routes to it when `Sip:TrunkId` is set. |
| `LiveKitOptions`, `LiveKitAudioCallOptions`, `LiveKitSipOptions`, `LiveKitJoinOptions` | `HPD-Audio.LiveKit` | The route, its calls' media and peer connection, its dialing, and one on-demand join. |
| `LiveKitRoomConnection`, `LiveKitRoomOptions` | `HPD-Media.LiveKit` | The room client below the calls: signal connection, negotiation, tracks, permissions, participants, data channels, and session recovery by resume or full rejoin. |
| `LiveKitOptions.Data`, `LiveKitJoinOptions.Data`, `LiveKitRoom.DataEnabled`; setting `LiveKit:Data` | `HPD-Audio.LiveKit`, `HPD-RealtimeMedia.Hosting` | Rooms open LiveKit's negotiated `_reliable` (stream 100) and `_lossy` (stream 101) data channels; on by default. A route that dials with data off logs event 5570. |
| `LiveKitAudioCall.SendDataAsync`, `ReadDataAsync`, `DroppedDataMessages`; `LiveKitRoom.SendDataAsync` | `HPD-Audio.LiveKit` | Data messages with a call's participant (readers hold 256, oldest dropped and counted) or with the room. Reliable messages are numbered, kept for a replay (256 packets, 1 MiB), queued while the room recovers, and replayed after a resume; a full rejoin opens fresh channels. A message over the server's `a=max-message-size` throws `ArgumentException`. |
| DTMF on `LiveKitAudioCall` | `HPD-Audio.LiveKit` | A phone participant's LiveKit SIP `sip_dtmf` packets arrive at `ReadDtmfAsync` as `DtmfSource.DataChannel`, once each; `SendDtmfAsync` sends one `sip_dtmf` packet per digit, `A` to `D` included, spaced by the tone duration plus 50 ms. `CanSendDtmf` is true for phone participants when the room carries data. |
| `LiveKitDataMessage`, `LiveKitChatMessage`, `LiveKitTranscription`, `LiveKitTranscriptionSegment`, `LiveKitDataChannelKind`; events `LiveKitDataReceivedEvent`, `LiveKitChatMessageReceivedEvent`, `LiveKitTranscriptionReceivedEvent`, `LiveKitSipDtmfReceivedEvent` | `HPD-Media.LiveKit` | What arrives on a room's data channels. Data without a sender came through the server API. |
| `LiveKitRoomOptions.Data`, `Sctp`, `DataReceiveCapacity`; `LiveKitRoomConnection.SendDataAsync`, `SendSipDtmfAsync`, `WaitForDataChannelsAsync`, `DroppedDataMessages` | `HPD-Media.LiveKit` | Data on the room client: on by default, WebRTC's SCTP retransmission timeouts (initial 500 ms, minimum 400 ms), and 256 received messages waiting for the reader before the reliable channel's window closes. |
| `LiveKitAudioCallOptions.IceTcp`; setting `LiveKit:Network:IceTcp` | `HPD-Audio.LiveKit`, `HPD-RealtimeMedia.Hosting` | ICE over TCP to the server's `tcp passive` candidates, on by default. |
| `LiveKitServerClient`, `LiveKitServerOptions`, `LiveKitServerException` | `HPD-Media.LiveKit` | The server API over Twirp: rooms, participants, tracks, data, and SIP dialing and transfer; user tokens with `CreateToken`. |
| `LiveKitAccessToken` | `HPD-Media.LiveKit` | Mints HS256 access tokens. |
| Log events 5400 to 5499 and 5500 to 5599 | `HPD-Media.LiveKit`, `HPD-Audio.LiveKit` | The room client and server API, and rooms and calls. See [Metrics And Events](/reference/metrics-and-events). |
| `hpd.livekit.rooms`, `hpd.livekit.reconnects`, `hpd.livekit.signal.rtt`, `hpd.livekit.server.requests`, `hpd.livekit.server.duration`, `hpd.livekit.data.messages`, `hpd.livekit.data.dropped` | `HPD-Media.LiveKit` | Room memberships by state, recovery attempts, signal round-trip time, server API calls, and data packets sent, received, and dropped. |
| Activities `livekit.join`, `livekit.resume`, `livekit.rejoin`, `livekit.server`, `livekit.publish`, `livekit.dial` | `HPD-Media.LiveKit`, `HPD-Audio.LiveKit` | Spans on the `HPD.RealtimeMedia` activity source. |

## Move Code Across

**A `switch` over `AudioCallFailure` or `DtmfSource`.** Add the new values. A `switch` expression without a discard arm otherwise throws `SwitchExpressionException` when a LiveKit call fails with `ConnectionLost`.

```csharp
using HPD.Audio.Calls;

static string Explain(AudioCallFailure failure) => failure switch
{
    AudioCallFailure.RemoteBusy => "the party called is busy",
    AudioCallFailure.NoAnswer => "nobody answered",
    AudioCallFailure.MediaTimeout => "the media stopped",
    AudioCallFailure.ConnectionLost => "the connection to the media service was lost",
    _ => failure.ToString()
};

static string Origin(DtmfSource source) => source switch
{
    DtmfSource.Rfc4733 => "RTP event",
    DtmfSource.Carrier => "carrier",
    DtmfSource.InBand => "tone",
    DtmfSource.SipInfo => "SIP INFO",
    DtmfSource.DataChannel => "data channel message",
    _ => source.ToString()
};
```

**A client that matches reason names.** Accept `connection_lost`. A generated client regenerated from the contract has it already; code that keeps its own list of the eighteen names gets the nineteenth as an unknown reason until it is added.

## Next

- [Join A LiveKit Room](/getting-started/join-a-livekit-room): an agent in a room in a few lines.
- [LiveKit Rooms](/guides/livekit-rooms): which participants become calls, who hears what, and recovery.
- [Failure Reasons](/reference/failure-reasons): every reason, `connection_lost` included.
- [Changelog](/changelog/): every release that changed the API.
