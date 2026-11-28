# Media Foundations

On 2026-11-28 HPD-RealtimeMedia added a resampler, the L16 codec, an inbound jitter buffer with loss concealment, outbound pacing with backpressure and barge-in, and a DTMF model on every call. This entry lists what changed, what was added, and how to move code across. It is for developers upgrading code written against the [Hang-Up And Network Fixes](/changelog/2026-11-28-hang-up-and-network-fixes) release.

## Why It Changed

**Speech models run at other rates.** Calls carry 48 kHz (Opus) or 8 kHz (G.711), while recognizers and synthesizers want 16 or 24 kHz. There was no resampler, so every app wrote its own. `HPD-Audio.Resampling` adds a streaming windowed-sinc resampler and adapters for sources, sinks, and frame views.

**Synthesized speech arrived in bursts.** A synthesizer returns seconds of audio in a fraction of a second. `OutboundAudio` sent every frame the moment it was written, so a burst left as a burst and played fast or overflowed the receiver, and `WriteAsync` threw instead of waiting. Calls now pace outbound audio: frames written ahead of real time wait in a queue and leave one frame duration apart, `WriteAsync` waits for room, and `ClearOutboundAudioAsync` drops what is queued when the listener interrupts.

**Lost packets left gaps.** Every packet decoded on arrival, so a lost packet left a hole and reordered packets played out of order. That suits speech recognition but not a server that plays audio out, such as a bridge. An optional jitter buffer plays packets in order on a steady clock and fills losses from Opus FEC or the decoder's concealment. G.711 had no concealment at all: asked to conceal, it produced nothing.

**L16 was mapped but could not run.** SDP mapped `L16` to an encoding no codec implemented, and the encoding's name, `Pcm16`, did not say which byte order it meant. `AudioEncoding.L16` is network order, `AudioEncoding.L16LittleEndian` is the little-endian form, and an L16 codec runs both. Static payload types listed without an `rtpmap` line were dropped; they now resolve.

**Telephony needs DTMF.** `AudioCall` gains the DTMF types and members every call kind shares, so code that reads or sends digits is written once. No call kind in these packages produces or sends digits yet: `WebRtcAudioCall.CanSendDtmf` is false.

## Changed

| Before | After |
| --- | --- |
| `AudioEncoding.Pcm16` | `AudioEncoding.L16`, network byte order, with the same value (1). `AudioEncoding.L16LittleEndian` (6) is added. |
| `IRealtimeAudioDecoder` had `OutputFormat` and `Decode` | It also has `AudioDecoderCapabilities Capabilities { get; }`. Opus reports `ConcealLoss` and `ForwardErrorCorrection`; G.711 and L16 report `ConcealLoss`. |
| `RtpAudioSession.OutboundAudio` was an `IAudioSink?` | An `IClearableAudioSink?`, with `QueuedDuration` and `ClearAsync`. |
| `OutboundAudio.WriteAsync` completed at once and threw `InvalidOperationException` where `TryWrite` would return false | It waits while the pacing queue is full, then queues the frame. It throws `InvalidOperationException` only for a frame the encoder refuses or once the call or session has ended. |
| `OutboundAudio.FlushAsync` completed at once | It waits until everything queued has been sent. |
| WebRTC calls sent each frame as it was written | Paced by default: `RtpAudioCallOptions.Pacing` is `new RtpPacingOptions()`. A frame written on time still goes out at once. After a pause of more than 30 ms, the next packet has the marker bit set and its timestamp skips the pause. |
| `TryWrite` on a call's `OutboundAudio` never refused for a full queue | It returns false when the pacing queue holds `MaxQueuedDuration` (2 s by default). |
| G.711 decoding with `DecodeMode.ConcealLoss` returned success with no frame | It synthesizes the lost frame with `PcmLossConcealer`, tagged `AudioRecoveryKind.PacketLossConcealment`, and crossfades the first good frame after a loss. |
| A static payload type listed on the `m=` line without an `rtpmap` was left out of the media map | It resolves through its RFC 3551 assignment: 0, 8, 9, and 10 and 11 (L16 at 44.1 kHz). `SdpAudioNegotiation.TryResolveRtpMap` also resolves 10 and 11. |
| `InboundAudioSink` ran on the receive loop | It runs on the call's media loop: the receive loop, or the playout loop when `JitterBuffer` is set. Without a jitter buffer nothing changes. |
| Inbound frames copied into `InboundAudio` lost their `Flags` | `Flags` is copied, so `AudioFrameFlags.Discontinuity` reaches readers. |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `AudioResampler`, `AudioResamplerQuality` | `HPD-Audio.Resampling` | Streaming PCM16 resampling between 8, 16, 24, 32, 44.1, and 48 kHz, mono or stereo; `Standard` and `LowLatency` filters. |
| `ResamplingAudioSource`, `ResamplingAudioSink`, `ResamplingFrameViewSink` | `HPD-Audio.Resampling` | Resample a source, a sink (an `IClearableAudioSink`), or the views an `InboundAudioSink` receives. |
| `IClearableAudioSink` | `HPD-Audio.Primitives` | A sink that queues what it accepts: `QueuedDuration` and `ClearAsync`. |
| `L16Codec`, `L16Decoder`, `L16Encoder`, `L16CodecFactory` | `HPD-Audio.Codecs` | Linear 16-bit PCM in either byte order. The encoder splits a frame over `maxPayloadBytes` (1200 by default) into several packets. |
| `AudioDecoderCapabilities` | `HPD-Audio.Codecs` | `None`, `ConcealLoss`, `ForwardErrorCorrection`. |
| `PcmLossConcealer` | `HPD-Audio.Codecs` | Pitch-period loss concealment in the style of ITU-T G.711 Appendix I, shared by G.711 and L16. |
| `RtpAudioCodec.L16(sampleRate, channelCount, payloadType)` | `HPD-Audio.Rtp` | An L16 codec for a call or session: payload type 96, or the static 10 and 11 at 44.1 kHz. |
| `RtpPacingOptions` | `HPD-Audio.Rtp` | `MaxQueuedDuration`, 2 s by default. |
| `RtpAudioCallOptions.Pacing`, `RtpAudioSessionOptions.Pacing` | `HPD-Audio.Rtp` | Pacing for calls (on by default) and sessions (off by default). |
| `RtpAudioCallOptions.JitterBuffer`, `RtpAudioSessionOptions.JitterBuffer` | `HPD-Audio.Rtp` | The inbound jitter buffer, off by default for both. |
| `RtpAudioSession.JitterBufferStatistics` | `HPD-Audio.Rtp` | The jitter buffer's delay and counters, or null without one. |
| `RtpJitterBuffer`, `RtpJitterBufferOptions`, `RtpJitterBufferStatistics`, `RtpPlayoutItem`, `RtpPlayoutKind`, `RtpJitterBufferInsertResult` | `HPD-Media.Rtp` | The codec-free adaptive jitter buffer, for sessions and for your own playout. |
| `AudioCall.ClearOutboundAudioAsync` | `HPD-Audio.Calls` | Drops outbound audio written but not yet sent. |
| `AudioCall.ReadDtmfAsync`, `CanSendDtmf`, `SendDtmfAsync` | `HPD-Audio.Calls` | Read received digits, and send digits when the call kind can. Protected `PublishDtmf` and `SendDtmfCoreAsync` let a call kind implement them. |
| `DtmfDigit`, `DtmfSource`, `DtmfEvent`, `DtmfDigits` | `HPD-Audio.Calls` | The DTMF model: keys as RFC 4733 event codes, where a digit came from, a received digit, and keypad parsing. |

## Move Code Across

**`AudioEncoding.Pcm16`.** Rename it to `AudioEncoding.L16`. Use `AudioEncoding.L16LittleEndian` where your bytes are little-endian.

**Your own `IRealtimeAudioDecoder`.** Add `Capabilities`. Return `AudioDecoderCapabilities.None` to keep the previous behavior; a jitter buffer then plays silence for a lost packet.

**Code that caught `InvalidOperationException` from `WriteAsync`.** A full queue no longer throws; `WriteAsync` waits. Keep the catch only for frames in the wrong format and for writes after the call ended. To stop waiting, pass a cancellation token.

**A loop that wrote faster than real time on purpose.** Writing with `TryWrite` in a tight loop now stops at 2 s of queued audio: `TryWrite` returns false. Write with `WriteAsync`, which waits for room.

**Code that relied on unpaced output.** Set `Pacing = null` on the call options to send each frame as it is written:

```csharp
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions unpaced = RealtimeMediaDefaults.WebRtc with { Pacing = null };
```

**Code that stored `RtpAudioSession.OutboundAudio` in an `IAudioSink`.** It still compiles: `IClearableAudioSink` derives from `IAudioSink`.

**Smoothing inbound audio yourself.** Try `JitterBuffer = new RtpJitterBufferOptions()` on the call options instead. See [Call Quality](/guides/call-quality#smooth-playout).

## Next

- [Resample Audio](/guides/resample-audio): a voice agent that resamples both directions, with barge-in.
- [Call Options](/guides/call-options#pacing): pacing, its queue, and how to turn it off.
- [Call Quality](/guides/call-quality#smooth-playout): the jitter buffer and how each codec conceals loss.
- [AudioCall](/reference/audio-call): `ClearOutboundAudioAsync` and the DTMF members.
