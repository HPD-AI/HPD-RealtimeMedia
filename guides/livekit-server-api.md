# LiveKit Server API

This guide calls a LiveKit server's API from .NET with `LiveKitServerClient`: minting the tokens users join with, creating and deleting rooms, managing participants, and placing SIP calls, with the errors and retries each call has. It is for developers whose web backend sets up LiveKit rooms for a voice agent, with or without hosting.

## When To Use This

Your users join LiveKit rooms with LiveKit's SDKs, and each needs a token your backend mints. Your backend may also create a room before the user and the agent join, list who is in it, or remove someone. `LiveKitServerClient` does all of this over LiveKit's Twirp API with protobuf bodies (`POST {url}/twirp/livekit.{Service}/{Method}`), with no LiveKit SDK. It is in `HPD-Media.LiveKit`, namespace `HPD.Media.LiveKit`, which every package with LiveKit calls brings. It is thread safe; one instance per server is enough.

## Get The Client

With hosting, `AddLiveKit` registers the route's client as a singleton when the route has its API key and secret:

```csharp
using HPD.Audio.Calls;
using HPD.Media.LiveKit;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddLiveKit(builder.Configuration.GetSection("LiveKit"));

var app = builder.Build();
app.MapPost("/rooms/{room}/token", (string room, string user, LiveKitServerClient server) =>
    Results.Ok(server.CreateToken(new LiveKitTokenRequest { Identity = user, Room = room, TimeToLive = TimeSpan.FromHours(1) })));
app.Run();
```

It sends its requests through `IHttpClientFactory`'s named client `HPD.RealtimeMedia.LiveKit`, so configure that name to add a proxy, handlers, or resilience. With several LiveKit routes, resolve each route's client with `GetRequiredKeyedService<LiveKitServerClient>(routeName)`. Resolving the client of a route without the API key and secret throws `InvalidOperationException`.

Without hosting, create one yourself and dispose it with your app:

```csharp
using HPD.Media.LiveKit;

using var server = new LiveKitServerClient(new LiveKitServerOptions
{
    Url = new Uri("wss://livekit.example.com"),
    ApiKey = Environment.GetEnvironmentVariable("LIVEKIT_API_KEY")!,
    ApiSecret = Environment.GetEnvironmentVariable("LIVEKIT_API_SECRET")!
});

await server.CreateRoomAsync(new LiveKitCreateRoom { Name = "support-42", EmptyTimeout = TimeSpan.FromMinutes(5) });
string token = server.CreateToken(new LiveKitTokenRequest { Identity = "user-42", Room = "support-42" });
```

`Url` takes `wss`, `ws`, `https`, or `http`, optionally with a path prefix; the client swaps the scheme for HTTP. `LiveKitRooms` without hosting creates its own client from its options when the key and secret are set, and exposes it as `Server`.

## Mint User Tokens

`CreateToken` signs a LiveKit access token (an HS256 JWT) with the API secret. The token joins one room and carries what the participant may do:

| `LiveKitTokenRequest` member | Default | Meaning |
| --- | --- | --- |
| `Identity`, `Room` | required | Who joins which room. |
| `Name`, `Metadata`, `Attributes` | null | The participant's display name, metadata, and attributes. |
| `Kind` | null (standard) | The participant kind the token declares. |
| `TimeToLive` | six hours | How long the token is valid. It is valid from ten seconds before now, so a server whose clock is slightly behind accepts it. |
| `CanPublish`, `CanSubscribe`, `CanPublishData` | true | Publish tracks, subscribe, send data. |
| `CanUpdateOwnMetadata` | false | Change its own name, metadata, and attributes. |
| `CanPublishSources` | null (any) | The track sources it may publish, such as `[LiveKitTrackSource.Microphone]`. |
| `Hidden` | false | Hidden from the other participants. |

A token is a secret of its user: hand it to them and never log it. For tokens with other grants, such as room administration, use `LiveKitAccessToken.Create` with `LiveKitTokenOptions`, `LiveKitVideoGrant`, and `LiveKitSipGrant`.

## Call The API

| Method | LiveKit method | Retried |
| --- | --- | --- |
| `CreateRoomAsync(LiveKitCreateRoom)` | RoomService `CreateRoom`; returns the room when it exists | Yes |
| `DeleteRoomAsync(room)` | RoomService `DeleteRoom`; disconnects everyone | No |
| `ListRoomsAsync(names)` | RoomService `ListRooms`; every active room, or the ones named | Yes |
| `ListParticipantsAsync(room)`, `GetParticipantAsync(room, identity)` | RoomService `ListParticipants`, `GetParticipant` | Yes |
| `RemoveParticipantAsync(room, identity)` | RoomService `RemoveParticipant`; for a SIP participant, hangs up its phone leg | No |
| `UpdateParticipantAsync(LiveKitUpdateParticipant)` | RoomService `UpdateParticipant`: name, metadata, attributes, permissions | Yes |
| `MutePublishedTrackAsync(room, identity, trackSid, muted)` | RoomService `MutePublishedTrack` | Yes |
| `UpdateSubscriptionsAsync(LiveKitUpdateSubscriptions)` | RoomService `UpdateSubscriptions` | Yes |
| `SendDataAsync(LiveKitSendData)` | RoomService `SendData`; receivers see it with no sender, and a random nonce makes a retry arrive once | Yes |
| `UpdateRoomMetadataAsync(room, metadata)` | RoomService `UpdateRoomMetadata` | Yes |
| `CreateSipParticipantAsync(LiveKitCreateSipParticipant)` | SIP `CreateSIPParticipant`: places a phone call into a room through an outbound trunk | No |
| `TransferSipParticipantAsync(LiveKitTransferSipParticipant)` | SIP `TransferSIPParticipant`: transfers a phone leg and returns once the target answered | No |

Each request carries a short-lived admin token with only the grants its method needs: `roomCreate`, `roomList`, `roomAdmin` of the one room, or the SIP call grant. Tokens last ten minutes and are reused until a minute before they expire, one per grant set.

`CreateSipParticipantAsync` and `TransferSipParticipantAsync` wait as long as the server does: up to 30 seconds for the phone participant to join, or until answered with `WaitUntilAnswered`, and up to the ringing timeout for a transfer. A [LiveKit route](/guides/livekit-sip) calls them for you when it dials and transfers.

## Errors

A failed call throws `LiveKitServerException`:

| Member | Meaning |
| --- | --- |
| `Method` | The method that failed, such as `RoomService/CreateRoom` or `SIP/CreateSIPParticipant`. |
| `Code` | The Twirp error code as `LiveKitServerErrorCode`, from `Unknown` to `DataLoss`; `CodeName(code)` gives the wire name, such as `not_found`. |
| `ServerMessage` | The server's message, or this client's description of a transport failure. |
| `StatusCode` | The HTTP status, or null when no answer arrived. |
| `Metadata` | The Twirp error metadata, empty when there was none. |
| `IsNotFound`, `IsAlreadyExists`, `IsPermissionDenied`, `IsUnauthenticated`, `IsUnavailable` | The common codes. |

`unauthenticated` means the server refused the token: an unknown key, a wrong secret, or a missing grant. `bad_route` means the URL does not serve the API: it is not a LiveKit server, or the server is too old. A failure in reaching the server, or a timeout, is `Unavailable` or `DeadlineExceeded` with a null `StatusCode`. Messages carry no token, secret, or payload.

## Retries And Timeouts

Idempotent methods are retried when the server answers `unavailable`, cannot be reached, or does not answer within `RequestTimeout`. Deleting a room, removing a participant, and placing or transferring a SIP call are attempted once: a retry could act twice, or report `not_found` for an action that succeeded.

| `LiveKitServerOptions` member | Default | Effect |
| --- | --- | --- |
| `RequestTimeout` | 10 s | How long one attempt may take. SIP requests wait at least as long as the server does. |
| `MaxAttempts` | 3 | Attempts of an idempotent request, 1 to 10; 1 turns retries off. |
| `RetryDelay` | 200 ms | The delay before the first retry; each later retry waits four times longer, ±20 %. |
| `HttpClient` | null | A function that returns the `HttpClient` for a request, such as `() => factory.CreateClient("livekit")`; it is not disposed. Null for one client of its own, with pooled connections renewed every two minutes. |
| `TimeProvider`, `LoggerFactory`, `MeterFactory` | system clock, none, process-wide meter | Time, logs, and metrics. |

## Observe It

Every call is a `livekit.server` activity on the `HPD.RealtimeMedia` activity source and counts in `hpd.livekit.server.requests` (by `method` and `outcome`, `ok` or the error code) and `hpd.livekit.server.duration`. The client logs under `HPD.Media.LiveKit.LiveKitServerClient`: each answer at Debug (event 5496), a retry at Information (5498), and a failure at Warning (5497). See [Metrics And Events](/reference/metrics-and-events).

## Pitfalls

- **Every call is `unauthenticated`.** The secret is wrong, or the server's clock is far off. Keep the secret in the environment (`LiveKit__ApiSecret`).
- **`internal` from `CreateSipParticipantAsync`.** The server has no SIP service connected, which needs its Redis.
- **A room you created disappears.** LiveKit closes an empty room after its empty timeout; set `EmptyTimeout` on `LiveKitCreateRoom`.

## Next

- [LiveKit Rooms](/guides/livekit-rooms): join the rooms you create with your agent.
- [Phone Calls Through LiveKit SIP](/guides/livekit-sip): dialing and transfer through the route.
- [LiveKit Rooms And Calls](/reference/livekit#livekitserverclient): every member of the client.
