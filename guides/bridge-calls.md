# Bridge Calls

This guide connects two calls so each party hears the other, with `AudioBridge`: a phone caller to a person in a browser, or any two calls of any kind. It covers the bridge's options, its latency guard, what happens to DTMF, and how a bridge ends. It is for developers building call centers, transfers, and anything else that joins two calls.

## When To Use This

Use `AudioBridge` when two calls on your server should talk to each other: a phone caller and an agent in a browser, two browser callers, or two phone calls. The bridge reads each call's `InboundAudio` and writes it to the other call's `OutboundAudio`, converting the sample rate and channel count on the way.

The legs need not match. A phone call carries 8 kHz mono, and a browser call with Opus carries 48 kHz stereo; the bridge converts both directions. To process the audio in between, such as for a voice agent, read and write the calls yourself instead, as [Resample Audio](/guides/resample-audio) shows.

`AudioBridge` is in the `HPD-Audio.Bridging` package, namespace `HPD.Audio.Bridging`. `HPD-RealtimeMedia` references it, so a project with that package has it.

## Connect A Phone Caller To A Browser

This server takes calls to a Twilio number and connects each one to an agent waiting in Chrome. One `AudioCallHost` runs both kinds of call: a `WebRtcAudioCallEndpoint` admits the agents and `MapCarrierCalls` admits the phone calls. When no agent waits, the phone call gets a busy signal.

```bash
dotnet new web -o PhoneDesk
cd PhoneDesk
dotnet add package HPD-RealtimeMedia
dotnet add package HPD-RealtimeMedia.AspNetCore
dotnet add package HPD-Audio.Carriers.Twilio
```

Replace `Program.cs`:

```csharp
using HPD.Audio.Bridging;
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.WebRTC;
using HPD.Media.Rtp;
using HPD.RealtimeMedia;
using HPD.RealtimeMedia.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddWebRtcAudioCalls();
var app = builder.Build();

var agents = new Agents();
await using var calls = new AudioCallHost(HandleAsync, new AudioCallHostOptions
{
    HandlerFailed = (call, error) => app.Logger.LogError(error, "Call {Id} failed", call.Id)
});

// Agents' browser calls play through a jitter buffer, which smooths audio the bridge relays.
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc with
{
    JitterBuffer = new RtpJitterBufferOptions()
});

app.UseWebSockets();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapWebRtcAudioCalls(webrtc); // agents call POST, PATCH, and DELETE /offer
app.MapCarrierCalls(calls, "/phone", carriers =>
{
    carriers.PublicBaseUrl = Environment.GetEnvironmentVariable("PUBLIC_URL");
    carriers.AddTwilio(new()
    {
        AccountSid = Environment.GetEnvironmentVariable("TWILIO_ACCOUNT_SID")!,
        AuthToken = Environment.GetEnvironmentVariable("TWILIO_AUTH_TOKEN")!
    });

    // Refuse a phone call with a busy signal when no agent is waiting.
    carriers.Answer = (incoming, _) => ValueTask.FromResult(agents.AnyWaiting
        ? CarrierAnswer.Connect()
        : CarrierAnswer.Reject(CarrierRejectReason.Busy));
});
app.Run();

async Task HandleAsync(AudioCall call, CancellationToken ct)
{
    if (call is CarrierAudioCall phone)
    {
        if (agents.Take() is not { } agent)
        {
            return; // The agent left after the webhook: returning hangs up the phone call.
        }

        Console.WriteLine($"Bridging {phone.Info.From} to an agent");
        var options = new AudioBridgeOptions
        {
            DtmfReceived = (from, key) => Console.WriteLine($"{from.Id} pressed {DtmfDigits.ToChar(key.Digit)}")
        };

        // Returns when either side hangs up, after the bridge hung up the other.
        await AudioBridge.RunAsync(phone, agent, options);
        Console.WriteLine($"Bridge ended: phone {phone.End}, agent {agent.End}");
        return;
    }

    // A browser agent waits until a phone call takes it.
    try
    {
        await call.WaitForConnectedAsync(ct);
    }
    catch (AudioCallException exception)
    {
        Console.WriteLine($"Agent not connected: {exception.Reason}");
        return;
    }

    agents.Add(call);
    try
    {
        await call.WaitForEndAsync();
    }
    finally
    {
        agents.Remove(call);
    }
}

// Browser agents waiting for a phone call, first come first served.
sealed class Agents
{
    private readonly Lock gate = new();
    private readonly List<AudioCall> waiting = [];

    public bool AnyWaiting
    {
        get { lock (gate) return waiting.Count > 0; }
    }

    public void Add(AudioCall agent)
    {
        lock (gate) waiting.Add(agent);
    }

    public void Remove(AudioCall agent)
    {
        lock (gate) waiting.Remove(agent);
    }

    public AudioCall? Take()
    {
        lock (gate)
        {
            if (waiting.Count == 0)
            {
                return null;
            }

            AudioCall agent = waiting[0];
            waiting.RemoveAt(0);
            return agent;
        }
    }
}
```

For the agent's page, use `wwwroot/index.html` from [Answer A Browser Call](/getting-started/answer-a-browser-call#write-the-page). For the tunnel, the variables, and the number's webhook, follow [Answer A Phone Call](/getting-started/answer-a-phone-call).

Open the page in Chrome with headphones and click **Call**. Then call the Twilio number. The phone and the browser hear each other. Keys pressed on the phone print on the server. Hang up either side and the other ends too.

Each handler owns its call: the host ends a call when its handler returns. The agent's handler waits for its call to end, and the phone call's handler runs the bridge. When the phone caller hangs up, the bridge hangs up the agent's call, and the agent's handler returns.

## What The Bridge Converts

Each direction converts the audio from one leg's `InboundAudio` format to the other leg's `OutboundAudio` format:

- **Channels.** Stereo becomes mono by averaging the two channels. Mono becomes stereo by copying the channel to both.
- **Rate.** A streaming resampler changes the rate, and its output is regrouped into 20 ms frames. It runs on the side with fewer channels, so stereo is mixed down before resampling and mono is resampled before it is copied to stereo.
- **Same format.** Frames pass through unchanged.

Both legs must carry 16-bit PCM, mono or stereo, at 8, 16, 24, 32, 44.1, or 48 kHz. Every call kind in these packages does.

## How A Bridge Starts And Ends

`AudioBridge.Start(first, second, options)` checks the legs and returns the running bridge at once. In the background, the bridge:

1. waits for both legs to connect;
2. clears both legs' outbound queues, so neither hears audio written before the bridge;
3. forwards audio and DTMF in both directions.

The bridge stops when either leg ends, or fails to connect. It sets `EndedBy` to that leg and, with `HangUpTogether` (the default), hangs up the other leg with `AudioCallEnd.HungUp`. For a phone leg, hanging up ends the call through the carrier's REST API. `Completion` then completes.

`AudioBridge.RunAsync(first, second, options, cancellationToken)` starts a bridge and waits for `Completion`. Canceling its token stops the bridge as `StopAsync` does and throws `OperationCanceledException`, unless a leg had already ended.

## Stop Bridging Without Hanging Up

`StopAsync` detaches the bridge and leaves both legs running: neither is hung up, and their audio stays open. `DisposeAsync` does the same. Use it to move a caller elsewhere, such as to another agent or to your own audio code:

```csharp
using HPD.Audio.Bridging;
using HPD.Audio.Calls;

static class Transfer
{
    // Bridges the caller to the first agent for up to five minutes, then hands the caller back.
    public static async Task<bool> TalkThenTakeBackAsync(AudioCall caller, AudioCall agent, CancellationToken ct)
    {
        AudioBridge bridge = AudioBridge.Start(caller, agent);
        await Task.WhenAny(bridge.Completion, Task.Delay(TimeSpan.FromMinutes(5), ct));
        await bridge.StopAsync();
        return bridge.EndedBy is null; // true: both legs still run, and the caller is yours again
    }
}
```

`EndedBy` is null after `StopAsync` stopped the bridge, and names the leg that ended otherwise. A leg that had already ended when you called `StopAsync` still ends the bridge as usual, hanging up the other leg.

The bridge never completes or disposes a leg's audio endpoints. After `StopAsync`, you can read and write both legs, or bridge one of them again.

## DTMF Through A Bridge

`AudioBridgeOptions.Dtmf` decides what happens to the keys one leg receives:

| Value | Effect |
| --- | --- |
| `ForwardWhenSupported` (default) | Sends each digit to the other leg with `SendDtmfAsync` when that leg's `CanSendDtmf` is true. Otherwise, or when sending fails because the other leg is not connected, `DtmfReceived` gets it. |
| `Drop` | Never sends digits to the other leg. `DtmfReceived` still gets each one. |

Every call kind in these packages can send digits with its default options, so digits cross the bridge: a caller's key reaches a browser as an RFC 4733 event, and a browser's key reaches a caller as tones in the audio. A digit keeps its received duration, clamped to 40 ms to 5 s; a carrier digit, which has none, is sent as a 100 ms tone. A leg whose `CanSendDtmf` is false, such as an Opus browser call that negotiated no telephone-event, leaves its digits to `DtmfReceived`. A carrier leg with `DetectInBandDtmf` can deliver a key twice to the far side, as audio and as a forwarded digit; see [DTMF](/guides/dtmf#digits-through-a-bridge). `DtmfReceived` runs on the bridge's DTMF loop with the leg that received the digit. An exception it throws stops the bridge and faults `Completion`, so keep it short and catch your own errors.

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

- **A leg with `InboundAudioSink`.** The bridge reads `InboundAudio`, which is null when the call's options set `InboundAudioSink`. `Start` throws `ArgumentException` for such a leg, for a leg without `OutboundAudio`, and for the same call passed twice.
- **Reading a bridged leg yourself.** The bridge is the reader of both legs' `InboundAudio`. Another reader takes frames from the bridge. To record or analyze a bridged call, read from your own copy, or stop the bridge first.
- **Returning from the handler too early.** The host ends a call when its handler returns. A handler that starts a bridge and returns hangs up its own leg; await `Completion` or `RunAsync`, or wait for the call to end.
- **A `PlayoutLead` near `MaxQueuedLatency`.** A carrier call keeps its queue near `PlayoutLead` plus the frame in flight while audio waits. If that comes close to the guard's limit, the bridge drops audio meant for the phone. The defaults (100 ms lead, 200 ms limit) leave room; raise `MaxQueuedLatency` when you raise the lead.
- **Interrupting a person.** The bridge has no barge-in: two people talk over each other as on any phone call. `ClearOutboundAudioAsync` is for a voice agent that should stop speaking.

## Next

- [AudioBridge](/reference/audio-bridge): every member and exception.
- [Answer A Phone Call](/getting-started/answer-a-phone-call): the phone side on its own.
- [Multiple Endpoints](/guides/multiple-endpoints): one host behind several front ends.
- [Call Quality](/guides/call-quality#smooth-playout): the jitter buffer the agents' calls use.
