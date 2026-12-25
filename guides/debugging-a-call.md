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

The library logs through the app's `ILogger`. The host writes each call's lifecycle at Information under `HPD.Calls.CallHost`: admitted (event 1000), connected with its setup time (1001), and ended with its end and failure, such as `Failed (IceFailed)` (1002 and 1003). A handler that throws is logged at Error (1004) unless you set `HandlerFailed`. Each layer of a WebRTC call logs at Debug under `HPD.Calls.WebRTC.WebRtcCall`: candidates gathered (5050), ICE connected with both addresses (5052), ICE failed (5053), media started with the DTLS role (5055), and consent expired (5058); a failed DTLS-SRTP handshake is a Warning (5054). Raise those categories while you debug:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "HPD.Calls.WebRTC": "Debug",
      "HPD.Audio.Rtp": "Debug"
    }
  }
}
```

`hpd.call.setup.duration` records each setup with its outcome, and a `call.setup` span covers it. [Observability](/guides/observability) covers both, and [Metrics And Events](/reference/metrics-and-events) lists every event id.

The handler starts once a call connects, so a call that fails before then never reaches it. The host still logs its end and passes it to `CallHostOptions.CallEnded`, where `call.Failure` holds the reason. Log the call's own surface for the layers the log does not show: `Statistics`, and on an `RtpCall`, `Pipeline` and `Transport`.

## A Handler That Logs Each Layer

This handler echoes like the quickstart's, prints what it sees, and prints each call that fails before it connects:

```csharp
using HPD.Calls;
using HPD.Audio.Primitives;
using HPD.Calls.Rtp;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    if (call is RtpCall { Transport: { } transport })
    {
        Console.WriteLine($"Connected to {transport.RemoteEndPoint}");
    }

    AudioFormat format = call.Audio.Inbound.Format;
    Console.WriteLine($"Receiving {format.SampleRate} Hz, {format.ChannelCount} ch");
    long refused = 0;
    await foreach (AudioFrame frame in call.Audio.ReadAsync())
    {
        if (!call.Audio.Outbound.TryWrite(frame))
        {
            refused++;
        }
    }

    AudioStatistics statistics = call.Audio.Statistics;
    Console.WriteLine($"Ended: {call.End} {call.Failure}; {statistics.ReceivedPackets} RTP packets received, {statistics.DroppedPackets} dropped, {refused} frames refused by TryWrite");
}, options => options with
{
    CallEnded = call =>
    {
        if (call.Failure is { } failure)
        {
            Console.WriteLine($"Call {call.Id} ended {call.End}: {failure}");
        }
    }
})
.AddWebRtc();

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapCalls();
app.Run();
```

To watch packet counts during the call, add the reporting task from [Call Quality](/guides/call-quality).

## Step 1: Did The Offer Succeed

**In Chrome.** In the DevTools Network tab, find `POST /offer`. A 200 response carries `sdp`, `type`, and `pc_id`. Any other status carries a problem body whose `reason` says why and whose `detail` holds the server's message. The browser client throws it as a `RealtimeMediaError`.

**On the server.** A refused offer never reaches your handler. The endpoint logs it at Debug (event 5004) with its failure.

**Fixes.** Look up the `reason` in [Failure Reasons](/reference/failure-reasons). `ice_failed` with status 500 here means the server gathered no local candidate, usually a failing TURN server with relay-only.

## Step 2: Did ICE Connect

`POST /offer` returned 200, but the call stays `connecting` and then fails. The host logs the call as ended `Failed (IceFailed)`, and the `CallEnded` callback above prints `IceFailed`. At Debug, the call logs `ICE found no working candidate pair` (event 5053).

**In Chrome.** In `chrome://webrtc-internals`, open the candidate pairs of the peer connection. For each pair, compare requests sent with responses received. Requests with no responses mean the checks or their replies are lost.

**On the server.** The answer, shown as the remote description in `chrome://webrtc-internals`, has one `a=candidate` line: the address the server advertises. With default options it is `127.0.0.1`, reachable only from the same machine.

**Fixes.**

- **macOS firewall.** A newly built app can ask "Do you want the application to accept incoming network connections?". Until you click **Allow**, Chrome's checks get no response. Missed it? Allow the app under System Settings, Network, Firewall, Options.
- **The advertised address.** For a browser on another machine, set `AdvertisedAddress` to an address it can reach, or add TURN. See [Network Scenarios](/guides/network-scenarios).
- **STUN on the server.** Behind NAT, a `stun:` entry in `IceServers` adds a `typ srflx` candidate with the public address and port, when `IcePolicy` is `All`. Look for it in the answer. No `srflx` line means the STUN server did not answer within 3 seconds, or the mapped address equals the host candidate's. A symmetric NAT gives a `srflx` candidate the browser cannot use; use TURN there.
- **Blocked UDP.** Use TURN over TCP or TLS: `turn:host?transport=tcp` or `turns:` in the server's `IceServers` when the server's UDP is blocked, and the same in the browser's `iceServers` when the browser's is.

A call that connected and later fails with `ice_failed` lost ICE consent: the browser closed without hanging up, or lost its path. The browser client's `close()` sends `DELETE /offer`, so its hang-ups end with `RemoteHungUp` instead; a client that sends no hang-up ends this way.

A call that never connects and fails with `ice_failed` well before 16 seconds had its candidates ended by the browser (`a=end-of-candidates`, or an empty trickled candidate) and every candidate pair failed. The checks reached no candidate the browser signaled.

## Step 3: Did DTLS Complete

ICE connected, but the call ends `Failed (DtlsFailed)` and the call logs a Warning (event 5054). The DTLS-SRTP handshake failed, or the browser's certificate did not match the `a=fingerprint` line in its offer.

**In Chrome.** The transport report in `chrome://webrtc-internals` shows the DTLS state. Compare the `a=fingerprint` line in the remote description with the one in the `POST /offer` response; they must match.

**On the server.** Once DTLS completes, the call's peer connection holds the handshake result: `(call as WebRtcCall)?.PeerConnection.Handshake` gives `NegotiatedSrtpProfile` and `LocalRole`. At Debug, event 5055 logs the role too. Answering Chrome's offer, the server is the DTLS client. A handshake that fails leaves `Handshake` null; `PeerConnection.LocalDtlsRole` is the role it was attempted in, and the peer connection logs the role and the reason at Warning (event 5722).

**Fixes.** Carry the SDP between the peers byte for byte; anything that rewrites it can break the fingerprint check. If you set `WebRtcCallOptions.Certificate`, use the same certificate the description was written with. If you narrowed `SrtpProfiles`, check that the browser supports one of them. See [Securing](/concepts/securing).

## Step 4: Is Media Flowing Both Ways

The call is `Connected` on both sides, but audio is missing in one direction.

**Browser to server.** `Audio.Statistics.ReceivedPackets` on the server call and `outbound-rtp` `packetsSent` in Chrome should both rise. If Chrome sends and the server does not receive, check `Audio.Statistics.DroppedPackets`: it counts audio packets that overflow the inbound buffer. `Statistics.RefusedPackets` counts packets that fail authentication or carry an unexpected payload type.

**Server to browser.** In Chrome, the `inbound-rtp` report's `packetsReceived` should rise. If it stays at zero, the server is not sending.

**RTCP.** `Transport.Statistics.ReceivedRtcpPackets` and `Transport.Statistics.SentRtcpPackets` (the call's `RtpCall.Transport`) should both rise every few seconds. A rising `Transport.Statistics.RejectedSrtpPackets` means SRTP or SRTCP packets arrive that do not authenticate.

**Fixes.**

- Frames written to `Audio.Outbound` before the call connects are dropped, not queued. The handler starts on connect, so this matters only with `HandlerStart` set to `Admitted`.
- When the negotiated direction does not send, `Audio.State.CanSend` is false and `Audio.Outbound` drops what is written. When it does not receive, a reader of `Audio.Inbound` waits. When `Audio.InboundAudioSink` is set, `Audio.Inbound` is already completed.
- A muted or wrong microphone can still send packets, carrying silence. Check the level in step 5.

## Step 5: Is It The Right Audio

Packets flow both ways, but the audio sounds wrong or silent.

- **Format.** Opus calls carry 48000 Hz, 2 channels; PCMU and PCMA carry 8000 Hz, 1 channel; samples are 16-bit little-endian PCM. Read the format from the frame, as the handler above does. In Chrome, the `inbound-rtp` report names the codec.
- **Size.** `TryWrite` returns false for a frame that does not match `Audio.Outbound.PreferredFormat` or is not 20 ms (`SampleRate / 50` samples per channel).
- **Level.** Measure the inbound level as [Work With Audio](/getting-started/work-with-audio) does. Near silence while you speak points to the microphone or Chrome's input device.
- **Pacing.** The call sends what you write one frame duration apart, so audio written slower than real time has gaps; write one 20 ms frame at least every 20 ms. `TryWrite` also returns false while the pacing queue is full (2 s by default); `WriteAsync` waits instead. With `Scheduling` null, frames go out as written, and writing faster than real time plays fast.

## Use The Browser Harness As A Reference

The framework repository has a working server and page to compare against: `HPD.Media.WebRTC.BrowserHarness`. Chrome calls it through the TypeScript client and `MapCalls`. Build the client with `npm install && npm run build` in `typescript/hpd-realtime-media-client`, then run:

```bash
dotnet run --project dotnet/shared/test/HPD-RealtimeMedia/HPD.Media.WebRTC.BrowserHarness
```

It serves `http://localhost:5199/` and advertises the first LAN address it finds, or the one you pass with `--address`. The page sends a 440 Hz tone and the server answers with 600 Hz. `GET /status` returns JSON read from the call: `state`, `failure`, `receivedRtpPackets`, `droppedRtpPackets`, `roundTripMs`, `browserReportLost`, `browserReportJitter`, `srtpProfile`, `dtlsRole`, `iceRemote`, `mediaMapVersion`, and `inboundSampleRate`. The page shows these next to Chrome's numbers and the selected candidate pair. If the harness works and your app does not, compare your options and page with its `Program.cs` and `index.html`.

## Pitfalls

- **Nothing in the server output.** The call failed before it connected, so the handler never ran. Read the host's log (event 1003), or set `CallEnded`, as the handler above does. A handler that throws after its call ended is not reported.
- **The end of a call throws.** A read loop that passes the handler's `ct` to `ReadAsync` throws `OperationCanceledException` when the call ends, because the host cancels the token then. Read without the token, end on `HasFrame` false, then check `call.End` and `call.Failure`.

## Next

- [Failure Reasons](/reference/failure-reasons): every reason, where it surfaces, and its fixes.
- [Call Quality](/guides/call-quality): round-trip time, loss, and jitter on both sides.
- [Connecting](/concepts/connecting): how ICE finds a path, for step 2 in depth.
