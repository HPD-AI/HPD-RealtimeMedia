# DTMF

This guide reads and sends telephone keypad digits (DTMF) on every kind of call: browser calls, phone calls through a carrier, SIP calls, and bridges. It is for developers building menus, PIN entry, or anything else driven by keys.

## When To Use This

Every `AudioCall` has the same three DTMF members: `ReadDtmfAsync` yields the digits the peer sends, `SendDtmfAsync` sends digits, and `CanSendDtmf` says whether sending works now. Code written against them runs on any call kind. What differs is how the digits travel:

| Call kind | Digits received | Digits sent |
| --- | --- | --- |
| [`WebRtcAudioCall`](/reference/webrtc-audio-call) | RFC 4733 telephone events (`DtmfSource.Rfc4733`), with a duration | RFC 4733 telephone events; in-band tones on G.711 when no telephone-event is negotiated |
| [`SipAudioCall`](/reference/sip-audio-call) | RFC 4733 events, and SIP INFO (`DtmfSource.SipInfo`, `dtmf-relay` and `dtmf` bodies); the same key both ways within 150 ms is delivered once | RFC 4733 telephone events, on payload type 101 by default |
| [`CarrierAudioCall`](/reference/carrier-audio-call) | The carrier's own digit events (`DtmfSource.Carrier`), without a duration | Dual tones in the outbound audio (`SendDtmfAsTones`, on by default) |
| [`LiveKitAudioCall`](/reference/livekit#livekitaudiocall) with a phone participant | LiveKit SIP's `sip_dtmf` data packets (`DtmfSource.DataChannel`), without a duration | One `sip_dtmf` packet per digit, which LiveKit SIP plays to the phone as an RFC 4733 event |

`DtmfSource.DataChannel` marks a digit that arrived as a message on the media service's data channel. A LiveKit room carries no RFC 4733 events, so its calls exchange digits only with phone participants that LiveKit SIP bridges into the room, and only while the room carries data (the default). [Phone Calls Through LiveKit SIP](/guides/livekit-sip#dtmf) covers them.

Any call kind that decodes audio can also find digits sent as tones in the audio, with `DetectInBandDtmf` (`DtmfSource.InBand`). [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp) covers in-band detection, the tone generator and detector on their own, digits on a raw RTP session, and every option.

## Read And Send Digits

This server prints every key the browser sends and answers `#` with three digits of its own. The handler is the same for every route:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // Ends when the call closes.
    await foreach (DtmfEvent key in call.ReadDtmfAsync())
    {
        Console.WriteLine($"{DtmfDigits.ToChar(key.Digit)} ({key.Source}, {key.Duration?.TotalMilliseconds} ms)");
        if (key.Digit == DtmfDigit.Pound && call.CanSendDtmf)
        {
            await call.SendDtmfAsync("123", TimeSpan.FromMilliseconds(120), ct);
        }
    }
})
.AddWebRtc();

var app = builder.Build();
app.MapAudioCalls();
app.Run();
```

A received RFC 4733 digit is published once, when its end packet arrives or its end timeout passes, with the time the event started and its total duration. `SendDtmfAsync` returns after the last end packet of the last digit is sent. It takes a tone length from 40 ms to 5 s, 100 ms when null. Each `ReadDtmfAsync` reader holds up to 64 digits and drops the oldest beyond that.

WebRTC calls offer RFC 4733 telephone events with Chrome's payload type numbers: `telephone-event/48000` on 110 beside Opus, and `telephone-event/8000` on 126 beside PCMU and PCMA, each with `a=fmtp:... 0-15`. An answer keeps only the event types whose clock rate matches a chosen codec. Chrome's `RTCDTMFSender` sends on that payload type, and Chrome plays received events.

`CanSendDtmf` on an RTP call (WebRTC or SIP) is true while the call's session sends and either a telephone-event payload type is negotiated, or `RtpDtmfOptions.Mode` allows in-band tones and the sending codec is G.711 or L16. It is false on an Opus call that negotiated no telephone-event, on a call that only receives, and before the call connects. On a `LiveKitAudioCall` it is true when the participant is a phone participant and the room carries data, and false for every other participant.

## Send Digits From The Browser

The TypeScript client's `sendDtmf(tones, durationMs = 100, gapMs = 70)` plays digits through the browser's `RTCDTMFSender`, and the server reads them with `ReadDtmfAsync`:

```ts
import { RealtimeAudioCall, RealtimeMediaError } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({ endpoint: '/offer' });
try {
  await call.sendDtmf('1234#');      // resolves after the browser played the last tone
  await call.sendDtmf('9', 200, 100); // a 200 ms tone, 100 ms gap
} catch (error) {
  if (error instanceof RealtimeMediaError && error.reason === 'dtmf_unavailable') {
    console.log('this call cannot send DTMF now');
  } else {
    throw error;
  }
}

export {};
```

`tones` takes `0` to `9`, `*`, `#`, `A` to `D`, and `,` for a two-second pause. `durationMs` is 40 to 6000 and `gapMs` at least 30; other values throw `RangeError`. The call throws `RealtimeMediaError` with reason `dtmf_unavailable` when it is closed, only receives, or the browser negotiated no telephone-event. Chrome rounds each tone up to whole 20 ms packets, so the server reports a 100 ms tone as 120 ms.

## Send Digits On A Phone Call

A carrier media stream carries no digit events toward the caller, so a `CarrierAudioCall` sends each digit as an ITU-T Q.23 dual tone in its outbound audio. `CanSendDtmf` is `CarrierAudioCallOptions.SendDtmfAsTones`, true by default.

The tones queue whole behind the audio already written, so they keep its order, and audio written meanwhile goes before or after a digit, never inside it. Call `ClearOutboundAudioAsync` first to send them at once. This server does that on `0`, and turns on in-band detection for callers whose phones send tones only, through `AddCarriers`:

```csharp
using HPD.Audio.Calls;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (DtmfEvent key in call.ReadDtmfAsync())
    {
        if (key.Digit == DtmfDigit.Zero)
        {
            await call.ClearOutboundAudioAsync(ct);               // drop queued speech
            await call.SendDtmfAsync("0", cancellationToken: ct); // the caller hears the 0 tone
        }
    }
})
.AddTwilio(builder.Configuration.GetSection("Twilio"))
.AddCarriers(carriers => carriers.Call = carriers.Call with { DetectInBandDtmf = true });

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls();
app.Run();
```

Cancellation stops before the next digit, never inside one, so no tone is cut short. Two senders' digits do not interleave. A digit sent while the call ends throws `AudioCallException` with `InvalidState`. The tones count on the call's [playback timeline](/guides/playback-progress), since they are audio; RFC 4733 events on an RTP call do not.

## Digits Through A Bridge

[`AudioBridge`](/guides/bridge-calls#dtmf-through-a-bridge) forwards each digit one leg receives to the other leg with `SendDtmfAsync` when that leg's `CanSendDtmf` is true. Browser to phone, phone to browser, and phone to phone bridges relay digits: an RFC 4733 digit from a browser reaches a caller as tones, and a caller's key reaches a browser as an RFC 4733 event.

Audio passes through a bridge as audio, so tones in one leg's audio reach the other leg whatever the bridge does with digits. When the receiving leg also turns those tones into a digit, the bridge forwards that digit too, and a DTMF-capable far leg gets the key twice: once as tones in its audio and once as a forwarded digit. A carrier leg with `DetectInBandDtmf` does exactly that with every key the caller sends as tones. Leave `DetectInBandDtmf` off on a bridged carrier leg unless the far side ignores tones in its audio, or set `AudioBridgeOptions.Dtmf` to `Drop` and handle digits in `DtmfReceived`.

## What Is Verified

- **Chrome** (Chromium 156, Opus call): `call.sendDtmf('1234#', 100, 70)` arrived as `1234#`, each digit `Rfc4733` with a 120 ms duration; the server's `SendDtmfAsync("9")` went out on payload type 110 and Chrome played it. No packets were lost during the digits. DTMF on a PCMU call has not been run in Chrome.
- **Asterisk 22.11.0 and FreeSWITCH 1.11.3**: RFC 4733 `1234#` both ways through SIP media, and INFO DTMF through SIP calls. See [Compatibility](/reference/compatibility#sip-equipment).
- **LiveKit SIP** (LiveKit server 1.13.11, LiveKit SIP v1.26.0, Asterisk 22 in Docker): keys Asterisk sent as RFC 4733 events (`159#A`) arrived at a dialed call once each, as `DataChannel`; the call's `SendDtmfAsync("1937*")` was read by the Asterisk dialplan as `1937*`.
- **Carriers and bridges**: against the test suite's fake Twilio, digits sent to a caller decode as the right tones in order, in-band detection is deduplicated against the carrier's events, and bridges relay digits between RTP and carrier legs. A real Twilio call is not verified.

## Pitfalls

### NotSupportedException From SendDtmfAsync

`CanSendDtmf` was false: an Opus call with `TelephoneEvents = false`, `Mode = Off`, a receive-only call, a carrier call with `SendDtmfAsTones = false`, or a LiveKit call with a participant that is not a phone, or in a room without data. Check `CanSendDtmf` before sending.

### Digits Arrive Late On A Phone Call

Tones queue behind the speech already written. Call `ClearOutboundAudioAsync` first when the digit must go now.

### A Digit Arrives Twice Through A Bridge

See [Digits Through A Bridge](#digits-through-a-bridge).

## Next

- [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp): in-band detection, tone timing, and every option.
- [Bridge Calls](/guides/bridge-calls): forwarding digits between two calls.
- [AudioCall](/reference/audio-call#senddtmfasync): the exact checks `SendDtmfAsync` runs.
