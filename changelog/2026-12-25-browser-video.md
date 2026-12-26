# Browser Video

On 2026-12-25 browser calls gained video: a camera and a screen share, both ways. This entry is for developers upgrading from [Video Pipeline](/changelog/2026-12-24-video-pipeline). Video is off unless you turn it on, but several audio APIs change.

## Breaking

| Before | After |
| --- | --- |
| `call.Audio.CanReceive`, `CanSend` | `call.Audio.State.CanReceive`, `CanSend`, with `ReadStatesAsync`. A direction can go off and come back. |
| A direction a call did not carry had a completed endpoint | Endpoints complete only when the call ends. While a direction is off, a reader waits and writes are dropped. |
| `call.Audio.Statistics.AvailableBitrate`, `TargetBitrate` | `call.Statistics.AvailableBitrate`, `TargetBitrate`. Refused packets are `call.Statistics.RefusedPackets`, no longer in `DroppedPackets`. |
| `CallStatistics` and `AudioStatistics` with positional parameters | Records with named properties |
| `RestrictAudioDirections` (call kinds) | `SetAudioDirections`, which goes both ways |
| `IRtpSenderClock.TryGetRtpTimestamp(DateTimeOffset, ...)` | It takes a `TimeProvider` timestamp (`long`) |
| A received video frame's `CaptureTime` counted from the start of the stream | Time since the call connected, by the sender's clock, with `VideoPipelineOptions.CaptureTimeline`; null without it |
| `VideoSendStatistics.FramesSkippedTimestamp` | Removed: a capture time that does not rise no longer drops a frame |
| `VideoSendOptions.ContentHint` was `Motion` by default | Nullable; null is the source's own default (`Detail` for a screen) |
| `RtpCodecParameters` and `RtpCodecCapability` stood alone | Both derive from `RtpCodec`, and `RtpEncodingParameters.Codec` is an `RtpCodec` |
| `WebRtcPeerConnection` refused video | It carries video when `Codecs.Video` lists codecs |
| `RenegotiateAsync` needed a connected call | It works from the first exchange |
| `RtpCall.SetPipeline(pipeline, transport)` | `SetPipeline(pipeline)`, with the transport set by `SetTransport` |
| A voice agent took a call that carried audio one way | It hangs up a call without audio both ways once it connects |
| `CongestionControllerOptions.PeriodicAlrProbing` | Removed: the controller always probes while its estimate is below what the senders can use |
| `HPD-RealtimeMedia` shipped no libvpx | It references `HPD-Video.Codecs.Vpx` and `.Vpx.Native`; libvpx loads only when a call asks for video |

The TypeScript client changes too:

| Before | After |
| --- | --- |
| `track` gave a `MediaStream` | It gives `{ kind, stream }`, fires when media arrives, and also reports the end |
| `stats()` returned `packetsLost`, `jitter`, `packetsReceived`, `packetsSent`, `codec` | `{ roundTripTime, audio, video, screen }`, with `audio.lostPackets`, `audio.jitter`, `audio.receivedPackets`, `audio.sentPackets`, `audio.codec` |
| `remoteAudio` was the server's stream | A stream of the voice's track alone |
| A `microphone` stream sent its tracks | It sends its first audio track, and a stream without one is refused |
| A custom `createPeerConnection` could use `ontrack` | It must provide transceivers |

## Added

| Where | What |
| --- | --- |
| `Call` | `Video` and `Screen` (`CallVideo`), and `PlayAsync(audio, video)` |
| `WebRtcCallOptions` | `Video` (`RtpVideoOptions`) and `OfferAudio` |
| `RealtimeMediaDefaults` | `Video`: VP8 through libvpx |
| Configuration | `WebRtc:Video:Enabled`, `MaxFrameRate`, `MaxBitrate` |
| `BoundedVideoFramePipe` | `WriteAsync`, which waits for room |
| `VideoPipelineOptions` | `CaptureTimeline`, `SendPausedChanged`, `ReceiveFailed`, `SendFailed`; `VideoPipeline.ForceKeyFrame` |
| `RtcpCircuitBreaker`, `CongestionState` | `OnTransportFeedback`; `FeedbackLossFraction`, `FeedbackRoundTripTime` |
| TypeScript client | `camera`, `receiveAudio`, `receiveVideo`, `videoElement`, `screenElement`, `on`, `getDisplayMedia`, `setCamera`, `setMicrophone`, `shareScreen`, `stopScreenShare`, `startPlayback` |

Not included: video in LiveKit rooms and phone calls, simulcast, VP9 and AV1, screen sound, and bridging video. Firefox and Safari are not tested.

## Fixed

- Sound and picture could drift apart: sender reports stepped with the host's clock, and a pause in unscheduled audio was not in its RTP timestamps.
- Most of a browser's congestion feedback was refused, so a browser call's bandwidth estimate stayed near its start or was halved.
- The circuit breaker could pause video for more than 13 seconds after a sudden drop of the path.
- A video call on a path that loses 5% at random could keep a low rate for good after one disturbance, and a call with a low first measurement could stay small. The rate now recovers.
- A sudden drop of the path left a long queue behind. The rate now stays low until the queue is gone.
- A padded last RTCP packet was refused by most RTCP readers. `RtcpPacketReader.TryRemovePadding` is new.
- SIP calls' received audio now has a `CaptureTime`.
- A process that stood still for more than half a second lost the received audio it had buffered, and no counter showed it. The audio now plays.
- `RenegotiateAsync` threw `OperationCanceledException` when the call ended while it answered. It throws `CallException` with `InvalidState`.

## Move Code Across

```csharp
// Before
bool sends = call.Audio.CanSend;
long? available = call.Audio.Statistics.AvailableBitrate;

// After
bool sends = call.Audio.State.CanSend;
long? available = call.Statistics.AvailableBitrate;
```

## Next

- [Video In Browser Calls](/guides/video-in-browser-calls): turn video on.
- [Avatars](/guides/avatars): a voice and a picture in step.
- [Changelog](/changelog/): earlier changes.
