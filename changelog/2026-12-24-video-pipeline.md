# Video Pipeline

On 2026-12-24 HPD-RealtimeMedia gained `VideoPipeline`, which sends and receives video over an `RtpTransport`, and the video packages became packable. Calls do not carry video. The RTP transport changes code that sends on it. This entry is for developers upgrading from [Video Codecs And Payload Formats](/changelog/2026-12-22-video-codecs-and-payload-formats).

## Breaking

| Before | After |
| --- | --- |
| `await sender.SendAsync(payload, ct)`, which dropped a payload silently when the sender could not send | `sender.Send(payload)` returns `RtpSendResult.Queued` or `Suppressed`; `CanSend` says which to expect |
| A packet took its sequence number when it was queued | It takes it when it leaves the pacer; `PacketCount` counts what left |
| `RtpTransportOptions.ReceiveCapacity` and `WebRtcTransportOptions.ReceiveCapacity` | `AudioReceiveCapacity` (256) and `VideoReceiveCapacity` (2048) |
| `RequestKeyFrame` repeated a PLI for up to 10 s | It sends one, at most every `max(200 ms, round trip)`; ask again while you need one |
| A sender served one picture loss indication every 300 ms | It drops one while a keyframe is queued, and for `max(300 ms, round trip)` after one left |
| A packet that RTX recovered counted as received in receiver reports | It does not, so a report states the loss that retransmission answers |
| RTCP took 5% of the larger of the session bandwidth and the target | The rate of the media received counts too |
| The circuit breaker compared the reported loss with an average send rate | It judges the current send rate, that of the last whole second |
| One loss could lower the target several times | It lowers it once |

## Changed API

| Change | What it does |
| --- | --- |
| Video senders and receivers are accepted by `AddSender` and `AddReceiver` | Peer connections and calls refuse video |
| `RtpOutgoingPayload.IsKeyFrame`, `RtpSender.DiscardQueued`, `RetransmittedBitrate`, `SendsVideoOrientation`, `CurrentEncoding` | What a video sender needs |
| `RtpReceiver.StopRepairBefore`, `RoundTripTime` | What a video receiver needs |
| `RtpExtensionValues.VideoOrientation` and `PlayoutDelay` | Two header extensions |
| `RtpAllocationParameters.MaxBitrate` | The maximum of an encoding that sets none |
| `RtpSender.MaxPayloadSize` subtracts 2 bytes with RTX, and counts only the extensions of the sender's kind | A resent packet fits `MaxPacketSize` |
| The video retransmission store keeps packets 3 s | It was 1 s |

## Added

| Package | What it has |
| --- | --- |
| `HPD-Video.Pipeline` | `VideoPipeline` and `RtpVideoMediaMap`: frame assembly, reference tracking, keyframe requests, playout, size and rate adaptation, statistics, `hpd.video.*` metrics, events 7200 to 7299 |
| `HPD-Video.Primitives` | `IVideoSource`, `IVideoSink`, `BoundedVideoFramePipe`, `VideoFrameTransform` |
| `HPD-Video.Codecs` | `H264SliceHeader.TryParse` |
| `HPD-Media.Rtp.Video.Sdp` | `VideoSdpParameters.TryReadParameterSets` |

Video in calls, simulcast, scalable video coding, and receive-side bandwidth estimation are not supported.

## Fixed

- A stream whose first sequence number was near 65535, and whose first packets were lost, could never be decrypted by the peer. Streams start in the lower half of the range.
- A keyframe request named the RTX stream too, which could delay the request for the media stream.
- A call that was closed the moment it failed could report `CallFailure.InvalidState` from `WaitForConnectedAsync` instead of why it failed.
- Changing to a codec with another clock rate during a call, such as Opus to PCMU, could fail with `InvalidOperationException` while audio was being sent. `RtpTransport.Apply` now moves the sender to a new SSRC itself and no longer throws for this.
- Audio that arrived in a burst after the network stalled for about 300 ms restarted the jitter buffer, which dropped the packets it held without counting them. Only the oldest packets that do not fit are dropped now, and `RtpJitterBufferStatistics.LatePackets` counts them.
- A SIP call could send its audio to an address the PBX no longer accepted, when the PBX first sent from another address than the signaled one and about 100 ms or more passed before that audio arrived. The PBX then heard nothing for a second or more, or for the whole call if it sends only when it hears something. The first valid packet from the signaled address now takes the media back, reported as `RtpRemoteChangeReason.SignaledRemoteHeard`.

## Move Code Across

Replace each send with `Send`, and check the result where a lost payload matters:

```csharp
// Before
await sender.SendAsync(payload, cancellationToken);

// After
if (sender.Send(payload) == RtpSendResult.Suppressed)
{
    // Not negotiated for sending, inactive, stopped by the circuit breaker, or no keys yet.
}
```

Set `AudioReceiveCapacity` or `VideoReceiveCapacity` where you set `ReceiveCapacity`.

## Next

- [Send And Receive Video](/guides/send-and-receive-video): the guide.
- [RtpTransport](/reference/rtp-transport): the members.
- [Changelog](/changelog/): earlier changes.
