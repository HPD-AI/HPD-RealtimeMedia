# Call Quality

This guide shows how to measure a running call's round-trip time, loss, and jitter, on the server and in the browser. It is for developers who want to log or display call quality.

## When To Use This

Use it when a call connects but sounds choppy or delayed, or when you want quality numbers in your logs. Every number here comes from RTP packet counts and RTCP reports, which both sides send during the call. [Realtime Networking](/concepts/realtime-networking) explains those reports.

## Read Quality On The Server

Every call has `Statistics`, an `AudioCallStatistics` snapshot. Read the property again for fresh numbers; before the media session runs, every field is zero or null. Each number describes one direction of the audio:

| Member | Type | What it measures |
| --- | --- | --- |
| `Statistics.RoundTripTime` | `TimeSpan?` | Server to browser and back, from the browser's RTCP reports. Null before the first one. |
| `Statistics.ReceivedPackets` | `long` | RTP packets from the browser that were received and decoded. |
| `Statistics.DroppedPackets` | `long` | RTP packets from the browser that were dropped: failed authentication, an unexpected format, or backpressure. |
| `Session?.RemoteReceptionReport` | `RtcpReceptionReportBlock?` | The browser's latest report about the audio the server sends. Null before the first one. |

`Session` is on `RtpAudioCall`, the base of `WebRtcAudioCall`. A handler receives an `AudioCall`, so match it first: `if (call is RtpAudioCall { Session: { } session })`.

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

The server has no network loss figure for the browser-to-server direction. `DroppedPackets` counts packets that arrived and were thrown away, not packets lost on the way. Read that direction's loss in the browser instead.

### Convert Jitter To Milliseconds

`InterarrivalJitter` counts ticks of the RTP clock of the stream the server sends. Divide by the clock rate:

```text:no-line-numbers
jitter in ms = InterarrivalJitter * 1000 / clock rate
```

Opus uses a 48000 Hz RTP clock, so 48 units are 1 ms. PCMU and PCMA use 8000 Hz, so 8 units are 1 ms. For these three codecs the clock rate equals `OutboundAudio.PreferredFormat.SampleRate`, which the sample below uses.

### More From The Session

`Session` is the running [`RtpAudioSession`](/guides/rtp-audio-session), or null before the call connects. It has the packet counts as `ReceivedRtpPackets` and `DroppedRtpPackets`, plus:

| Member | Type | Meaning |
| --- | --- | --- |
| `ReceivedRtcpPackets` | `long` | SRTCP packets received and authenticated. |
| `RejectedRtcpPackets` | `long` | SRTCP packets that failed authentication or parsing. |
| `SentRtcpPackets` | `long` | SRTCP reports the server sent. |
| `Path.RemoteEndPoint` | `IPEndPoint` | The browser address media flows to. |
| `MediaMap` | `RtpAudioMediaMap` | The negotiated media in force, including its `Version`. |
| `Keying` | `IRtpKeying` | The call's `DtlsSrtpKeying`. Its `Result` is the completed handshake: `NegotiatedSrtpProfile` and `LocalRole`. |

## Log Quality While Echoing

This `Program.cs` is the echo server from [Answer A Browser Call](/getting-started/answer-a-browser-call), with a report every 5 seconds:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    RtcpInterval = TimeSpan.FromSeconds(2)
};

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    using var stop = new CancellationTokenSource();
    Task quality = LogQualityAsync(call, TimeSpan.FromSeconds(5), stop.Token);
    try
    {
        while (true)
        {
            AudioReadResult frame = await call.InboundAudio!.ReadAsync();
            if (!frame.HasFrame)
            {
                break; // The call ended.
            }

            call.OutboundAudio!.TryWrite(frame.Frame);
        }
    }
    finally
    {
        stop.Cancel();
        await quality;
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, options);

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc);
app.MapOpenApi();
app.Run();

static async Task LogQualityAsync(AudioCall call, TimeSpan every, CancellationToken cancellationToken)
{
    int clockRate = call.OutboundAudio!.PreferredFormat!.Value.SampleRate;
    using var timer = new PeriodicTimer(every);
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            AudioCallStatistics statistics = call.Statistics;
            string rtt = statistics.RoundTripTime is { } time ? $"{time.TotalMilliseconds:F1} ms" : "none yet";
            RtpAudioSession? session = (call as RtpAudioCall)?.Session;
            string toBrowser = "no report yet";
            if (session?.RemoteReceptionReport is { } report)
            {
                double lost = report.FractionLost / 256.0;
                double jitterMs = report.InterarrivalJitter * 1000.0 / clockRate;
                toBrowser = $"lost {lost:P1} ({report.CumulativePacketsLost} total), jitter {jitterMs:F1} ms";
            }

            Console.WriteLine($"rtt {rtt}; to browser: {toBrowser}; from browser: {statistics.ReceivedPackets} received, {statistics.DroppedPackets} dropped");
            if (session is not null)
            {
                Console.WriteLine($"  rtcp: {session.SentRtcpPackets} sent, {session.ReceivedRtcpPackets} received, {session.RejectedRtcpPackets} rejected");
            }
        }
    }
    catch (OperationCanceledException)
    {
    }
}
```

The handler stops the report when the inbound read loop finishes, which is how it learns the call ended. The loop reads without the handler's `ct`: the host cancels that token when the call ends, which would make `ReadAsync` throw instead of returning a result with `HasFrame` false.

Lines look like this; your numbers differ:

```text:no-line-numbers
rtt none yet; to browser: no report yet; from browser: 250 received, 0 dropped
  rtcp: 2 sent, 2 received, 0 rejected
rtt 0.6 ms; to browser: lost 0.0% (0 total), jitter 0.4 ms; from browser: 500 received, 0 dropped
  rtcp: 5 sent, 4 received, 0 rejected
```

## How Soon Round-Trip Time Appears

`Statistics.RoundTripTime` needs three things in order:

1. The server sends audio. Until it has sent RTP, it sends Receiver Reports, which carry no timestamp to echo.
2. The server sends a Sender Report. The first comes after a random 0.25 to 0.75 times `RtcpInterval`, then every 0.5 to 1.5 times it (RFC 3550 section 6.3).
3. The browser's next report echoes that Sender Report's timestamp. The server computes the round trip from it.

`RtcpInterval` is 5 seconds by default, so expect `Statistics.RoundTripTime` to stay null for several seconds. The sample sets 2 seconds, as the repository's browser harness does, to get numbers sooner. A shorter interval sends more RTCP. A handler that only receives never gets `Statistics.RoundTripTime` or `Session.RemoteReceptionReport`.

## Read Quality In The Browser

The browser client's `stats()` reads Chrome's `getStats()` and returns a `RealtimeAudioCallStats`:

| Field | Source report | Meaning |
| --- | --- | --- |
| `roundTripTime` | `remote-inbound-rtp` | Round-trip time in seconds, from the server's reports. |
| `packetsLost` | `inbound-rtp` | Packets from the server that were lost. |
| `jitter` | `inbound-rtp` | Jitter of the audio from the server, in seconds. |
| `packetsReceived` | `inbound-rtp` | Packets received from the server. |
| `packetsSent` | `outbound-rtp` | Packets sent to the server. |
| `codec` | `inbound-rtp` codec | The codec's MIME type. |

Every field can be undefined, for example before the first report. Multiply seconds by 1000 for milliseconds:

```ts
import { RealtimeAudioCall } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({ endpoint: '/offer' });
const timer = setInterval(async () => {
  const stats = await call.stats();
  const rtt = stats.roundTripTime === undefined ? 'none yet' : `${(stats.roundTripTime * 1000).toFixed(1)} ms`;
  const jitter = stats.jitter === undefined ? 'none yet' : `${(stats.jitter * 1000).toFixed(1)} ms`;
  console.log(`${stats.codec}: rtt ${rtt}, jitter ${jitter}, lost ${stats.packetsLost ?? 0}`);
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
- **`DroppedPackets` rises.** Packets arrive but fail authentication, carry an unexpected payload type, or arrive while the inbound buffer is full. Keep slow work out of the read loop.
- **`RejectedRtcpPackets` rises.** RTCP arrives that fails SRTCP authentication or parsing. The server ignores those reports, so its quality numbers stop updating.
- **The read loop throws at the end of the call.** Passing the handler's `ct` to `ReadAsync` makes the read throw `OperationCanceledException` when the call ends. Read without it, end on `HasFrame` false, then check `call.End` and `call.Failure`.

## Next

- [Debugging A Call](/guides/debugging-a-call): use these numbers to find where a call breaks.
- [Realtime Networking](/concepts/realtime-networking): what RTP and RTCP measure, and why.
- [TypeScript Client API](/reference/typescript-client-api): `stats()` and the rest of `RealtimeAudioCall`.
