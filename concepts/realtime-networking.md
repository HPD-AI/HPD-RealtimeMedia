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

`WebRtcCall` runs RTP and RTCP for one audio stream in each direction. Inside it, a
[`WebRtcPeerConnection`](/reference/peer-connection) owns the ICE path: one receive loop reads every
datagram and hands SRTP and SRTCP to the connection's [`RtpTransport`](/reference/rtp-transport), which
unprotects them with the sender's context and routes the call's packets to its receiver. An
[`AudioPipeline`](/guides/audio-pipeline) reads that receiver, and one egress loop per transport
writes every packet. The transport's pacer releases audio at once and spaces everything else at the rate of its bandwidth estimate, and an optional
jitter buffer with its playout loop smooths inbound audio. RTP and RTCP share the path (`a=rtcp-mux`,
RFC 5761); a received datagram whose payload type byte falls in 64 to 95 is RTCP, anything else is
RTP.

```text:no-line-numbers
Send path                                Receive path
---------                                ------------
Audio.Outbound.TryWrite(frame)            UDP datagram from the path
  | encode (Opus or G.711)                 | receive loop: RTP or RTCP?
  v                                        v
send schedule: one frame duration     SRTP unprotect (auth, replay)
  | apart (a frame on time goes at once)   | parse RTP header, map PT
  v                                        v
RTP header: PT, seq+1, ts+frame,         jitter buffer, when set; its
            SSRC, marker                   | playout loop runs every 10 ms
  |                                        | decode
  v                                        v
transport egress: pacer, extensions,    PCM frame -> Audio.Inbound buffer
  | SRTP protect, one loop                 |         or Audio.InboundAudioSink
  v                                        v
UDP to peer                              ReceivedRtpPackets++
                                         (failure: DroppedRtpPackets++)

RTCP, every Rtcp.Interval (randomized), one compound per transport:
  SR (or RR) + SDES CNAME -> SRTCP protect -> egress
Inbound SRTCP: authenticate -> SR and RR -> RoundTripTime,
                                            RemoteReceptionReport
(counters and reports are on the AudioPipeline and the
 transport; Audio.Statistics copies the counts, and
 Statistics has the RoundTripTime)
```

### RTP Packets

Each RTP packet carries a header and one encoded frame. The header fields the call uses:

| Field | What the call does with it |
| --- | --- |
| Payload type | Names the codec, from the negotiated payload map. The call sends the first payload type in the answer. |
| Sequence number | Starts at a random value and goes up by one per packet. |
| Timestamp | Starts at a random value and goes up by each frame's duration in clock units: 48000 per second for Opus, 8000 for PCMU and PCMA. After a pause in what you write, it skips the length of the pause. |
| Marker | Set on the first packet after a pause of more than 30 ms, which starts a talkspurt (RFC 3551 section 4.1). |
| SSRC | Identifies the stream. The call picks a random SSRC for what it sends. |

The payload map comes from the audio section of the answer, so it holds the payload type numbers
both sides agreed on. The call's descriptions carry generic NACK feedback (`a=rtcp-fb ... nack`), transport-wide congestion control feedback on Opus
(`a=rtcp-fb ... transport-cc`), and the audio-level, media-identifier, and transport sequence number header extensions
(RFC 6464, RFC 9143, draft-holmer-rmcat-transport-wide-cc-extensions-01). [Feedback And Congestion Control](/guides/feedback-and-congestion-control)
says what each route negotiates.

### Packetization

Each frame you write to `Audio.Outbound` becomes one RTP packet; an L16 frame larger than
1200 bytes becomes several (see [Codecs](/guides/codecs#l16)). `TryWrite` encodes the frame on your
thread. The call then schedules the packets: a frame written on time is stamped and handed to the
transport's sender before `TryWrite` returns, and frames written ahead of time wait in the
send queue and leave one frame duration apart. A schedule that falls more than 60 ms behind moves
itself up instead of sending a burst. The sender owns the SSRC and the sequence numbers. Write 20 ms frames (`SampleRate / 50` samples per
channel). See [Audio Frames](/concepts/audio-frames#outbound-audio).

The transport releases audio packets at once, ahead of retransmissions and everything else. Its audio queue holds
256 KiB (`RtpPacerOptions.AudioQueueBytes`); when it is full, the oldest queued packet is dropped and counted in
`Transport.Statistics.PacerDroppedPackets`. `TryWrite` returning true means the frame was accepted, not that it
reached the peer.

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
stream; the pipeline exposes the same value as `RoundTripTime`. The peer echoes
the time of the call's last Sender Report (LSR) and how long it held it (DLSR). The round trip is
the arrival time minus LSR minus DLSR, as RFC 3550 section 6.4.1 defines it.

`Statistics.RoundTripTime` is null until the call has sent RTP and a Sender Report, and a report
that refers to it has come back. A call that never writes to `Audio.Outbound` sends only Receiver
Reports, so its `Statistics.RoundTripTime` stays null.

### The Peer's View

`RemoteReceptionReport` on the call's `Pipeline` (an `AudioPipeline`) is the peer's latest report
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

`Audio.Statistics.ReceivedPackets` counts RTP packets that decoded and were delivered as frames, or,
with a jitter buffer, that passed their checks and were buffered on arrival; the pipeline calls it
`ReceivedRtpPackets`. `Audio.Statistics.DroppedPackets` (the pipeline's `DroppedRtpPackets`) counts audio packets the call threw away.
`Statistics.RefusedPackets` counts the packets the transport refused before any media got them:

- SRTP rejected them: authentication failed, or the packet was a duplicate or fell behind the
  replay window, 1024 packets on WebRTC and LiveKit calls and 64 on SIP calls (counted in `Transport.Statistics.RejectedSrtpPackets`).
- They were not valid RTP, or their payload type is not in the payload map.
- No decoder could be made for their codec, or the codec's sample rate or channel count differs
  from the call's inbound format.
- The decoder failed.
- The inbound buffer was full, or `Audio.InboundAudioSink` returned false.
- With a jitter buffer: the packet duplicated one already buffered, or arrived after its playout
  time.

The reception statistics the call reports to the peer count only packets in `Audio.Statistics.ReceivedPackets`.
A packet dropped for a full buffer shows up as lost in the call's own reports.

```csharp
using HPD.Calls;
using HPD.Audio.Primitives;
using HPD.Calls.Rtp;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    using var stop = new CancellationTokenSource();
    Task log = LogNetworkAsync(call, stop.Token);
    try
    {
        await foreach (AudioFrame frame in call.Audio.ReadAsync())
        {
            call.Audio.Outbound.TryWrite(frame); // Echo, so Sender Reports go out.
        }
    }
    finally
    {
        stop.Cancel();
        await log;
    }
})
.AddWebRtc();

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapCalls();
app.Run();

static async Task LogNetworkAsync(Call call, CancellationToken cancellationToken)
{
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            AudioStatistics stats = call.Audio.Statistics;
            string rtt = call.Statistics.RoundTripTime is { } value ? $"{value.TotalMilliseconds:F0} ms" : "none yet";
            string peer = call is RtpCall { Pipeline.RemoteReceptionReport: { } report }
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

By default a call has no jitter buffer. Each packet is decoded the moment it arrives, and its frame
goes to `Audio.Inbound` or `Audio.InboundAudioSink` at once. That gives the lowest latency, which suits a
consumer such as speech recognition:

- **Lost packets** leave a gap. The next packet decodes as usual; no frame stands in for the
  missing one.
- **Late or reordered packets** decode when they arrive, after any newer packets. Packets more
  than 64 behind the newest are rejected by SRTP's replay window.
- **Duplicates** are rejected by SRTP.
- **Jitter** passes through: frames reach you with their packets' arrival timing.
  `AudioFrame.ObservedAt` records when each frame entered the `Audio.Inbound` buffer.

Without a jitter buffer, `RecoveryKind` on inbound frames is `AudioRecoveryKind.None`.

With `JitterBuffer` set on the call options, packets are checked and buffered on arrival and a
playout loop decodes them every 10 ms after an adaptive delay (60 ms at first, then between 20 and
200 ms by default). Reordered packets play in order, and a lost packet is recovered from the next
packet's Opus in-band FEC, or concealed by the decoder; those frames carry `RecoveryKind`
`ForwardErrorCorrection` or `PacketLossConcealment`. Turn it on when the server plays the audio out
in real time, such as a bridge to another call. See
[Call Quality](/guides/call-quality#smooth-playout).

On the send side, the Opus encoder adds in-band FEC data when the answer's `fmtp` for Opus carries
`useinbandfec=1`, which `RtpAudioCodec.Opus` does. It plans for
`LibOpusOptions.ExpectedPacketLossPercent` loss (default 10), and libopus adds FEC data only when
that value is above zero. The peer's decoder can then rebuild a lost packet from the next one.

::: info Feedback runs in the transport
`HPD-Media.Rtcp.Twcc` and `HPD-Media.Rtcp.Feedback` are separate packages, and `HPD-Media.RtpTransport` references both.
The transport builds and reads transport-wide congestion control feedback with the first, and reads and writes
NACKs, PLI, FIR, and RFC 8888 feedback with the second. It uses `HPD-Media.Rtp.Repair` to resend and to build RTX packets.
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
