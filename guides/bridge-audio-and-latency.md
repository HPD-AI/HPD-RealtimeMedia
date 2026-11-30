# Bridge Audio And Latency

This guide explains what `AudioBridge` does to the audio between two calls, how its latency guard keeps two clocks in step, and every option and counter. It is for developers tuning a bridge; [Bridge Calls](/guides/bridge-calls) builds one.

## When To Use This

Read it when the two legs of a bridge run at different formats, when audio is dropped on one side, or when you change the bridge's defaults.

## What The Bridge Converts

Each direction converts the audio from one leg's `InboundAudio` format to the other leg's `OutboundAudio` format:

- **Channels.** Stereo becomes mono by averaging the two channels. Mono becomes stereo by copying the channel to both.
- **Rate.** A streaming resampler changes the rate, and its output is regrouped into 20 ms frames. It runs on the side with fewer channels, so stereo is mixed down before resampling and mono is resampled before it is copied to stereo.
- **Same format.** Frames pass through unchanged.

Both legs must carry 16-bit PCM, mono or stereo, at 8, 16, 24, 32, 44.1, or 48 kHz. Every call kind in these packages does.

## The Latency Guard

Two calls run on two clocks. A phone network and a browser never agree exactly on how long a second is, so a bridge that queued everything would fall slowly behind.

The bridge watches the receiving leg's outbound queue. When that leg's `OutboundAudio` reports its queue (it is an `IClearableAudioSink`) and the queue holds more than `MaxQueuedLatency`, the bridge drops the frame instead of queuing it, and counts it in `Statistics.DroppedForLatency`. Paced RTP and WebRTC calls and carrier calls all report their queue. For a carrier call, the queue includes the audio the call estimates the carrier has buffered, which it keeps near `PlayoutLead` (100 ms by default) while audio is queued.

A few drops per minute are drift being corrected. A steady stream of drops means one leg's outbound path cannot keep up.

## Options

`AudioBridgeOptions` is a record; adjust the defaults with `with { ... }`.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Quality` | `AudioResamplerQuality` | `LowLatency` | The resampler filter when the legs run at different rates. `LowLatency` adds less delay; `Standard` passes more of the band. See [Audio Resampling](/reference/audio-resampling#audioresamplerquality). |
| `MaxQueuedLatency` | `TimeSpan` | 200 ms | How much audio a leg's outbound queue may hold before the bridge drops audio for it. Must be positive. For a carrier leg the queue includes its playout lead, so keep this above the lead plus one frame. |
| `Dtmf` | `AudioBridgeDtmf` | `ForwardWhenSupported` | What happens to received digits. |
| `DtmfReceived` | `Action<AudioCall, DtmfEvent>?` | null | Gets each digit not sent to the other leg, with the leg that received it. |
| `HangUpTogether` | `bool` | true | Hang up the other leg with `HungUp` when one leg ends. False leaves it running. |

## Statistics

`AudioBridge.Statistics` is an `AudioBridgeStatistics` snapshot:

| Counter | Counts |
| --- | --- |
| `FirstToSecondFrames` | Frames read from the first leg and written to the second. |
| `SecondToFirstFrames` | Frames read from the second leg and written to the first. |
| `DroppedForLatency` | Frames dropped in either direction by the latency guard. |
| `DtmfForwarded` | Digits sent to the other leg. |
| `DtmfNotForwarded` | Digits received but not sent. |

## Pitfalls

### A PlayoutLead Near MaxQueuedLatency

A carrier call keeps its queue near `PlayoutLead` plus the frame in flight while audio waits. If that comes close to the guard's limit, the bridge drops audio meant for the phone. The defaults (100 ms lead, 200 ms limit) leave room; raise `MaxQueuedLatency` when you raise the lead.

### A Steady Stream Of Drops

One leg's outbound path cannot keep up. Check that leg's network and its own statistics before raising the limit.

### Choppy Audio Toward A Browser

Audio from a carrier leg travels over TCP and can arrive in bursts after a network stall. Give browser legs a jitter buffer (`JitterBuffer = new RtpJitterBufferOptions()`), as [Bridge Calls](/guides/bridge-calls) does; see [Call Quality](/guides/call-quality#smooth-playout).

## Next

- [Bridge Calls](/guides/bridge-calls): connect two calls.
- [Audio Resampling](/reference/audio-resampling): the resampler the bridge uses.
- [AudioBridge](/reference/audio-bridge): every member and exception.
