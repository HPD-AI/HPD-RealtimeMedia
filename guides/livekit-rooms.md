# LiveKit Rooms

This guide runs calls in LiveKit rooms: which participants become calls, who each call is with, who hears what, data messages, how calls end, joining rooms on demand, and what happens while a room recovers a lost connection. It is for developers who put a voice agent or another call handler into LiveKit rooms.

## When To Use This

Use a LiveKit route when people talk to your service through a LiveKit server: from a web or mobile app built on LiveKit's SDKs, or from a phone bridged into a room by LiveKit SIP. Your service joins the room as one more participant over HPD-RealtimeMedia's own WebRTC stack. Every participant it selects becomes an `AudioCall` that runs through the same handler as browser, carrier, and SIP calls.

The route only connects out, to the server's signal port and media ports, so it runs in a worker service with no web server. `AddLiveKit` is in `HPD-RealtimeMedia.Hosting`; the types are in `HPD.Audio.LiveKit` and `HPD.Media.LiveKit`. [Join A LiveKit Room](/getting-started/join-a-livekit-room) runs the smallest version end to end.

LiveKit rooms carry audio only here: video tracks are never subscribed, and end-to-end encrypted tracks are refused.

## Join Rooms At Start

List the rooms in configuration. Each is joined when the application starts and kept joined until it stops:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.LiveKit;
using HPD.Audio.Primitives;
using HPD.Media.LiveKit;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls<Agent>(options => options with { MaxCalls = 20 })
    .AddLiveKit(builder.Configuration.GetSection("LiveKit"), options => options with
    {
        Participants = new LiveKitParticipantSelection
        {
            Kinds = [LiveKitParticipantKind.Standard, LiveKitParticipantKind.Sip],
            Predicate = participant => participant.Attribute("role") != "observer"
        }
    });
builder.Build().Run();

sealed class Agent : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

```json
{
  "LiveKit": {
    "Url": "wss://livekit.example.com",
    "ApiKey": "APIxxxxxxxxxxxx",
    "Rooms": [ "support", "sales" ]
  }
}
```

Set `LiveKit__ApiSecret` in the environment. Rooms in `Rooms` need the key and secret, because the route mints their tokens. The rooms are joined concurrently; one that fails to join is joined again with a back-off of 0 s, 0.3 s, 1.2 s, 2.7 s, 4.8 s, then every 7 s, each with ±20 % jitter, and the application starts anyway. So is a configured room whose membership ends without the application leaving it, unless another client took over this side's identity (status `TakenOver`, event 5545 at Error). `LiveKitRooms.ConfiguredRooms` reports each room's status, failed attempts, and last error; the `livekit` health check reads it.

Each membership joins with its own identity, `hpd-agent-` and eight random hex digits, so two instances of the service in one room never evict each other. Set `Identity` for a fixed one, and then run one instance per identity.

## Join A Room On Demand

Resolve `ILiveKitRooms` and call `JoinAsync`. A common shape is a web app that creates a room for a user, gives the user a token, and asks the service to join:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.LiveKit;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
    {
        call.OutboundAudio.TryWrite(frame);
    }
})
.AddLiveKit(builder.Configuration.GetSection("LiveKit"));

var app = builder.Build();
app.MapPost("/rooms/{room}/agent", async (string room, ILiveKitRooms rooms, CancellationToken ct) =>
{
    LiveKitRoom joined = await rooms.JoinAsync(room, cancellationToken: ct);
    return Results.Ok(joined.Sid);
});
app.Run();
```

`JoinAsync` returns the room once joined, or the room already joined under that name. It throws `LiveKitJoinException` when the server refuses or cannot be reached (`Failure`: `Unauthorized`, `RoomNotFound`, `ServerLimit`, `Refused`, `Unreachable`). A room joined on demand is left when its last call ends; pass `new LiveKitJoinOptions { LeaveWhenEmpty = false }` to stay. `LiveKitJoinOptions` also takes a `Token` to join with instead of minting one (it must name the room), and per-room `Identity`, `Name`, `Attributes`, `Metadata`, `Participants`, and `TrackVisibility`. Leave a room with `room.LeaveAsync()`: every call of the room ends with `HungUp`.

`LeaveWhenEmpty` acts when a room's last call ends, so a room joined on demand that nobody ever joins stays joined until the server closes it. LiveKit closes a room shortly after its last standard or ingress participant leaves (the reason `ROOM_CLOSED`); the agent does not count, and a room nobody joined closes when its empty timeout passes. A room joined on demand then ends for good. A configured room is joined again with the same back-off as a failed join (0 s, 0.3 s, 1.2 s, 2.7 s, 4.8 s, then every 7 s): the server creates the room again, and the agent joins with a fresh identity.

## Which Participants Become Calls

| Participant kind | A call by default |
| --- | --- |
| `Standard` (a person through a LiveKit SDK) | Yes |
| `Sip` (a phone leg bridged by LiveKit SIP) | Yes |
| `Agent`, `Egress` (recorders), `Ingress`, `Connector`, `Bridge` | No |

So two agents in one room do not answer each other, and a recorder is never a caller. `LiveKitParticipantSelection` sets the kinds and an optional `Predicate`. The predicate runs on the room's event loop each time a participant appears or changes, until it becomes a call, so keep it fast and do not call back into the room. A participant that does not pass yet becomes a call when a later change makes it pass, for example once an attribute is set.

A selected participant becomes an inbound call with the id `lk:{room}:{identity}` as soon as it appears, whether it was in the room when this side joined or joined later. The id stays the same when the participant rejoins and when this side does.

### Call Limits And Refused Participants

When the host already runs `MaxCalls` calls, a newly selected participant is refused: nothing is published for them, the refusal is logged (event 5512, Warning) and counted in `hpd.calls.refused` with reason `host_full`, and the participant stays refused until they leave the room and join again. A participant whose call already exists on the host is refused the same way.

## Who The Call Is With

| Member | Value |
| --- | --- |
| `Route` | `livekit`, or the route's `RouteName` |
| `Direction` | `Inbound` for every participant; `Outbound` for a call [placed through LiveKit SIP](/guides/livekit-sip) |
| `From.UserId` | The participant's identity |
| `From.DisplayName` | The participant's name, or null |
| `From.Number` | For a SIP participant, `sip.phoneNumber` in E.164 with a `+`; otherwise null |
| `To.UserId` | This side's identity in the room |
| `To.Uri` | `livekit:{room}` |
| `To.Number` | For a SIP participant, `sip.trunkPhoneNumber` in E.164 with a `+`; otherwise null |

Identities are logged; phone numbers follow the host's identity logging rules. See [Call Identity](/guides/call-identity).

## When A Call Is Connected

Each call publishes its own Opus track, named `hpd:{identity}`. The call is `Connected`, and the handler starts, once that track is published and its participant is permitted to subscribe to it. The participant's audio starts when their first microphone track is subscribed. Before that, and while they are muted or have unpublished it, `ReadAudioAsync` yields nothing: no silence is made up. Their other audio tracks, such as screen-share audio, are not received. A track the participant publishes end-to-end encrypted is refused: `TrackRefusal` is `Encrypted` and the call hears nothing from it (event 5521).

Outbound audio is Opus at 48 kHz in 20 ms packets with in-band FEC, paced like any RTP call. `Playback.Accuracy` is `Sent`, and `ClearOutboundAudioAsync` clears only that call. Every packet carries its RFC 6464 audio level, so the server's active speaker detection sees this side speaking. The call's frames are 16-bit PCM at 48000 Hz, mono.

## Who Hears What

`TrackVisibility` decides who may subscribe to the track each call publishes:

| `TrackVisibility` | Who may subscribe |
| --- | --- |
| `Private` (default) | The call's own participant, and every `Egress` participant |
| `Room` | Every participant |

With `Private`, each person hears only their own conversation, and a room recording made by LiveKit Egress still contains this side, because egress participants may subscribe to every track. Use `Room` when observers should hear every conversation. With `Room` and more than one selected kind, every participant hears the calls of the others; the route logs a startup warning (event 5541).

## LiveKit Members On A Call

Type the handler's call as `AudioCall` and cast to `LiveKitAudioCall` only for LiveKit members:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.LiveKit;
using HPD.Audio.Primitives;

sealed class Agent(ILogger<Agent> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        if (call is LiveKitAudioCall livekit)
        {
            log.LogInformation("{Identity} ({Kind}) in {Room}", livekit.Participant.Identity, livekit.Participant.Kind, livekit.Room.Name);
            livekit.ParticipantChanged += participant => log.LogInformation("{Identity} changed", participant.Identity);
        }

        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

| Member | Meaning |
| --- | --- |
| `Room` | The `LiveKitRoom` the call is in. |
| `Participant` | The participant as they are now: `Identity`, `Sid`, `Name`, `Kind`, `Attributes`, `Metadata`, and `Attribute(name)`. `Sid` changes when they rejoin. |
| `ParticipantChanged` | Raised with the participant when their name, attributes, or metadata change, or they rejoin. Handlers run in order on the call's own worker; an exception is logged (event 5524) and ignored. |
| `Speaking` | Whether the server's active speaker detection says the participant is speaking. |
| `Quality` | The participant's connection quality as the server last measured it (`Poor`, `Good`, `Excellent`, `Lost`), or null before the first report. |
| `TrackRefusal` | Why the participant's microphone track is not received, or null. |
| `SendDataAsync`, `ReadDataAsync`, `DroppedDataMessages` | Data messages with the participant. See [Send And Receive Data](#send-and-receive-data). |
| `CanTransfer`, `TransferAsync` | Transfer of a SIP participant's call. See [Phone Calls Through LiveKit SIP](/guides/livekit-sip#transfer-a-call). |
| `Statistics` | Packets received and dropped from the participant's track across track changes, and the round-trip time from the RTCP of the call's own track. |

## Room Events

`LiveKitRoom.ReadEventsAsync` reports what happens in the room, to any number of readers at once. Each reader starts with the events after it started; one that falls 256 events behind loses its oldest. The sequence ends after the state `Left`.

```csharp
using HPD.Audio.LiveKit;
using HPD.Media.LiveKit;

static async Task WatchAsync(LiveKitRoom room, CancellationToken ct)
{
    await foreach (LiveKitRoomEvent next in room.ReadEventsAsync(ct))
    {
        switch (next)
        {
            case LiveKitRoomParticipantJoinedEvent joined:
                Console.WriteLine($"{joined.Participant.Identity} is in the room (present at join: {joined.AlreadyPresent})");
                break;
            case LiveKitRoomParticipantLeftEvent left:
                Console.WriteLine($"{left.Participant.Identity} left: {left.Reason}");
                break;
            case LiveKitActiveSpeakersChangedEvent speakers:
                Console.WriteLine($"{speakers.Speakers.Count(speaker => speaker.Active)} speaking");
                break;
            case LiveKitChatMessageReceivedEvent chat:
                Console.WriteLine($"{chat.Message.SenderIdentity}: {chat.Message.Text}");
                break;
            case LiveKitRoomStateChangedEvent state:
                Console.WriteLine($"room {state.State}");
                break;
        }
    }
}
```

Every participant is reported, whether or not it is a call. `LiveKitRoomParticipantChangedEvent` reports changes and rejoins, and `LiveKitConnectionQualityChangedEvent` quality reports. `room.Participants`, `room.Calls`, `room.State`, and `room.LocalParticipant` are snapshots that stay current. `SetAttributesAsync` sets this side's own attributes; the minted token allows it.

A `LiveKitRoomParticipantLeftEvent` can arrive without a joined event before it. The server batches the join of a participant that publishes nothing for up to 3 seconds, and a participant that leaves within that window is reported only as leaving, with the reason.

With data on, the events also carry what arrives on the room's data channels and is not a call's: `LiveKitDataReceivedEvent`, `LiveKitChatMessageReceivedEvent`, `LiveKitTranscriptionReceivedEvent`, and `LiveKitSipDtmfReceivedEvent`. See [Send And Receive Data](#send-and-receive-data).

## Send And Receive Data

Rooms carry LiveKit data by default: setting `LiveKit:Data`, `LiveKitOptions.Data`, or `LiveKitJoinOptions.Data` for one room joined on demand; `room.DataEnabled` says whether a room does. Each room's peer connection then opens the two channels a LiveKit server opens for every client: `_reliable` (ordered and retransmitted) and `_lossy` (unordered and sent once). They run SCTP over the connection's DTLS, as [Data Channels](/guides/data-channels) describes. Data also carries the keys of phone participants; see [Phone Calls Through LiveKit SIP](/guides/livekit-sip#dtmf).

A call sends to its own participant, and reads what that participant sends:

```csharp
using System.Text;
using HPD.Audio.Calls;
using HPD.Audio.LiveKit;
using HPD.Audio.Primitives;
using HPD.Media.LiveKit;

sealed class Agent(ILogger<Agent> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        if (call is LiveKitAudioCall { Room.DataEnabled: true } livekit)
        {
            _ = LogMessagesAsync(livekit);
            await livekit.SendDataAsync(Encoding.UTF8.GetBytes("{\"state\":\"listening\"}"), topic: "agent-state", cancellationToken: ct);
        }

        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }

    private async Task LogMessagesAsync(LiveKitAudioCall call)
    {
        // Ends when the call ends.
        await foreach (LiveKitDataMessage message in call.ReadDataAsync())
        {
            log.LogInformation("{Topic}: {Bytes} bytes on {Channel}", message.Topic, message.Payload.Length, message.Channel);
        }
    }
}
```

| Send | To |
| --- | --- |
| `LiveKitAudioCall.SendDataAsync(payload, topic, reliable)` | The call's participant only |
| `LiveKitRoom.SendDataAsync(payload, topic, to, reliable)` | Everyone in the room, or the identities in `to` |

Receivers see this side as the sender. A reliable send (the default) returns once the message is in the channel's send buffer, waiting while the channels open. A lossy send returns at once; a message the channel cannot take, because it is not open, the room is recovering, or its buffer is full, is dropped and counted.

What arrives goes to one place:

| Received | Goes to |
| --- | --- |
| A message from a call's participant, to this side or to everyone | That call's `ReadDataAsync` |
| A message from anyone else, or from the server API (`SenderIdentity` and `SenderSid` null) | `LiveKitDataReceivedEvent` in `ReadEventsAsync` |
| Chat messages and transcriptions | `LiveKitChatMessageReceivedEvent` and `LiveKitTranscriptionReceivedEvent` |
| A message addressed to other participants | Nowhere: dropped |

Any number of `ReadDataAsync` readers may read at once. Each sees the messages received while it reads, in order on the reliable channel, and holds up to 256 unread; beyond that its oldest is dropped and counted in `DroppedDataMessages` (event 5533). Reading ends when the call ends.

**Size.** A message whose packet (payload, topic, and LiveKit's framing) is larger than the server's `a=max-message-size` throws `ArgumentException`. LiveKit server 1.13.11 states 65535 bytes; the room logs the limit when a channel opens (event 5467).

**Recovery.** Every reliable message this side sends is numbered, and the last 256 packets, up to 1 MiB, are kept. While the room recovers a lost session, reliable sends are queued, numbered, and sent in order once it recovers; after 256 queued packets or 1 MiB, further sends wait for the recovery. A resume replays every kept message the server did not receive (event 5469), and receivers drop repeats, so each message arrives once. A full rejoin opens fresh channels on the new peer connection and sends the queued messages on them; messages sent shortly before the session was lost may not have reached the server (event 5471). Channels that close while the room is joined make the room rejoin (event 5468).

**Errors.** A send throws `InvalidOperationException` when the room carries no data or its channels could not be opened. `LiveKitAudioCall.SendDataAsync` throws `AudioCallException` with `InvalidState` after the call ended; `LiveKitRoom.SendDataAsync` throws `ObjectDisposedException` after the room was left. Data needs signal protocol 18; an older server makes the room log event 5475.

## How Calls End

| Event | The call ends |
| --- | --- |
| The handler returns, or `HangUpAsync` | `HungUp`. The call's track is unpublished and the participant's unsubscribed; they stay in the room and do not become a call again until they leave and rejoin. A SIP participant's phone leg is hung up as well, see [Phone Calls Through LiveKit SIP](/guides/livekit-sip#hang-up). |
| The participant leaves: client initiated, removed by the server API, or any other reason not below | `RemoteHungUp` |
| A SIP participant leaves: no answer, rejected or busy, trunk failure | `Failed`: `NoAnswer`, `RemoteBusy`, `Unreachable` |
| The participant's connection timed out or their media failed | `Failed`: `MediaTimeout` |
| The server unpublishes the call's track | `RemoteHungUp` (event 5523) |
| The room is deleted or closed | Every call `RemoteHungUp` |
| Another client joins with this side's identity, the server disconnects this side for another reason, or the room cannot recover a lost connection within `ReconnectTimeout` | Every call `Failed`: `ConnectionLost` |
| `room.LeaveAsync()` | Every call of the room `HungUp` |
| The application stops (`LiveKitRooms.StopAsync`) | Every call `HostStopped`; every room is left |

`AudioCallFailure.ConnectionLost` (`connection_lost`) means this side's connection to the room ended; the participant may still be there. See [Failure Reasons](/reference/failure-reasons).

## Reconnection

A room whose connection breaks recovers it instead of ending its calls. While it recovers, the room's state is `Reconnecting` and every call of the room is `Disconnected` (event 5504). Once it recovers, the room is `Joined` and the calls are `Connected` again (event 5505). After a full rejoin, a call reports `Connected` only once its sending moved to its republished track (event 5529), so audio written after that goes out on the new track.

| Trigger | Recovery |
| --- | --- |
| The signal connection closed or its keepalive timed out; media stayed disconnected for 2 s (ICE consent failing); the server asks to resume | **Resume**: a new signal connection rejoins the same session; the server sends its state and fresh ICE servers, and an ICE restart moves media to a new path. Media keeps flowing on the old path while it works. |
| The peer connection failed; a resume was refused or did not settle within 15 s; the server asks for a full reconnect (for example after `STATE_MISMATCH`) or moves the participant | **Full rejoin**: new signal and peer connections and a new participant id. Every call's track is published again under the same client track id, permissions and subscriptions are rebuilt, and participants are matched by identity, so the calls survive. |
| The server asks to disconnect | The membership ends; calls end as the table above says. |

Attempts back off 0 s, 0.3 s, 1.2 s, 2.7 s, 4.8 s, then every 7 s, each with ±20 % jitter. `ReconnectTimeout` (default one minute) after the connection was lost, the membership ends and every call fails with `ConnectionLost`. The 2 s wait before a resume and the 15 s settle time are fixed.

**Audio during the gap.** Outbound audio written while the room's media is down is dropped and counted, not queued: `Playback` reports it as not played, and when media flows again the call logs how much was dropped (event 5528). The participant's audio has a gap. After a full rejoin, the participant's microphone track is subscribed again; the call follows the first microphone track a participant publishes, and a later one only after that one is unpublished.

Data messages are queued and replayed across a recovery; see [Send And Receive Data](#send-and-receive-data).

The room client counts attempts in `hpd.livekit.reconnects` (by `kind` and `outcome`) and traces them as `livekit.resume` and `livekit.rejoin`. See [Metrics And Events](/reference/metrics-and-events).

## Options

The keys of the `LiveKit` section are in [Configuration Schema](/reference/configuration-schema#livekit). Two of them decide what each room's peer connection carries besides audio:

| Key | Option | Default | Effect |
| --- | --- | --- | --- |
| `Data` | `LiveKitOptions.Data` (`LiveKitJoinOptions.Data` per room) | `true` | The `_reliable` and `_lossy` data channels: data messages, chat, transcriptions, and DTMF with phone participants. |
| `Network:IceTcp` | `LiveKitAudioCallOptions.IceTcp` | `Enabled` | ICE over TCP to the server's `tcp passive` candidates, for networks that block outgoing UDP. See [ICE-TCP](/guides/ice-tcp#livekit-rooms). |

Options that configuration does not hold:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Participants.Predicate` | `Func<LiveKitParticipant, bool>?` | null | A test a participant of a selected kind must also pass. |
| `Metadata`, `Attributes` | `string?`, `IReadOnlyDictionary<string, string>?` | null | What minted tokens carry for this side. |
| `JoinTimeout` | `TimeSpan` | 10 s | How long connecting and the server's join response may take together. |
| `PublishTimeout` | `TimeSpan` | 10 s | How long publishing a call's track may wait for the server; a call whose track is not published in time fails with `ConnectionLost`. |
| `ConfigureWebSocket` | `Action<ClientWebSocketOptions>?` | null | Adjusts the signal WebSocket: a proxy, client certificates, certificate validation. |
| `Calls` | `LiveKitAudioCallOptions` | `RealtimeMediaDefaults.LiveKit` | The calls' media and the room's peer connection: codecs, `Dtx`, DTLS, `IceServers`, `IcePolicy`, ports, addresses. |

[LiveKit Rooms And Calls](/reference/livekit) lists every member.

## Pitfalls

- **No call ever appears.** The participant's kind is not selected, the predicate returns false (event 5511 at Debug), or the host is full (event 5512).
- **A call connects but hears nothing.** The participant has not published a microphone, is muted, or publishes an encrypted track (`TrackRefusal`).
- **A configured room stays unjoined with status `TakenOver`.** Two instances share a fixed `Identity`. Leave `Identity` unset or give each instance its own.
- **`ws` or `http` to a remote server.** Tokens travel in clear; the route logs a startup warning (event 5540). Use `wss`.
- **`SendDataAsync` throws `InvalidOperationException`.** The room carries no data: `Data` is false for the route or for that join.
- **A data message never arrives.** It was addressed to other identities, it was lossy and dropped (`hpd.livekit.data.dropped`), or a reader fell 256 messages behind (event 5533).
- **Opus is required.** LiveKit forwards audio without transcoding, so calls publish Opus. Where libopus does not load, `JoinAsync` throws `InvalidOperationException`.

## Next

- [Phone Calls Through LiveKit SIP](/guides/livekit-sip): dial a phone number into a room, DTMF, hang up, and transfer.
- [LiveKit Server API](/guides/livekit-server-api): create rooms and mint user tokens.
- [LiveKit Rooms And Calls](/reference/livekit): every type and member.
- [Firewalls And Ports](/guides/firewalls-and-ports#livekit-rooms): what a LiveKit route needs from the network.
