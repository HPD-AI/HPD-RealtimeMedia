# Join A LiveKit Room

Build a .NET service with no web server that joins a LiveKit room as an agent and echoes every person who joins it. This page is for developers who run voice agents in LiveKit rooms.

## Prerequisites

- The .NET 10 SDK or later.
- Docker, to run a LiveKit server on your machine. Any LiveKit server works; these steps use `livekit/livekit-server:v1.13.11`, the version the library is tested against.
- Chrome, for the person who joins the room from a web page.

You do not need a LiveKit SDK, a LiveKit Cloud account, or a native WebRTC library: the service joins the room over HPD-RealtimeMedia's own WebRTC stack. It only connects out to the server, so it needs no public address and no open inbound port.

::: info
These steps run against LiveKit server 1.13.11 in Docker on macOS, with Chrome and `livekit-client` 2.25.0 on the page: the echo comes back at about 40 dB. See [Compatibility](/reference/compatibility).
:::

## Run A LiveKit Server

Save this as `livekit.yaml`. It makes the server advertise `127.0.0.1` on four fixed UDP ports, published one to one, and turns on the server's TURN relay. On Docker Desktop, UDP sent straight to a container's published ports does not complete an ICE check for any client, Chrome included; the relay on port 3478 carries the media instead:

```yaml
port: 7880
rtc:
  udp_port: 50000-50003
  use_external_ip: false
  node_ip: 127.0.0.1
  enable_loopback_candidate: true
turn:
  enabled: true
  udp_port: 3478
  relay_range_start: 50010
  relay_range_end: 50019
  allow_restricted_peer_cidrs: [127.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 10.0.0.0/8]
```

Start the server in development mode. `--dev` creates the API key `devkey` with the secret `secret`:

```bash
docker run --rm --name livekit \
  -p 127.0.0.1:7880:7880/tcp \
  -p 127.0.0.1:50000-50003:50000-50003/udp \
  -p 127.0.0.1:3478:3478/udp \
  -p 127.0.0.1:50010-50019:50010-50019/udp \
  -e LIVEKIT_CONFIG="$(cat livekit.yaml)" \
  livekit/livekit-server:v1.13.11 --dev --bind 0.0.0.0
```

## Create The Project

```bash
dotnet new worker -o RoomAgent
cd RoomAgent
rm Worker.cs
dotnet add package HPD-RealtimeMedia.Hosting
```

## Write The Service

Replace `Program.cs` with this:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Media.LiveKit;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls<Agent>()
    .AddLiveKit(builder.Configuration.GetSection("LiveKit"));
IHost app = builder.Build();

// A token for one person to join the same room from the page (a local test only: tokens are secrets).
LiveKitServerClient server = app.Services.GetRequiredService<LiveKitServerClient>();
Console.WriteLine(server.CreateToken(new LiveKitTokenRequest { Identity = "user-1", Room = "support" }));

app.Run();

sealed class Agent(ILogger<Agent> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        log.LogInformation("Call {Id} from {User} via {Route}", call.Id, call.From?.UserId, call.Route);
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    }
}
```

Replace `appsettings.json` with this:

```json
{
  "LiveKit": {
    "Url": "ws://127.0.0.1:7880",
    "ApiKey": "devkey",
    "Rooms": [ "support" ]
  }
}
```

## Write The Page

Save this as `join.html` in any folder. It loads LiveKit's own browser SDK, `livekit-client`, from a CDN:

```html
<!doctype html>
<html>
<body>
  <input id="token" placeholder="paste the token" size="60">
  <button id="join">Join</button>
  <pre id="log"></pre>
  <script src="https://cdn.jsdelivr.net/npm/livekit-client@2.25.0/dist/livekit-client.umd.js"></script>
  <script>
    const log = (text) => document.getElementById('log').textContent += text + '\n';
    document.getElementById('join').onclick = async () => {
      const room = new LivekitClient.Room();
      room.on(LivekitClient.RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (track.kind === 'audio') {
          document.body.appendChild(track.attach());
          log(`hearing ${participant.identity}`);
        }
      });
      await room.connect('ws://127.0.0.1:7880', document.getElementById('token').value);
      await room.localParticipant.setMicrophoneEnabled(true);
      log(`joined ${room.name}`);
    };
  </script>
</body>
</html>
```

## Run It

Start the service with the API secret in the environment, which configuration reads as `LiveKit:ApiSecret`:

```bash
export LiveKit__ApiSecret=secret
dotnet run
```

Copy the token it prints. In another terminal, serve the page from its folder, because Chrome opens the microphone only on `localhost` or HTTPS:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000/join.html` in Chrome, paste the token, click **Join**, and allow the microphone.

## You Succeeded If

- The service logs `LiveKit room support (RM_...) joined as hpd-agent-... on route livekit; 0 other participant(s).`
- When you click **Join**, it logs `Call lk:support:user-1 from user-1 via livekit`.
- The page shows `joined support` and `hearing hpd-agent-...`, and you hear your own voice back.
- Closing the tab ends the call as `RemoteHungUp`. The service stays in the room for the next person.

## What Happens

**`AddLiveKit`** binds the `LiveKit` section into a LiveKit route. When the service starts, the route joins every room in `Rooms` as a participant of kind `agent`, with a token it mints from `ApiKey` and `ApiSecret` and an identity of `hpd-agent-` and eight random hex digits. A room that fails to join is joined again in the background; the service starts anyway.

**Each person becomes a call.** Standard and SIP participants in the room, present at join or joining later, become calls with the id `lk:{room}:{identity}`. Other agents, recorders, and ingress participants do not. `call.From.UserId` is the participant's identity and `call.Route` is `livekit`.

**Each call publishes its own track.** The call sends its outbound audio as Opus on a track only its participant may subscribe to, so a second person in the room gets a call of their own and does not hear the first. The call is connected once that track is published; the handler starts then.

**`ReadAudioAsync`** yields the participant's microphone track as 16-bit PCM frames at 48000 Hz, mono. It yields nothing until the participant publishes a microphone, and nothing while they are muted.

**`LiveKitServerClient`** is the server API, registered by `AddLiveKit` when the API key and secret are set. `CreateToken` mints the token a person joins with; in a real app your web backend does this. See [LiveKit Server API](/guides/livekit-server-api).

**Ending.** When the participant leaves, the call ends with `RemoteHungUp`. When the handler returns, the call's track is unpublished and the participant stays in the room. When the service stops, every call ends with `HostStopped` and the room is left.

## Troubleshooting

### The Service Logs `LiveKitRoomJoinFailed`

The detail names the failure. `Unauthorized` means the key or secret is wrong: check `LiveKit__ApiSecret`. `Unreachable` means nothing answers at `Url`: check that the container runs and publishes port 7880.

### The Page Joins But Nobody Hears Anything

On macOS, Docker Desktop has no host networking: a server in a container advertises the container's own address unless `node_ip` says otherwise, and UDP sent straight to its published ports fails ICE. Keep `node_ip: 127.0.0.1`, `use_external_ip: false`, and the `turn` section, and publish port 3478 and the relay range one to one, as above. The service logs `ICE found no working candidate pair` when the relay is missing. On Linux you can run the container with `--network host` instead.

### The Page Says `could not establish pc connection`

The browser reached the signal port but not the media path. Check that `3478/udp`, `50000-50003/udp`, and `50010-50019/udp` are published and that no other program uses those ports.

### The Service Hears Nothing From The Page

Each call listens to its participant's microphone track. A page that publishes a track it builds itself, such as Web Audio, publishes it with the source `unknown` unless it passes `{ source: Track.Source.Microphone }` to `publishTrack`; `setMicrophoneEnabled(true)` sets the source already.

### The Service Never Logs A Call

Only standard and SIP participants become calls. A participant that joins with a token of kind `agent` is not one. Check the token's room: it must be the room in `Rooms`.

## Next

- [LiveKit Rooms](/guides/livekit-rooms): which participants become calls, who hears what, joining on demand, and reconnection.
- [Phone Calls Through LiveKit SIP](/guides/livekit-sip): place a phone call into a room.
- [Configuration Schema](/reference/configuration-schema#livekit): every `LiveKit` key.
