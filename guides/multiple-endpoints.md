# Multiple Endpoints

This guide shows how to run one handler behind several routes, each with its own options and path or name, and how to limit the application to one call at a time. It is for developers whose calls need different settings.

## When To Use This

`AddAudioCalls` registers one [`AudioCallHost`](/reference/audio-call-host), which runs your handler for every call, whatever route admitted it. Each route you add to it is a front end: a WebRTC signaling path, the carrier endpoint, or a SIP endpoint. Add several when calls need different options, such as an SRTP policy, a codec list, a public SIP trunk beside an internal PBX, but the same handler, the same call limit, and one count of running calls. Set `MaxCalls` when only a fixed number of calls may run, such as one on a device with one speaker.

```text:no-line-numbers
POST /offer        --> WebRTC route (all SRTP profiles) --+
POST /gcm/offer    --> WebRTC route (AES-GCM only) -------+
POST /phone/twilio --> carrier endpoint ------------------+--> AudioCallHost --> handler
SIP from trunks    --> SIP endpoint "trunks" -------------+
SIP from the PBX   --> SIP endpoint "pbx" ----------------+
```

## One Handler, Several Routes

Add each route to the builder `AddAudioCalls` returns. A second WebRTC route needs its own `Pattern`; a second SIP endpoint needs its own `Name`, set in its configuration section. `MapAudioCalls` maps every browser and carrier route at once; SIP routes need no mapping.

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Media.Transport;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(EchoAsync)
    .AddWebRtc(o => o with { OpenApi = true })                       // POST, PATCH, DELETE /offer
    .AddWebRtc(o => o with
    {
        Pattern = "/gcm/offer",                                       // POST, PATCH, DELETE /gcm/offer
        Calls = o.Calls with { SrtpProfiles = [SrtpProtectionProfile.AeadAes128Gcm] }
    })
    .AddTwilio(builder.Configuration.GetSection("Twilio"))           // POST /phone/twilio and its socket
    .AddSip(builder.Configuration.GetSection("Sip"))                  // Name "trunks"
    .AddSip(builder.Configuration.GetSection("Pbx"));                 // Name "pbx"

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.MapGet("/calls", (AudioCallHost calls) => $"active={calls.ActiveCalls}");
app.MapOpenApi();
app.Run();

static async Task EchoAsync(AudioCall call, CancellationToken ct)
{
    Console.WriteLine($"{call.Route} call {call.Id} from {call.From}");
    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
    {
        call.OutboundAudio.TryWrite(frame);
    }
}
```

`/offer` allows every SRTP profile and `/gcm/offer` only AES-GCM. Every route admits into the one host, so one handler runs every call, `ActiveCalls` counts them all, and `MaxCalls` limits them together. The handler tells routes apart by `call.Route`: `webrtc`, `twilio`, or `sip:` and the trunk name. [Configuration](/guides/configuration) shows the two SIP sections.

Admission reserves a call's slot and then creates the call outside the host's lock, so a slow creation on one route, such as a WebRTC answer gathering candidates for up to `GatheringTimeout`, does not delay a call arriving on another.

Two routes with the same name fail the application's start. `AddAudioCalls` runs once, so a different handler or limit needs a separate application.

### Resolve An Endpoint

Each route's endpoint is a singleton. Resolve every endpoint of a kind, or one SIP endpoint by name:

```csharp
SipEndpoint pbx = app.Services.GetRequiredKeyedService<SipEndpoint>("pbx");
IEnumerable<SipEndpoint> sipEndpoints = app.Services.GetServices<SipEndpoint>();
IEnumerable<WebRtcAudioCallEndpoint> webRtcEndpoints = app.Services.GetServices<WebRtcAudioCallEndpoint>();
```

### Point The Client At The Right Path

The browser client's `endpoint` option must match the pattern. It defaults to `/offer`, and the client sends every later offer and candidate for the call to the same path:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

// Calls the route mapped at /gcm/offer; every later request uses the same path.
const call = await RealtimeAudioCall.connect({ endpoint: '/gcm/offer' });
console.log(call.pcId);
```

A `pc_id` belongs to the endpoint that issued it. An endpoint sees only the calls it admitted, so the same `pc_id` sent to another path gets `unknown_call` (404), even though both share a host.

### Two Paths And OpenAPI

Each path's operations carry the `WebRtcAudioCalls` tag and the operation IDs `SendOffer` and `SendCandidates`, so the served `/openapi/hpd-realtime-media-v2.json` lists both paths when either route sets `OpenApi`. The committed contract describes one path: generate clients from it and set each client's endpoint.

The conventions on the group `MapAudioCalls` returns, such as `RequireAuthorization()`, apply to every WebRTC path, never to carrier routes. See [ASP.NET Core Routes](/guides/aspnet-core-routes).

## One Call At A Time

Set `MaxCalls` in the host options:

```csharp
builder.Services.AddAudioCalls(
        (call, ct) => Task.Delay(TimeSpan.FromMinutes(1), ct),
        options => options with { MaxCalls = 1 })
    .AddWebRtc();
```

While a call is in progress, a new offer is refused with `busy` before the call is created, and the route returns 409. A call is in progress from admission until its handler returns, the client hangs up with `DELETE`, or it fails or closes. The limit counts every route: a phone call that arrives while the host is full gets the carrier's busy reject, and a SIP INVITE `503` with `Retry-After: 5`. A dialed call at the limit makes `IAudioCallDialer.DialAsync` throw `AudioCallException` with `Busy`.

Two offers are never `busy`:

- A renegotiation of the running call, such as an ICE restart, with its `pc_id`.
- An offer with `restart_pc: true` and the running call's `pc_id`. The endpoint ends the old call first, with `RemoteHungUp`, then admits the new one.

In the browser, retry `busy` with a delay or tell the caller the line is taken. [Failures And Errors](/guides/failures-and-errors#retry-a-busy-endpoint) has a retry loop.

## Count And End Calls

`AudioCallHost.ActiveCalls` counts calls in progress across every route; the first sample serves it at `/calls`. When the application stops, it stops the routes in reverse order of registration: each stops admitting and ends its calls with `HostStopped`, then the host is disposed.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `AudioCallHostOptions.MaxCalls` | `int?` | null (no limit) | Refuses a new call with `busy` while that many calls run. |
| `WebRtcRouteOptions.Pattern` | `string?` | null: the `webRtcPattern` of `MapAudioCalls`, `/offer` | The path of a WebRTC route's `POST`, `PATCH`, and `DELETE`. |
| `SipEndpointOptions.Name` | `string` | `sip` | A SIP endpoint's name in logs, metrics, health checks, and keyed services. |
| Client `endpoint` | `string` | `/offer` | The path the TypeScript client posts to; must match the pattern. |

## Pitfalls

### The Client Path Does Not Match

When the client posts to a path nothing is mapped at, ASP.NET Core returns 404 with no body. The client reports `unexpected_response` with status 404, not `unknown_call`. Compare the client's `endpoint` with each pattern.

### One Sink Receives Every Call

Call options with an `InboundAudioSink` give the same sink instance to every call of that route. To keep calls apart, read `ReadAudioAsync` in the handler instead. See [Allocation-Free Audio](/guides/allocation-free-audio).

## Next

- [Call Options](/guides/call-options): the options each route can vary.
- [Hosting Extensions](/reference/hosting-extensions): `AddAudioCalls`, every route, and `MapAudioCalls`.
- [AudioCallHost](/reference/audio-call-host): admission, limits, and handler start.
