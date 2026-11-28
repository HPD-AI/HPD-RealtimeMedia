# Containers

This guide runs an HPD-RealtimeMedia call server in Docker or Kubernetes so browsers can still reach its calls. It is for developers containerizing a server that works outside a container.

## When To Use This

Use this when you package the server as a container image. Calls need more than a published HTTP port, for two reasons:

- **Per-call ports.** Each call binds a UDP socket on a port the operating system picks, and no option pins the port or a range. A fixed port mapping such as `-p 5000:5000/udp` cannot publish ports that are not known in advance. See [Firewalls And Ports](/guides/firewalls-and-ports).
- **The container's address.** On a bridge network, the call binds inside the container. The address it could advertise is the container's own, which browsers outside cannot reach.

There are two ways around both: run on the host's network and advertise the host's address, or send every call through TURN.

| Option | Container needs | Server options |
| --- | --- | --- |
| Host networking | The host's network namespace; inbound UDP on the host's ephemeral range | `AdvertisedAddress` set to the host's reachable address |
| TURN for every call | Outbound UDP to the TURN server; a published HTTP port | `IceServers` with a `turn:` entry, `IcePolicy = IceGatheringPolicy.RelayOnly` |

## Read The Settings From Configuration

Both options change only `WebRtcAudioCallOptions`, so read them from configuration and set them per environment. This server reads an advertised address, or a TURN server, from `Calls:*` keys:

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.Media.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
IConfiguration config = builder.Configuration;
var app = builder.Build();

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc;
if (config["Calls:AdvertisedAddress"] is { Length: > 0 } advertised)
{
    options = options with { AdvertisedAddress = IPAddress.Parse(advertised) };
}

if (config["Calls:TurnUri"] is { Length: > 0 } turn)
{
    options = options with
    {
        IceServers = new[]
        {
            new IceServerOptions { Uri = new Uri(turn), Username = config["Calls:TurnUsername"], Credential = config["Calls:TurnPassword"] }
        },
        IcePolicy = IceGatheringPolicy.RelayOnly
    };
}

await using var calls = new AudioCallHost(async (call, ct) =>
{
    try
    {
        await call.WaitForConnectedAsync(ct);
        while (true)
        {
            AudioReadResult frame = await call.InboundAudio!.ReadAsync();
            if (!frame.HasFrame)
            {
                break;
            }

            call.OutboundAudio!.TryWrite(frame.Frame);
        }
    }
    catch (AudioCallException ex)
    {
        Console.WriteLine($"Call did not connect: {ex.Reason}");
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, options);

app.MapWebRtcAudioCalls(webrtc);
app.Run();
```

ASP.NET Core maps environment variables to configuration keys, with a double underscore for the colon. So `Calls__AdvertisedAddress=203.0.113.7` sets `Calls:AdvertisedAddress`. Pass the TURN password as a secret, not in the image.

## Host Networking

With host networking, the container shares the host's network interfaces. The call's socket binds on the host, the operating system picks a port from the host's ephemeral range, and nothing needs publishing. Advertise the host's address that browsers reach:

```bash
docker run --network host -e Calls__AdvertisedAddress=203.0.113.7 my-call-server
```

Open the host's firewall as for any server: the web port over TCP, and inbound UDP on the ephemeral range. The `-p` flag has no effect with `--network host`; the web app listens on the host's port directly.

This works on a Linux host. Docker Desktop on macOS and Windows runs containers in a virtual machine, so the "host" network is the virtual machine's, not your computer's.

## TURN For Every Call

With relay-only calls, the server sends media only to the TURN server, and nothing needs to reach the container over UDP. Keep the default bridge network and publish the HTTP port alone:

```bash
docker run -p 8080:8080 \
  -e Calls__TurnUri=turn:turn.example.com:3478 \
  -e Calls__TurnUsername=u \
  -e Calls__TurnPassword=p \
  my-call-server
```

The container needs outbound UDP to the TURN server, 3478 unless the URI names another port. The TURN server must be reachable from both the container and the browser, and the browser needs a TURN server in its `iceServers` too. [TURN And Relay](/guides/turn-and-relay) explains why, and covers running coturn.

Relay-only also keeps the container's private address out of the SDP: the relay candidate carries `raddr 0.0.0.0 rport 0`, and no host candidate is written.

## Docker Desktop On macOS

Docker Desktop puts NAT between the macOS host and its containers. Two consequences:

- With the defaults, a call inside the container advertises `127.0.0.1`, which is the container itself, and its port is not published. Chrome on the Mac has no address to reach.
- TURN permissions break across that NAT. The relay tests ran with every peer and the coturn server inside one Docker network for this reason.

Chrome on the macOS host calling a server inside Docker Desktop has not been verified, with or without TURN. For development on a Mac, run the server with `dotnet run` outside the container.

## Kubernetes

The same two options apply:

- **`hostNetwork: true`** in the pod spec puts the pod on the node's network. Set `Calls__AdvertisedAddress` to the node's reachable address, and open the node's ephemeral UDP range. Only one pod per node can then listen on the web port.
- **TURN for every call** keeps the pod on the cluster network. It needs egress UDP to the TURN server, which a `NetworkPolicy` must allow if one restricts egress. The HTTP port goes through a normal `Service` or ingress.

A UDP `Service` maps fixed ports, so it cannot expose per-call ports either. Neither option has been run on Kubernetes by the project; the pod settings above are general Kubernetes behavior.

### More Than One Replica

`AudioCallHost` keeps its calls in memory, in the process that answered the offer. A `PATCH /offer` with trickled candidates, or a `POST` that renegotiates with the call's `pc_id`, must reach that same process, or it gets `unknown_call` (HTTP 404). Route a caller's requests to one replica, for example with session affinity on the `Service` or ingress.

## A Minimal Image

A framework-dependent image built from the ASP.NET Core base image:

```dockerfile
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
ENTRYPOINT ["dotnet", "MyCallServer.dll"]
```

The publish output keeps the bundled libopus under `runtimes/<rid>/native`, where the defaults look for it. Print `RealtimeMediaDefaults.OpusVersion` at startup to check it loaded; null means the calls offer PCMU alone. For a Native AOT image, see [Native AOT](/guides/native-aot).

## Pitfalls

### Publishing A Port Range

Publishing a UDP range with `-p` does not decide which port a call binds. The call takes a port from the container's own ephemeral range, which the published range does not necessarily cover, and it still advertises an address inside the container. Use host networking or TURN.

### Advertising The Container's Address

Without `AdvertisedAddress`, a call bound to the wildcard advertises `127.0.0.1`, and one bound to the container's interface advertises that private address. Browsers outside cannot reach either, and the call fails with `ice_failed`. Look for `typ host` in the answer SDP to see what was advertised.

### Relay-Only With No Outbound UDP

If the container cannot send UDP to the TURN server, the call gathers no candidate and the `POST` returns HTTP 500 with `ice_failed`. Check the network policy, the URI, and the credentials.

## Next

- [Network Scenarios](/guides/network-scenarios): what each deployment needs for calls to connect.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP traffic a call sends and what to open.
- [TURN And Relay](/guides/turn-and-relay): run a TURN server and set up relay-only calls.
- [Native AOT](/guides/native-aot): publish the server as one native executable.
