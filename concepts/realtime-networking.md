# Realtime Networking

This page explains how audio moves once a call is connected: RTP packets, RTCP reports, and what
happens when packets are lost, late, or out of order. It is for voice and media engineers who want
to know what the call does on the wire and what its numbers mean.

## What Needs Solving

Live audio crosses the network as small UDP datagrams, which can arrive late, out of order,
twice, or not at all. The receiver must still know each packet's codec, time, and stream.

The sender also cannot see what the receiver got, so the receiver reports loss and timing back,
and both sides need comparable clocks to measure the round trip.

RTP carries the media and RTCP the reports, protected by SRTP and SRTCP.

## How HPD-RealtimeMedia Solves It

`WebRtcAudioCall` runs RTP and RTCP for one audio stream in each direction. Inside it, an
[`RtpAudioSession`](/guides/rtp-audio-session) owns the path: one receive loop reads every
datagram, and one send loop writes every packet. RTP and RTCP share the path (`a=rtcp-mux`,
RFC 5761); a received datagram whose payload type byte falls in 64 to 95 is RTCP, anything else is
RTP.

```text:no-line-numbers
Send path                                Receive path
---------                                ------------
OutboundAudio.TryWrite(frame)            UDP datagram from the path
  | encode (Opus or G.711)                 | receive loop: RTP or RTCP?
  v                                        v
RTP header: PT, seq+1, ts+frame,         SRTP unprotect (auth, replay)
            SSRC                           | parse RTP header
  | SRTP protect                           | map PT to codec, decode
  v                                        v
send queue (128 packets)                 PCM frame -> InboundAudio buffer
  | send loop                              |         or InboundAudioSink
  v                                        v
UDP to peer                              ReceivedRtpPackets++
                                         (failure: DroppedRtpPackets++)

RTCP loop, every RtcpInterval (randomized):
  SR (or RR) + SDES CNAME -> SRTCP protect -> send queue
Inbound SRTCP: authenticate -> SR and RR -> RoundTripTime,
                                            RemoteReceptionReport
(counters and reports are on the RtpAudioSession; the call's
 Statistics snapshot copies the counts and RoundTripTime)
```

### RTP Packets

Each RTP packet carries a header and one encoded frame. The header fields the call uses:

| Field | What the call does with it |
| --- | --- |
| Payload type | Names the codec, from the negotiated payload map. The call sends the first payload type in the answer. |
| Sequence number | Starts at a random value and goes up by one per packet. |
| Timestamp | Starts at a random value and goes up by each frame's duration in clock units: 48000 per second for Opus, 8000 for PCMU and PCMA. |
| SSRC | Identifies the stream. The call picks a random SSRC for what it sends. |

The payload map comes from the audio section of the answer, so it holds the payload type numbers
both sides agreed on. The call declares no RTCP feedback (`a=rtcp-fb`) and no RTP header
extensions.

### Packetization

Each frame you write to `OutboundAudio` becomes one RTP packet. `TryWrite` encodes the frame,
writes the RTP header, protects the packet with SRTP, and queues it, all before it returns. Write
20 ms frames (`SampleRate / 50` samples per channel), one per 20 ms; nothing paces the output for
you. See [Audio Frames](/concepts/audio-frames).

The send queue holds 128 packets. When it is full, the oldest queued packet is dropped to make
room. `TryWrite` returning true means the packet was queued, not that it reached the peer.

### RTCP Reports

The call sends one compound RTCP report about every `RtcpInterval` (default 5 seconds). Each
interval is randomized between 0.5 and 1.5 times `RtcpInterval`, and the first report comes after
half of one, as RFC 3550 section 6.3 describes.

A report holds:

- A Sender Report once the call has sent RTP, or a Receiver Report before that.
- One reception report block about the peer's stream, once the call has received from it.
- An SDES chunk with a CNAME: a random per-call value that reveals nothing about the host.

Reports are protected with SRTCP. Inbound reports must authenticate; the call reads Sender Reports
and Receiver Reports from them and ignores other RTCP packet types. The call's descriptions carry
`a=rtcp-rsize` (RFC 5506), which lets the peer send RTCP that is not compound; the call's own
reports are always compound.

### Round-Trip Time

`Statistics.RoundTripTime` on the call comes from the peer's report blocks about the call's own
stream; the session exposes the same value as `RoundTripTime`. The peer echoes
the time of the call's last Sender Report (LSR) and how long it held it (DLSR). The round trip is
the arrival time minus LSR minus DLSR, as RFC 3550 section 6.4.1 defines it.

`Statistics.RoundTripTime` is null until the call has sent RTP and a Sender Report, and a report
that refers to it has come back. A call that never writes to `OutboundAudio` sends only Receiver
Reports, so its `Statistics.RoundTripTime` stays null.

### The Peer's View

`RemoteReceptionReport` on the call's `Session` (an `RtpAudioSession`) is the peer's latest report
block about the audio the call sends, or null before one arrives:

| Member | Meaning |
| --- | --- |
| `FractionLost` | Share of packets lost since the peer's previous report, in 1/256 units. |
| `CumulativePacketsLost` | Packets lost since the stream started. |
| `ExtendedHighestSequenceNumberReceived` | The highest sequence number received, with wraparounds counted. |
| `InterarrivalJitter` | Variation in packet arrival times, in RTP timestamp units (48000 per second for Opus, 8000 for G.711). |
| `LastSenderReport` | The middle 32 bits of the NTP time of the call's last Sender Report. |
| `DelaySinceLastSenderReport` | How long the peer held that report, in 1/65536 seconds. |

### Packet Counts

`Statistics.ReceivedPackets` counts RTP packets that decoded and were delivered as frames; the
session calls it `ReceivedRtpPackets`. `Statistics.DroppedPackets` (the session's
`DroppedRtpPackets`) counts RTP packets the call threw away:

- SRTP rejected them: authentication failed, or the packet was a duplicate or fell behind the
  64-packet replay window.
- They were not valid RTP, or their payload type is not in the payload map.
- No decoder could be made for their codec, or the codec's sample rate or channel count differs
  from the call's inbound format.
- The decoder failed.
- The inbound buffer was full, or `InboundAudioSink` returned false.

The reception statistics the call reports to the peer count only packets in `Statistics.ReceivedPackets`.
A packet dropped for a full buffer shows up as lost in the call's own reports.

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

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    using var stop = new CancellationTokenSource();
    Task log = LogNetworkAsync(call, stop.Token);
    try
    {
        while (true)
        {
            AudioReadResult frame = await call.InboundAudio!.ReadAsync();
            if (!frame.HasFrame)
            {
                return; // The call ended.
            }

            call.OutboundAudio!.TryWrite(frame.Frame); // Echo, so Sender Reports go out.
        }
    }
    finally
    {
        stop.Cancel();
        await log;
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc);
app.MapOpenApi();
app.Run();

static async Task LogNetworkAsync(AudioCall call, CancellationToken cancellationToken)
{
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            AudioCallStatistics stats = call.Statistics;
            string rtt = stats.RoundTripTime is { } value ? $"{value.TotalMilliseconds:F0} ms" : "none yet";
            string peer = call is RtpAudioCall { Session.RemoteReceptionReport: { } report }
                ? $"peer lost {report.FractionLost * 100 / 256}% recently, {report.CumulativePacketsLost} in all, jitter {report.InterarrivalJitter}"
                : "no peer report yet";
            Console.WriteLine($"rtt {rtt}, received {stats.ReceivedPackets}, dropped {stats.DroppedPackets}, {peer}");
        }
    }
    catch (OperationCanceledException)
    {
    }
}
```

## Loss, Reordering, And Jitter

The call has no jitter buffer. Each packet is decoded the moment it arrives, and its frame goes to
`InboundAudio` or `InboundAudioSink` at once:

- **Lost packets** leave a gap. The next packet decodes as usual; no frame stands in for the
  missing one.
- **Late or reordered packets** decode when they arrive, after any newer packets. Packets more
  than 64 behind the newest are rejected by SRTP's replay window.
- **Duplicates** are rejected by SRTP.
- **Jitter** passes through: frames reach you with their packets' arrival timing.
  `AudioFrame.ObservedAt` records when each frame entered the `InboundAudio` buffer.

The receive path does not run Opus packet loss concealment or in-band FEC recovery, so
`RecoveryKind` on inbound frames is `AudioRecoveryKind.None`. If you need a steady playout clock,
buffer the frames yourself.

On the send side, the Opus encoder adds in-band FEC data when the answer's `fmtp` for Opus carries
`useinbandfec=1`, which `RtpAudioCodec.Opus` does. It plans for
`LibOpusOptions.ExpectedPacketLossPercent` loss (default 10), and libopus adds FEC data only when
that value is above zero. The peer's decoder can then rebuild a lost packet from the next one.

::: info Not used by a call
`HPD-Media.Rtcp.Feedback`, `HPD-Media.Rtcp.Twcc`, and `HPD-Media.Rtp.Repair` are separate packages.
`HPD-Audio.Rtp` and `HPD-Audio.WebRTC` do not reference them, and nothing they provide runs in a
`WebRtcAudioCall`.
:::

## Where To Learn More

- [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550): RTP and RTCP, report intervals, jitter, and round-trip time.
- [RFC 3551](https://www.rfc-editor.org/rfc/rfc3551): the audio profile, with PCMU and PCMA on static payload types 0 and 8.
- [RFC 7587](https://www.rfc-editor.org/rfc/rfc7587): the RTP payload format for Opus, including `useinbandfec`.
- [RFC 6716](https://www.rfc-editor.org/rfc/rfc6716): the Opus codec, including in-band FEC.
- [RFC 5761](https://www.rfc-editor.org/rfc/rfc5761): RTP and RTCP on one port.
- [RFC 5506](https://www.rfc-editor.org/rfc/rfc5506): reduced-size RTCP, which `a=rtcp-rsize` allows.
- [RFC 3711](https://www.rfc-editor.org/rfc/rfc3711): SRTP and SRTCP, including the replay window.

## Next

- [Audio Frames](/concepts/audio-frames): the frames on either side of the packets.
- [Call Quality](/guides/call-quality): reading round-trip time, loss, and jitter for a running call.
- [Codecs](/guides/codecs): Opus and G.711, their order, and libopus options.
- [Securing](/concepts/securing): how SRTP and SRTCP protect the packets.
