# Answer A Browser Call

Build an ASP.NET Core server that answers a call from Chrome and echoes your voice back, in under 10 minutes. This page is for .NET developers trying HPD-RealtimeMedia for the first time.

## Prerequisites

- The .NET 10 SDK or later.
- Chrome, and a microphone.
- Headphones, so the echo does not loop back into the microphone.

You do not need an account, an API key, a media server, or any native WebRTC library. Browser and server run on the same machine for this page.

## Create The Project

```bash
dotnet new web -o EchoCall
cd EchoCall
dotnet add package HPD-RealtimeMedia
dotnet add package HPD-RealtimeMedia.AspNetCore
```

## Write The Server

Replace `Program.cs` with this:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCallOpenApi();
var app = builder.Build();

await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    Console.WriteLine("Call connected");
    while (true)
    {
        AudioReadResult frame = await call.InboundAudio!.ReadAsync();
        if (!frame.HasFrame)
        {
            Console.WriteLine($"Call ended: {call.End} {call.Failure}");
            return;
        }

        call.OutboundAudio!.TryWrite(frame.Frame);
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc); // POST, PATCH, and DELETE /offer
app.MapOpenApi();                // /openapi/hpd-realtime-media-v2.json
app.Run();
```

## Write The Page

Create `wwwroot/index.html`. It uses the browser's own `RTCPeerConnection`, with no client library:

```html
<!doctype html>
<meta charset="utf-8">
<title>Echo call</title>
<button id="call">Call</button>
<audio id="remote" autoplay></audio>
<pre id="log"></pre>
<script type="module">
const log = text => document.getElementById('log').textContent += text + '\n';
let pc;

document.getElementById('call').onclick = async () => {
  pc = new RTCPeerConnection();
  pc.onconnectionstatechange = () => log('connection: ' + pc.connectionState);
  pc.ontrack = event => {
    document.getElementById('remote').srcObject = event.streams[0] ?? new MediaStream([event.track]);
  };

  const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
  microphone.getTracks().forEach(track => pc.addTrack(track, microphone));

  await pc.setLocalDescription(await pc.createOffer());
  await new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') return resolve();
    pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && resolve();
    setTimeout(resolve, 1000);
  });

  const response = await fetch('/offer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sdp: pc.localDescription.sdp, type: 'offer', pc_id: null }),
  });
  const body = await response.json();
  if (!response.ok) return log(`refused (${response.status}): ${body.reason}: ${body.detail}`);
  log('pc_id: ' + body.pc_id);
  await pc.setRemoteDescription({ type: body.type, sdp: body.sdp });
};
</script>
```

## Run It

```bash
dotnet run
```

Open the `http://localhost:<port>` address that `dotnet run` prints, in Chrome. Put on your headphones, click **Call**, and allow the microphone.

::: tip
Use headphones. Without them the speakers feed the echo back into the microphone, and the call howls.
:::

## You Succeeded If

- You hear your own voice in your headphones a moment after you speak.
- The page shows a `pc_id` such as `pc_0123456789abcdef`, then `connection: connected`.
- The server prints `Call connected`.

When you close the tab, the server prints `Call ended: Failed IceFailed` about 16 seconds later: this page sends no hang-up, so the server's call ends when ICE consent expires. A client that sends `DELETE /offer` ends the call at once, as `RemoteHungUp`; the client in [Call From The Browser](/getting-started/call-from-the-browser) does.

## What Happens

**The packages.** `HPD-RealtimeMedia` brings the call and its defaults. `HPD-RealtimeMedia.AspNetCore` brings the HTTP mapping.

**`AddWebRtcAudioCallOpenApi`** registers the signaling JSON and an OpenAPI document for the three signaling operations.

**`AudioCallHost`** runs your handler once per call, and ends the call when the handler returns. The handler gets the call and a cancellation token that is canceled if the call ends first.

**`RealtimeMediaDefaults.WebRtc`** gives DTLS and the codecs Opus, then PCMU. Its network settings fit this page: each call binds a UDP port the operating system picks and tells the browser to reach it at `127.0.0.1`, which works because Chrome runs on the same machine. For a browser on another machine or network, see [Network Scenarios](/guides/network-scenarios).

**`WebRtcAudioCallEndpoint`** turns each offer into a `WebRtcAudioCall` with those options and hands it to the host.

**The handler.** `WaitForConnectedAsync` waits until ICE and DTLS finish, or throws an `AudioCallException` that says why they could not. `InboundAudio.ReadAsync` returns one decoded PCM frame at a time. Writing that frame to `OutboundAudio` sends it back. When the call fails or closes, `HasFrame` is false, and the handler prints why the call ended and returns. The read takes no token on purpose: the end of the inbound audio is how this loop sees the end of the call.

**`UseDefaultFiles` and `UseStaticFiles`** serve `wwwroot/index.html` at `/`.

**`MapWebRtcAudioCalls`** maps `POST /offer`, `PATCH /offer`, and `DELETE /offer` (hang-up) to the endpoint. **`MapOpenApi`** serves the contract at `/openapi/hpd-realtime-media-v2.json`.

**The page** opens the microphone, adds its track, and creates an offer. It waits for ICE gathering to complete, for at most one second, so the offer carries its candidates. It posts `{sdp, type, pc_id: null}`; a null `pc_id` asks for a new call. The answer's `sdp` goes to `setRemoteDescription`, and the browser connects. The remote track plays through the `<audio autoplay>` element. Chrome plays remote WebRTC audio only through a media element.

## Troubleshooting

### Chrome Never Asks For The Microphone

Open the page at `http://localhost`, not at a LAN address over `http`. Chrome offers the microphone only to secure origins, and `localhost` counts as one. If you blocked the microphone earlier, allow it again from the site settings next to the address bar.

### Connected But No Audio

Check that the page has the `<audio autoplay>` element and that its `srcObject` is set in `ontrack`. Check that you clicked **Call**, so the page has a user gesture. Check the input device Chrome uses, in the site settings.

### POST Returns 400 With A Problem Body

The page logs `refused (400)` with a `reason`. `invalid_request` means the body was not signaling JSON: check the `Content-Type: application/json` header and that `sdp` is present. `offer_rejected` and `no_common_codec` mean the offer could not be answered. See [Failure Reasons](/reference/failure-reasons) for each reason.

### The Connection Never Completes

The page shows a `pc_id` and `connection: connecting`, then `failed`, and the server never prints `Call connected`. The browser's checks are not reaching the server's UDP port.

- **On macOS**, the first `dotnet run` of a new app can show "Do you want the application to accept incoming network connections?". Click **Allow**. If you missed the prompt, allow the app under System Settings, Network, Firewall, Options, or run it as `dotnet bin/Debug/net10.0/EchoCall.dll`.
- **Chrome on another machine** cannot reach `127.0.0.1`. Set `AdvertisedAddress`, as [Network Scenarios](/guides/network-scenarios) shows.

## Next

- [Call From The Browser](/getting-started/call-from-the-browser): replace the hand-written page with the browser client, which also trickles candidates, restarts ICE, and reports call states.
- [Work With Audio](/getting-started/work-with-audio): read the frames' format and send audio of your own instead of an echo.
- [How A Call Works](/concepts/how-a-call-works): what happens between the offer and the first frame.
