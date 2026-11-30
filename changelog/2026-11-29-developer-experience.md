# Developer Experience

On 2026-11-29 HPD-RealtimeMedia gave every route one way to build a calling app: a handler registered once with `AddAudioCalls`, browser, carrier, and SIP routes added from configuration, one `IAudioCallDialer` to place calls, `From`, `To`, and `Route` on every call, audio helpers, playback progress, and logs, metrics, traces, and health checks with no extra code. This entry lists what changed, what was added, and how to move code across. It is for developers upgrading code written against the [SIP Calls](/changelog/2026-11-29-sip-calls) release.

## Why It Changed

**Three routes, three ways to set them up.** A WebRTC endpoint was created and mapped by hand and never disposed at shutdown, carriers were mapped with `MapCarrierCalls`, and SIP needed `AddSipEndpoint` plus a host singleton registered by hand. A handler that needed services captured them in a closure. `AddAudioCalls` now registers one handler, with a dependency injection scope per call, and every route joins it from the builder; one hosted service starts and stops them all.

**Every handler began the same way.** Each waited for the call to connect inside a try/catch, then read `InboundAudio!` with null-forgiveness. The handler now starts once the call connects, and the audio endpoints are never null.

**Placing a call was different on every route.** SIP returned the call, while Twilio returned a `CallSid` and the answered call arrived later, to be matched by id; a busy or unanswered Twilio call reached only a status callback. Both routes now return an admitted call, and busy and unanswered calls fail with `RemoteBusy` and `NoAnswer` on every route.

**No common identity, no diagnostics.** A handler cast to each call kind to learn who called, and the library wrote only `System.Diagnostics.Trace` messages that ASP.NET Core never shows. Calls now carry `From`, `To`, and `Route`, and the library reports through `ILogger`, a `Meter`, an `ActivitySource`, and health checks.

**Admission held a lock across call creation.** One WebRTC call gathering candidates for up to 5 s delayed every other admission on every route. The host now reserves the call's slot under its lock and creates the call outside it.

## Breaking Changes

| Before | After |
| --- | --- |
| The host started a handler as soon as it admitted the call | `AudioCallHostOptions.HandlerStart` defaults to `Connected`: the handler starts once the call connects, and a call that fails or is hung up first never runs it (it is logged, counted, and passed to the new `CallEnded`). Set `HandlerStart = AudioCallHandlerStart.Admitted` for the earlier behavior. |
| `SipCallDecision.Ring` worked with any host | Ringing needs `HandlerStart = Admitted`, since only a running handler can answer the call. Under `Connected`, a `Ring` decision is refused with 500 `Ringing Needs HandlerStart Admitted` and logged at Error (event 3060). |
| `AddSipEndpoint` in `HPD-RealtimeMedia.AspNetCore` | Removed. Use `AddAudioCalls(...).AddSip(section)` or `.AddSip(services => options)` from `HPD-RealtimeMedia.Hosting`. |
| `MapWebRtcAudioCalls(endpoint, pattern)`, `AddWebRtcAudioCalls()`, `AddWebRtcAudioCallOpenApi(documentName)` | Removed. Use `AddAudioCalls(...).AddWebRtc(options => options with { OpenApi = true })` and `app.MapAudioCalls()`. `WebRtcAudioCallEndpoint` stays public for other web frameworks. |
| `MapCarrierCalls(host, pattern, configure)` and `MapCarrierCalls(endpoint, pattern)` | Removed. Use `AddAudioCalls(...).AddTwilio(section)` or `.AddCarriers(...)` and `app.MapAudioCalls()`. `CarrierCallEndpoint` stays public for other web frameworks. |
| `AudioCall.InboundAudio` and `OutboundAudio` were nullable | Both are non-null. A direction the call does not carry has a completed endpoint; `CanReceiveAudio` and `CanSendAudio` say which work. A call created with `InboundAudioSink` has a completed `InboundAudio`. |
| `ClearOutboundAudioAsync` returned `ValueTask` | It returns `ValueTask<AudioPlaybackClear>`: where playback was cut and how much audio was discarded. |
| `TwilioCarrier.DialAsync` returned `TwilioOutboundCall(CallSid, Status)` | It returns the admitted `CarrierAudioCall`, connecting, with `Id` the `CallSid`. `TwilioOutboundCall` is removed. The status callback fails an unanswered call with `RemoteBusy` (`busy`), `NoAnswer` (`no-answer`), `Unreachable` (`failed`), or `Declined` (`canceled`). |
| `TwilioDialRequest.WebhookUrl` (required), `StatusCallbackUrl`, `RingTimeout`, `From` (required) | `WebhookUrl` and `StatusCallbackUrl` are removed: the carrier's endpoint supplies the webhook and the status callback. `RingTimeout` is `RingingTimeout`. `From` is optional, defaulting to `TwilioCarrierOptions.CallerId`. |
| `SipPhoneNumber` and `SipNumberFormat` in `HPD.Audio.Sip` | `PhoneNumber` and `PhoneNumberFormat` in `HPD.Audio.Calls`, used by SIP and carriers. `SipPhoneNumber.TryFromUri(uri, out number)` is `uri.TryGetPhoneNumber(out number)` (`SipUriPhoneNumbers`). |
| `AudioCallHostOptions` and `TwilioCarrierOptions` were classes | Both are `sealed record`s, set with `with`. Hosting's `configure` callbacks are `Func<T, T>` over the option records. |
| `AudioCallHost.AdmitAsync(id, create, cancellationToken)` | `AdmitAsync(id, route, create, cancellationToken)`; the route names the call's route in the refusal metric and log when the host is full. |
| `protected AudioCall(id, direction, options)`, `protected RtpAudioCall(id, direction, options)` | Both take an `AudioCallIdentity` after the direction. |
| `WebRtcAudioCallEndpoint.HandleOfferAsync(request, cancellationToken)` | `HandleOfferAsync(request, caller, cancellationToken)`, with `caller` an optional `AudioCallParty`. A call that passed the token second names it: `cancellationToken: token`. |
| `WebRtcAudioCall.AnswerAsync(offerSdp, options, id, cancellationToken)`, `OfferAsync(options, id, cancellationToken)` | Both take optional `from` and `to` parties before the token. |
| `CarrierCallInfo.StreamId` was required | It is `string?`: a dialed call has no stream until it is answered. |
| A handler that threw was reported with `Trace.TraceError` | It is logged at Error through the host's logger (category `HPD.Audio.Calls.AudioCallHost`, event 1004) unless `HandlerFailed` is set. |

The signaling contract stays `2.3.0` and the served OpenAPI document is unchanged, so clients need no update.

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `AddAudioCalls`, `IAudioCallsBuilder`, `IAudioCallFrontEnd`, `AddFrontEnd`, `AddSip`, `AddHealthChecks().AddAudioCalls()`, `SipSettings` | `HPD-RealtimeMedia.Hosting` (new) | One handler for every call with a scope per call, SIP endpoints from configuration, start and stop with the app, the app's `IAudioCallDialer`, and health checks. Needs no web server. See [Hosting Extensions](/reference/hosting-extensions). |
| `AddWebRtc`, `AddTwilio`, `AddCarriers`, `MapAudioCalls`, `WebRtcRouteOptions`, `AudioCallRoutes`, `TwilioSettings`, `WebRtcSettings` | `HPD-RealtimeMedia.AspNetCore` | Browser and carrier routes on the same builder, configuration binding with errors that name the key, and caller identity from the request (`IdentifyCaller`). |
| `AudioCall.From`, `To`, `Route`, `AudioCallParty`, `AudioCallIdentity`, `SetupActivityContext` | `HPD-Audio.Calls` | Who a call is from and to, and its route, on every call kind. See [Call Identity](/guides/call-identity). |
| `AudioCallHandlerStart`, `AudioCallHostOptions.HandlerStart`, `CallEnded`, `LoggerFactory`, `MeterFactory`, `TimeProvider`, `IAudioCallHandler`, `AudioCallHost.HandlerStart`, `IsDisposed` | `HPD-Audio.Calls` | When handlers start, a callback for every closed call, diagnostics, handler types, and a handler factory with a scope per call. |
| `ReadAudioAsync`, `PlayAsync`, `CanReceiveAudio`, `CanSendAudio` | `HPD-Audio.Calls` | Read the caller's audio as an async stream; play a source or samples paced, resampled, and mixed to the call's format. See [Play Audio](/guides/play-audio). |
| `AudioCall.Playback`, `AudioCallPlayback`, `AudioPlaybackMark`, `AudioPlaybackClear`, `AudioPlaybackResult`, `AudioPlaybackEvent` | `HPD-Audio.Calls` | What the listener has heard: played and queued time, marks, events, and the cut of a clear, confirmed by carrier marks or measured at send time on RTP. See [Playback Progress](/guides/playback-progress). |
| `IAudioCallDialer`, `AudioCallDialRequest` | `HPD-Audio.Calls` | Place a call the same way on SIP and Twilio. See [IAudioCallDialer](/reference/audio-call-dialer). |
| `PhoneNumber`, `PhoneNumberFormat` | `HPD-Audio.Calls` | E.164 parsing and formatting for every route. |
| `AudioCallDiagnostics`, `AudioCallMetrics`, `AudioCallRefusalReasons` | `HPD-Audio.Calls` | The `HPD.RealtimeMedia` meter and activity source and the call instruments. See [Metrics And Events](/reference/metrics-and-events). |
| `AudioSources.Tone`, `AudioSources.Silence`, `WavAudioSource` | `HPD-Audio.Primitives` | Tone, silence, and PCM WAV files as audio sources. |
| `SipEndpointOptions.Name`, `PublicAddress`, `LoggerFactory`, `MeterFactory`, `LogCallerIdentity`, `SipListenerOptions.Many`, `SipEndpoint` as `IAudioCallDialer` | `HPD-Audio.Sip`, `HPD-Media.Sip` | One public address for signaling and media, listener shorthand, startup warnings (events 3050-3054), and dialing on `sip:{trunk}` routes. |
| `SipTrunkPresets`, `TwilioSipEdge`, `TelnyxRegion` | `HPD-Audio.Sip` | Trunks for Twilio Elastic SIP Trunking and Telnyx from the providers' published facts. No call through either is verified. |
| `TwilioCarrier` as `IAudioCallDialer`, `DefaultRingingTimeout`, `TwilioDialRequest.DigitsAfterAnswer`, `ReportProgress`, `TwilioCarrierOptions.CallerId`, `LoggerFactory` | `HPD-Audio.Carriers.Twilio` | Dialing on the `twilio` route. A real Twilio call is not verified. |
| `Carrier.DialCoreAsync`, `EndDialedCall`, `Endpoint`, `MediaFormat`, `CarrierDialRequest`, `CarrierCallEndpointOptions.Path`, `LoggerFactory`, `MeterFactory`, `LogCallerIdentity`, `RequestUrlIsPublic` | `HPD-Audio.Carriers` | Dialed calls for provider packages, and carrier diagnostics with startup warnings (events 4001 and 4002). |
| `LoggerFactory` on `WebRtcAudioCallOptions`, `RtpAudioSessionOptions`, `SipStackOptions` | `HPD-Audio.WebRTC`, `HPD-Audio.Rtp`, `HPD-Media.Sip` | Logs with stable event ids from every layer. |

`HPD-RealtimeMedia` references `HPD-Audio.Carriers` and `HPD-Audio.Carriers.Twilio`, `HPD-RealtimeMedia.AspNetCore` references `HPD-RealtimeMedia.Hosting` and `HPD-RealtimeMedia`, `HPD-Audio.Calls` references `HPD-Audio.Resampling`, and the core packages reference `Microsoft.Extensions.Logging.Abstractions`.

## Move Code Across

**An ASP.NET Core app.** Replace the host, the endpoints, and their mapping with the builder. The handler drops `WaitForConnectedAsync` and the null-forgiveness, and host options become a `configure` callback:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
    {
        await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
        {
            call.OutboundAudio.TryWrite(frame);
        }
    },
    options => options with { MaxCalls = 20 })
    .AddWebRtc(options => options with { OpenApi = true })
    .AddTwilio(builder.Configuration.GetSection("Twilio"));

var app = builder.Build();
app.UseWebSockets();
app.MapAudioCalls(); // replaces MapWebRtcAudioCalls and MapCarrierCalls
app.MapOpenApi();
app.Run();
```

`PublicBaseUrl`, `AccountSid`, and `AuthToken` move into the `Twilio` section; see [Configuration](/guides/configuration). `HandlerFailed = ... app.Logger ...` can go: the host logs handler faults itself.

**A SIP service.** Replace `AddSipEndpoint` and the host singleton with `AddAudioCalls(...).AddSip(...)`. Options built in code move into the factory overload; listeners, trunks, and media can move into configuration. On the generic host, use `HPD-RealtimeMedia.Hosting`; see [Generic Host](/guides/generic-host).

**A handler that rings SIP calls, starts early media, or bridges before the second leg answers.** Opt in to the earlier start:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
    {
        if (call is SipAudioCall { Direction: AudioCallDirection.Inbound } sip)
        {
            await sip.AnswerAsync(ct);
        }

        await call.WaitForConnectedAsync(ct);
        await call.WaitForEndAsync(ct);
    },
    options => options with { HandlerStart = AudioCallHandlerStart.Admitted })
    .AddSip(builder.Configuration.GetSection("Sip"), sip => sip with
    {
        IncomingCall = (incoming, ct) => ValueTask.FromResult(SipCallDecision.Ring)
    });
builder.Build().Run();
```

**Code that dials through Twilio.** Drop `WebhookUrl` and `StatusCallbackUrl`, rename `RingTimeout` to `RingingTimeout`, and hold the returned call instead of matching it by `CallSid` in the handler. A lobby that paired calls is no longer needed:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Carriers;
using HPD.Audio.Carriers.Twilio;

public static class Dialing
{
    public static async Task<string> DialAsync(TwilioCarrier twilio, string number, CancellationToken ct)
    {
        CarrierAudioCall call = await twilio.DialAsync(new TwilioDialRequest { To = number, RingingTimeout = TimeSpan.FromSeconds(30) }, ct);
        try
        {
            await call.WaitForConnectedAsync(ct);
            return "answered";
        }
        catch (AudioCallException) when (call.Failure is AudioCallFailure.RemoteBusy or AudioCallFailure.NoAnswer)
        {
            return call.Failure == AudioCallFailure.RemoteBusy ? "busy" : "no answer";
        }
    }
}
```

To place calls the same way on SIP too, resolve `IAudioCallDialer` instead.

**Code that reads `InboundAudio` or `OutboundAudio`.** Remove `!` and null checks. Where a call might carry one direction only, check `CanReceiveAudio` or `CanSendAudio`. A read loop can become `await foreach (AudioFrame frame in call.ReadAudioAsync(ct))`.

**Code that clears outbound audio.** `await call.ClearOutboundAudioAsync()` keeps compiling; read the result for the cut: `AudioPlaybackClear cut = await call.ClearOutboundAudioAsync();`.

**Code that names `SipPhoneNumber` or `SipNumberFormat`.** Replace them with `PhoneNumber` and `PhoneNumberFormat` and add `using HPD.Audio.Calls;`. The members are the same, except `TryFromUri`, which is the `TryGetPhoneNumber` extension on `SipUri`.

**A custom front end or call kind.** Pass the route to `AdmitAsync`, and an `AudioCallIdentity` to the base constructor: `base(id, direction, new AudioCallIdentity("myroute"), options)`.

**Host options or Twilio options built with object initializers.** `new AudioCallHostOptions { MaxCalls = 1 }` keeps compiling; code that changed a property after creation uses `with`.

## Next

- [ASP.NET Core](/guides/aspnet-core): the builder and `MapAudioCalls`.
- [Generic Host](/guides/generic-host): SIP routes without a web server.
- [Observability](/guides/observability): logs, metrics, traces, and health checks.
- [Changelog](/changelog/): every release.
