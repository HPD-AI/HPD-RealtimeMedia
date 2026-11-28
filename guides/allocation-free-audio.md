# Allocation-Free Audio

This guide receives a call's decoded audio through the direct inbound sink, so the steady-state media path allocates nothing per frame. It is for developers processing audio on a hot path, such as metering, mixing, or feeding a speech model, where per-frame garbage matters.

## When To Use This

`InboundAudio` copies every decoded frame into a new `AudioFrame` and buffers it, so you can keep frames as long as you like. That costs an allocation per frame: with 20 ms packets, 50 a second per call. Use the direct sink when you process each frame at once and do not keep it, and when garbage collection pauses or allocation rates matter at your call volume.

Stay with `InboundAudio` when you need to keep frames, await between them, or read them at your own pace. [Audio Frames](/concepts/audio-frames#the-direct-sink) compares the two paths.

## How The Direct Sink Works

Set `InboundAudioSink` on the call options to an `IAudioFrameViewSink`. It is declared on `AudioCallOptions`, so `WebRtcAudioCallOptions` has it. The call then hands each decoded frame to the sink's `TryWrite` as an `AudioFrameView`, with no copy and no queue, and `InboundAudio` is null.

```text:no-line-numbers
  SRTP packet -> unprotect -> RTP parse -> decoder scratch buffer
                                                  |
                                                  v  AudioFrameView (no copy)
                                          your sink.TryWrite(in frame)
                                                  |
                                     true:  ReceivedPackets += 1
                                     false: DroppedPackets  += 1
```

The rules follow from that path:

| Rule | Why |
| --- | --- |
| Do not store the `AudioFrameView` or its `Data` span. | The view is a `ref struct` over the decoder's scratch buffer, valid only during `TryWrite`. The next packet overwrites it. Copy anything you keep into memory you own. |
| Return quickly. | `TryWrite` runs on the call's media loop: the receive loop, or the playout loop when `JitterBuffer` is set. A slow sink on the receive loop holds up every packet behind it, RTCP and ICE consent checks included; on the playout loop it holds up playout. |
| Do not block or await. | `TryWrite` is synchronous. Hand slow work to another thread through a preallocated buffer of your own. |
| Make a shared sink thread-safe. | One sink instance can receive frames from several calls at once, each on its own media loop. |

Returning false drops the frame. The packet counts in `call.Statistics.DroppedPackets`, and it is not counted in `Statistics.ReceivedPackets` or in the reception statistics the call reports back over RTCP.

## Write A Sink

This sink counts frames and tracks the peak level of the latest one. It reads samples straight from the view and keeps only two numbers, so it allocates nothing. Save it as `LevelSink.cs` in your project; the programs below use it:

```csharp
using System.Buffers.Binary;
using HPD.Audio.Primitives;

public sealed class LevelSink : IAudioFrameViewSink
{
    private long frames;
    private int peak;

    public long Frames => Interlocked.Read(ref frames);

    public int Peak => Volatile.Read(ref peak);

    public bool TryWrite(in AudioFrameView frame)
    {
        ReadOnlySpan<byte> data = frame.Data;
        if (data.IsEmpty)
        {
            return false;
        }

        // 16-bit little-endian PCM, channels interleaved.
        int max = 0;
        for (int offset = 0; offset + 1 < data.Length; offset += 2)
        {
            max = Math.Max(max, Math.Abs((int)BinaryPrimitives.ReadInt16LittleEndian(data[offset..])));
        }

        Volatile.Write(ref peak, max);
        Interlocked.Increment(ref frames);
        return true;
    }
}
```

`frame.Format` gives the sample rate and channel count: 48000 Hz and 2 channels for Opus, 8000 Hz and 1 channel for PCMU and PCMA. `frame.SamplesPerChannel` gives the frame's length.

## Use It With The Endpoint

A `WebRtcAudioCallEndpoint` gives every call it admits the same options, so one sink instance receives frames from every call on that endpoint. The sink cannot tell the calls apart. A shared sink suits work over all calls together, such as a process-wide meter or counter:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

var levels = new LevelSink();
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with { InboundAudioSink = levels };

await using var calls = new AudioCallHost(async (call, ct) =>
{
    try
    {
        await call.WaitForConnectedAsync(ct);
    }
    catch (AudioCallException ex)
    {
        Console.WriteLine($"Call did not connect: {ex.Reason}");
        return;
    }

    // InboundAudio is null: frames go to the sink. The call ends when this handler
    // returns, so stay here until it fails or closes.
    Task ended = call.WaitForEndAsync();
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
    while (!ended.IsCompleted && await timer.WaitForNextTickAsync())
    {
        Console.WriteLine($"{levels.Frames} frames, peak {levels.Peak}, {call.Statistics.DroppedPackets} dropped");
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, options);

app.MapWebRtcAudioCalls(webrtc);
app.Run();
```

With the direct sink there is no inbound read loop to finish, so the handler watches `WaitForEndAsync`, which completes when the call fails or closes.

To give one call one sink through the endpoint, create the host with `new AudioCallHostOptions { MaxCalls = 1 }`. The host then runs one call at a time and refuses another with `busy`, so the sink sees one call's frames at a time.

## Give Each Call Its Own Sink

To process each call separately, create the calls yourself with `WebRtcAudioCall` and give each its own options:

```csharp
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions baseOptions = RealtimeMediaDefaults.WebRtc;

async Task<string> AnswerAsync(string offerSdp)
{
    var levels = new LevelSink();
    WebRtcAudioCall call = await WebRtcAudioCall.AnswerAsync(offerSdp, baseOptions with { InboundAudioSink = levels });
    _ = WatchAsync(call, levels);
    return call.LocalDescription; // Send this answer back to the browser.
}

static async Task WatchAsync(WebRtcAudioCall call, LevelSink levels)
{
    await using (call)
    {
        await call.WaitForEndAsync(); // Completes when the call fails or closes.
        Console.WriteLine($"Call ended: {call.End} {call.Failure}; {levels.Frames} frames received");
    }
}
```

Read `RealtimeMediaDefaults.WebRtc` once and reuse it, since each read builds a new instance. A call you create yourself has no host and no endpoint: no handler runs, you hang it up, and your code carries the answer, trickled candidates (`AddRemoteCandidateAsync`), and later offers (`RenegotiateAsync`). See [Place A Call](/guides/place-a-call) for your own signaling.

## What Is Allocation-Free

The steady state of a connected call, in both directions:

| Path | What happens per frame |
| --- | --- |
| Inbound with `InboundAudioSink` | The packet is received into a reused buffer, unprotected and parsed in place, and decoded into the decoder's scratch buffer. The sink sees a view of it. |
| Inbound with `InboundAudio` | As above, then copied into a new `AudioFrame` for the buffer. This allocates per frame. |
| Outbound `TryWrite` | The frame is encoded into a reused scratch buffer. With pacing, the encoded audio waits in reused queue slots; the pacer protects each packet and copies it into a preallocated packet slot for the send queue. Reuse your own frame buffer too. |
| Inbound with `JitterBuffer` | Each packet is copied into a preallocated slot on arrival and decoded on the playout loop, whose timer is reused. |
| RTCP reports | Built straight into a packet slot. |

Setting up a call allocates: gathering, the DTLS handshake, and the first packet of an inbound stream, which creates its decoder pipeline. So does background work such as RTCP and ICE consent timers.

The framework's allocation test measures this. Two media sessions, each with a direct sink, stream 20 ms PCMU frames both ways over loopback, 500 frames each way after a 50-frame warm-up, writing from one reused buffer. The test asserts fewer than 160 bytes allocated per frame across the whole process, background work included, and no dropped packets. It runs in Release builds only, because Debug builds compile async state machines as classes and allocate where Release does not.

A second test runs the same measurement with the jitter buffer and pacing on, on both sessions, with the same bound and no dropped packets.

The tests cover PCMU on `RtpAudioSession`, the session each `WebRtcAudioCall` runs once connected. Opus calls, relayed calls, and a full `WebRtcAudioCall` are not measured by it.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `InboundAudioSink` | `IAudioFrameViewSink?` | `null` | Receives each decoded frame as a view on the call's media loop. When set, `InboundAudio` is null. |
| `InboundFrameCapacity` | `int` | 50 | The `InboundAudio` buffer size. Unused with `InboundAudioSink`. |

## Pitfalls

### Storing The View

`AudioFrameView` is a `ref struct`, so the compiler stops you from putting it in a field or capturing it in a lambda. Copying `frame.Data` into an array you allocate per frame compiles, but brings back the allocation the sink exists to avoid. Copy into a buffer you allocate once.

### A Slow Sink

Work in `TryWrite` delays every later packet of that call. Responses to ICE consent checks are read on the same loop, so a sink that blocks for many seconds makes the call show `Disconnected` after about 8 seconds and fail with `ice_failed` after about 16. Keep `TryWrite` to arithmetic and copies.

### Shared State Across Calls

With the endpoint, frames from different calls interleave in one sink, possibly on different threads at once. Per-call state such as a running average mixes calls and races. Use `Interlocked` and `Volatile` as `LevelSink` does, or give each call its own sink.

### The Handler Returns Too Early

Without an inbound read loop, a handler that returns after `WaitForConnectedAsync` ends the call at once. Keep the handler running until `WaitForEndAsync` completes.

## Next

- [Audio Frames](/concepts/audio-frames): frames, formats, and both inbound paths.
- [Work With Audio](/getting-started/work-with-audio): reading and writing frames with `InboundAudio`.
- [Call Quality](/guides/call-quality): `Statistics.DroppedPackets` and the RTCP numbers.
- [Place A Call](/guides/place-a-call): run calls with your own signaling.
