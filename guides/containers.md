# Containers

This guide runs an HPD-RealtimeMedia call server in Docker or Kubernetes so browsers can still reach its calls. It is for developers containerizing a server that works outside a container.

## When To Use This

Use this when you package the server as a container image. Calls need more than a published HTTP port, for two reasons:

- **Per-call ports.** Each call binds its own UDP socket. By default the operating system picks the port, so a port mapping cannot publish it. Set `Ports` to a `UdpPortRange` and every call binds inside that range, which you can publish. See [Firewalls And Ports](/guides/firewalls-and-ports).
- **The container's address.** On a bridge network, the call binds inside the container. The address it could advertise is the container's own, which browsers outside cannot reach.

There are three ways around both: publish a UDP port range and advertise the host's address, run on the host's network and advertise the host's address, or send every call through TURN.

| Option | Container needs | Server options |
| --- | --- | --- |
| Published port range | A UDP range published to the same port numbers on the host; a published HTTP port | `Ports` set to that range, `AdvertisedAddress` set to the host's reachable address |
| Host networking | The host's network namespace; inbound UDP on the host's ephemeral range, or on `Ports` | `AdvertisedAddress` set to the host's reachable address |
| TURN for every call | Outbound UDP to the TURN server, or outbound TCP for `turn:host?transport=tcp` and `turns:`; a published HTTP port | `IceServers` with a `turn:` entry, `IcePolicy = IceGatheringPolicy.RelayOnly` |

## Read The Settings From Configuration

Every option changes only the media settings of the WebRTC route, so read them from configuration and set them per environment. `AddWebRtc` with a section reads `AdvertisedAddress`, `Ports`, `IcePolicy`, and `IceServers` from it:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.ReadAudioAsync())
    {
        call.OutboundAudio.TryWrite(frame);
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
})
.AddWebRtc(builder.Configuration.GetSection("WebRtc"));

var app = builder.Build();
app.MapAudioCalls();
app.Run();
```

The handler starts once a call connects. A call that fails to connect in the container, such as one whose candidates the browser cannot reach, never runs it; the host logs its end with the failure, such as `IceFailed`. See [Observability](/guides/observability).

ASP.NET Core maps environment variables to configuration keys, with a double underscore for the colon. So `WebRtc__AdvertisedAddress=203.0.113.7` sets `WebRtc:AdvertisedAddress`, and `WebRtc__IceServers__0__Url` sets the first ICE server. Pass the TURN credential as a secret, not in the image. [Configuration Schema](/reference/configuration-schema#webrtc) lists every key.

## Publish A Port Range

With `Ports`, every call binds the first free port in a range you choose, so a bridge network can publish that range. Publish it to the same port numbers on the host, because the call advertises the port it bound inside the container. Advertise the host's address that browsers reach:

```bash
docker run -p 8080:8080 -p 50000-50099:50000-50099/udp \
  -e WebRtc__AdvertisedAddress=203.0.113.7 \
  -e WebRtc__Ports=50000-50099 \
  my-call-server
```

Each call holds one port for as long as it lasts, so the range caps the number of calls at once: 100 here. When every port is in use, the next call fails at creation with `IceFailed`, and its message names the range; the `POST` returns HTTP 500 with `ice_failed`. Open the same range for inbound UDP in the host's firewall.

## Host Networking

With host networking, the container shares the host's network interfaces. The call's socket binds on the host, the operating system picks a port from the host's ephemeral range (or the call binds in `Ports` when you set it), and nothing needs publishing. Advertise the host's address that browsers reach:

```bash
docker run --network host -e WebRtc__AdvertisedAddress=203.0.113.7 my-call-server
```

Open the host's firewall as for any server: the web port over TCP, and inbound UDP on the ephemeral range or on `Ports`. The `-p` flag has no effect with `--network host`; the web app listens on the host's port directly.

This works on a Linux host. Docker Desktop on macOS and Windows runs containers in a virtual machine, so the "host" network is the virtual machine's, not your computer's.

## TURN For Every Call

With relay-only calls, the server sends media only to the TURN server, and nothing needs to reach the container over UDP. Keep the default bridge network and publish the HTTP port alone:

```bash
docker run -p 8080:8080 \
  -e WebRtc__IcePolicy=RelayOnly \
  -e WebRtc__IceServers__0__Url=turn:turn.example.com:3478 \
  -e WebRtc__IceServers__0__UserName=u \
  -e WebRtc__IceServers__0__Credential=p \
  my-call-server
```

The container needs outbound UDP to the TURN server, 3478 unless the URL names another port. With `turn:host?transport=tcp` it needs outbound TCP to that port instead, and with `turns:` outbound TCP to 5349 unless the URL names another port. The TURN server must be reachable from both the container and the browser, and the browser needs a TURN server in its `iceServers` too. [TURN And Relay](/guides/turn-and-relay) explains why, and covers running coturn.

Relay-only also keeps the container's private address out of the SDP: the relay candidate carries `raddr 0.0.0.0 rport 0`, and no host candidate is written.

## Docker Desktop On macOS

Docker Desktop puts NAT between the macOS host and its containers. Two consequences:

- With the defaults, a call inside the container advertises `127.0.0.1`, which is the container itself, and its port is not published. Chrome on the Mac has no address to reach.
- TURN permissions break across that NAT. The relay tests ran with every peer and the coturn server inside one Docker network for this reason.

Chrome on the macOS host calling a server inside Docker Desktop has not been verified, with a published port range, with TURN, or without either. For development on a Mac, run the server with `dotnet run` outside the container.

## Kubernetes

The same options apply:

- **`hostNetwork: true`** in the pod spec puts the pod on the node's network. Set `WebRtc__AdvertisedAddress` to the node's reachable address, and open the node's ephemeral UDP range, or set `Ports` and open that range. Only one pod per node can then listen on the web port.
- **TURN for every call** keeps the pod on the cluster network. It needs egress UDP to the TURN server, or egress TCP for a relay over TCP or TLS, which a `NetworkPolicy` must allow if one restricts egress. The HTTP port goes through a normal `Service` or ingress.

A UDP `Service` maps fixed ports, so it cannot expose ports the operating system picks. None of these options has been run on Kubernetes by the project; the pod settings above are general Kubernetes behavior.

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

### Publishing A Port Range Without `Ports`

Publishing a UDP range with `-p` does not by itself decide which port a call binds. Without `Ports`, the call takes a port from the container's own ephemeral range, which the published range does not necessarily cover. Set `Ports` to the published range, and set `AdvertisedAddress`, or the call still advertises an address inside the container.

### Publishing To Different Port Numbers

A mapping such as `-p 60000-60099:50000-50099/udp` sends traffic for host port 60000 to container port 50000, but the call advertises 50000. Browsers send their checks to the wrong port and the call fails with `ice_failed`. Publish the range to the same numbers.

### Advertising The Container's Address

Without `AdvertisedAddress`, a call bound to the wildcard advertises `127.0.0.1`, and one bound to the container's interface advertises that private address. Browsers outside cannot reach either, and the call fails with `ice_failed`. Look for `typ host` in the answer SDP to see what was advertised.

### Relay-Only With No Outbound UDP

If the container cannot send UDP to the TURN server, a `turn:` entry over UDP allocates nothing; with no other relay the call gathers no candidate and the `POST` returns HTTP 500 with `ice_failed`. Check the network policy, the URL, and the credentials, or add `turn:host?transport=tcp` or `turns:host:443` so the relay is reached over TCP.

## Next

- [Network Scenarios](/guides/network-scenarios): what each deployment needs for calls to connect.
- [Firewalls And Ports](/guides/firewalls-and-ports): the UDP traffic a call sends and what to open.
- [TURN And Relay](/guides/turn-and-relay): run a TURN server and set up relay-only calls.
- [Native AOT](/guides/native-aot): publish the server as one native executable.
