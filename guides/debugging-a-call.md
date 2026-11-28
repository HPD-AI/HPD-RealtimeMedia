# Debugging A Call

This guide is a method for finding where a call breaks, one layer at a time, on the server and in Chrome. It is for developers whose call fails, never connects, or connects without the expected audio.

## When To Use This

Use it when [Troubleshooting](/getting-started/troubleshooting) does not name your symptom, or names several. Work through the steps in order: each layer depends on the one before it, so fix the first step that fails.

```text:no-line-numbers
 1. POST /offer ---> 2. ICE ---> 3. DTLS ---> 4. media ---> 5. audio
    status 200        pair        keys        packets       format,
    and an answer     found       agreed      both ways     level
```

Before you start, open `chrome://webrtc-internals` in another tab, then place the call. It records the offer, the answer, the candidate pairs, and the stats reports.

## What The Library Reports

The call layer writes no logs and emits no events, metrics, or traces: `HPD.Audio.Calls` and `HPD.Audio.WebRTC` use no `ILogger`, `EventSource`, `ActivitySource`, or `Meter`. The lower-level RTP, RTCP, and SRTP types can emit `HPD-Media.Diagnostics` telemetry samples, but `WebRtcAudioCall` does not connect them, so there is nothing to turn on. The one report is the host's: a handler that throws while its call runs goes to `AudioCallHostOptions.HandlerFailed`, or to `Trace.TraceError` when that is not set.

Log the call's own surface from your handler instead: `State`, `End`, `Failure`, the exception from `WaitForConnectedAsync`, `Statistics`, and, on an `RtpAudioCall`, `Session`.

::: warning
When a call fails to connect, `WaitForConnectedAsync` throws after the call has already failed, and the host does not report exceptions thrown after a call ended. A handler that lets it throw ends with nothing printed. Catch `AudioCallException` and log it, as the handler below does.
:::

## A Handler That Logs Each Layer

This handler echoes like the quickstart's and prints one line per layer:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    try
    {
        await call.WaitForConnectedAsync(ct);
    }
    catch (AudioCallException exception)
    {
        Console.WriteLine($"Not connected: {exception.Reason}: {exception.Message}");
        return;
    }

    if (call is RtpAudioCall { Session: { } session })
    {
        Console.WriteLine($"Connected to {session.Path.RemoteEndPoint}");
    }

    IAudioSource inbound = call.InboundAudio!;
    IAudioSink outbound = call.OutboundAudio!;
    AudioFormat format = inbound.Format;
    Console.WriteLine($"Receiving {format.SampleRate} Hz, {format.ChannelCount} ch");
    long refused = 0;
    while (true)
    {
        AudioReadResult frame = await inbound.ReadAsync();
        if (!frame.HasFrame)
        {
            break; // The call ended.
        }

        if (!outbound.TryWrite(frame.Frame))
        {
            refused++;
        }
    }

    AudioCallStatistics statistics = call.Statistics;
    Console.WriteLine($"Ended: {call.End} {call.Failure}; {statistics.ReceivedPackets} RTP packets received, {statistics.DroppedPackets} dropped, {refused} frames refused by TryWrite");
}, new AudioCallHostOptions
{
    HandlerFailed = (call, error) => Console.WriteLine($"Handler for {call.Id} threw: {error}")
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc);
app.MapOpenApi();
app.Run();
```

To watch packet counts during the call, add the reporting task from [Call Quality](/guides/call-quality).

## Step 1: Did The Offer Succeed

**In Chrome.** In the DevTools Network tab, find `POST /offer`. A 200 response carries `sdp`, `type`, and `pc_id`. Any other status carries a problem body whose `reason` says why and whose `detail` holds the server's message. The browser client throws it as a `RealtimeMediaError`.

**On the server.** A refused offer never reaches your handler, so the handler prints nothing.

**Fixes.** Look up the `reason` in [Failure Reasons](/reference/failure-reasons). `ice_failed` with status 500 here means the server gathered no local candidate, usually a failing TURN server with relay-only.

## Step 2: Did ICE Connect

`POST /offer` returned 200, but the call stays `connecting` and then fails. The server prints `Not connected: IceFailed: ICE found no working candidate pair: ...`.

**In Chrome.** In `chrome://webrtc-internals`, open the candidate pairs of the peer connection. For each pair, compare requests sent with responses received. Requests with no responses mean the checks or their replies are lost.

**On the server.** The answer, shown as the remote description in `chrome://webrtc-internals`, has one `a=candidate` line: the address the server advertises. With default options it is `127.0.0.1`, reachable only from the same machine.

**Fixes.**

- **macOS firewall.** A newly built app can ask "Do you want the application to accept incoming network connections?". Until you click **Allow**, Chrome's checks get no response. Missed it? Allow the app under System Settings, Network, Firewall, Options.
- **The advertised address.** For a browser on another machine, set `AdvertisedAddress` to an address it can reach, or add TURN. See [Network Scenarios](/guides/network-scenarios).
- **STUN on the server.** Behind NAT, a `stun:` entry in `IceServers` adds a `typ srflx` candidate with the public address and port, when `IcePolicy` is `All`. Look for it in the answer. No `srflx` line means the STUN server did not answer within 3 seconds, or the mapped address equals the host candidate's. A symmetric NAT gives a `srflx` candidate the browser cannot use; use TURN there.
- **Blocked UDP.** Use TURN, over TCP or TLS on the browser side.

A call that connected and later fails with `ice_failed` lost ICE consent: the browser closed without hanging up, or lost its path. The browser client's `close()` sends `DELETE /offer`, so its hang-ups end with `RemoteHungUp` instead; a client that sends no hang-up ends this way.

A call that never connects and fails with `ice_failed` well before 16 seconds had its candidates ended by the browser (`a=end-of-candidates`, or an empty trickled candidate) and every candidate pair failed. The checks reached no candidate the browser signaled.

## Step 3: Did DTLS Complete

ICE connected, but the server prints `Not connected: DtlsFailed: ...`. The DTLS-SRTP handshake failed, or the browser's certificate did not match the `a=fingerprint` line in its offer.

**In Chrome.** The transport report in `chrome://webrtc-internals` shows the DTLS state. Compare the `a=fingerprint` line in the remote description with the one in the `POST /offer` response; they must match.

**On the server.** Once the call connects, its session's keying holds the handshake result: `((call as RtpAudioCall)?.Session?.Keying as DtlsSrtpKeying)?.Result` gives `NegotiatedSrtpProfile` and `LocalRole`. Answering Chrome's offer, the server is the DTLS client. A handshake that fails never produces a session; to see the role it was attempted in, wrap the `Dtls` factory in `WebRtcAudioCallOptions` and log the role it is called with.

**Fixes.** Carry the SDP between the peers byte for byte; anything that rewrites it can break the fingerprint check. If you set `WebRtcAudioCallOptions.Certificate`, use the same certificate the description was written with. If you narrowed `SrtpProfiles`, check that the browser supports one of them. See [Securing](/concepts/securing).

## Step 4: Is Media Flowing Both Ways

The call is `Connected` on both sides, but audio is missing in one direction.

**Browser to server.** `Statistics.ReceivedPackets` on the server call and `outbound-rtp` `packetsSent` in Chrome should both rise. If Chrome sends and the server does not receive, check `Statistics.DroppedPackets`: it counts packets that fail authentication, carry an unexpected payload type, or overflow the inbound buffer.

**Server to browser.** In Chrome, the `inbound-rtp` report's `packetsReceived` should rise. If it stays at zero, the server is not sending.

**RTCP.** `session.ReceivedRtcpPackets` and `session.SentRtcpPackets` should both rise every few seconds. A rising `session.RejectedRtcpPackets` means reports arrive that do not authenticate.

**Fixes.**

- Frames written to `OutboundAudio` before the call connects are dropped, not queued. Write after `WaitForConnectedAsync`.
- `OutboundAudio` is null when the negotiated direction does not send, and `InboundAudio` is null when it does not receive or when `InboundAudioSink` is set.
- A muted or wrong microphone can still send packets, carrying silence. Check the level in step 5.

## Step 5: Is It The Right Audio

Packets flow both ways, but the audio sounds wrong or silent.

- **Format.** Opus calls carry 48000 Hz, 2 channels; PCMU and PCMA carry 8000 Hz, 1 channel; samples are 16-bit little-endian PCM. Read the format from the frame, as the handler above does. In Chrome, the `inbound-rtp` report names the codec.
- **Size.** `TryWrite` returns false for a frame that does not match `OutboundAudio.PreferredFormat` or is not 20 ms (`SampleRate / 50` samples per channel).
- **Level.** Measure the inbound level as [Work With Audio](/getting-started/work-with-audio) does. Near silence while you speak points to the microphone or Chrome's input device.
- **Pacing.** The call sends what you write one frame duration apart, so audio written slower than real time has gaps; write one 20 ms frame at least every 20 ms. `TryWrite` also returns false while the pacing queue is full (2 s by default); `WriteAsync` waits instead. With `Pacing` null, frames go out as written, and writing faster than real time plays fast.

## Use The Browser Harness As A Reference

The framework repository has a working server and page to compare against: `HPD.Media.WebRTC.BrowserHarness`. Chrome calls it through the TypeScript client and `MapWebRtcAudioCalls`. Build the client with `npm install && npm run build` in `typescript/hpd-realtime-media-client`, then run:

```bash
dotnet run --project dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.WebRTC.BrowserHarness
```

It serves `http://localhost:5199/` and advertises the first LAN address it finds, or the one you pass with `--address`. The page sends a 440 Hz tone and the server answers with 600 Hz. `GET /status` returns JSON read from the call: `state`, `failure`, `receivedRtpPackets`, `droppedRtpPackets`, `roundTripMs`, `browserReportLost`, `browserReportJitter`, `srtpProfile`, `dtlsRole`, `iceRemote`, `mediaMapVersion`, and `inboundSampleRate`. The page shows these next to Chrome's numbers and the selected candidate pair. If the harness works and your app does not, compare your options and page with its `Program.cs` and `index.html`.

## Pitfalls

- **Nothing in the server output.** The handler threw after its call failed, which the host does not report, or it threw while the call ran and `HandlerFailed` is not set, so the report went to `Trace.TraceError`. Catch and log `AudioCallException`, and set `HandlerFailed`.
- **The end of a call throws.** A read loop that passes the handler's `ct` to `ReadAsync` throws `OperationCanceledException` when the call ends, because the host cancels the token then. Read without the token, end on `HasFrame` false, then check `call.End` and `call.Failure`.

## Next

- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and its fixes.
- [Call Quality](/guides/call-quality): round-trip time, loss, and jitter on both sides.
- [Connecting](/concepts/connecting): how ICE finds a path, for step 2 in depth.
