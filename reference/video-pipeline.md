# Video Pipeline

The types of `HPD-Video.Pipeline` (namespace `HPD.Video.Pipeline`): `VideoPipeline`, which sends and receives the video of one media section on the `RtpSender` and `RtpReceiver` of an [`RtpTransport`](/reference/rtp-transport). This page is for developers who run video over a transport of their own. A [`WebRtcCall`](/reference/webrtc-call) runs these pipelines for you; see [Video In Browser Calls](/guides/video-in-browser-calls).

| Type | Kind | What it is |
| --- | --- | --- |
| `VideoPipeline` | class | The pipeline: one sender, one receiver, or both. |
| `VideoPipelineOptions`, `VideoSendOptions` | class, record | How it is configured. |
| `VideoPlayout` | record | When a received frame is delivered. |
| `RtpVideoMediaMap`, `RtpVideoMediaMapSide` | classes | What both sides negotiated. |
| `VideoContentHint` (in `HPD.Video.Codecs`), `VideoDegradationPreference` | enums | What the video shows, and what gives way at a low rate. |
| `VideoPipelineStatistics`, `VideoSendStatistics`, `VideoReceiveStatistics` | records | What it has done. |
| `VideoKeyFrameRequestReason`, `VideoQualityLimitationReason` | enums | Why the peer was asked for a keyframe, and what limits the video sent. |

The package depends on `HPD-Video.Codecs`, `HPD-Video.Primitives`, and the video payload and transport packages. It brings no codec: pass an `IVideoCodecFactory`, such as that of [VP8](/reference/vp8). The transport is one your application creates, or that of a [`WebRtcPeerConnection`](/reference/peer-connection). [Send And Receive Video](/guides/send-and-receive-video) has a working program.

## VideoPipeline

| Member | Description |
| --- | --- |
| `Start(options)` | Validates the options and starts. Throws `ArgumentException` naming the option. |
| `OutboundVideo` | An `IVideoSink` for the frames to send, or null when the pipeline does not send. Writing never blocks: a newer frame replaces one that waits. A borrowed frame is copied; an owned one is taken when the write returns true. Disposing it ends sending for good and leaves receiving on. |
| `InboundVideo` | An `IVideoSource` of decoded frames, or null when the pipeline does not receive or `InboundSink` is set. It ends when the pipeline is disposed. |
| `IsSendPaused` | The bitrate allocator gave the video nothing, so rendering it is wasted work. False before the first allocation. |
| `MediaMap`, `Update(map)` | The map in force, and the map of a renegotiation. A stream whose format the new map keeps goes on. Apply the transport's parameters yourself. |
| `RequestKeyFrame()` | Asks the peer for a keyframe until one is decoded. Throws `InvalidOperationException` when the pipeline does not receive. |
| `ForceKeyFrame()` | Makes the next frame sent a keyframe, for a viewer that starts anew. Throws `InvalidOperationException` when the pipeline does not send. |
| `Validate(sendOptions)` | Static. Checks a `VideoSendOptions` before a pipeline can start. |
| `Statistics` | A snapshot with a `Send` and a `Receive` part, each null for a direction that is not there. |
| `DisposeAsync()` | Stops both directions. It disposes neither the sender, the receiver, nor their transport. |

A direction that is configured has a thread of the pipeline's own, which encodes or decodes. All members are safe to call from any thread.

## VideoPipelineOptions

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Sender`, `Receiver` | `RtpSender?`, `RtpReceiver?` | null | At least one. Both are video, with the map's parameters applied. The pipeline is the receiver's only reader and sets its `RepairHorizon` to 3 s. |
| `MediaMap` | `RtpVideoMediaMap` | required | The negotiated codecs. |
| `Codecs` | `IVideoCodecFactory` | required | Creates the encoders and decoders. |
| `Send` | `VideoSendOptions` | `new()` | How it sends. |
| `InboundSink` | `IOwnedVideoFrameSink?` | null | Takes decoded frames on the decode thread, without a queue. A sink that returns false, or throws, loses the frame. |
| `InboundFrameCapacity` | `int` | 3 | Frames `InboundVideo` holds before it drops the oldest. |
| `Playout` | `VideoPlayout` | `Immediate` | When frames are delivered. |
| `CaptureTimeline` | `RtpCaptureTimeline?` | null | One object shared by the audio and video pipelines of a call. With it, a received frame has a `CaptureTime`. |
| `SendPausedChanged` | `Action?` | null | Called when `IsSendPaused` may have changed. Must not block. |
| `ReceiveFailed`, `SendFailed` | `Action?` | null | Called when that direction cannot go on: no decoder or encoder was ever made, or the receiver cannot be read. Must not block. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The pipeline's clock. |
| `LoggerFactory` | `ILoggerFactory?` | null | Category `HPD.Video.Pipeline.VideoPipeline`, events 7200 to 7299. |
| `MeterFactory` | `IMeterFactory?` | null | The meter of the `hpd.video.*` instruments; null uses the process-wide `HPD.RealtimeMedia` meter. |

| `VideoSendOptions` member | Default | Effect |
| --- | --- | --- |
| `MaxFrameRate` | 30 | Frames beyond it are dropped before the encoder. |
| `ContentHint` | null, which is `Motion` | Tunes the encoder and chooses the default `Degradation`. |
| `Degradation` | by hint | `MaintainFrameRate` (the default for `Motion`) makes the picture smaller. `MaintainResolution` (for `Detail` and `Text`) lowers the frame rate, to no less than 5 frames per second. `MaintainBoth` changes neither, and the encoder drops frames. |
| `KeyFrameInterval` | null | Frames between periodic keyframes; null makes them on demand only. |
| `PlayoutDelay` | null | The `RtpPlayoutDelay` the receiver is asked to keep, written when the `playout-delay` extension is negotiated. |
| `MaxSendQueue` | 250 ms | While the pacer holds more video than this, frames are skipped. A keyframe that is needed never waits. |

## Media Map

`RtpVideoMediaMap.TryCreate(local, remote, localRole, localDirection, mid, mediaGeneration, previous, out map, out reason)` builds the map from the codecs of both sides, each an `RtpVideoMediaMapSide` with its `Codecs` (`RtpCodecParameters`). It returns an `RtpVideoMediaMapStatus`, and `reason` says why it failed. `localRole` is an `RtpVideoNegotiationRole`: `Offerer` or `Answerer`.

| Member | Description |
| --- | --- |
| `ReceiveFormats`, `TryGetReceiveFormat` | An `RtpVideoReceiveFormat` for each payload type: `PayloadType`, `Format`, `RequiresSpsPpsIdrInKeyFrame`, and the peer's H.264 `ParameterSets`. |
| `SendFormat`, `SendPayloadType` | What is sent. |
| `PeerLimits` | What the peer accepts (`VideoEncoderLimits`). |
| `Mid`, `LocalDirection`, `Role`, `CanSend`, `CanReceive`, `Version`, `MediaGeneration` | The facts of the section. `Version` grows when a renegotiation changes the map. |
| `CreateTransportParameters(sender, receiver, rtcpMux)` | The `RtpTransportParameters` for `RtpTransport.Apply`: codecs, RTX when both sides list it, and the common `nack`, `nack pli`, `ccm fir`, and `transport-cc` feedback. |

`CreateTransportParameters` adds no header extensions. Add the ones you negotiated with `with { HeaderExtensions = ... }`, the transport-wide sequence number among them.

## Sending

- **Keyframes.** The first frame, a change of configuration, and a request from the peer make one. A picture loss indication that arrives while a keyframe is queued, or just after one left, is dropped. After a frame that was only partly queued, the next frame is a keyframe.
- **A still source.** The last frame is used again: for a needed keyframe after 100 ms without a new one, and otherwise after 200 ms and then once a second. An application may write a frame only when its picture changes.
- **Skipped frames.** While the allocation is paused or the sender cannot send, the newest frame waits. While the pacer holds more than `MaxSendQueue`, frames are skipped. Both happen before the encoder, so neither needs a keyframe.
- **Rate.** The encoder gets the allocation minus the packet overhead and the bits resent (`RtpSender.RetransmittedBitrate`), and at least half of the allocation. The video asks the allocator for at least 30 kbit/s, not enforced, so it pauses before audio suffers.
- **Rotation.** A frame's `Rotation` travels in the video orientation extension when it is negotiated; otherwise the pixels are turned before encoding.

The default maximum bitrate follows the size encoded from, when the encoding sets no `MaxBitrate`:

| Size up to | Maximum |
| --- | --- |
| 320 x 240 | 600 kbit/s |
| 640 x 480 | 1.7 Mbit/s |
| 960 x 540 | 2 Mbit/s |
| 1280 x 720 | 2.5 Mbit/s |
| larger | 4 Mbit/s |

The size encoded is the source divided by the encoding's `ScaleResolutionDownBy`, within the peer's limits, then stepped down (to 3/4, 1/2, 3/8, or 1/4 of each side) to what the rate carries. At 30 frames per second:

| Encoded size | Least bitrate |
| --- | --- |
| 1920 x 1080 | 800 kbit/s |
| 1280 x 720 | 600 kbit/s |
| 960 x 540 | 350 kbit/s |
| 640 x 360 | 150 kbit/s |
| 480 x 270 | 100 kbit/s |
| 320 x 180 | 30 kbit/s |

The size goes down after the rate has been too low for 1 s (at once at the start), and up after it has been 1.3 times the next size's for 3 s, at least 5 s after any other change.

## Receiving

- **Whole frames only.** Packets may arrive in any order. A frame needs its marker and a proven start (RFC 7741, RFC 6184).
- **References.** A frame reaches the decoder only when every frame it can refer to was decoded. When that is in doubt, it does not, and a keyframe is asked for.
- **H.264 parameter sets.** A keyframe without its own gets the stored ones. A stored set is not used past a packet that was lost since it arrived, so a peer that sends its sets once and never again stays without a picture after an unrepaired loss.
- **Keyframe requests.** A picture loss indication goes out at once, then every `max(200 ms, round trip)` while the picture needs one, and backs off to 10 s when keyframes arrive that cannot be decoded. A peer that did not negotiate `nack pli` cannot be asked.
- **Orientation.** A delivered frame carries the sender's `Rotation`; the pixels are not turned.
- **Timing.** A delivered frame has `RtpTimestamp` and `ObservedAt`. With `CaptureTimeline` set it also has `CaptureTime`: time since the call connected, by the sender's clock, null until the stream's first RTCP sender report. `VideoFrameFlags.Discontinuity` marks the first frame after a restart or a keyframe jump.

`VideoPlayout.Immediate`, the default, delivers a frame as soon as it may be, for a consumer such as a vision model. `VideoPlayout.Smoothed` delivers frames as evenly as their source made them, for a consumer that shows them. Its delay follows the network's jitter between `MinDelay` (0) and `MaxDelay` (500 ms); set them with `VideoPlayout.Smoothed with { MaxDelay = TimeSpan.FromSeconds(1) }`.

## Statistics

The names follow W3C webrtc-stats.

| `VideoSendStatistics` | Meaning |
| --- | --- |
| `FramesCaptured`, `FramesEncoded`, `KeyFramesEncoded`, `FramesSent` | Frames written, encoded (repeats included), keyframes among them, and frames fully queued. |
| `HugeFramesSent` | Encoded frames at least 2.5 times the average size. |
| `FramesSkippedReplaced`, `FramesSkippedPaused`, `FramesSkippedQueue`, `FramesSkippedFrameRate`, `FramesSkippedEncoder` | Why frames were not sent. |
| `FrameWidth`, `FrameHeight`, `TargetBitrate`, `TotalEncodeTime` | The last size and encoder rate, and time in the encoder. |
| `QualityLimitationReason` | `None`, `Bandwidth`, `Cpu`, or `Other` (the peer's limits). |
| `QualityLimitationNoneDuration`, `QualityLimitationBandwidthDuration`, `QualityLimitationCpuDuration`, `QualityLimitationOtherDuration` | The time under each. |

| `VideoReceiveStatistics` | Meaning |
| --- | --- |
| `FramesReceived`, `FramesDecoded`, `KeyFramesDecoded`, `FramesDropped`, `FramesRendered` | Whole frames assembled, decoded, dropped, and delivered. |
| `FramesAssembledFromMultiplePackets` | Decoded frames that arrived in more than one packet. |
| `FreezeCount`, `TotalFreezesDuration` | Pauses of at least `max(3 x average, average + 150 ms)`. |
| `TotalDecodeTime`, `TotalInterFrameDelay`, `TotalSquaredInterFrameDelay` | Decode time and the spacing of delivered frames. |
| `JitterBufferDelay`, `JitterBufferTargetDelay`, `JitterBufferEmittedCount` | The sums behind the average playout delay. |
| `FrameWidth`, `FrameHeight` | The last decoded size. |
| `KeyFrameRequests`, `GetKeyFrameRequests(reason)` | Picture loss indications sent, in all and by `VideoKeyFrameRequestReason`. |

The reasons are `StreamStart`, `MissingPackets`, `MissingReference`, `UnknownParameterSet`, `BrokenFrame`, `BufferCleared`, `RepairOverflow`, `DecodeFailure`, `DecoderBehind`, `Application`, and `Stalled`. [Metrics And Events](/reference/metrics-and-events#the-hpd-video-instruments) lists the instruments and log events.

## Not Supported

- Video in LiveKit and SIP calls.
- Simulcast, scalable video coding, and receive-side bandwidth estimation.
- Capture and rendering: you supply and consume frames.

## Related

- [Send And Receive Video](/guides/send-and-receive-video): a working program.
- [Video In Browser Calls](/guides/video-in-browser-calls): video in a call.
- [RtpTransport](/reference/rtp-transport): the sender, the receiver, and congestion control.
- [Video Primitives](/reference/video-primitives): frames, sources, and sinks.
