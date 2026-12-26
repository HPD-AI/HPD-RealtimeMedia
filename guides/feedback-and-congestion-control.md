# Feedback And Congestion Control

How the RTP transport under a call measures its path, asks for lost packets, follows the bandwidth it finds, and stops when the path cannot carry what it sends. This guide is for developers who read a call's bitrates, tune a peer connection, or need to know why a call ended with `media_congested`.

## When To Use This

- You read `call.Statistics.AvailableBitrate` or `TargetBitrate` and want to know what the numbers mean on each route.
- You build a `WebRtcPeerConnection` and choose its congestion options or its feedback mechanism.
- A call ended with `MediaCongested`, or a LiveKit room rejoined after a circuit breaker stop.
- You wonder why repair toward Chrome is not NACK.

## What Each Route Negotiates

Feedback is turned on exactly when the session description negotiates it, and the transport never sends a feedback type the answer did not include (RFC 4585 section 4.2).

| Route | Congestion feedback | NACK and RTX | Circuit breaker |
| --- | --- | --- | --- |
| WebRTC (`WebRtcCall`) | `transport-cc` on Opus and on video, with the transport sequence number extension, both ways. | `nack` on every codec in the offer. | Armed from the first media packet sent. |
| LiveKit | None for audio: LiveKit negotiates `transport-cc` for video only. | `nack` for audio, both ways. | Armed from the first media packet sent. |
| SIP | None: SIP descriptions are RTP/AVP (RTP/SAVP with SDES) with no feedback and no header extensions. | None. | Armed from the first RTCP report about the call's audio. |
| Carrier (Twilio) | None: a carrier call has no RTP transport. | None. | None. |

On a WebRTC call, a peer that answers `transport-cc` for Opus, as Chrome's offer shape does, makes each side send transport-wide feedback to the other every 50 to 100 ms, and each side estimates the bandwidth it can send at. That shape, as libwebrtc builds it, has no `nack` for Opus, so toward Chrome neither side asks for lost packets. The repair of lost audio is Opus in-band forward error correction, when `useinbandfec=1` was negotiated, and the jitter buffer's concealment. Between two HPD peers, and with LiveKit's subscriber legs, `nack` is negotiated and a receiver asks for each missing packet at once, again every `max(round trip, 40 ms)`, until the repair horizon its jitter buffer sets.

The connection also answers what a peer offers and HPD does not: `transport-wide-cc-02` when it is offered alone, `abs-send-time`, and an RTX format whose `apt` names a chosen codec. It never offers RTX for audio. On a LiveKit publish leg the server sends NACKs for the audio the call publishes and no feedback, so `AvailableBitrate` is null there.

The feedback exchange with Chrome, and the NACK exchange with a LiveKit server, are not verified by these docs: a current Chrome release has not been checked. They run between two HPD peers, in a simulated network, in the test suite.

## Read The Estimate

An `RtpCall` has the transport its audio runs on. The estimate is on it, and `call.Statistics` repeats the two bitrates:

```csharp
using HPD.Calls;
using HPD.Calls.Rtp;
using HPD.Media.RtpTransport;

static async Task WatchBandwidthAsync(Call call, CancellationToken cancellationToken)
{
    if (call is not RtpCall { Transport: { } transport })
    {
        return;
    }

    transport.BandwidthChanged += estimate =>
        Console.WriteLine($"{call.Id}: {estimate.State}, target {estimate.TargetBitrate} bit/s, limit {estimate.Limit}, feedback {estimate.FeedbackMechanism}");

    try
    {
        while (true)
        {
            await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);
            CallStatistics statistics = call.Statistics;
            string available = statistics.AvailableBitrate is { } rate ? $"{rate} bit/s" : "not measured";
            Console.WriteLine($"{call.Id}: available {available}, target {statistics.TargetBitrate}");
        }
    }
    catch (OperationCanceledException)
    {
    }
}
```

`State` is `NoFeedback` until the first congestion feedback arrives, and `AvailableBitrate` is null until then. Before it, `TargetBitrate` is the start rate bounded by what the senders asked of the allocator: no measurement of the path. After it, the target follows the delay and loss the feedback shows. `RtpBandwidthEstimate` and the controller are described in [RtpTransport](/reference/rtp-transport#congestion-control).

## Set The Options

`WebRtcCall`, `LiveKitCall`, and `SipCall` use the defaults. The options are for code that creates its own `WebRtcPeerConnection` or `RtpTransport`:

```csharp
using HPD.Media.RtpTransport;
using HPD.Media.WebRTC;

WebRtcTransportOptions transport = new()
{
    // Offer RFC 8888 feedback in place of transport-wide feedback.
    FeedbackMechanism = WebRtcFeedbackMechanism.CongestionControlFeedback,
    Congestion = new RtpCongestionOptions
    {
        StartBitrate = 200_000,
        MinBitrate = 10_000,
        MaxBitrate = 500_000
    }
};
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `RtpCongestionOptions.StartBitrate` | `long` | 300,000 | The rate the target starts at, in bit/s. It is no measurement of the path. |
| `RtpCongestionOptions.MinBitrate` | `long` | 5,000 | The lowest target. The senders' enforced minimums (audio) raise it. |
| `RtpCongestionOptions.MaxBitrate` | `long?` | null | The highest target. With null, twice the sum of the senders' maximum allocations caps it. |
| `RtpCircuitBreakerOptions.Arming` | `CircuitBreakerArming` | `FirstMediaPacket` | When the breaker starts to apply. `FirstReport` waits for the first RTCP report block about a stream the transport sends. |
| `WebRtcTransportOptions.FeedbackMechanism` | `WebRtcFeedbackMechanism` | `TransportCc` | The congestion feedback an offer carries. |
| `RtpPacerOptions.MaxQueueTime` | `TimeSpan` | 2 s | How long the pacer's queue may take to drain before its rate rises. |
| `RtpReceiver.RepairHorizon` | `TimeSpan` | 1 s | How long a missing packet is worth requesting. An audio pipeline sets it to its jitter buffer's maximum delay. |

Pass the transport options as `WebRtcPeerConnectionOptions.Transport`. `WebRtcPeerConnection.Create` and `RtpTransport.Create` validate it: a `MaxBitrate` below `MinBitrate` throws `ArgumentException`.

## The Circuit Breaker

The breaker is RFC 8083 (`RtpCircuitBreakerOptions`, set on `RtpCongestionOptions.CircuitBreaker`). It watches for three things and stops the transport's RTP when one trips:

- the peer's RTCP stops for three report intervals (`rtcp_timeout`);
- the peer's reports show nothing arriving, for five reports' worth (`media_timeout`);
- the current send rate, that of the last whole second, is more than ten times what the loss and round trip time allow a TCP flow (`congestion`).

Audio at its minimum cannot be cut tenfold, so the congestion breaker stops it at once. A transport that carries non-audio senders cuts to a tenth first, pauses them, and stops at a second trip. With congestion feedback the congestion breaker acts only when the overload still holds 2 s later, and a cut ends after 2 s of good feedback.

What a stop does to the call depends on who owns the transport:

| Route | After a stop |
| --- | --- |
| SIP | The call sends BYE with `Reason: Q.850;cause=42` (switching equipment congestion) and fails with `CallFailure.MediaCongested`. A hold suppresses only the media timeout, not this stop: a hold silences RTP, not RTCP. |
| WebRTC (`WebRtcCall`) | The peer connection raises `WebRtcPeerConnectionEventKind.CircuitBreakerStopped` once, with `CircuitBreakerTrip`, and the call fails with `CallFailure.MediaCongested` (log event 5064), unless it is already closing. |
| LiveKit | The room always rejoins on a new peer connection, never resumes, no sooner than the trip's `TriggeringInterval`. A repeated stop for the same peer starts nothing. A stop during a resume fails it, and the next attempt rejoins. If `ReconnectTimeout` passes first, the room ends as `ReconnectFailed`. The room reports its media state as `Failed` meanwhile. |

Every route records the trip on the transport. Read it with `RtpTransport.CircuitBreakerTrip`, count it on `hpd.rtp.circuit_breaker.tripped`, or find it in the logs (events 5857, 5858, 5761, and 7020). Code that owns a `WebRtcPeerConnection` reads the event from `ReadEventAsync`:

```csharp
using HPD.Media.Congestion;
using HPD.Media.RtpTransport;
using HPD.Media.WebRTC;

static string DescribeEvent(WebRtcPeerConnectionEvent next) =>
    next is { Kind: WebRtcPeerConnectionEventKind.CircuitBreakerStopped, CircuitBreakerTrip: { } stopped }
        ? $"replace this connection: {stopped.Reason}, wait {stopped.TriggeringInterval}"
        : next.Kind.ToString();

static string DescribeSending(WebRtcPeerConnection connection) =>
    connection.Transport.CircuitBreakerTrip is { Action: CircuitBreakerAction.Stop } trip
        ? $"stopped by {trip.Reason}; a new call on this path waits at least {trip.TriggeringInterval}"
        : "sending";
```

A stop is final for the transport. RFC 8083 says a new flow on the same 5-tuple waits at least the triggering interval, and `TriggeringInterval` is that time. No route restarts on the same 5-tuple: SIP and WebRTC calls end, and LiveKit's rejoin uses a new peer connection.

A SIP call arms the breaker on the first report because many SIP endpoints send no RTCP, and a breaker that stopped such a call after three report intervals would end every call to them. A call to an endpoint that never sends RTCP is never stopped by it.

## How The Opus Rate Follows The Estimate

An `AudioPipeline` registers its sender with the allocator in packet bytes: the encoder's minimum plus the per-packet overhead (`RtpSender.PacketOverheadBytes` at the packet rate) as an enforced minimum, and the configured bitrate plus the overhead as the maximum. When the allocator gives the sender another share, the pipeline sets the Opus encoder to the share minus the overhead, clamped between the encoder's minimum and its configured rate. The encoder applies it before its next frame.

- Opus's minimum is 6 kbit/s at rates below 16 kHz and 12 kbit/s at 16 kHz and above.
- An audio-only call keeps its configured rate until the estimate falls below it, so on a healthy path the rate does not change.
- G.711 and L16 have one rate, so they register with a minimum equal to their maximum and never change.
- The allocator enforces audio's minimum even when the target falls below it, so audio is never paused by the estimate.

This is measured against the transport's simulated network, not against Chrome.

## Departures From The Standards

HPD departs from a standard in four places, each deliberately:

| Rule | HPD does | Why |
| --- | --- | --- |
| RFC 5506 section 4.2.1: feedback whose delivery cannot be confirmed should not be sent alone as reduced-size | Congestion feedback goes alone as a reduced-size packet. | Every browser and SFU does this, and a compound packet for each feedback costs more than it saves. |
| RFC 8083 section 4: the breaker arms on signaled confirmation that RTCP works | A SIP call arms it on the first RTCP report. | SIP endpoints often send no RTCP. WebRTC and LiveKit arm from the first media packet, because RFC 8834 section 7.1 requires the breaker and RTCP is signaled there. |
| GCC draft section 5.4: `K_u` above `K_d`, a loss increase of 1.05, and a 5 ms burst | libwebrtc's constants: `k_up` 0.0087 below `k_down` 0.039, a loss increase of 1.08, and a 40 ms burst. | Interoperability with the send side browsers and LiveKit run. |
| GCC draft section 3: congestion feedback at least every 30 ms for audio | Every 50 to 100 ms. | It bounds RTCP on audio-only legs, and it is within libwebrtc's range. |

The retransmission budget, at most the target rate times 500 ms in any 500 ms window, is not from a standard. It is HPD's policy.

## Pitfalls

- **A null `AvailableBitrate` is not zero.** It means nothing has been measured: no feedback yet, a route that negotiates none (SIP, LiveKit audio), or a carrier.
- **A LiveKit call reports its room's bitrates.** One peer connection carries every call in the room, so every call reports the same `TargetBitrate`, and it is null while the room has no connected peer.
- **A stopped connection is not resumed.** A stop is final for the transport, so a WebRTC call fails and a LiveKit room rejoins on a new peer connection. Code that owns a `WebRtcPeerConnection` replaces it when it reads `CircuitBreakerStopped`.
- **No NACKs toward Chrome.** A `hpd.rtp.nack.sent` that stays at zero on browser calls is the negotiation, not a fault.

## Next

- [RtpTransport](/reference/rtp-transport#congestion-control): the estimate, the allocator, and the breaker member by member.
- [Observability](/guides/observability#watch-the-network): the `hpd.rtp.*` instruments to chart.
- [Failure Reasons](/reference/failure-reasons#media-congested): `media_congested` and what to do about it.
- [Call Quality](/guides/call-quality): reading a call's loss, jitter, and round trip time.
