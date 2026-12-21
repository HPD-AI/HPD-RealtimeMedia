# Observability

This guide reads what a call server reports with no extra code: logs through `ILogger`, metrics and a call setup span named `HPD.RealtimeMedia`, and health checks, sent to OpenTelemetry or any other backend. It is for developers running calls in production.

## When To Use This

Use it once calls run through `AddCalls`. The host, every route, and the SIP stack take the app's logger and meter factories from dependency injection, so they report as soon as the app has logging. Code that creates calls without hosting passes a `LoggerFactory` and `MeterFactory` on each options record; with none, nothing is logged and instruments go to a process-wide meter.

## Logs

Every message has a stable event id and a category named after the type that writes it, so you filter by type:

| Category | Reports |
| --- | --- |
| `HPD.Calls.CallHost` | Each call admitted, connected, and ended, with its end and failure reason; handler faults. |
| `HPD.Calls.Sip.SipEndpoint`, `HPD.Calls.Sip.SipCall` | Endpoint start (with a configuration summary) and stop, startup warnings, trunk registration, refusals, transfers. |
| `HPD.Media.Sip.*` | The SIP stack: transports, transactions, dialogs, sessions, registration, and at Trace every SIP message, redacted. |
| `HPD.Calls.Carriers.CarrierCallEndpoint`, `HPD.Calls.Carriers.CarrierCall`, `HPD.Calls.Carriers.Twilio.TwilioCarrier` | Carrier webhooks, refusals, startup warnings, dialing, and REST hang-ups. |
| `HPD.Calls.WebRTC.*`, `HPD.Media.WebRTC.WebRtcPeerConnection`, `HPD.Media.WebRTC.FullIceDatagramPathFactory`, `HPD.Audio.Rtp.AudioPipeline`, `HPD.Media.RtpTransport.RtpTransport`, `HPD.Media.RtpTransport.RtpDemultiplexer` | Offers, answers, renegotiations, transceivers, candidate gathering, TURN relays over TCP and TLS and relays that are removed, ICE-TCP connections, ICE and DTLS outcomes (the peer's DTLS close included), ICE restarts, the congestion feedback negotiated, unknown SSRCs, the RTP transport's keys, paths, pacer drops, RTX, and circuit breaker, and audio pipeline events. |
| `HPD.Media.Congestion.CongestionController`, `HPD.Media.Congestion.BitrateAllocator`, `HPD.Media.Congestion.RtcpCircuitBreaker` | The bandwidth controller's state and route changes, a loss and return of congestion feedback, senders the allocator pauses, and the circuit breaker arming, tripping, and recovering. Each once per change. |
| `HPD.Calls.LiveKit.LiveKitRoom` | LiveKit rooms joined, left, and retried, participants selected and refused, calls bound to participants, recovery, DTMF and data on calls, SIP leg removal, transfers, dialing, and startup warnings. |
| `HPD.Media.LiveKit.LiveKitSignalClient`, `HPD.Media.LiveKit.LiveKitRoomConnection`, `HPD.Media.LiveKit.LiveKitServerClient` | The LiveKit signal connection and join failures, negotiation, tracks, permissions, data channels and their replay, participants, resume and rejoin, and server API calls. |
| `HPD.Media.Sctp.SctpAssociation` | Data channel associations up and down, aborts, channels opened and closed, and summaries of retransmissions and drops. |
| `HPD.RealtimeMedia.Hosting.Calls`, `HPD.RealtimeMedia.AspNetCore.CarrierRoutes` | Routes started and stopped; a missing `UseWebSockets`. |

Information covers the call lifecycle, trunk registration, and routes starting and stopping. Warning covers misconfiguration and refused requests an operator acts on. Error covers handler, transport, and executor faults. Debug covers decisions, retries, and re-INVITEs. No message is written per media packet. Raise one area at a time:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "HPD.Calls.Sip.SipEndpoint": "Debug",
      "HPD.Media.Sip.SipTrace": "Trace"
    }
  }
}
```

**Call scopes.** The host runs each handler inside a log scope with `CallId`, `Route`, and `Direction`, so your own log lines from the handler carry them too. A WebRTC call's own messages carry `CallId` and `Route`; a LiveKit call's carry `CallId`, `Route`, and `Direction`, and a LiveKit room's carry `Room` and `RoomSid`. Console logging shows scopes with `"Logging": { "Console": { "IncludeScopes": true } }`.

**Personal data.** Phone numbers, SIP URIs, and a browser caller's identity appear only at Debug and below. Set `LogCallerIdentity` to `true` (on the `Sip` or `Twilio` section, or the options) to name callers at Information. Passwords, digest responses, tokens, auth tokens, keys, signatures, the LiveKit API secret, and data channel payloads are never written. LiveKit participant identities are written: they are not secrets.

A SIP endpoint and a Twilio route starting look like this:

```text:no-line-numbers
info: HPD.Calls.Carriers.CarrierCallEndpoint[4000]
      Carrier endpoint serving twilio under /phone, public base https://calls.example.com.
warn: HPD.Calls.Carriers.CarrierCallEndpoint[4001]
      No carrier TokenKey is set, so stream tokens are signed with a random key of this process: ...
info: HPD.Calls.Sip.SipEndpoint[3000]
      SIP endpoint trunks started. Listeners: Udp 127.0.0.1:15060 (public 127.0.0.1); ...
```

[Deploy A Phone Service](/guides/deploy-a-phone-service#fix-the-startup-warnings) explains each startup warning, and [Metrics And Events](/reference/metrics-and-events) lists every event id.

## Metrics

Every instrument lives on one meter, `HPD.RealtimeMedia` (`CallDiagnostics.MeterName`), created through the app's `IMeterFactory`:

| Instrument | Type | What it counts |
| --- | --- | --- |
| `hpd.calls.active` | UpDownCounter | Calls in progress. |
| `hpd.calls.admitted` | Counter | Calls admitted to the host. |
| `hpd.calls.refused` | Counter | Calls refused before admission, by `reason`. |
| `hpd.calls.ended` | Counter | Calls that ended, by `end` and `failure`. |
| `hpd.call.setup.duration` | Histogram, `s` | Admission or dial until connected or failed, by `outcome`. |
| `hpd.call.duration` | Histogram, `s` | Admission until the call closed. |
| `hpd.call.audio.packets.lost` | Counter | Inbound packets each call dropped, added when it ends. |
| `hpd.sip.trunk.registered` | ObservableGauge | 1 while a registration trunk is registered. |
| `hpd.sip.authentication.refused` | Counter | INVITEs refused for their credentials. |
| `hpd.carrier.webhooks.rejected` | Counter | Carrier webhooks and media sockets refused, by `reason`. |
| `hpd.rtp.unknown_ssrc.dropped` | Counter | RTP packets an RTP transport dropped because nothing named their SSRC in time. |
| `hpd.rtp.pacer.queue_bytes`, `hpd.rtp.pacer.dropped`, `hpd.rtp.retransmitted` | UpDownCounter, Counter, Counter | The pacer's queued bytes, the packets it dropped, and the packets resent for NACKs, by `hpd.rtp.priority` where it applies. |
| `hpd.rtp.bandwidth.target`, `hpd.rtp.bandwidth.pacing` | Histogram, `bit/s` | The bandwidth estimate's target and the pacer's rate, each time the estimate changes enough to matter. |
| `hpd.rtp.rtt` | Histogram, `ms` | The transport's round trip time, by `hpd.rtp.rtt.source`: `sr_rr`, `ice`, `xr`, or `default`. |
| `hpd.rtp.nack.sent`, `hpd.rtp.nack.received` | Counter | Generic NACK packets a transport sent for its receivers' losses, and received for its senders'. |
| `hpd.rtp.rtx.sent`, `hpd.rtp.rtx.received` | Counter | Packets sent and received on an RTX stream. |
| `hpd.rtp.padding.bytes`, `hpd.rtp.probe.clusters` | Counter | Bytes of padding and probe packets sent, and probe clusters started. Zero on an audio-only transport. |
| `hpd.rtp.feedback.sent` | Counter | Congestion feedback packets sent, by `hpd.rtp.feedback`: `transport_cc`, `transport_cc_v2`, or `ccfb`. |
| `hpd.rtp.circuit_breaker.tripped` | Counter | Times the circuit breaker cut the send rate or stopped a transport, by `hpd.rtp.circuit_breaker.reason`: `rtcp_timeout`, `media_timeout`, or `congestion`. |
| `hpd.webrtc.ice_tcp.pairs` | Counter | ICE-TCP candidate pairs, by `outcome`. |
| `hpd.livekit.rooms` | UpDownCounter | LiveKit room memberships, by `state`. |
| `hpd.livekit.reconnects` | Counter | Attempts to recover a lost LiveKit session, by `kind` and `outcome`. |
| `hpd.livekit.signal.rtt` | Histogram, `ms` | Round-trip time of the LiveKit signal connection. |
| `hpd.livekit.server.requests` | Counter | LiveKit server API calls, by `method` and `outcome`. |
| `hpd.livekit.server.duration` | Histogram, `ms` | LiveKit server API call duration, retries included, by `method`. |
| `hpd.livekit.data.messages` | Counter | LiveKit data packets sent and received, by `direction` and `channel`. |
| `hpd.livekit.data.dropped` | Counter | LiveKit data packets dropped, by `direction`, `channel`, and `reason`. |
| `hpd.sctp.retransmissions` | Counter | SCTP DATA chunks retransmitted. |
| `hpd.sctp.data.dropped` | Counter | Data channel messages dropped, by `reason`. |

Tags hold only bounded values: route names (`webrtc`, `twilio`, `sip:` and a trunk name, `livekit`), directions, and the names of end and failure reasons. Call ids, numbers, and addresses never appear in tags. For a dashboard, chart `hpd.calls.active` by `route`, the rate of `hpd.calls.ended` by `failure`, the 95th percentile of `hpd.call.setup.duration`, and `hpd.sip.trunk.registered`. For LiveKit rooms, add `hpd.livekit.rooms` by `state` and the rate of `hpd.livekit.reconnects` by `outcome`.

### Watch The Network

The `hpd.rtp.*` instruments describe what the RTP transports under your calls measure of their paths. They have no observable gauge, so a listener sees a value only when it changes: the bandwidth histograms record when the estimate's state, limit, or feedback mechanism changed or its target moved by 5%, and `hpd.rtp.rtt` when the round trip time or its source changed. Chart these:

- **`hpd.rtp.bandwidth.target`** by time: a path that cannot carry what is sent shows the target falling. On a transport that has no congestion feedback, such as a SIP call, the target stays at its start value, bounded by the senders' allocations, and measures nothing.
- **`hpd.rtp.rtt`** by `hpd.rtp.rtt.source`: `default` is the 100 ms stand-in used before any measurement, so a share of `default` samples says RTCP or ICE never gave a round trip.
- **The rate of `hpd.rtp.nack.sent` against `hpd.rtp.nack.received`**: NACKs sent are your receivers' losses, NACKs received your senders'. Chrome negotiates no NACK for Opus, so a Chrome call contributes to neither.
- **`hpd.rtp.circuit_breaker.tripped`** by `hpd.rtp.circuit_breaker.reason`: any count is a call or a transport that stopped, or was cut, because of its path.

This listener, which a test or a small service can use without OpenTelemetry, prints the congestion instruments:

```csharp
using System.Diagnostics.Metrics;

using var listener = new MeterListener();
listener.InstrumentPublished = (instrument, meterListener) =>
{
    if (instrument.Meter.Name == "HPD.RealtimeMedia" && instrument.Name.StartsWith("hpd.rtp.", StringComparison.Ordinal))
    {
        meterListener.EnableMeasurementEvents(instrument);
    }
};
listener.SetMeasurementEventCallback<long>((instrument, value, tags, state) =>
{
    string source = string.Join(", ", tags.ToArray().Select(tag => $"{tag.Key}={tag.Value}"));
    Console.WriteLine($"{instrument.Name} {value} {instrument.Unit} {source}");
});
listener.SetMeasurementEventCallback<double>((instrument, value, tags, state) =>
{
    string source = string.Join(", ", tags.ToArray().Select(tag => $"{tag.Key}={tag.Value}"));
    Console.WriteLine($"{instrument.Name} {value:F1} {instrument.Unit} {source}");
});
listener.Start();

await Task.Delay(Timeout.Infinite);
```

A transport with one default audio sender and no feedback prints lines like these once it starts sending, with the start values and the 100 ms stand-in round trip:

```text:no-line-numbers
hpd.rtp.rtt 100.0 ms hpd.rtp.rtt.source=default
hpd.rtp.bandwidth.target 128000 bit/s
hpd.rtp.bandwidth.pacing 320000 bit/s
```

## Traces

The host starts one span per call, `call.setup`, on the activity source `HPD.RealtimeMedia` (`CallDiagnostics.ActivitySourceName`). It runs from admission, or from the dial, until the call connects or fails, and carries `hpd.call.id`, `hpd.call.route`, `hpd.call.direction`, and `hpd.call.outcome`. A failed setup has an error status.

LiveKit rooms add spans on the same source: `livekit.join` for each join, `livekit.resume` and `livekit.rejoin` for each recovery attempt, `livekit.server` for each server API call, and, linked to the call's `call.setup` span, `livekit.publish` for each call's track and `livekit.dial` for each call placed through LiveKit SIP. [Metrics And Events](/reference/metrics-and-events#livekit-spans) lists their tags.

The rest of the call is not a span, because long spans suit few tracing backends. `Call.SetupActivityContext` holds the span's context, so a handler can link its own spans to it, for example with `new ActivityLink(call.SetupActivityContext)`.

## Health Checks

```csharp
using HPD.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddSip(builder.Configuration.GetSection("Sip"));
builder.Services.AddHealthChecks().AddCalls("ready");

var app = builder.Build();
app.MapHealthChecks("/healthz/ready");
app.Run();
```

`AddCalls` registers `calls-host`, one `sip-{name}` per SIP endpoint, and one `livekit` per LiveKit route (`livekit-{route}` for a route with another name), each with the tags you pass:

| Check | Degraded | Unhealthy |
| --- | --- | --- |
| `calls-host` | At 90% or more of `MaxCalls` | Once the host is stopped |
| `sip-{name}` | A registration trunk is not registered, or a trunk with `OptionsPing` stops answering | Before the endpoint starts and after it stops |
| `livekit` | A configured room is joining, recovering its session, or retrying its join | Before the rooms start and after they stop; a configured room failing for `ReconnectTimeout` or longer, or taken over by another client with the same identity |

Rooms joined on demand do not affect the `livekit` check.

Each check's data holds counts only, never addresses or numbers. On the generic host, resolve `HealthCheckService` and call `CheckHealthAsync`.

## Send Them To OpenTelemetry

```bash
dotnet add package OpenTelemetry.Extensions.Hosting
dotnet add package OpenTelemetry.Exporter.OpenTelemetryProtocol
```

```csharp
using HPD.Calls;
using OpenTelemetry.Logs;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddWebRtc();
builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("calls"))
    .WithMetrics(metrics => metrics.AddMeter(CallDiagnostics.MeterName).AddOtlpExporter())
    .WithTracing(tracing => tracing.AddSource(CallDiagnostics.ActivitySourceName).AddOtlpExporter());
builder.Logging.AddOpenTelemetry(logging =>
{
    logging.IncludeScopes = true;
    logging.AddOtlpExporter();
});

var app = builder.Build();
app.MapCalls();
app.Run();
```

The OTLP exporter sends to the collector named by `OTEL_EXPORTER_OTLP_ENDPOINT`, by default `localhost:4317` over gRPC. `IncludeScopes` exports each call's `CallId`, `Route`, and `Direction` with its log records. The API names come from the [OpenTelemetry .NET documentation](https://opentelemetry.io/docs/languages/dotnet/getting-started/).

## Pitfalls

- **No metrics or spans arrive.** A backend records only the meters and sources it subscribes to: add `HPD.RealtimeMedia` to both.
- **Logs without call ids.** Scopes are off in most providers until you turn them on.
- **Numbers in production logs.** `LogCallerIdentity` puts phone numbers at Information; keep it off where logs leave your control.

## Next

- [Metrics And Events](/reference/metrics-and-events): every instrument, tag, event id, and health check.
- [Deploy A Phone Service](/guides/deploy-a-phone-service): the startup warnings and their fixes.
- [Feedback And Congestion Control](/guides/feedback-and-congestion-control): what the `hpd.rtp.*` numbers mean.
- [Debugging A Call](/guides/debugging-a-call): reading one call's state and statistics.
- [LiveKit Rooms](/guides/livekit-rooms#reconnection): what the recovery logs and metrics describe.
