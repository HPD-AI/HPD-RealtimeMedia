# RTP Stream Restarts

On 2026-11-30 HPD-RealtimeMedia began validating RTP sequence numbers as RFC 3550 appendix A.1 describes, in the jitter buffer and in the RTCP reception statistics, so a sender that restarts its sequence numbers or timestamps on the same SSRC keeps playing and keeps correct receiver reports. This entry lists what changed and how to move code across. It is for developers upgrading code written against the [Developer Experience](/changelog/2026-11-29-developer-experience) release.

## Why It Changed

**A restarted stream went silent.** Media servers that resume a track, and B2BUAs that switch media sources, often keep the SSRC and restart the sequence numbers and timestamps. `RtpJitterBuffer` read a backward jump as late packets and dropped every one of them until the stream went idle, and it read a forward jump past its capacity as a new stream, so a single stray packet could reset playout. The buffer now holds a far packet and resynchronizes only when the next packet continues it, as RFC 3550 does.

**Receiver reports drifted after a restart.** `RtcpReceptionReporter` ignored every packet more than 64 behind the highest sequence number, so after a backward restart it stopped counting, and a forward restart of up to 32767 counted as that many lost packets. It now follows appendix A.1: MAX_DROPOUT 3000, MAX_MISORDER 100, two sequential packets to accept a new source or a restarted space, and statistics that start afresh at the restart.

## Changed Behavior

| Before | After |
| --- | --- |
| `RtpJitterBuffer.Insert` returned `Late` for every packet of a stream that restarted backward | The first packet returns `OutOfRange` and is held; the next returns `Resynchronized`, and both play after the packets already held. The first step of the new space is a discontinuity. |
| `Restarted` covered a new SSRC or any forward sequence jump past the buffer's capacity | `Restarted` covers a new SSRC, or a forward jump past the buffer's capacity but within 3000. A jump more than 3000 ahead or more than 100 behind, or an audio packet whose timestamp is out of step with its arrival time by more than the larger of `MaxDelay` and 100 ms, returns `OutOfRange`. |
| `RtpAudioSession.DroppedRtpPackets` counted, with a jitter buffer, duplicates and late packets | It also counts stray packets: held `OutOfRange` packets that no packet continued |
| `RtcpReceptionReporter.TryCreateReceiverReport` returned true after one packet | It returns true once two packets in sequence have arrived; the first of them is on probation and is not counted |
| The reporter ignored a packet more than 64 behind the highest sequence number | A packet up to 100 behind counts as reordered; a repeat of one of the 64 most recent counts once |
| A sender restart left the extended highest sequence number and the loss counts of the old space | Two sequential packets of the new space restart the statistics at the second of them: the extended highest sequence number, cumulative loss, and fraction lost describe the new space. A lone far packet changes nothing. |
| Jitter compared the transit times of consecutive counted packets | The same, except that it never compares transit times across a restart |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `RtpJitterBufferInsertResult.OutOfRange`, `Resynchronized` | `HPD-Media.Rtp` | A held possible restart, and a restart the buffer moved onto its playout timeline. `MarkSkipped` returns them too. |
| `RtpJitterBufferStatistics.Resyncs`, `StrayPackets` | `HPD-Media.Rtp` | Times the stream resynchronized, and held packets dropped because nothing continued them. Both are optional trailing parameters, 0 by default. |
| Event 5300 `RtpSessionStreamResynchronized` | `HPD-Audio.Rtp` | A Debug event written once per resynchronization, with the running count. See [Metrics And Events](/reference/metrics-and-events#hpd-audio-rtp). |

## Move Code Across

**A `switch` over `RtpJitterBufferInsertResult`.** Add cases for `OutOfRange` and `Resynchronized`. An `OutOfRange` packet is held, not dropped: do not count it as lost. Count drops from `Statistics.StrayPackets` instead.

```csharp
using HPD.Media.Rtp;

static string Describe(RtpJitterBufferInsertResult result) => result switch
{
    RtpJitterBufferInsertResult.Buffered => "buffered",
    RtpJitterBufferInsertResult.Late => "late, dropped",
    RtpJitterBufferInsertResult.Duplicate => "duplicate, dropped",
    RtpJitterBufferInsertResult.Restarted => "new stream",
    RtpJitterBufferInsertResult.OutOfRange => "held as a possible restart",
    RtpJitterBufferInsertResult.Resynchronized => "the sender restarted; playout continues",
    _ => "unknown"
};
```

**Code that reads a receiver report after one packet.** Feed at least two packets in sequence before calling `TryCreateReceiverReport`, and expect loss to be counted from the second.

## Next

- [RTP And RTCP](/guides/rtp-and-rtcp): the jitter buffer's results and how the reception reporter counts.
- [Call Quality](/guides/call-quality#smooth-playout): the jitter buffer statistics, `Resyncs` and `StrayPackets` among them.
- [Changelog](/changelog/): every release that changed the API.
