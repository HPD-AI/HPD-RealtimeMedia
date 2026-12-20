# Audio Frames

This page explains the audio model your code sees: PCM frames in and out, the codecs that turn
them into packets, and the direct sink for hot paths. It is for app developers and media engineers
who want to know what happens between a frame and the wire, and on which thread.

## What Needs Solving

The network carries compressed audio in packets. Your code wants plain samples it can measure,
mix, record, or send to a speech model. Something has to decode each packet into samples, encode
your samples into packets, and agree on the sample rate and channel count both ways.

Live audio also has a clock. Frames arrive whether or not you are ready, and audio you send must
leave at the rate it plays. A buffer that grows without bound only adds delay, so each side needs a
rule for what happens when the other falls behind.

## How HPD-RealtimeMedia Solves It

A `Call` gives you two ends, both in `HPD.Audio.Primitives` types:

- `Audio.Inbound`, an `IAudioSource` of decoded frames from the peer.
- `Audio.Outbound`, an `IAudioSink` that encodes, paces, and sends the frames you write.

Between them and the network sit the codec and RTP. See
[Realtime Networking](/concepts/realtime-networking) for the packet side.

```text:no-line-numbers
            Receive                                Send
            -------                                ----
   RTP packet (SRTP)                      your code: TryWrite(frame)
        |                                      |
        v                                      v
   jitter buffer (when set)               Audio.Outbound
        |                                      |  dropped before Connected
        v                                      v
   decoder for the packet's codec         encoder for the sending codec
        |  PCM16 view                          |
        v                                      v
   copy into a new frame  --or-->         pacing queue (when set):
        |                  InboundAudioSink    |  one frame duration apart
        v                  (view, no copy)     v
   Audio.Inbound buffer                    RTP packets -> send queue -> UDP
   (InboundFrameCapacity)
        |
        v
   your code: ReadAsync()
```

### Frames And Formats

An `AudioFrame` holds interleaved samples and their `AudioFormat`:

| Member | Type | Meaning |
| --- | --- | --- |
| `Data` | `ReadOnlyMemory<byte>` | Interleaved samples. |
| `Format` | `AudioFormat` | `SampleRate`, `ChannelCount`, and `SampleFormat`. |
| `SamplesPerChannel` | `int` | Samples per channel in this frame. |
| `Duration` | `TimeSpan` | `SamplesPerChannel / SampleRate`. |
| `ObservedAt` | `DateTimeOffset?` | On inbound frames, when the frame was copied into the buffer. |
| `RecoveryKind` | `AudioRecoveryKind` | `None` for a decoded packet. With a jitter buffer, `PacketLossConcealment` or `ForwardErrorCorrection` for audio made up for a lost packet. |
| `Flags` | `AudioFrameFlags` | With a jitter buffer, `Discontinuity` on the first frame after the remote stream changed or restarted. |

`SampleFormat` is always `AudioSampleFormat.Pcm16`: signed 16-bit little-endian PCM. The sample
rate and channel count come from the first codec in the answer:

| Codec | `SampleRate` | `ChannelCount` |
| --- | --- | --- |
| Opus | 48000 | 2 |
| PCMU, PCMA | 8000 | 1 |

Inbound and outbound use the same format. Read it from `Audio.Inbound.Format` or
`Audio.Outbound.PreferredFormat`.

`ReadAsync` returns an `AudioReadResult`. `HasFrame` is true with a frame in `Frame`, and false
(`IsCompleted`) once the call has ended and the buffer is empty.

### Codecs Between Frames And Packets

Each entry in `WebRtcCallOptions.Codecs` is an `RtpAudioCodec`:

| Member | Meaning |
| --- | --- |
| `RtpMap` | The SDP `rtpmap`: payload type, encoding name, clock rate, and channels. |
| `FmtpParameters` | The SDP `fmtp` parameters, or null. |
| `Factory` | The `IAudioCodecFactory` that creates the encoder and decoder. |

Three presets build them:

| Preset | Payload type | `rtpmap` | `fmtp` |
| --- | --- | --- | --- |
| `RtpAudioCodec.Opus(factory)` | 111 | `opus/48000/2` | `minptime=10;useinbandfec=1` |
| `RtpAudioCodec.Pcmu()` | 0 | `PCMU/8000` | none |
| `RtpAudioCodec.Pcma()` | 8 | `PCMA/8000` | none |

The list order is the preference order. When the call answers, the answer lists the shared codecs
in `Codecs` order, with the payload type numbers from the offer, and the call sends with the first.
`RealtimeMediaDefaults.Codecs` is Opus then PCMU; where libopus does not load, calls leave Opus out and use PCMU alone.
`RtpCallOptions.Codecs` on its own defaults to PCMU alone.
See [Codecs](/guides/codecs).

### Inbound Audio

The receive loop decodes each packet into a view over the decoder's scratch buffer. The call then
copies the view into a new `AudioFrame` and adds it to a buffer of `Audio.InboundFrameCapacity` frames
(default 50). The copy lets you keep the frame as long as you like.

With a jitter buffer (`JitterBuffer` on the call options, off by default), the receive loop only
checks and buffers each packet, and a playout loop decodes them every 10 ms, in order and on a
steady clock. A lost packet becomes audio the decoder makes up instead of a gap. See
[Call Quality](/guides/call-quality#smooth-playout).

When the buffer is full, the newest frame is dropped and counted in `Audio.Statistics.DroppedPackets`. The call
does not wait for you, so read without long pauses.

`ReadAsync` resumes on a thread-pool thread, not on the call's media loop. The buffer exists from the
moment the call is created, and frames arrive once it connects.

The call decodes one remote stream at a time. Packets from a codec whose sample rate or channel
count differs from the inbound format are dropped.

### Outbound Audio

`Audio.Outbound` exists from the moment the call is created, but it has nowhere to send until the
call connects. Before then, `TryWrite` drops each frame and returns true. Await
`WaitForConnectedAsync` before you start writing.

Once connected, `TryWrite` encodes the frame on your thread before it returns. A call paces what
it sends (`RtpCallOptions.Scheduling`, on by default):

- A frame written on time, with nothing queued ahead of it, is protected and sent at once.
- Frames written ahead of time wait in a pacing queue and go out one frame duration apart. The
  queue holds up to `MaxQueuedDuration` (2 s by default).
- When the queue has been empty for more than 30 ms, the next frame starts a new talkspurt: its RTP
  timestamp skips the pause and its marker bit is set.

| `TryWrite` returns | When |
| --- | --- |
| `true` | The frame was sent or queued, or dropped before `Connected`. |
| `false` | The pacing queue is full, the frame's format differs from `PreferredFormat`, its size is wrong for the codec, encoding failed, or the call is closed. |

`WriteAsync` waits while the pacing queue is full and completes once the frame is queued, so a
producer faster than real time, such as speech synthesis, can write with it in a loop. It throws
`InvalidOperationException` for a frame the encoder refuses and once the call has ended.
`FlushAsync` waits until the queue is sent. `Call.Audio.ClearAsync` drops what is still
queued, for example when the listener interrupts. `Audio.Outbound` is typed `IAudioSink` and also
implements `IClearableAudioSink`, whose `QueuedDuration` reports how much audio is waiting.

A call whose `Scheduling` option is null sends each frame as it is written; then pace your own writes,
one 20 ms frame (`SampleRate / 50` samples per channel) every 20 ms.

Sent packets go through a send queue of 128 packets shared with RTCP, which drops the oldest when
full; `TryWrite` does not report backpressure from the network. The frame's buffer is free to
reuse as soon as `TryWrite` returns.

## The Direct Sink

`CallOptions.Audio.InboundAudioSink` (`CallAudioOptions`), set through `WebRtcCallOptions`, takes an `IAudioFrameViewSink`.
When it is set, the call skips the copy and the buffer: the sink's `TryWrite` receives each decoded frame as an
`AudioFrameView`, and `Audio.Inbound` is a source that is already completed.

- `TryWrite` runs on the call's media loop: the receive loop, or the playout loop with a jitter
  buffer. A slow sink holds up every packet behind it, RTCP included.
- `AudioFrameView` is a `ref struct` over the decoder's scratch buffer. It is valid only during
  `TryWrite`; copy anything you keep.
- Returning false drops the frame and counts the packet in `Audio.Statistics.DroppedPackets`.
- A `WebRtcCallEndpoint` gives every call it admits the same options, so one sink instance
  receives the frames of every call on that endpoint.

```csharp
using System.Buffers.Binary;
using HPD.Audio.Primitives;
using HPD.Calls;
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

var meter = new PeakMeter();
WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Audio = new CallAudioOptions { InboundAudioSink = meter }
};

sealed class PeakMeter : IAudioFrameViewSink
{
    private int peak;

    public int Peak => Volatile.Read(ref peak);

    public bool TryWrite(in AudioFrameView frame)
    {
        int max = 0;
        ReadOnlySpan<byte> data = frame.Data;
        for (int offset = 0; offset < data.Length; offset += 2)
        {
            max = Math.Max(max, Math.Abs((int)BinaryPrimitives.ReadInt16LittleEndian(data[offset..])));
        }

        Volatile.Write(ref peak, max);
        return true;
    }
}
```

See [Allocation-Free Audio](/guides/allocation-free-audio) for a complete handler.

## Where To Learn More

- [RFC 7587](https://www.rfc-editor.org/rfc/rfc7587): the RTP payload format for Opus, its 48 kHz clock and `fmtp` parameters.
- [RFC 6716](https://www.rfc-editor.org/rfc/rfc6716): the Opus codec and its frame sizes.
- [ITU-T G.711](https://www.itu.int/rec/T-REC-G.711): µ-law (PCMU) and A-law (PCMA) companding.

## Next

- [Work With Audio](/getting-started/work-with-audio): read and write frames in a running call.
- [Allocation-Free Audio](/guides/allocation-free-audio): the direct sink on a hot path.
- [Codecs](/guides/codecs): choosing Opus or G.711 and their order.
- [Realtime Networking](/concepts/realtime-networking): the packets under the frames.
