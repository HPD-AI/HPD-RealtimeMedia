# Phone Calls Through LiveKit SIP

This guide handles phone calls that LiveKit SIP bridges into LiveKit rooms: placing a call to a phone number, answering a phone caller in a room, DTMF, hanging up the phone leg, and transferring it. It is for developers whose phone calls reach a LiveKit deployment through LiveKit's SIP service.

## When To Use This

LiveKit SIP connects a SIP trunk to LiveKit rooms: each phone leg joins a room as a participant of kind `Sip`. A [LiveKit route](/guides/livekit-rooms) turns that participant into an `AudioCall` like any other, and can ask LiveKit SIP to place calls. Use this when your phone numbers and trunks are already configured in LiveKit. To connect a trunk to your service directly, with no LiveKit server between them, use [Answer SIP Calls](/guides/sip-calls) instead.

The trunks themselves live in LiveKit: an outbound trunk (`ST_...`) for dialing, and an inbound trunk with a dispatch rule that puts callers into rooms. This library does not create them.

::: info
These calls are verified against LiveKit server 1.13.11 and LiveKit SIP v1.26.0 in Docker, with Asterisk 22 as the phone network: dialing, busy and unanswered calls, hang-up, transfer, a call from the phone network, audio both ways, and DTMF both ways. No call through a carrier's trunk is verified. See [Compatibility](/reference/compatibility#livekit).
:::

## Place A Call

Set `Sip:TrunkId` on the route, with the API key and secret, which dialing needs because calls are placed through the server API:

```json
{
  "LiveKit": {
    "Url": "wss://livekit.example.com",
    "ApiKey": "APIxxxxxxxxxxxx",
    "Sip": {
      "TrunkId": "ST_xxxxxxxxxxxx",
      "From": "+15557654321"
    }
  }
}
```

Then dial through `IAudioCallDialer` with the route `livekit`:

```csharp
using HPD.Audio.Calls;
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
app.MapPost("/calls", async (DialBody body, IAudioCallDialer dialer, CancellationToken ct) =>
{
    AudioCall call = await dialer.DialAsync(new AudioCallDialRequest { To = body.To, Route = "livekit" }, ct);
    return Results.Ok(call.Id);
});
app.Run();

record DialBody(string To);
```

`DialAsync` returns the call admitted and `Connecting`. The host's handler runs once the phone answers. In order, the route:

1. Checks the request: `To` is a number or a `tel:` URI (a `sip:` URI throws `ArgumentException`), and every `livekit.` parameter is known.
2. Picks the room: `Parameters["livekit.room"]`, or `hpd-call-{call id}` (`Sip:DialRoomPrefix`). The room is created unless it exists, with an empty timeout of one minute so a room this side fails to join is not left behind, and joined unless this side is in it already.
3. Admits the call before anything is dialed, so a host at `MaxCalls` refuses it with `Busy` without creating a room or dialing. The call id is `AudioCallDialRequest.Id`, or `lk-` and 32 hex digits.
4. Asks LiveKit SIP to call the number: the route's trunk, `From` (or `Sip:From`, or the trunk's own number) as the caller number, participant identity `sip-{call id}`, `DigitsAfterAnswer` sent as DTMF once the call is answered, no dial tone in the room, the ringing timeout, and every parameter not starting with `livekit.` as the phone participant's attributes.

### Progress And Outcomes

The phone participant joins the room while the call rings, and is bound to the dialed call rather than admitted again. Its `sip.callStatus` attribute drives the call:

| `sip.callStatus` or event | The call |
| --- | --- |
| `dialing`, `ringing`, `automation` | Stays `Connecting` |
| `active` | `Connected`; the handler starts |
| The participant leaves: no answer | `Failed`: `NoAnswer` |
| The participant leaves: rejected or busy | `Failed`: `RemoteBusy` |
| The participant leaves: trunk failure | `Failed`: `Unreachable` |
| The participant leaves: media failure or connection timeout | `Failed`: `MediaTimeout` |
| Still not answered 15 s after the ringing timeout | `Failed`: `NoAnswer` (event 5560) |

When LiveKit refuses to place the call, the call fails at once:

| LiveKit's answer | The call fails with |
| --- | --- |
| `not_found` (unknown trunk), `invalid_argument`, `malformed`, `out_of_range` | `InvalidRequest` |
| `unauthenticated`, `permission_denied` (the key lacks the SIP call grant) | `AuthenticationFailed` |
| Anything else, such as `internal` when SIP is not connected to the server | `Unreachable` |

An unknown trunk or a missing grant is the route's configuration, logged at Error (event 5559); other refusals log event 5558. A room that cannot be created or joined makes `DialAsync` throw `AudioCallException` with `AuthenticationFailed` or `Unreachable`, and nothing is dialed.

### The Room Afterwards

A room the route created for the call is deleted once the call has ended, this side has left it, and nobody else is in it. A room with other participants is kept, and the server closes it after its own timeout. A room named by `livekit.room` that already existed is never deleted.

## Answer A Phone Caller

A caller that LiveKit's dispatch rule puts into a room this side is in becomes an inbound call like any participant, because `Sip` is a selected kind by default. `call.From.Number` is the caller's number from the participant's `sip.phoneNumber` attribute, and `call.To.Number` the number called, from `sip.trunkPhoneNumber`, both in E.164 with a `+`. The other attributes LiveKit SIP sets are in `LiveKitSipAttributes`: `CallStatus`, `CallId`, `TrunkId`, `HostName`.

A participant becomes a call as soon as it appears. To start the handler only once LiveKit reports the call active, select with a predicate:

```csharp
using HPD.Audio.LiveKit;
using HPD.Media.LiveKit;

var selection = new LiveKitParticipantSelection
{
    Predicate = participant => participant.Kind != LiveKitParticipantKind.Sip
        || participant.Attribute(LiveKitSipAttributes.CallStatus) == LiveKitSipCallStatus.Active
};
```

Pass it as `Participants` in the `AddLiveKit` callback, `options => options with { Participants = selection }`.

## DTMF

LiveKit SIP carries a phone participant's keys as data packets (`sip_dtmf`) on the room's reliable data channel, not as RFC 4733 events in the audio. So DTMF with a phone participant, answered or dialed, needs the room's data, which is on by default (`LiveKit:Data`). The calls use the same members as every other call kind:

```csharp
using HPD.Audio.Calls;

static async Task MenuAsync(AudioCall call, CancellationToken ct)
{
    await foreach (DtmfEvent key in call.ReadDtmfAsync(ct))
    {
        Console.WriteLine($"{call.Id}: {DtmfDigits.ToChar(key.Digit)} ({key.Source})");
        if (key.Digit == DtmfDigit.Pound && call.CanSendDtmf)
        {
            await call.SendDtmfAsync("1#", cancellationToken: ct);
        }
    }
}
```

- **Received.** A key the phone presses arrives at the call's `ReadDtmfAsync` with `DtmfSource.DataChannel` and no `Duration`, once per press: a packet the server repeats after a resume is dropped. With `DetectInBandDtmf`, the same key found in the call's audio within 200 ms is not delivered a second time.
- **Sent.** `SendDtmfAsync` sends one `sip_dtmf` packet per digit to the phone participant, and LiveKit SIP plays each to the phone as an RFC 4733 event. Every key works, `A` to `D` included. The packet carries no duration: the call waits the tone duration plus 50 ms after each digit, so the digits play as separate presses.
- **`CanSendDtmf`** is true for a SIP participant's call and a dialed call when the room carries data, and false for any other participant. Sending checks the call is `Connected`, as on every call; see [AudioCall](/reference/audio-call#senddtmfasync).

A `sip_dtmf` packet from a participant whose call is not a phone call, or from a participant that is not a call, is not a digit of any call: it is a `LiveKitSipDtmfReceivedEvent` in the room's events. Received digits are logged at Debug (event 5530), sent ones too (event 5532).

A route that dials (`Sip:TrunkId`) with `Data` false logs a startup warning (event 5570): its phone calls cannot send or receive DTMF.

## Hang Up

When a phone participant's call ends on this side, because the handler returns, the call is hung up, fails here, or the host stops, the route removes the participant from the room through the server API, and LiveKit SIP hangs up the phone leg (event 5546). A participant that already left, or whose call was transferred, is not removed. A failed removal is logged (event 5547) and the leg may stay in the room.

This needs the API key and secret. `Sip:RemoveOnHangUp` (default true) turns it off. When it is on and no credentials are set, the phone leg stays in the room, the call cannot be transferred, and the route logs a startup warning (event 5551).

A dialed call hung up while it is being placed is handled too: once the phone leg exists it is removed, and a call hung up before the request was sent is never dialed (event 5564).

## Transfer A Call

`LiveKitAudioCall.TransferAsync` asks LiveKit SIP to transfer the phone leg (a blind SIP transfer with REFER). It returns once the transfer completed and the call ended with `Transferred`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.LiveKit;

static async Task HandOffAsync(AudioCall call, CancellationToken ct)
{
    if (call is LiveKitAudioCall { CanTransfer: true } livekit)
    {
        try
        {
            await livekit.TransferAsync("+15557654321", ct);
        }
        catch (AudioCallException exception)
        {
            Console.WriteLine($"Transfer failed: {exception.Reason}");
        }
    }
}
```

`CanTransfer` is true for a SIP participant's call, or a dialed call, when the route has the server API. The target is a number (sent as `tel:+15557654321`) or a `tel:`, `sip:`, or `sips:` URI, used as given. The target may ring for `Sip:RingingTimeout` when the route dials, else LiveKit's default of 30 seconds. After LiveKit reports the transfer complete, the call waits up to five seconds for the phone leg to leave, then ends as `Transferred` anyway (event 5552).

A failed transfer throws `AudioCallException`, and the call goes on:

| LiveKit's answer | `Reason` |
| --- | --- |
| `resource_exhausted` (busy) | `RemoteBusy` |
| `deadline_exceeded` (no answer) | `NoAnswer` |
| `not_found` | `NotFound` |
| `permission_denied`, `failed_precondition`, `unimplemented`, `aborted` | `Declined` |
| `unauthenticated` | `AuthenticationFailed` |
| `invalid_argument`, `malformed`, `out_of_range` | `InvalidRequest` |
| `canceled` | `InvalidState` |
| Anything else | `Unreachable` |

A call that is not a SIP participant's, not connected, or already transferring throws `AudioCallException` with `InvalidState`; a route without the API key and secret throws `InvalidOperationException`.

## Run LiveKit SIP Locally

To try these calls on one machine, run Redis, the LiveKit server, LiveKit SIP, and a PBX as the phone network in Docker. The arrangement that works, including on Docker Desktop for macOS, which has no host networking, puts all four containers on one Docker network with fixed addresses, for example:

```bash
docker network create --subnet 172.30.20.0/24 livekit-sip
```

| Container | Address | Image |
| --- | --- | --- |
| Redis | `172.30.20.30` | `redis:7` |
| LiveKit server | `172.30.20.10`, signal port and RTC UDP ports published on `127.0.0.1` | `livekit/livekit-server:v1.13.11`, started with `--dev --bind 0.0.0.0` |
| LiveKit SIP | `172.30.20.11` | `livekit/sip:v1.26.0` |
| The PBX, such as Asterisk 22 | `172.30.20.20` | Your choice |

The server's configuration (`LIVEKIT_CONFIG`) names the Redis address and offers candidates on the Docker network as well as on loopback. Leave `node_ip` unset: the SIP bridge reaches the server at its address on the Docker network, and your application on the host reaches it through the published ports.

```yaml
port: 7880
redis:
  address: 172.30.20.30:6379
rtc:
  udp_port: 50000-50005
  use_external_ip: false
  enable_loopback_candidate: true
  ips:
    includes:
      - 127.0.0.0/8
      - 172.30.20.0/24
```

LiveKit SIP's configuration (`SIP_CONFIG_BODY`) names the same Redis and the server's address on the network:

```yaml
api_key: devkey
api_secret: secret
ws_url: ws://172.30.20.10:7880
redis:
  address: 172.30.20.30:6379
sip_port: 5060
rtp_port: 20000-20199
use_external_ip: false
```

SIP and RTP between LiveKit SIP and the PBX stay on the Docker network. Create the trunks with LiveKit's SIP API: an outbound trunk whose address is the PBX (`172.30.20.20:5060`), and for calls from the phone network an inbound trunk that allows the PBX's address, with a dispatch rule that puts its callers into a room. Point the PBX's trunk at LiveKit SIP (`172.30.20.11:5060`). Your application connects to `ws://127.0.0.1:7880` with `devkey` and `secret`.

## Options

| Key | `LiveKitSipOptions` | Default | Effect |
| --- | --- | --- | --- |
| `Sip:TrunkId` | `TrunkId` | none: the route does not dial | The LiveKit SIP outbound trunk calls are placed through. Needs `ApiKey` and `ApiSecret`. |
| `Sip:From` | `From` | the trunk's number | The caller number; `AudioCallDialRequest.From` overrides it per call. |
| `Sip:RingingTimeout` | `RingingTimeout` | `00:01:00` | How long a call, or a transfer target, may ring; at most `00:10:00`. `AudioCallDialRequest.RingingTimeout` overrides it per call. |
| `Sip:DialRoomPrefix` | `DialRoomPrefix` | `hpd-call` | The prefix of the room each dialed call gets, `{prefix}-{call id}`. |
| none | `DialRoomEmptyTimeout` | one minute | How long a room the route creates stays open when nobody joins it. |
| `Sip:RemoveOnHangUp` | `LiveKitOptions.RemoveSipOnHangUp` | `true` | Whether a phone participant is removed from the room when its call ends here. |

`Sip:From`, `Sip:RingingTimeout`, or `Sip:DialRoomPrefix` without `Sip:TrunkId` fail the start with a message naming the key, and so does `Sip:TrunkId` without the API key and secret.

## Pitfalls

- **`DialAsync` throws `ArgumentException`: `No route 'livekit' can place calls`.** The route has no `Sip:TrunkId`, so it does not dial.
- **Every call fails with `Unreachable` and `internal`.** The LiveKit server has no SIP service connected; LiveKit SIP needs the server's Redis.
- **Every call fails with `InvalidRequest` and event 5559.** The trunk id is wrong.
- **The phone leg stays after the handler returns.** The route has no API key and secret, or `Sip:RemoveOnHangUp` is false.
- **No digits arrive, and `SendDtmfAsync` throws `NotSupportedException`.** The room carries no data (`LiveKit:Data` is false; event 5570 at start when the route dials).

## Next

- [LiveKit Rooms](/guides/livekit-rooms): selection, visibility, data, ending, and reconnection for every LiveKit call.
- [DTMF](/guides/dtmf): the same digit members on every call kind.
- [LiveKit Server API](/guides/livekit-server-api): `CreateSipParticipantAsync` and `TransferSipParticipantAsync` directly.
- [IAudioCallDialer](/reference/audio-call-dialer): the dial request and routing across routes.
