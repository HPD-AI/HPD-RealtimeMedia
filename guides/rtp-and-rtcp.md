# RTP And RTCP

This guide reads and writes RTP and RTCP packets with HPD-RealtimeMedia's packet packages, tracks
reception statistics, and builds feedback, congestion-control, and retransmission messages. It also
says what the RTP transport does with them: the pacer and RTCP per transport. It is for media
engineers building their own media path, tools, or tests.

## When To Use This

Every RTP route already writes and reads the RTP and RTCP packets of a call, through an
[`RtpTransport`](/reference/rtp-transport); [Realtime Networking](/concepts/realtime-networking)
describes what it sends. Use these packages directly when you run your own media path, inspect
captured packets, or test another stack.

| Package | Namespace | What it provides | Used by `RtpTransport` |
| --- | --- | --- | --- |
| `HPD-Media.Rtp` | `HPD.Media.Rtp` | RTP reader and writer, header extensions, CSRCs, a reorderer, a jitter buffer | Reader and writer; the jitter buffer when `JitterBuffer` is set on the audio pipeline |
| `HPD-Media.Rtcp` | `HPD.Media.Rtcp` | SR, RR, and SDES reader and writer; compound packets; `RtcpReceptionReporter` | Writers, SR and RR readers, compound reader, reporter |
| `HPD-Media.Rtp.Audio` | `HPD.Media.Rtp.Audio` | Payload type maps, an audio packetizer and depacketizer | `RtpAudioFormatMap` through the audio pipeline |
| `HPD-Media.Rtcp.Feedback` | `HPD.Media.Rtcp.Feedback` | Generic NACK, PLI, FIR, REMB, and raw feedback packets | Generic NACK, and PLI, FIR, and REMB counted per sender |
| `HPD-Media.Rtcp.Twcc` | `HPD.Media.Rtcp.Twcc` | Transport-wide congestion control feedback | No |
| `HPD-Media.Rtp.Repair` | `HPD.Media.Rtp.Repair` | RTX payloads and NACK-driven repair requests | Repair requests from NACKs |

`HPD-RealtimeMedia` references the first three, and through `HPD-Media.RtpTransport` the feedback and repair packages too. Add `HPD-Media.Rtcp.Twcc` to use it, and the others to use them without the transport:

```bash
dotnet add package HPD-Media.Rtcp.Feedback
dotnet add package HPD-Media.Rtcp.Twcc
dotnet add package HPD-Media.Rtp.Repair
```

## The Transport

An `RtpTransport` runs the packet packages for you on one media path. It writes the RTP header around each payload a sender gives it, protects it, and sends it; it unprotects what arrives and routes it to a receiver; and it sends and reads RTCP. [RtpTransport](/reference/rtp-transport) lists its members. Four things happen below the audio that these packages do not show.

### The Pacer

Every packet goes through the transport's pacer, which has four priority queues: audio, retransmissions, video, and padding. An audio packet is released at once, ahead of everything else, so the timing the audio pipeline sets is the timing on the wire; its bytes still count against the pacer's budget. The other classes share a leaky bucket whose rate is the transport's bandwidth estimate (see [Congestion Control](#congestion-control)) with a burst of 40 ms by default (`RtpPacerOptions`), and an audio-only transport sends no padding or probes. Each queue is bounded by bytes, and the oldest packet is dropped and counted when one is full. The pacer is network pacing; the audio pipeline's `Scheduling` is media timing, which sets the RTP timestamps.

### RTCP Per Transport

One RTCP compound covers every sender and receiver of the transport, with one CNAME. The interval is randomized between 0.5 and 1.5 times `Rtcp.Interval`, and the first report comes after half of it (RFC 3550 section 6.3). A sender that stops sending falls back to receiver reports after two report intervals (RFC 3550 section 6.3.8), and the closing BYE for every SSRC is skipped when more than 50 members are known or when nothing was ever sent (RFC 3550 section 6.3.7). Sender reports take their RTP timestamp from the audio pipeline's send schedule, so the NTP and RTP timestamps of a report name the same instant.

RTCP takes 5% of the session bandwidth: the largest of `Rtcp.SessionBandwidth`, the target rate, and the rate of the media received. A packet that RTX recovers does not count as received in a receiver report, so the report states the loss that retransmission is answering.

### Retransmission

A sender keeps the plaintext of the packets it sent, 10 seconds and up to 512 packets for audio. A generic NACK resends a packet through the pacer at retransmission priority, written and protected again: the same SSRC, sequence number, and payload, byte for byte as the original, with a newly computed SRTP tag from the same key and index. A packet is resent at most once per round trip. When the peer negotiated RTX (RFC 4588), the resend is an RTX packet on its own SSRC instead. A receiver whose codec negotiated `nack` asks for what it misses: as soon as a gap shows, and again every `max(round trip, 40 ms)` until its repair horizon.

### Congestion Control

The transport estimates the bandwidth of the path from the congestion feedback its peer sends (transport-wide congestion control, or RFC 8888), follows the estimate with the pacer, and stops sending when RFC 8083's circuit breaker says the path cannot carry what is sent. [Feedback And Congestion Control](/guides/feedback-and-congestion-control) explains it, and [RtpTransport](/reference/rtp-transport#congestion-control) lists the members.

## Read And Write RTP

`RtpPacketWriter.TryWrite` writes an `RtpPacket` into your buffer. `RtpPacketReader.TryParse`
returns an `RtpPacketView`, a `ref struct` whose header fields are copied out and whose payload,
CSRCs, and extension data point into your bytes:

```csharp
using HPD.Media.Rtp;

// One one-byte header extension element: ID 1, two data bytes (length field 1), padded to 4 bytes.
byte[] extension = [0x11, 0xAB, 0xCD, 0x00];
byte[] payload = [0xDE, 0xAD, 0xBE, 0xEF];
uint[] csrcs = [0xCAFE0001];

var packet = new RtpPacket
{
    Header = new RtpHeader
    {
        PayloadType = 111,
        Marker = true,
        SequenceNumber = 0x1234,
        Timestamp = 0x01020304,
        Ssrc = 0xA1A2A3A4,
        CsrcCount = 1,
        ExtensionProfile = RtpHeaderExtensionEnumerator.OneByteHeaderProfile
    },
    Csrcs = csrcs,
    ExtensionData = extension,
    Payload = payload,
    ArrivalTime = DateTimeOffset.UtcNow
};

Span<byte> buffer = stackalloc byte[1200];
RtpPacketStatus status = RtpPacketWriter.TryWrite(packet, buffer, out int length);
Console.WriteLine($"write: {status}, {length} bytes");

status = RtpPacketReader.TryParse(buffer[..length], out RtpPacketView view);
Console.WriteLine($"parse: {status}, PT {view.Header.PayloadType}, seq {view.Header.SequenceNumber}, ts {view.Header.Timestamp}, marker {view.Header.Marker}");

RtpCsrcEnumerator contributors = view.GetCsrcs();
while (contributors.MoveNext())
{
    Console.WriteLine($"CSRC {contributors.Current:X8}");
}

RtpHeaderExtensionEnumerator elements = view.GetHeaderExtensions();
while (elements.MoveNext())
{
    Console.WriteLine($"extension {elements.Current.Id}: {Convert.ToHexString(elements.Current.Data)}");
}

Console.WriteLine($"payload {Convert.ToHexString(view.Payload)}");
```

It prints:

```text:no-line-numbers
write: Success, 28 bytes
parse: Success, PT 111, seq 4660, ts 16909060, marker True
CSRC CAFE0001
extension 1: ABCD
payload DEADBEEF
```

What the reader and writer do with each part of the header:

| Part | Reader | Writer |
| --- | --- | --- |
| Version | Anything but 2 returns `UnsupportedVersion`. | Always 2. |
| Padding | Removes it from `Payload`; `Header.Padding` is true. | Refuses `Padding = true` with `InvalidPacket`. |
| CSRCs | `GetCsrcs()` enumerates them. | `Header.CsrcCount` must equal `Csrcs.Length` (at most 15). |
| Extension | `ExtensionData` holds the raw block. `GetHeaderExtensions()` enumerates elements only for the one-byte profile `0xBEDE`; for any other profile it yields nothing. | Writes the block when `ExtensionProfile` is non-zero. The data must be a multiple of 4 bytes, a `0xBEDE` block must be well formed, and data without a profile is refused. |

A malformed extension block returns `MalformedExtension` from either side. `DestinationTooSmall`
means the buffer cannot hold the packet. The writer also has an overload that takes a header and
spans (the [SRTP](/guides/srtp) guide uses it) and a `Write` overload for an `IBufferWriter<byte>`,
which throws on an invalid packet.

### Reorder Packets

`RtpPacketReorderer` orders retained packets for one SSRC and reports gaps as loss events. It holds
up to `capacity` packets (64 by default) and declares a missing packet lost once the newest packet
is more than `maxReorderDistance` (8 by default) past it. `TryPush` adds a packet; `TryReadAvailable` drains ordered
`RtpPacketEvent` values, each of kind `Packet` or `Loss`, to an `IRtpPacketEventSink`, and
`ReadAsync` reads them one at a time. `WebRtcCall` does not use it.

### Buffer Packets For Playout

`RtpJitterBuffer` is the codec-free jitter buffer a session runs when `JitterBuffer` is set. Use it
directly to drive your own playout. `Insert` copies a packet into a preallocated slot, and
`TryDequeue`, called periodically, returns each playout step that is due as an `RtpPlayoutItem`.
Times are `Stopwatch` ticks you supply. The instance is not thread-safe, and after the first packets
fix the packet duration, neither call allocates.

```csharp
using System.Diagnostics;
using HPD.Media.Rtp;

var buffer = new RtpJitterBuffer(new RtpJitterBufferOptions(), clockRate: 8000);
long start = Stopwatch.GetTimestamp();
long At(int ms) => start + (ms * Stopwatch.Frequency / 1000);
byte[] payload = new byte[160]; // 20 ms of PCMU

for (int ms = 0; ms <= 300; ms += 10)
{
    int index = ms / 20;
    if (ms % 20 == 0 && index < 10 && index != 4) // packet 4 is lost
    {
        var header = new RtpHeader { PayloadType = 0, SequenceNumber = (ushort)(1000 + index), Timestamp = (uint)(index * 160), Ssrc = 0x1234 };
        buffer.Insert(header, payload, At(ms));
    }

    while (buffer.TryDequeue(At(ms), out RtpPlayoutItem item))
    {
        Console.WriteLine($"{ms,3} ms  {item.Kind,-7} seq {item.Header.SequenceNumber}  next payload {(item.NextPayload.IsEmpty ? "no" : "yes")}");
    }
}

Console.WriteLine(buffer.Statistics);
```

The first packet plays after the 60 ms initial delay, the lost one comes out as a `Loss` step whose
`NextPayload` holds packet 5, and once the packets stop the buffer produces `Silence` steps:

```text:no-line-numbers
 60 ms  Packet  seq 1000  next payload no
...
140 ms  Loss    seq 1004  next payload yes
160 ms  Packet  seq 1005  next payload no
...
260 ms  Silence seq 1010  next payload no
```

Each step is one of four `RtpPlayoutKind` values:

| Kind | Meaning | What to do |
| --- | --- | --- |
| `Packet` | A received packet is due. | Decode `Payload` and play it. |
| `Loss` | No packet to play: one was lost, or playout is stretched because a packet has not arrived yet. | Conceal, or recover from `NextPayload` (the following packet, when buffered) with a codec that has in-band FEC. |
| `Silence` | A gap in transmission (discontinuous transmission or a sender pause) with no loss. | Play silence or comfort noise. |
| `Discard` | A packet dropped to bring the delay down to the target. | Decode it into a sink that keeps nothing, so a stateful decoder stays in step, and play nothing. It takes no playout time. |

`Header` is the received header for `Packet` and `Discard`, and a synthesized one for `Loss` and
`Silence`. `DurationUnits` is the step's length in RTP clock units, and `IsDiscontinuity` marks the
first step after a reset, restart, or idle pause. `Payload` and `NextPayload` point into the
buffer's storage and are valid only until the next call on it.

`Insert` returns an `RtpJitterBufferInsertResult`:

| Result | Meaning |
| --- | --- |
| `Buffered` | The packet is held for playout. |
| `Late` | It arrived after its playout step and is dropped. |
| `Duplicate` | Its sequence number is already held and it is dropped. |
| `Restarted` | A new SSRC, or a forward jump past the buffer's capacity but within 3000: the buffer reset, then took the packet. |
| `OutOfRange` | Its sequence number is more than 3000 ahead of the highest or more than 100 behind it (RFC 3550 appendix A.1), or its timestamp is out of step with its arrival by more than the larger of `MaxDelay` and 100 ms. The buffer holds it as the possible first packet of a restarted space. |
| `Resynchronized` | It continues a held `OutOfRange` packet: the sender restarted its sequence numbers or timestamps on the same SSRC. Both packets play after the ones already held, and the first step of the new space is a discontinuity. |

A held `OutOfRange` packet that the next packet does not continue is a stray: the buffer drops it
and counts it in `StrayPackets`. Validation applies while playout runs; after `IdleTimeout` the next
packet starts a fresh timeline whatever its sequence number and timestamp. Call
`ReportFecRecovered` after recovering a `Loss` step from FEC so `Statistics` counts it, and `Reset`
to start a new stream. [Call Quality](/guides/call-quality#smooth-playout) lists the options and
statistics.

## Read And Write RTCP

`RtcpPacketWriter` writes Sender Reports, Receiver Reports, and SDES packets. Write them one after
another into the same buffer to build a compound packet. `RtcpPacketReader.TryReadCompound` checks
the whole compound packet's structure first, then enumerates its packets for you to parse by type:

```csharp
using System.Text;
using HPD.Media.Rtcp;

const uint localSsrc = 0x01020304;
const uint remoteSsrc = 0xA1A2A3A4;
byte[] buffer = new byte[1200];

// A compound packet: a Sender Report with one report block, then SDES with a CNAME.
var senderReport = new RtcpSenderReport
{
    SenderSsrc = localSsrc,
    NtpTimestamp = 0xE8D4A51000000000,
    RtpTimestamp = 48_000,
    SenderPacketCount = 50,
    SenderOctetCount = 8_000,
    Reports = new[]
    {
        new RtcpReceptionReportBlock
        {
            Ssrc = remoteSsrc,
            FractionLost = 0,
            CumulativePacketsLost = 0,
            ExtendedHighestSequenceNumberReceived = 0x1234,
            InterarrivalJitter = 5,
            LastSenderReport = 0,
            DelaySinceLastSenderReport = 0
        }
    }
};
RtcpPacketWriter.TryWriteSenderReport(senderReport, buffer, out int length);

var sourceDescription = new RtcpSourceDescription
{
    Chunks = new[]
    {
        new RtcpSdesChunk
        {
            Ssrc = localSsrc,
            Items = new[] { new RtcpSdesItem { Type = 1, Utf8Value = Encoding.UTF8.GetBytes("a1b2c3d4") } }
        }
    }
};
RtcpPacketWriter.TryWriteSourceDescription(sourceDescription, buffer.AsSpan(length), out int sdesLength);
length += sdesLength;

// Reading: check the compound structure, then parse each packet by type.
if (RtcpPacketReader.TryReadCompound(buffer.AsSpan(0, length), out RtcpCompoundPacketEnumerator packets) != RtcpPacketStatus.Success)
{
    return;
}

var blocks = new RtcpReceptionReportBlock[31];
while (packets.MoveNext())
{
    RtcpPacketView packet = packets.Current;
    switch (packet.PacketType)
    {
        case RtcpPacketType.SenderReport
            when RtcpPacketReader.TryParseSenderReport(packet.Packet, blocks, out RtcpSenderReport sr) == RtcpPacketStatus.Success:
            Console.WriteLine($"SR from {sr.SenderSsrc:X8}: {sr.SenderPacketCount} packets, {sr.Reports.Length} block(s)");
            break;
        case RtcpPacketType.ReceiverReport
            when RtcpPacketReader.TryParseReceiverReport(packet.Packet, blocks, out RtcpReceiverReport rr) == RtcpPacketStatus.Success:
            Console.WriteLine($"RR from {rr.ReporterSsrc:X8}: {rr.Reports.Length} block(s)");
            break;
        case RtcpPacketType.SourceDescription
            when RtcpPacketReader.TryReadSourceDescription(packet.Packet, out RtcpSdesChunkEnumerator chunks) == RtcpPacketStatus.Success:
            while (chunks.MoveNext())
            {
                RtcpSdesItemEnumerator items = chunks.Current.GetItems();
                while (items.MoveNext())
                {
                    Console.WriteLine($"SDES {chunks.Current.Ssrc:X8} item {items.Current.Type}: {Encoding.UTF8.GetString(items.Current.Utf8Value)}");
                }
            }
            break;
        default:
            Console.WriteLine($"RTCP packet type {(byte)packet.PacketType}, {packet.Packet.Length} bytes, not parsed");
            break;
    }
}
```

It prints:

```text:no-line-numbers
SR from 01020304: 50 packets, 1 block(s)
SDES 01020304 item 1: a1b2c3d4
```

Notes on the RTCP types:

- `RtcpPacketType` names `SenderReport` (200), `ReceiverReport` (201), `SourceDescription` (202),
  `TransportFeedback` (205), and `PayloadFeedback` (206). BYE (203) and APP (204) have no reader
  or writer; the compound enumerator still yields them with their type byte, as the `default`
  branch shows.
- A Sender Report carries at most 31 report blocks. `TryParseSenderReport` without a block buffer
  reads only the sender information.
- Padding is accepted only on the last packet of a compound packet. A truncated or malformed
  compound packet returns `MalformedCompoundPacket`.

## Track Reception With RtcpReceptionReporter

`RtcpReceptionReporter` keeps the statistics behind a report block for one remote source: loss,
the extended highest sequence number, interarrival jitter, and the echo of the source's last Sender
Report:

```csharp
using HPD.Media.Rtcp;

const uint localSsrc = 0xAABBCCDD;
const uint remoteSsrc = 0x01020304;
var reporter = new RtcpReceptionReporter();

// Feed it each authenticated RTP packet: SSRC, sequence number, RTP timestamp, and the
// arrival time in the same clock (here 8000 Hz). Sequence 12 never arrives.
reporter.OnRtpPacket(remoteSsrc, sequenceNumber: 10, rtpTimestamp: 1_000, arrivalTimestampInRtpClock: 1_000);
reporter.OnRtpPacket(remoteSsrc, sequenceNumber: 11, rtpTimestamp: 1_160, arrivalTimestampInRtpClock: 1_170);
reporter.OnRtpPacket(remoteSsrc, sequenceNumber: 13, rtpTimestamp: 1_480, arrivalTimestampInRtpClock: 1_530);

// Give it the peer's Sender Reports, so the block can echo LSR and DLSR.
DateTimeOffset srReceivedAt = DateTimeOffset.UtcNow;
reporter.OnSenderReport(new RtcpSenderReport
{
    SenderSsrc = remoteSsrc,
    NtpTimestamp = 0xE8D4A51012340000,
    RtpTimestamp = 1_480,
    SenderPacketCount = 4,
    SenderOctetCount = 640
}, srReceivedAt);

var blocks = new RtcpReceptionReportBlock[1];
if (reporter.TryCreateReceiverReport(localSsrc, remoteSsrc, srReceivedAt.AddMilliseconds(250), blocks, out RtcpReceiverReport report))
{
    RtcpReceptionReportBlock block = report.Reports.Span[0];
    Console.WriteLine($"fraction lost {block.FractionLost}/256, cumulative {block.CumulativePacketsLost}, " +
        $"highest {block.ExtendedHighestSequenceNumberReceived}, jitter {block.InterarrivalJitter}, " +
        $"LSR {block.LastSenderReport:X8}, DLSR {block.DelaySinceLastSenderReport}");

    Span<byte> buffer = stackalloc byte[64];
    RtcpPacketStatus status = RtcpPacketWriter.TryWriteReceiverReport(report, buffer, out int length);
    Console.WriteLine($"RR: {status}, {length} bytes");
}
```

It prints:

```text:no-line-numbers
fraction lost 85/256, cumulative 1, highest 13, jitter 3, LSR A5101234, DLSR 16384
RR: Success, 32 bytes
```

How it counts:

- It follows the first SSRC it sees and ignores packets and Sender Reports from any other.
- It validates sequence numbers as RFC 3550 appendix A.1 does. The source is valid after two
  packets in sequence; the first of them is on probation and is not counted, so the sample counts
  from sequence 11, and one of the three packets 11 to 13 is lost (85/256).
- A packet up to 3000 ahead of the highest sequence number advances it, and a wrap past 65535 adds
  a cycle to the extended highest sequence number. A packet up to 100 behind is a reordered packet
  and counts as received.
- A packet further away is held as the possible first packet of a restarted sequence space. When
  the next packet continues it, the sender restarted on the same SSRC, and the statistics start
  afresh there: the extended highest sequence number, cumulative loss, and fraction lost describe the
  new space. A far packet that nothing continues is a stray and changes nothing.
- A repeat of one of the 64 most recent sequence numbers counts once, so duplicates do not hide
  loss.
- Fraction lost covers the interval since the previous report; the cumulative count clamps to the
  24-bit range of the report block (RFC 3550 appendix A.3).
- Jitter follows RFC 3550 in RTP timestamp units, so arrival times must use the stream's clock. It
  is updated for every counted packet and never compares transit times across a restart.
- `DelaySinceLastSenderReport` is in 1/65536 seconds: 16384 is the 250 ms in the sample.

`TryCreateReceiverReport` returns false until two packets in sequence from `remoteSsrc` have
arrived. To report
while sending, put the block in `RtcpSenderReport.Reports` instead. `WebRtcCall` does this,
and starts a new reporter when the remote SSRC changes.

## Feedback, Congestion Control, And Repair

This sample asks for three lost packets with a Generic NACK, expands it back into sequence numbers
on the sender's side, and round-trips transport-wide congestion control feedback:

```csharp
using HPD.Media.Rtcp;
using HPD.Media.Rtcp.Feedback;
using HPD.Media.Rtcp.Twcc;
using HPD.Media.Rtp.Repair;

const uint localSsrc = 0x01020304;
const uint mediaSsrc = 0x05060708;
byte[] buffer = new byte[1200];

// Generic NACK: sequence numbers 100, 101, and 103 are missing.
RtpRepairRequest[] missing =
[
    new() { MediaSsrc = mediaSsrc, SequenceNumber = 100 },
    new() { MediaSsrc = mediaSsrc, SequenceNumber = 101 },
    new() { MediaSsrc = mediaSsrc, SequenceNumber = 103 }
];
var entries = new RtcpNackEntry[4];
RtpRepairRequestWriter.TryWriteNackEntries(mediaSsrc, missing, entries, out int entryCount);
var nack = new RtcpNackPacket { SenderSsrc = localSsrc, MediaSsrc = mediaSsrc, Entries = entries.AsMemory(0, entryCount) };
RtcpFeedbackPacketWriter.TryWriteGenericNack(nack, buffer, out int nackLength);
Console.WriteLine($"NACK entries: {entryCount}, {nackLength} bytes");

// The media sender parses it and expands the entries back into sequence numbers.
var parsedEntries = new RtcpNackEntry[16];
RtcpFeedbackPacketReader.TryParseGenericNack(buffer.AsSpan(0, nackLength), parsedEntries, out RtcpNackPacket received);
RtpRepairRequestReader.TryWriteRequests(received, new PrintingSink());

// Transport-wide congestion control feedback from arrival observations (250 us units),
// sorted by transport-wide sequence number. Sequence 2 never arrived.
RtcpTwccReceivedPacket[] arrivals =
[
    new() { SequenceNumber = 1, ArrivalTime250Microseconds = 40_000 },
    new() { SequenceNumber = 3, ArrivalTime250Microseconds = 40_160 },
    new() { SequenceNumber = 4, ArrivalTime250Microseconds = 40_240 }
];
var statuses = new RtcpTwccPacketStatus[16];
RtcpTwccFeedbackBuilder.TryBuild(localSsrc, mediaSsrc, feedbackPacketCount: 0, arrivals, statuses, out RtcpTwccFeedbackPacket feedback);
RtcpTwccPacketWriter.TryWrite(feedback, buffer, out int twccLength);

var parsedStatuses = new RtcpTwccPacketStatus[16];
RtcpTwccPacketReader.TryParse(buffer.AsSpan(0, twccLength), parsedStatuses, out RtcpTwccFeedbackPacket parsed);
foreach (RtcpTwccPacketStatus status in parsed.PacketStatuses.Span)
{
    Console.WriteLine($"TWCC {status.Symbol} {status.Delta250Microseconds}");
}

sealed class PrintingSink : IRtpRepairRequestSink
{
    public bool TryWrite(in RtpRepairRequest request)
    {
        Console.WriteLine($"retransmit {request.MediaSsrc:X8} sequence {request.SequenceNumber}");
        return true;
    }
}
```

It prints:

```text:no-line-numbers
NACK entries: 1, 16 bytes
retransmit 05060708 sequence 100
retransmit 05060708 sequence 101
retransmit 05060708 sequence 103
TWCC SmallDelta 64
TWCC NotReceived 0
TWCC SmallDelta 160
TWCC SmallDelta 80
```

The three missing packets fit one NACK entry: a packet ID and a bitmask of the 16 that follow. The
first TWCC delta is measured from the reference time, which is in 64 ms units.

| Message | Writer and reader | Package |
| --- | --- | --- |
| Generic NACK (RFC 4585) | `TryWriteGenericNack`, `TryParseGenericNack` | `HPD-Media.Rtcp.Feedback` |
| Picture Loss Indication (RFC 4585) | `TryWritePictureLossIndication`, `TryParsePictureLossIndication` | `HPD-Media.Rtcp.Feedback` |
| Full Intra Request | `TryWriteFullIntraRequest`, `TryParseFullIntraRequest` | `HPD-Media.Rtcp.Feedback` |
| REMB | `TryWriteReceiverEstimatedMaximumBitrate`, `TryParseReceiverEstimatedMaximumBitrate` | `HPD-Media.Rtcp.Feedback` |
| Any transport or payload feedback | `RtcpFeedbackPacketWriter.TryWrite`, `RtcpFeedbackPacketReader.TryParse` | `HPD-Media.Rtcp.Feedback` |
| Transport-wide congestion control feedback | `RtcpTwccPacketWriter`, `RtcpTwccPacketReader`, `RtcpTwccFeedbackBuilder` | `HPD-Media.Rtcp.Twcc` |
| RTP congestion control feedback (RFC 8888) | `RtcpCongestionControlFeedbackWriter`, `RtcpCongestionControlFeedbackReader` | `HPD-Media.Rtcp.Feedback` |
| Extended reports (RFC 3611): receiver reference time and DLRR | `RtcpExtendedReportWriter`, `RtcpExtendedReportReader` | `HPD-Media.Rtcp` |
| RTX packets (RFC 4588) | `RtpRtxPacketizer.TryPacketize`, `RtpRtxRepairer.TryRepair`, `RtpRtxPayload` | `HPD-Media.Rtp.Repair` |
| NACK to and from repair requests | `RtpRepairRequestWriter`, `RtpRepairRequestReader` | `HPD-Media.Rtp.Repair` |

The TWCC package does not read transport-wide sequence numbers from RTP header extensions; you
pass them in. `RtpTransport` is the consumer of these packages: it writes the transport sequence number
into every RTP packet, builds and sends TWCC (or RFC 8888) feedback from its arrival record, parses the
feedback it receives for its congestion controller, sends NACKs and resends, and sends and answers the
extended reports a receive-only leg needs. A call's descriptions declare generic NACK
(`a=rtcp-fb ... nack`) and, on Opus, `transport-cc`; a SIP call declares neither.

## What Is Verified

- In Chrome, through `WebRtcCall`: Chrome built its remote statistics from the call's Sender
  Reports and report blocks, and the call read Chrome's, under both SRTP profiles. That covers the
  RTP writer and reader, the SR and RR writers and readers, and `RtcpReceptionReporter`.
- The Native AOT smoke test round-trips RTP, RTCP, and feedback packets in a published binary.
- The feedback, TWCC, and repair packages are tested with hand-built packets and round trips. They
  were not part of the Chrome runs. Transport-wide feedback between two HPD peers, and the estimate
  it drives, run in the test suite against a simulated network. Feedback to and from Chrome, and
  NACKs to and from LiveKit, are not verified by these docs.

## Pitfalls

- **`InvalidPacket` from `RtpPacketWriter`.** `Header.CsrcCount` does not match `Csrcs`, or
  `Header.Padding` is true.
- **No header extensions from `GetHeaderExtensions()`.** The packet uses a profile other than
  `0xBEDE`, such as two-byte extensions. Read `ExtensionData` yourself.
- **Views that outlive the buffer.** `RtpPacketView`, `RtcpPacketView`, and the enumerators point
  into your bytes. Copy what you keep before reusing the buffer.
- **Holding an `RtpPlayoutItem`.** Its spans point into the jitter buffer and change on the next
  `Insert`, `TryDequeue`, or `Reset`. Decode or copy within the loop.
- **Jitter in the wrong units.** `arrivalTimestampInRtpClock` must tick at the stream's clock rate,
  48000 for Opus and 8000 for G.711.

## Next

- [SRTP](/guides/srtp): protecting the packets before they leave.
- [Realtime Networking](/concepts/realtime-networking): what a call sends and what its numbers mean.
- [Call Quality](/guides/call-quality): reading a running call's RTCP numbers.
- [Standards](/reference/standards): the RFCs these packages implement.
