# Call Quality

This guide shows how to measure a running call's round-trip time, loss, and jitter, on the server and in the browser, and how to smooth inbound playout with a jitter buffer. It is for developers who want to log or display call quality, or play received audio out in real time.

## When To Use This

Use it when a call connects but sounds choppy or delayed, or when you want quality numbers in your logs. Every number here comes from RTP packet counts and RTCP reports, which both sides send during the call. [Realtime Networking](/concepts/realtime-networking) explains those reports.

## Read Quality On The Server

Every call has `Statistics`, a `CallStatistics` snapshot, and `Audio.Statistics`, an `AudioStatistics` snapshot of the audio packet counters. Read the properties again for fresh numbers; before the media pipeline runs, every field is zero or null. Each number describes one direction of the audio:

| Member | Type | What it measures |
| --- | --- | --- |
| `Statistics.RoundTripTime` | `TimeSpan?` | Server to browser and back, from the browser's RTCP reports. Null before the first one. |
| `Audio.Statistics.ReceivedPackets` | `long` | RTP packets from the browser that were received and decoded (with a jitter buffer, accepted on arrival). |
| `Audio.Statistics.DroppedPackets` | `long` | Audio packets from the browser that were dropped: an unexpected format or backpressure; with a jitter buffer also duplicates, packets that arrived after their playout time, and stray packets out of the stream's range. |
| `Audio.Statistics.LostPackets` | `long` | RTP packets from the browser that the network lost, as the sequence numbers of the received stream show. |
| `Statistics.AvailableBitrate` | `long?` | The bit rate, in bit/s, the path to the browser can carry, from the congestion feedback the browser sends. Null until the first feedback arrives. |
| `Statistics.TargetBitrate` | `long?` | The target bit rate of the call's transport, in bit/s. Before the first feedback it is only the start rate bounded by the sender's allocation, which measures nothing. |
| `Statistics.RefusedPackets` | `long` | Packets the transport refused before any media got them: failed authentication, another address, or a payload type or SSRC nothing negotiated. |
| `Video.Statistics`, `Screen.Statistics` | `VideoStatistics` | The video counters. See [VideoStatistics](/reference/call#videostatistics). |
| `Pipeline?.RemoteReceptionReport` | `RtcpReceptionReportBlock?` | The browser's latest report about the audio the server sends. Null before the first one. |

`Pipeline` is on `RtpCall`, the base of `WebRtcCall`. A handler receives a `Call`, so match it first: `if (call is RtpCall { Pipeline: { } pipeline })`.

Across calls, the host adds each call's dropped packets to the `hpd.call.audio.packets.lost` counter when the call ends, tagged with its route; see [Observability](/guides/observability#metrics).

`RemoteReceptionReport` is an `RtcpReceptionReportBlock` from `HPD.Media.Rtcp`, the report block of RFC 3550:

| Member | Type | Meaning |
| --- | --- | --- |
| `FractionLost` | `byte` | Loss since the browser's previous report, as a fraction of 256. Divide by 256. |
| `CumulativePacketsLost` | `int` | Packets lost since the stream started. |
| `InterarrivalJitter` | `uint` | Jitter, in RTP timestamp units. |
| `ExtendedHighestSequenceNumberReceived` | `uint` | The highest RTP sequence number received, extended with a cycle count. |
| `LastSenderReport` | `uint` | The middle 32 bits of the NTP timestamp in the server's last Sender Report. |
| `DelaySinceLastSenderReport` | `uint` | How long the browser held that report before replying, in units of 1/65536 second. |
| `Ssrc` | `uint` | The stream the report is about: the server's outbound audio. |

`DroppedPackets` counts packets that arrived and were thrown away, not packets lost on the way. `LostPackets` is the loss the server infers from the browser's sequence numbers; the browser's own report of it is in its statistics.

### Convert Jitter To Milliseconds

`InterarrivalJitter` counts ticks of the RTP clock of the stream the server sends. Divide by the clock rate:

```text:no-line-numbers
jitter in ms = InterarrivalJitter * 1000 / clock rate
```

Opus uses a 48000 Hz RTP clock, so 48 units are 1 ms. PCMU and PCMA use 8000 Hz, so 8 units are 1 ms. For these three codecs the clock rate equals `Audio.Outbound.PreferredFormat.SampleRate`, which the sample below uses.

### More From The Pipeline And The Transport

`Pipeline` is the running [`AudioPipeline`](/guides/audio-pipeline), or null before the call connects. It has the packet counts as `ReceivedRtpPackets`, `DroppedRtpPackets`, and `LostRtpPackets`, plus:

| Member | Type | Meaning |
| --- | --- | --- |
| `MediaMap` | `RtpAudioMediaMap` | The negotiated media in force, including its `Version`. |
| `UnknownPayloadPackets` | `long` | Packets of a payload type the map does not receive, dropped without concealment. |
| `JitterBufferStatistics` | `RtpJitterBufferStatistics?` | The jitter buffer's delay and counters; null when the call has no jitter buffer. See [Smooth Playout](#smooth-playout). |

`Transport` is the call's [`RtpTransport`](/reference/rtp-transport), on `RtpCall`, and counts what is below the audio:

| Member | Type | Meaning |
| --- | --- | --- |
| `Transport.Statistics.ReceivedRtcpPackets` | `long` | RTCP packets received and authenticated. |
| `Transport.Statistics.SentRtcpPackets` | `long` | RTCP compounds the server sent. |
| `Transport.Statistics.RejectedSrtpPackets` | `long` | SRTP and SRTCP packets that failed authentication or the replay check. |
| `Transport.RemoteEndPoint` | `IPEndPoint?` | The browser address media flows to. |
| `Transport.Statistics.RetransmittedPackets` | `long` | Packets resent for the browser's NACKs. |

The completed DTLS handshake, with `NegotiatedSrtpProfile` and `LocalRole`, is `WebRtcCall.PeerConnection.Handshake`.

## Log Quality While Echoing

This `Program.cs` is the echo server from [Answer A Browser Call](/getting-started/answer-a-browser-call), with a report every 5 seconds:

```csharp
using HPD.Calls;
using HPD.Calls.Rtp;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Media.RtpTransport;
using HPD.RealtimeMedia;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    using var stop = new CancellationTokenSource();
    Task quality = LogQualityAsync(call, TimeSpan.FromSeconds(5), stop.Token);
    try
    {
        await foreach (AudioFrame frame in call.Audio.ReadAsync())
        {
            call.Audio.Outbound.TryWrite(frame);
        }
    }
    finally
    {
        stop.Cancel();
        await quality;
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
})
.AddWebRtc(webrtc => webrtc with
{
    Calls = RealtimeMediaDefaults.WebRtc with { RtcpInterval = TimeSpan.FromSeconds(2) }
});

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapCalls();
app.Run();

static async Task LogQualityAsync(Call call, TimeSpan every, CancellationToken cancellationToken)
{
    int clockRate = call.Audio.Outbound.PreferredFormat!.Value.SampleRate;
    using var timer = new PeriodicTimer(every);
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            string rtt = call.Statistics.RoundTripTime is { } time ? $"{time.TotalMilliseconds:F1} ms" : "none yet";
            AudioStatistics audio = call.Audio.Statistics;
            AudioPipeline? pipeline = (call as RtpCall)?.Pipeline;
            string toBrowser = "no report yet";
            if (pipeline?.RemoteReceptionReport is { } report)
            {
                double lost = report.FractionLost / 256.0;
                double jitterMs = report.InterarrivalJitter * 1000.0 / clockRate;
                toBrowser = $"lost {lost:P1} ({report.CumulativePacketsLost} total), jitter {jitterMs:F1} ms";
            }

            Console.WriteLine($"rtt {rtt}; to browser: {toBrowser}; from browser: {audio.ReceivedPackets} received, {audio.DroppedPackets} dropped, {audio.LostPackets} lost");
            if ((call as RtpCall)?.Transport is { } transport)
            {
                RtpTransportStatistics rtcp = transport.Statistics;
                Console.WriteLine($"  rtcp: {rtcp.SentRtcpPackets} sent, {rtcp.ReceivedRtcpPackets} received, {rtcp.RejectedSrtpPackets} SRTP rejected");
            }
        }
    }
    catch (OperationCanceledException)
    {
    }
}
```

The handler stops the report when the inbound read loop finishes, which is how it learns the call ended. The loop reads without the handler's `ct`: the host cancels that token when the call ends, which would make the loop throw `OperationCanceledException` instead of finishing.

Lines look like this; your numbers differ:

```text:no-line-numbers
rtt none yet; to browser: no report yet; from browser: 250 received, 0 dropped, 0 lost
  rtcp: 2 sent, 2 received, 0 SRTP rejected
rtt 0.6 ms; to browser: lost 0.0% (0 total), jitter 0.4 ms; from browser: 500 received, 0 dropped, 0 lost
  rtcp: 5 sent, 4 received, 0 SRTP rejected
```

## How Soon Round-Trip Time Appears

`Statistics.RoundTripTime` needs three things in order:

1. The server sends audio. Until it has sent RTP, it sends Receiver Reports, which carry no timestamp to echo.
2. The server sends a Sender Report. The first comes after a random 0.25 to 0.75 times `RtcpInterval`, then every 0.5 to 1.5 times it (RFC 3550 section 6.3).
3. The browser's next report echoes that Sender Report's timestamp. The server computes the round trip from it.

`RtcpInterval` is 5 seconds by default, so expect `Statistics.RoundTripTime` to stay null for several seconds. The sample sets 2 seconds, as the repository's browser harness does, to get numbers sooner. A shorter interval sends more RTCP. A handler that only receives never gets `Statistics.RoundTripTime` or `Session.RemoteReceptionReport`.

## Smooth Playout

By default a call decodes each packet the moment it arrives, so frames reach you with the network's
jitter, in arrival order, with a gap where a packet was lost. That is the lowest latency, and it
suits a consumer such as speech recognition, which does not play the audio. Turn on the jitter
buffer when the server plays received audio out in real time, such as a bridge to another call.

Set `JitterBuffer` on the call options to an `RtpJitterBufferOptions` from `HPD.Media.Rtp`. It is
declared on `RtpCallOptions`, so `WebRtcCallOptions` has it, and it is off (null) by
default:

```csharp
using HPD.Calls;
using HPD.Calls.Rtp;
using HPD.Calls.WebRTC;
using HPD.Media.Rtp;
using HPD.RealtimeMedia;

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    JitterBuffer = new RtpJitterBufferOptions { MaxDelay = TimeSpan.FromMilliseconds(150) }
};

static void LogPlayout(Call call)
{
    if (call is RtpCall { Pipeline.JitterBufferStatistics: { } playout })
    {
        Console.WriteLine(
            $"delay {playout.CurrentDelay.TotalMilliseconds:F0} ms (target {playout.TargetDelay.TotalMilliseconds:F0} ms), " +
            $"played {playout.PlayedPackets}, concealed {playout.ConcealedFrames}, " +
            $"fec {playout.FecRecoveredFrames}, late {playout.LatePackets}");
    }
}
```

With the buffer on, the call checks each packet on arrival (SRTP, RTP, payload type) and copies it
into the buffer. A playout loop runs every 10 ms and decodes each packet when its time comes, after
a delay that follows the measured jitter: the 95th percentile of the delay variation plus one packet
duration, kept between `MinDelay` and `MaxDelay`. Reordered packets play in order.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MinDelay` | `TimeSpan` | 20 ms | The smallest delay the adaptive target can reach. |
| `MaxDelay` | `TimeSpan` | 200 ms | The largest delay. At most 1 s (`RtpJitterBufferOptions.MaxSupportedDelay`). |
| `InitialDelay` | `TimeSpan` | 60 ms | The delay when a stream starts, before any measurement. |
| `Adaptive` | `bool` | true | Whether the target follows the measured jitter; false keeps it at `InitialDelay`. |
| `IdleTimeout` | `TimeSpan` | 500 ms | How long playout continues after the last packet, and until what is buffered has played; the next packet then starts buffering afresh. |

The delays must satisfy 0 < `MinDelay` <= `InitialDelay` <= `MaxDelay` <= 1 s, and `IdleTimeout`
must be positive. Out-of-range options make `AudioPipeline.Start` throw
`ArgumentOutOfRangeException`; a `WebRtcCall` checks them when it is created and throws before it
starts connecting.

### What Plays Instead Of A Missing Packet

| Codec | A lost packet | A gap in the stream (a pause or discontinuous transmission) |
| --- | --- | --- |
| Opus | Recovered from the next packet's in-band FEC when that packet is already buffered and `useinbandfec=1` was negotiated; otherwise Opus packet loss concealment. | Opus concealment, which fades to silence. |
| PCMU, PCMA | Concealment that repeats the last pitch periods and fades to silence by 60 ms (`PcmLossConcealer`). The first good frame after a loss crossfades in. | The same concealment, so a pause ends silent. |
| L16 | As for G.711. | As for G.711. |

A frame made up for a lost packet carries `RecoveryKind` `PacketLossConcealment` or
`ForwardErrorCorrection`. The first frame after the remote stream changes or restarts, for example
after an idle pause, carries `AudioFrameFlags.Discontinuity` in `Flags`. With the buffer on,
`Audio.InboundAudioSink` runs on the playout loop instead of the receive loop.

`JitterBufferStatistics` on the pipeline reports the delay and counters:

| Member | Meaning |
| --- | --- |
| `TargetDelay`, `CurrentDelay` | The delay the buffer aims for, and the delay now (zero with no active stream). |
| `BufferedPackets` | Packets held now. |
| `PlayedPackets` | Packets decoded and played. |
| `LatePackets` | Packets that arrived after their playout time and were dropped. |
| `ConcealedFrames` | Frames made up for a missing packet, including `Underruns`. |
| `FecRecoveredFrames` | Of those, frames recovered from in-band FEC. |
| `SilenceFrames` | Frames played inside a gap in the stream. |
| `DiscardedPackets` | Packets dropped to bring the delay down to the target. |
| `Underruns` | Frames that stretched playout because a packet had not arrived yet. |
| `Restarts` | Times a new SSRC, or a forward sequence jump past the buffer's capacity but within 3000, restarted the buffer. |
| `Resyncs` | Times the remote stream restarted its sequence numbers or timestamps on the same SSRC and the buffer moved the new space onto its playout timeline. |
| `StrayPackets` | Packets out of the stream's range that no later packet continued; they are dropped without playing. |

Each resynchronization writes the Debug event `AudioPipelineStreamResynchronized` (id 5300) once; see
[Metrics And Events](/reference/metrics-and-events#hpd-audio-rtp).

## Read Quality In The Browser

The browser client's `stats()` reads Chrome's `getStats()` and returns a `RealtimeCallStats`:

| Field | Meaning |
| --- | --- |
| `roundTripTime` | Round-trip time in seconds, from the server's reports. |
| `audio.receivedPackets`, `audio.sentPackets` | Packets received from and sent to the server. |
| `audio.lostPackets` | Packets from the server that were lost. |
| `audio.droppedPackets` | Packets that arrived too late or too early to be played. |
| `audio.jitter` | Jitter of the audio from the server, in seconds. |
| `audio.codec` | The codec's MIME type. |
| `video`, `screen` | Frames, sizes, bit rates, and what limits the video sent. See [RealtimeCallStats](/reference/typescript-client-api#realtimecallstats). |

`roundTripTime`, `jitter`, and `codec` can be undefined, for example before the first report. Multiply seconds by 1000 for milliseconds:

```ts
import { RealtimeCall } from '@hpd/realtime-media-client';

const call = await RealtimeCall.connect({ endpoint: '/offer' });
const timer = setInterval(async () => {
  const { roundTripTime, audio } = await call.stats();
  const rtt = roundTripTime === undefined ? 'none yet' : `${(roundTripTime * 1000).toFixed(1)} ms`;
  const jitter = audio.jitter === undefined ? 'none yet' : `${(audio.jitter * 1000).toFixed(1)} ms`;
  console.log(`${audio.codec}: rtt ${rtt}, jitter ${jitter}, lost ${audio.lostPackets}`);
}, 5000);
call.on('state', state => {
  if (state === 'failed' || state === 'closed') clearInterval(timer);
});
```

### chrome://webrtc-internals

Open `chrome://webrtc-internals` in another tab before you call. Each peer connection lists its stats reports with graphs. Two reports matter most:

- `inbound-rtp` (audio): the audio from the server, with `packetsReceived`, `packetsLost`, and `jitter`.
- `remote-inbound-rtp` (audio): the server's view of the browser's audio, built from the server's reports. This is the browser-to-server loss the server does not expose.

## Pitfalls

- **Round-trip time stays null.** The call is not sending audio yet, or less than one RTCP round has passed. Wait two intervals, or lower `RtcpInterval`.
- **Jitter looks huge on the server.** It is in RTP timestamp units, not milliseconds. Divide by the clock rate.
- **Loss over 100 percent.** `FractionLost` is out of 256, not 100.
- **`DroppedPackets` rises.** Audio packets arrive while the inbound buffer is full, or in a format the call cannot take. Keep slow work out of the read loop. Packets that fail authentication or carry an unexpected payload type are in `Statistics.RefusedPackets`.
- **Received audio sounds late with the jitter buffer on.** The buffer adds `CurrentDelay` to every frame. Lower `MaxDelay`, or leave the buffer off for a consumer that does not play the audio.
- **`Transport.Statistics.RejectedSrtpPackets` rises.** SRTP or SRTCP arrives that fails authentication or the replay check. The server ignores those packets and reports, so its quality numbers stop updating.
- **The read loop throws at the end of the call.** Passing the handler's `ct` to `ReadAsync` makes the read throw `OperationCanceledException` when the call ends. Read without it, end on `HasFrame` false, then check `call.End` and `call.Failure`.

## Next

- [Debugging A Call](/guides/debugging-a-call): use these numbers to find where a call breaks.
- [Realtime Networking](/concepts/realtime-networking): what RTP and RTCP measure, and why.
- [Call Options](/guides/call-options): where `JitterBuffer` and `Scheduling` sit among the other options.
- [TypeScript Client API](/reference/typescript-client-api): `stats()` and the rest of `RealtimeCall`.
