# Bridge Calls

This guide connects two calls so each party hears the other, with `AudioBridge`: an agent in a browser to a phone number the server dials, or any two calls of any kind. It covers how a bridge starts and ends, what happens to DTMF, and how to stop bridging without hanging up. It is for developers building call centers, click-to-call, and anything else that joins two calls.

## When To Use This

Use `AudioBridge` when two calls on your server should talk to each other: a phone caller and an agent in a browser, two browser callers, or two phone calls. The bridge reads each call's `InboundAudio` and writes it to the other call's `OutboundAudio`, converting the sample rate and channel count on the way; [Bridge Audio And Latency](/guides/bridge-audio-and-latency) explains the conversion, the latency guard, and the options. To process the audio in between, such as for a voice agent, read and write the calls yourself instead, as [Resample Audio](/guides/resample-audio) shows.

`AudioBridge` is in the `HPD-Audio.Bridging` package, namespace `HPD.Audio.Bridging`. `HPD-RealtimeMedia` references it.

## Connect A Browser Agent To A Phone

This server lets an agent in Chrome call a customer: when the agent's browser call connects, the server dials the customer's number through Twilio and bridges the two calls.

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
using HPD.Audio.WebRTC;
using HPD.Media.Rtp;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls<Desk>()
    // Agents' browser calls play through a jitter buffer, which smooths audio the bridge relays.
    .AddWebRtc(options => options with { Calls = options.Calls with { JitterBuffer = new RtpJitterBufferOptions() } })
    .AddTwilio(builder.Configuration.GetSection("Twilio"));

var app = builder.Build();
app.UseWebSockets();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapAudioCalls(); // agents call POST, PATCH, and DELETE /offer; Twilio uses /phone/twilio
app.Run();

sealed class Desk(IAudioCallDialer dialer, IConfiguration configuration) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        if (call.Route != WebRtcAudioCall.RouteName)
        {
            // The phone leg this desk dialed: keep it until the bridge ends it.
            await call.WaitForEndAsync(ct);
            return;
        }

        // An agent called in from the browser: dial the customer and connect the two.
        AudioCall phone = await dialer.DialAsync(new AudioCallDialRequest { To = configuration["Desk:CustomerNumber"]! }, ct);
        var options = new AudioBridgeOptions
        {
            DtmfReceived = (from, key) => Console.WriteLine($"{from.Id} pressed {DtmfDigits.ToChar(key.Digit)}")
        };

        // Returns when either side hangs up or the phone is not answered, after the bridge hung up the other.
        await AudioBridge.RunAsync(call, phone, options);
        Console.WriteLine($"Bridge ended: agent {call.End}, phone {phone.End} {phone.Failure}");
    }
}
```

Configure `Twilio` as in [Place A Phone Call](/getting-started/place-a-phone-call), with a `CallerId`, and put the number to dial in `Desk:CustomerNumber`. For the agent's page, use `wwwroot/index.html` from [Answer A Browser Call](/getting-started/answer-a-browser-call#write-the-page).

Open the page in Chrome with headphones and click **Call**. The customer's phone rings; when they answer, the two hear each other. Keys pressed on the phone print on the server. Hang up either side and the other ends too. When the phone is busy or nobody answers, the bridge ends the agent's call, and the server prints the phone's failure, such as `Failed NoAnswer`.

**One handler runs both legs.** `Desk` is resolved per call. The agent's browser call arrives on the route `webrtc` and runs the bridge. The phone call the desk dialed reaches the same handler when the customer answers, on the route `twilio`; its handler only waits, because the host ends a call when its handler returns.

**No lobby is needed.** `DialAsync` returns the phone call at once, still connecting, so the agent's handler holds both legs. The bridge waits for the phone to answer.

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

## Pitfalls

- **A leg with `InboundAudioSink`.** The bridge reads `InboundAudio`, which a call whose options set `InboundAudioSink` does not deliver. `Start` throws `ArgumentException` for such a leg, and for the same call passed twice.
- **Reading a bridged leg yourself.** The bridge is the reader of both legs' `InboundAudio`. Another reader takes frames from the bridge. To record or analyze a bridged call, stop the bridge first.
- **Returning from the handler too early.** A handler that starts a bridge and returns hangs up its own leg; await `Completion` or `RunAsync`, or wait for the call to end, as the phone leg's handler does.
- **Dialing fails.** `DialAsync` throws when the call cannot be placed, such as a refused number or a full host. The agent's handler then fails, and its call ends with `HandlerFaulted`. Catch the exception to tell the agent instead.
- **Interrupting a person.** The bridge has no barge-in: two people talk over each other as on any phone call. `ClearOutboundAudioAsync` is for a voice agent that should stop speaking.

## Next

- [Bridge Audio And Latency](/guides/bridge-audio-and-latency): conversion, the latency guard, options, and statistics.
- [AudioBridge](/reference/audio-bridge): every member and exception.
- [Place A Phone Call](/getting-started/place-a-phone-call): the dialer on its own.
