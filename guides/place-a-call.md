# Place A Call

This guide shows how HPD-RealtimeMedia starts a call as the offering side, and how to answer calls over signaling of your own instead of `WebRtcAudioCallEndpoint`. It is for developers connecting two HPD processes, calling out to a browser, or carrying SDP over a transport other than the endpoint's HTTP.

## When To Use This

`WebRtcAudioCallEndpoint` only answers: a client posts an offer and the endpoint replies. Use this guide when your side must write the offer, or when the offer arrives over a WebSocket, a queue, or any other channel. In both cases you carry the SDP strings, and you own each `WebRtcAudioCall` you create: no handler runs for it, and you dispose it, or call `HangUpAsync`, to hang up. [Signaling](/concepts/signaling) explains what the descriptions contain.

To place a phone call or a SIP call, use `IAudioCallDialer` instead, as [Place A Phone Call](/getting-started/place-a-phone-call) shows. To keep one `AudioCallHost` handler for calls your own signaling creates, admit them through `AudioCallHost.AdmitAsync`; see [AudioCallHost](/reference/audio-call-host).

## Offer, Then Accept The Answer

The offering side takes four steps:

```text:no-line-numbers
HPD (offerer)                     your signaling          Peer (answerer)
-------------                     --------------          ---------------
OfferAsync(options)   state New
LocalDescription  --------------> offer SDP ----------->  answers it
AcceptAnswerAsync <-------------- answer SDP <----------  its answer
                      state Connecting
WaitForConnectedAsync <======== ICE, DTLS, SRTP ========>
                      state Connected
```

1. `WebRtcAudioCall.OfferAsync(options, id, ct)` binds the socket, gathers local candidates for up to `GatheringTimeout`, and writes the offer. The call stays `New`. `id` names the call; leave it null for a random one such as `pc_3f9a0c51d2e87b46`, the form `WebRtcAudioCall.NewId()` returns. Because `id` comes before the cancellation token, pass a token by name (`cancellationToken: ct`) when you leave `id` out.
2. Send `LocalDescription` to the peer. It carries every local candidate and `a=end-of-candidates`; HPD sends no candidates later.
3. Pass the peer's answer to `AcceptAnswerAsync(answerSdp)`. The call moves to `Connecting` and connects in the background.
4. Await `WaitForConnectedAsync`. It completes when ICE and DTLS finish, or throws an `AudioCallException` with `ice_failed` or `dtls_failed`, or `invalid_state` if the call is hung up first.

If the peer trickles candidates after its answer, pass each to `AddRemoteCandidateAsync`.

### Roles

The offering call is the ICE-controlling agent: it picks the candidate pair the call uses. Its offer carries `a=setup:actpass`, so the answer decides the DTLS role. An answer of `active` makes HPD the DTLS server; `passive` makes it the client. Chrome answers `active`, so when HPD calls Chrome, HPD is the DTLS server. Then the first profile in your `SrtpProfiles` that Chrome offers wins; in Chrome testing that was `AEAD_AES_128_GCM`, first in the default list. [Securing](/concepts/securing#dtls-roles) has the full role table.

### When The Answer Is Refused

| Thrown by | Reason | Cause | What to do |
| --- | --- | --- | --- |
| `OfferAsync` | `ice_failed` | No local candidate was gathered, usually relay-only without a working TURN server. | Fix `IceServers`; see [TURN And Relay](/guides/turn-and-relay). |
| `AcceptAnswerAsync` | `answer_rejected` | The answer is not SDP the call can parse, or it does not match the offer. | The offer still waits: pass the correct answer, or dispose the call. |
| `AcceptAnswerAsync` | `no_common_codec` | The negotiated audio has no usable codec. | Dispose the call; keep a codec both sides support. |
| `AcceptAnswerAsync` | `invalid_state` | No offer is waiting: a second answer, or an answer after the call connected. | Accept one answer per offer. |
| `WaitForConnectedAsync` | `ice_failed`, `dtls_failed` | No working path, or the certificate did not match the answer's fingerprint. | See [Failure Reasons](/reference/failure-reasons). |

The repository's tests pass `"not sdp"` to `AcceptAnswerAsync`, get `answer_rejected`, and then accept the real answer on the same call. A second `AcceptAnswerAsync` with the same answer gets `invalid_state`.

### What The Offering Side Cannot Do

- **Start a renegotiation or an ICE restart.** `WebRtcAudioCall` has no method that writes a later offer. Only the peer can send one, and it goes to `RenegotiateAsync`, which needs a connected call. A peer-driven ICE restart on a call HPD offered has not been verified.
- **Offer through the endpoint.** `WebRtcAudioCallEndpoint` and `@hpd/realtime-media-client` cover the browser-offers case only; the client always writes the offer.
- **Trickle its own candidates.** They are all in `LocalDescription`.

## Two HPD Calls In One Process

This program places a call from one `WebRtcAudioCall` to another over loopback and sends a second of tone between them. It follows the shape of the repository's own offer-and-answer test. Create a console project with `dotnet new console`, add `HPD-RealtimeMedia`, and replace `Program.cs`:

```csharp
using System.Buffers.Binary;
using System.Net;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with { BindAddress = IPAddress.Loopback };

// The offering side writes an offer; the answering side answers it.
await using WebRtcAudioCall offerer = await WebRtcAudioCall.OfferAsync(options);
await using WebRtcAudioCall answerer = await WebRtcAudioCall.AnswerAsync(offerer.LocalDescription, options);
await offerer.AcceptAnswerAsync(answerer.LocalDescription);

await Task.WhenAll(offerer.WaitForConnectedAsync(), answerer.WaitForConnectedAsync())
    .WaitAsync(TimeSpan.FromSeconds(30));
Console.WriteLine($"Offerer {offerer.State}, answerer {answerer.State}");

// One second of a 440 Hz tone from the offerer to the answerer.
Task<int> received = ReceiveAsync(answerer.InboundAudio, frames: 50);
await SendToneAsync(offerer.OutboundAudio, 440, frames: 50);
Console.WriteLine($"Answerer received {await received.WaitAsync(TimeSpan.FromSeconds(10))} frames " +
    $"at {answerer.InboundAudio.Format.SampleRate} Hz");

static async Task SendToneAsync(IAudioSink sink, double frequency, int frames)
{
    AudioFormat format = sink.PreferredFormat!.Value;
    int samples = format.SampleRate / 50; // 20 ms
    using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(20));
    for (int frame = 0; frame < frames; frame++)
    {
        await timer.WaitForNextTickAsync();
        byte[] pcm = new byte[samples * format.ChannelCount * 2];
        for (int i = 0; i < samples; i++)
        {
            short value = (short)(Math.Sin(2 * Math.PI * frequency * ((frame * samples) + i) / format.SampleRate) * 10000);
            for (int channel = 0; channel < format.ChannelCount; channel++)
            {
                BinaryPrimitives.WriteInt16LittleEndian(pcm.AsSpan(((i * format.ChannelCount) + channel) * 2), value);
            }
        }

        sink.TryWrite(new AudioFrame { Data = pcm, Format = format, SamplesPerChannel = samples });
    }
}

static async Task<int> ReceiveAsync(IAudioSource source, int frames)
{
    int count = 0;
    while (count < frames && (await source.ReadAsync()).HasFrame)
    {
        count++;
    }

    return count;
}
```

With the bundled libopus it prints:

```text:no-line-numbers
Offerer Connected, answerer Connected
Answerer received 50 frames at 48000 Hz
```

`BindAddress = IPAddress.Loopback` keeps both sockets on `127.0.0.1`. The offerer is ICE-controlling and the DTLS server; the answerer is the DTLS client.

## A Browser Answers HPD's Offer

The browser can answer instead. This sketch follows the "HPD offers" path of the repository's browser harness: the page fetches HPD's offer from `GET /hpd-offer`, answers it with a plain `RTCPeerConnection`, and posts the answer SDP to `POST /hpd-answer`. It keeps one pending offer at a time. The server echoes the audio:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc;
WebRtcAudioCall? pending = null; // one offer at a time in this sketch

app.UseDefaultFiles();
app.UseStaticFiles();

// HPD writes the offer; the page fetches it as plain SDP.
app.MapGet("/hpd-offer", async () =>
{
    WebRtcAudioCall call = await WebRtcAudioCall.OfferAsync(options);
    if (Interlocked.Exchange(ref pending, call) is { } unanswered)
    {
        await unanswered.DisposeAsync();
    }

    return Results.Text(call.LocalDescription, "application/sdp");
});

// The page posts its answer SDP as the request body.
app.MapPost("/hpd-answer", async (HttpRequest request) =>
{
    if (Interlocked.Exchange(ref pending, null) is not { } call)
    {
        return Results.Conflict("No HPD offer is pending.");
    }

    string answerSdp = await new StreamReader(request.Body).ReadToEndAsync();
    try
    {
        await call.AcceptAnswerAsync(answerSdp);
    }
    catch (AudioCallException exception)
    {
        await call.DisposeAsync();
        return Results.BadRequest($"{exception.Reason}: {exception.Message}");
    }

    _ = Task.Run(() => EchoAsync(call));
    return Results.Text("ok");
});

app.Run();

static async Task EchoAsync(WebRtcAudioCall call)
{
    await using (call)
    {
        try
        {
            await call.WaitForConnectedAsync();
        }
        catch (AudioCallException exception)
        {
            Console.WriteLine($"Not connected: {exception.Reason}");
            return;
        }

        Console.WriteLine("Call connected");
        await foreach (AudioFrame frame in call.ReadAudioAsync())
        {
            call.OutboundAudio.TryWrite(frame);
        }

        Console.WriteLine($"Ended: {call.End} {call.Failure}");
    }
}
```

No host runs this call, so `EchoAsync` waits for it to connect itself, then reads `InboundAudio` until it completes, which happens when the call fails or closes, then prints why it ended. Leaving the `await using` block hangs up the call.

The page, as `wwwroot/index.html`, waits for its own ICE gathering before it posts, because the sketch has no route for trickled candidates:

```html
<!doctype html>
<meta charset="utf-8">
<title>HPD calls you</title>
<button id="answer">Answer</button>
<audio id="remote" autoplay></audio>
<pre id="log"></pre>
<script type="module">
const log = text => document.getElementById('log').textContent += text + '\n';

document.getElementById('answer').onclick = async () => {
  const pc = new RTCPeerConnection();
  pc.onconnectionstatechange = () => log('connection: ' + pc.connectionState);
  pc.ontrack = event => {
    document.getElementById('remote').srcObject = event.streams[0] ?? new MediaStream([event.track]);
  };
  const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
  microphone.getTracks().forEach(track => pc.addTrack(track, microphone));

  const offer = await fetch('/hpd-offer');
  await pc.setRemoteDescription({ type: 'offer', sdp: await offer.text() });
  await pc.setLocalDescription(await pc.createAnswer());
  await new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') return resolve();
    pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && resolve();
    setTimeout(resolve, 2000);
  });

  const answered = await fetch('/hpd-answer', { method: 'POST', body: pc.localDescription.sdp });
  log(answered.ok ? 'answer sent' : 'refused: ' + await answered.text());
};
</script>
```

Open the page in Chrome on the same machine, wear headphones, and click **Answer**. The default options advertise `127.0.0.1`; for a browser elsewhere, set `AdvertisedAddress` as [Network Scenarios](/guides/network-scenarios) shows.

## Answer With Your Own Signaling

On the answering side, `WebRtcAudioCall.AnswerAsync(offerSdp, options)` answers the offer and starts connecting at once; send `LocalDescription` back. Later candidates from the peer go to `AddRemoteCandidateAsync(candidate, sdpMid)`, and later offers to `RenegotiateAsync`. [Signaling](/concepts/signaling#bring-your-own-signaling) has the basic sample. Two details matter in practice:

- `AddRemoteCandidateAsync` treats an empty candidate as the end-of-candidates marker: once every candidate pair has failed, the call fails with `ice_failed` at once. It throws `ArgumentException` for a candidate it cannot parse, such as Chrome's mDNS `.local` names. Catch it and go on, as the endpoint does.
- `ReadStateChangesAsync` can be read by any number of readers at once. Each reader starts with the current state, sees every later change, and ends after `Closed`.

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

public static class Answering
{
    // Your transport delivered an offer: answer it and send LocalDescription back.
    public static async Task<WebRtcAudioCall> AnswerAsync(string offerSdp)
    {
        WebRtcAudioCall call = await WebRtcAudioCall.AnswerAsync(offerSdp, RealtimeMediaDefaults.WebRtc);
        _ = WatchAsync(call);
        return call;
    }

    // Your transport delivered a trickled candidate.
    public static async Task AddCandidateAsync(WebRtcAudioCall call, string candidate, string? sdpMid)
    {
        try
        {
            await call.AddRemoteCandidateAsync(candidate, sdpMid);
        }
        catch (ArgumentException)
        {
            // A candidate the call cannot parse, such as an mDNS .local name: skip it.
        }
    }

    // Prints each state until the call closes.
    private static async Task WatchAsync(WebRtcAudioCall call)
    {
        await foreach (AudioCallState state in call.ReadStateChangesAsync())
        {
            Console.WriteLine($"Call {state}{(call.Failure is { } reason ? $" ({reason})" : "")}");
        }
    }
}
```

When the offer cannot be answered, `AnswerAsync` throws an `AudioCallException`, such as `offer_rejected`, `no_common_codec`, or `ice_failed`, and returns no call. Send the reason back over your signaling so the peer can stop waiting.

## Pitfalls

### Audio Written Before The Call Connects Is Lost

`OutboundAudio` drops frames until the call is `Connected`. Await `WaitForConnectedAsync` first.

### The Offer Is Never Answered

A call from `OfferAsync` holds its UDP socket until it is disposed. Dispose calls whose answer never arrives, as the sketch does when a new offer replaces a pending one.

### The SDP Was Changed In Transit

Pass both descriptions byte for byte. A changed fingerprint fails the call with `dtls_failed` after `AcceptAnswerAsync` has returned.

## Next

- [Signaling](/concepts/signaling): what the offer and answer contain.
- [Call Options](/guides/call-options): the options both sides take.
- [Failures And Errors](/guides/failures-and-errors): handling each failure in an application.
- [Restart And Recovery](/guides/restart-and-recovery): renegotiation and ICE restarts the peer starts.
