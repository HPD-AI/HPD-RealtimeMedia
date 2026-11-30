# SipEndpoint

Every public member of `SipEndpoint`, the SIP user agent that answers and places calls through trunks, and the types it uses: its options, the incoming-call decision, dial requests, transfer requests, authentication limits, statistics, logs and metrics, and the hosting registration. This page is for developers who run SIP calls and need the exact behavior behind them.

| Type | Kind | Namespace | Summary |
| --- | --- | --- | --- |
| `SipEndpoint` | sealed class | `HPD.Audio.Sip` | Listens for INVITEs, places calls, and runs every call through an `AudioCallHost`. |
| `SipEndpointOptions` | sealed record | `HPD.Audio.Sip` | Listeners, trunks, call options, and policies. |
| `SipIncomingCall` | sealed class | `HPD.Audio.Sip` | An incoming call before admission, as the decision hook sees it. |
| `SipCallDecision`, `SipCallDecisionKind` | sealed record, enum | `HPD.Audio.Sip` | `Answer`, `Ring`, `Reject`, or `Redirect`. |
| `SipDialRequest` | sealed record | `HPD.Audio.Sip` | An outbound call: target, trunk, caller ID, headers. |
| `SipTransferRequest` | sealed class | `HPD.Audio.Sip` | A transfer the peer asked for (an incoming REFER). |
| `SipAuthenticationLimits` | sealed record | `HPD.Audio.Sip` | Per-source limits on digest challenges and failures. |
| `SipEndpointStatistics` | sealed record | `HPD.Audio.Sip` | Authentication counters. |
| `SipAudioCallsBuilderExtensions` | static class | `Microsoft.Extensions.DependencyInjection` | `AddSip`. |

The `HPD.Audio.Sip` types are in the `HPD-Audio.Sip` package, which `HPD-RealtimeMedia` brings. `AddSip` is in `HPD-RealtimeMedia.Hosting`, which `HPD-RealtimeMedia.AspNetCore` brings. The trunk types are on [SIP Trunks](/reference/sip-trunks), the call on [SipAudioCall](/reference/sip-audio-call).

## SipEndpoint

```csharp
public sealed partial class SipEndpoint : IAsyncDisposable, IAudioCallDialer
```

| Member | Kind | Summary |
| --- | --- | --- |
| Constructor | | Validates the options and trunks. |
| `StartAsync` | method | Binds the listeners and starts the trunks' registrations. |
| `PlaceCallAsync` | method | Places an outbound call. |
| `DialAsync` | method | Places a call the same way as every other route (`IAudioCallDialer`). |
| `Routes` | property | The routes `DialAsync` places calls on. |
| `Name` | property | The endpoint's name in logs, metrics, and health checks. |
| `Stack` | property | The `SipStack` beneath the endpoint. |
| `Trunks` | property | A status snapshot per trunk. |
| `Statistics` | property | Authentication counters. |
| `DisposeAsync` | method | Ends the endpoint's calls, unregisters, and stops the stack. |

### Constructor

```csharp
public SipEndpoint(AudioCallHost host, SipEndpointOptions options)
```

`host` runs every call of the endpoint, incoming and outbound; several endpoints and other front ends may share it. Throws `ArgumentException` when an option or trunk is invalid, or when two trunks can match the same call with neither more specific (see [Matching](/reference/sip-trunks#matching)).

### StartAsync

```csharp
public ValueTask StartAsync(CancellationToken cancellationToken = default)
```

Starts the SIP stack on `Listeners`, starts taking INVITEs, and starts registering every trunk with a `Registration`. A registration that fails is retried with backoff and reported in `Trunks`; it never fails the start. It then logs a summary of the configuration and warns about configurations that break audio or expose the endpoint; see [Startup Warnings](#startup-warnings). Throws `InvalidOperationException` when already started, `ObjectDisposedException` after disposal, and `SocketException` when a listener cannot bind.

### Name

```csharp
public string Name { get; }
```

`SipEndpointOptions.Name`: the `endpoint` tag of the endpoint's metrics, the name in its logs, and the `sip-{name}` health check.

### Stack

```csharp
public SipStack Stack { get; }
```

The [`SipStack`](/reference/sip-stack), for what the endpoint does not cover: `MapRequest` for other methods, OPTIONS pings, statistics, and the bound listeners (`Stack.Listeners[0].BoundEndPoint`). The endpoint owns the stack's INVITE handler. Throws `InvalidOperationException` before `StartAsync`.

### Trunks

```csharp
public IReadOnlyList<SipTrunkStatus> Trunks { get; }
```

A snapshot of every trunk: its registration state and the status of its last failed registration, and its calls against its limits. See [SipTrunkStatus](/reference/sip-trunks#siptrunkstatus).

### Statistics

```csharp
public SipEndpointStatistics Statistics { get; }
```

A snapshot of the authentication counters. See [SipEndpointStatistics](#sipendpointstatistics).

### PlaceCallAsync

```csharp
public ValueTask<SipAudioCall> PlaceCallAsync(SipDialRequest request, CancellationToken cancellationToken = default)
```

Places a call: validates the request against its trunk, takes a slot of the trunk's limiter (a calls-per-second slot may wait up to the trunk's `CallsPerSecondWait`), binds the RTP port pair, admits the call to the host so the handler runs it with `Direction` `Outbound`, then sends the INVITE and returns the call. The token cancels only the wait for a calls-per-second slot.

The handler starts when the call connects, unless the host's `HandlerStart` is `Admitted`. Observe the outcome with `WaitForConnectedAsync`, which throws an `AudioCallException` with the mapped reason, or with the state feed; the exact SIP outcome is on `SipAudioCall.Termination`. [Place SIP Calls](/guides/sip-outbound-calls#outcomes) lists the mapping.

| Exception | When |
| --- | --- |
| `ArgumentException` | No target, a reserved header, malformed `DigitsAfterAnswer`, a caller ID the trunk does not list, an unknown trunk, or a number target with no trunk to route it. |
| `AudioCallException` with `Busy` | The trunk is at its concurrency limit, its next calls-per-second slot is further away than its wait, no RTP port pair is free, or the host is full. |
| `AudioCallException` with `InvalidState` | The call id is in use. |
| `AudioCallException` with `NotAcceptable` | The call requires SRTP over signaling that may not carry keys. |
| `InvalidOperationException` | The endpoint is not started. |
| `ObjectDisposedException` | The endpoint is disposed. |

The trunk is `request.Trunk`, else the endpoint's only trunk that can place calls (one with an `Outbound` or a `Registration` part). Without such a trunk, a `sip:` or `sips:` target is called directly, routed by RFC 3263 to its host, with a From at the first listener's `PublicHost` or its bound address. A registration trunk without an `Outbound` part sends through its registrar, with the registration's Service-Route and connection.

### Routes

```csharp
public IReadOnlyList<string> Routes { get; }
```

The routes `DialAsync` places calls on, in trunk order: `sip:` and the name of each trunk that can place calls (one with an `Outbound` or a `Registration` part), then `sip` for SIP URIs dialed without a trunk. `sip` is left out when the endpoint has exactly one trunk that can place calls, since `PlaceCallAsync` then sends every call through it. `SipAudioCall.RouteName(trunkName)` builds a route name.

### DialAsync

```csharp
public ValueTask<AudioCall> DialAsync(AudioCallDialRequest request, CancellationToken cancellationToken = default)
```

The [`IAudioCallDialer`](/reference/audio-call-dialer) of the endpoint. It places the call with `PlaceCallAsync` and returns the same `SipAudioCall`, admitted and connecting. `Route` picks the trunk: `sip:` and a trunk name places the call through that trunk, `sip` dials a SIP URI directly, and null picks the only route there is. `To`, `From`, `RingingTimeout`, `DigitsAfterAnswer`, and `Id` map to the same members of `SipDialRequest`.

`Parameters` become INVITE headers. A key that starts with `X-` (in any case) is the header name as it is; any other key gets the `X-` prefix, so `customerId` travels as `X-customerId`. The same parameters therefore work on carrier and SIP routes and never set a header the stack owns. Use `PlaceCallAsync` for other headers and for `AssertIdentity` and `Anonymous`.

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddSip(builder.Configuration.GetSection("Sip"));
using IHost app = builder.Build();
await app.StartAsync();

SipEndpoint sip = app.Services.GetRequiredKeyedService<SipEndpoint>("sip");
Console.WriteLine($"{sip.Name}: {string.Join(", ", sip.Routes)}");
AudioCall call = await sip.DialAsync(new AudioCallDialRequest
{
    To = "+15557654321",
    Route = "sip:telnyx",
    Parameters = new Dictionary<string, string> { ["customerId"] = "42" } // sent as X-customerId
});
await call.WaitForConnectedAsync();
await app.StopAsync();
```

An application with several routes resolves `IAudioCallDialer` instead, which picks the endpoint or carrier that serves `Route`.

| Exception | When |
| --- | --- |
| `ArgumentException` | The route is not one of `Routes`, no route is named while several can dial, a parameter is not a valid header name, two parameters name the same header, or the request is invalid for `PlaceCallAsync`. |
| `AudioCallException` | The call is refused before anything is sent, as with `PlaceCallAsync`. |
| `InvalidOperationException` | The endpoint is not started. |
| `ObjectDisposedException` | The endpoint is disposed. |

### DisposeAsync

```csharp
public ValueTask DisposeAsync()
```

Stops the endpoint: new INVITEs get 503 with `Retry-After: 5`, the endpoint's own calls end with `AudioCallEnd.HostStopped` (BYE with `Reason: Q.850;cause=16` once connected, CANCEL while an outbound call rings, 503 for an unanswered incoming call), the trunks unregister, and the stack is disposed. Calls of other front ends on the same host are untouched. It waits up to 15 s for the calls' teardown.

### Incoming Calls

Each new INVITE goes through these steps, in order. The first that refuses answers the INVITE, and nothing after it runs:

| Step | Refusal |
| --- | --- |
| The stack sends 100 Trying and checks `Require`. | 420 for an unsupported extension. |
| The endpoint is stopping. | 503, `Retry-After: 5`. |
| The same INVITE (Call-ID and From tag) was refused within 32 s. | The same response again. |
| Trunk match: source, called number, registration. | 403 unknown source; 404 number not accepted; 403 caller not allowed. With `AcceptCallsWithoutTrunk`, unknown sources and numbers continue without a trunk. |
| The trunk's digest authentication. | 401 with `WWW-Authenticate` (`stale=true` for an expired nonce); 400 for malformed credentials; 403 for wrong credentials; 403, or no response past 10 per second, for a source over `AuthenticationLimits`. |
| Capacity: the host's `MaxCalls`, the trunk's `MaxConcurrentCalls`. | 503, `Retry-After: 5`. |
| `Replaces` names a dialog. | 481 when no call of this endpoint has it; 400, 486, or 603 per RFC 3891. |
| The offer: a codec, transport, and keys both sides accept. | 488 with a `Warning` (304 no audio, 305 no common format, 302 transport, 399 keys). |
| `IncomingCall` decides (skipped for an INVITE with Replaces). | 500 `Decision Failed` when it throws, returns null, or is late; the decision's status for `Reject` and `Redirect`. |
| A `Ring` decision needs a host whose `HandlerStart` is `Admitted`. | 500 `Ringing Needs HandlerStart Admitted`, logged at Error once (event 3060), then at Debug. |
| The RTP port pair is bound. | 503, `Retry-After: 5`, when no pair is free. |
| The call is admitted to the host. | 503 when the host filled up meanwhile. |

Then the call rings (`Ring`) or is answered (`Answer`, and every INVITE with Replaces) without waiting. The handler starts once the call connects (the ACK arrives), or at admission when the host's `HandlerStart` is `Admitted`. Refusals that are final answers (403, 404, 488, wrong credentials, `Reject`, `Redirect`, and a ringing call the handler refused or let time out) are replayed for 32 s; 401 and 503 are not.

## SipEndpointOptions

```csharp
public sealed record SipEndpointOptions
```

Validated by the `SipEndpoint` constructor, which throws `ArgumentException` naming the option.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Listeners` | `IReadOnlyList<SipListenerOptions>` | required | Addresses and transports (UDP, TCP, TLS); at least one. `SipListenerOptions.Many(endPoint, protocols)` builds one listener per transport on one address. `PublicHost` advertises another host in Via and Contact. |
| `Name` | `string` | `sip` | The endpoint's name in logs, metrics (`endpoint` tag), and health checks. Non-empty, no leading or trailing spaces, no control characters. Comes from configuration; never call data. |
| `PublicAddress` | `string?` | null | The endpoint's one public address, an IP address or host name. See [PublicAddress](#publicaddress). |
| `Trunks` | `IReadOnlyList<SipTrunk>` | empty | The trunks; names unique, no ambiguous matches. |
| `Calls` | `SipAudioCallOptions` | `new()` | Options of calls without a trunk, and of trunks without `Media`. |
| `IncomingCall` | `Func<SipIncomingCall, CancellationToken, ValueTask<SipCallDecision>>?` | null | The decision hook; null answers every call. Its token fires at the deadline, when the caller cancels, or when the endpoint stops. |
| `TransferRequested` | `Func<SipTransferRequest, CancellationToken, ValueTask<bool>>?` | null | Accepts (true) or refuses (false, 603) a peer's REFER; null refuses every REFER. |
| `AcceptCallsWithoutTrunk` | `bool` | false | Calls matching no trunk continue with `Calls` and no trunk. |
| `RingingTimeout` | `TimeSpan` | 60 s | How long an incoming call may ring after `Ring` (then 480 and `no_answer`), and how long an outbound call waits for the answer (then CANCEL and `no_answer`). |
| `MaxCallDuration` | `TimeSpan?` | null | The longest call, overriding `Calls.MaxCallDuration`; a trunk's own `Media.MaxCallDuration` wins. |
| `DecisionTimeout` | `TimeSpan` | 10 s | How long `IncomingCall` and `TransferRequested` may take; at most `MaxDecisionTimeout` (30 s). |
| `DigestRealm` | `string` | `hpd` | The realm of challenges for trunks whose `Realm` and credentials name none. |
| `DigestKey` | `ReadOnlyMemory<byte>?` | null (random per endpoint) | The key that signs digest nonces, at least 32 bytes. Endpoints that share it verify each other's nonces. |
| `AuthenticationLimits` | `SipAuthenticationLimits` | `new()` | Per-source limits on challenges and failures. |
| `Stack` | `SipStackOptions?` | null | Advanced stack settings: timers, limits, TLS client, resolver, trace and redaction, telemetry. Its `Listeners` are replaced by `Listeners`. Unless set, the provisional refresh interval is 150 s. |
| `LoggerFactory` | `ILoggerFactory?` | null (no logs) | The endpoint's loggers; also given to the SIP stack unless `Stack` sets its own. See [Logs And Metrics](#logs-and-metrics). |
| `LogCallerIdentity` | `bool` | false | Lets the Information events of incoming and outbound calls name the caller and the called party. Off, numbers and URIs appear only at Debug. |
| `MeterFactory` | `IMeterFactory?` | null (the process-wide meter) | The meter factory the endpoint's instruments are created through. |

### PublicAddress

For an endpoint behind a one-to-one NAT or a cloud load balancer, `PublicAddress` is the address the far end reaches. It fills each listener's `PublicHost` that is not set (Via and Contact), and, when it is an IP address, the `AdvertisedAddress` of `Calls` and of every trunk's `Media` that is not set (the SDP connection address). An explicit `PublicHost` or `AdvertisedAddress` that differs from it throws `ArgumentException` when the endpoint is created. A host name serves signaling only: with a wildcard media bind address and no `AdvertisedAddress`, it throws and asks for the media address. An unspecified, multicast, or broadcast address throws. [Deploy A Phone Service](/guides/deploy-a-phone-service) covers the addresses and ports.

## SipIncomingCall

| Property | Type | Meaning |
| --- | --- | --- |
| `Info` | `SipCallInfo` | Who the call is from and to, the trunk, and the INVITE. See [SipCallInfo](/reference/sip-audio-call#sipcallinfo). |
| `Trunk` | `SipTrunk?` | The matched trunk; null for a call accepted without one. |
| `CallerNumber` | `PhoneNumber?` | The caller's number; null when anonymous or not a number. `PhoneNumber` is in `HPD.Audio.Calls`. |
| `CalledNumber` | `PhoneNumber?` | The called number; null when not a number. |
| `Request` | `SipRequest` | The INVITE. |
| `Source` | `SipTransportInfo` | The transport, the peer's address as seen on the socket, and the connection. |

## SipCallDecision

```csharp
public sealed record SipCallDecision
{
    public static SipCallDecision Answer { get; }
    public static SipCallDecision Ring { get; }
    public static SipCallDecision Reject(int statusCode = 486, string? reasonPhrase = null);
    public static SipCallDecision Redirect(SipUri target, int statusCode = 302);

    public SipCallDecisionKind Kind { get; }
    public int StatusCode { get; }
    public string? ReasonPhrase { get; }
    public SipUri? Target { get; }
}
```

| `SipCallDecisionKind` | Effect |
| --- | --- |
| `Answer` | Admits the call and answers it at once with 200 OK. `StatusCode` is 200. |
| `Ring` | Admits the call and sends 180 Ringing, refreshed while it rings; the handler answers, refuses, redirects, or starts early media. Unanswered within `RingingTimeout`, the call is refused with 480 and fails with `no_answer`. `StatusCode` is 180. Needs a host whose `HandlerStart` is `Admitted`; under the default `Connected`, nothing could answer the call, so it is refused with 500. |
| `Reject` | A final response, 400-699 (486 by default); never admitted. Throws `ArgumentOutOfRangeException` outside 400-699, `ArgumentException` for an empty reason phrase or one with CR or LF. |
| `Redirect` | A 3xx, 300-399 (302 by default), with `Contact: <target>`; never admitted. A target with the host 0.0.0.0 or `::` throws `ArgumentException`. |

A handler that rings calls and answers them itself starts on admission:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // HandlerStart.Admitted: the handler sees the call while it rings.
    if (call is SipAudioCall { Direction: AudioCallDirection.Inbound, State: AudioCallState.Connecting } ringing)
    {
        await Task.Delay(TimeSpan.FromSeconds(2), ct);
        await ringing.AnswerAsync(ct);
    }

    await call.WaitForEndAsync(ct);
}, options => options with { HandlerStart = AudioCallHandlerStart.Admitted })
.AddSip(builder.Configuration.GetSection("Sip"), options => options with
{
    IncomingCall = (incoming, ct) => ValueTask.FromResult(SipCallDecision.Ring)
});
builder.Build().Run();
```

## SipDialRequest

```csharp
public sealed record SipDialRequest
```

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `To` | `string` | required | A telephone number (`+15551234567`, `tel:+1-555-123-4567`), sent as `sip:<number>@<trunk address>` in the trunk's number format, or a `sip:`/`sips:` URI used as given. |
| `Trunk` | `string?` | null | The trunk's name; null for the only trunk that can place calls, or a direct call to a SIP URI. |
| `From` | `string?` | null | The caller ID: one of the trunk's `Numbers` when it lists any, or a SIP user name; null for the trunk's first number, else its registration's address-of-record user. |
| `DisplayName` | `string?` | null | The From display name; null sends none. |
| `AssertIdentity` | `bool` | false | Adds `P-Asserted-Identity`. A direct call needs `From` for it. |
| `Anonymous` | `bool` | false | From `"Anonymous" <sip:anonymous@anonymous.invalid>` and `Privacy: id`. |
| `Headers` | `IReadOnlyDictionary<string, string>` | empty | Extra INVITE headers, after the trunk's. Reserved headers throw `ArgumentException`. |
| `RingingTimeout` | `TimeSpan?` | null | Overrides `SipEndpointOptions.RingingTimeout`; must be positive. |
| `DigitsAfterAnswer` | `string?` | null | RFC 4733 digits sent once connected: `0`-`9`, `*`, `#`, `A`-`D`, `w` for 0.5 s. Not empty. |
| `Id` | `string?` | null | The call id; null for a new one. Not in use in the host. |

## SipTransferRequest

| Property | Type | Meaning |
| --- | --- | --- |
| `Call` | `SipAudioCall` | The call the REFER arrived on. |
| `Target` | `SipUri` | Where the new call goes: the `Refer-To` address without its URI headers. |
| `Replaces` | `SipReplaces?` | The dialog the new call replaces at the target (an attended transfer), or null. |
| `ReferredBy` | `SipNameAddress?` | `Referred-By`, or null. |
| `Request` | `SipRequest` | The REFER. |

An accepted REFER is answered 202. The endpoint places a new outbound call to `Target` through the call's trunk (or back along the dialog's route when the call has no trunk that places calls), with `Info.TransferredFrom` set to `Call`, and reports its progress to the peer by NOTIFY: 100 Trying, 180, 183, then the final status (503 when the call could not be placed). When the new call connects, `Call` waits up to 2 s for the peer's BYE, then ends with `Transferred`. A refused REFER gets 603, a late or failing hook 500, a second REFER during a transfer 491, a REFER while the endpoint stops 503, and an unusable `Refer-To` 400.

## SipAuthenticationLimits

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `MaxFailures` | `int` | 32 | INVITEs without credentials or with failed credentials a source may send within `Window` before it is limited. At least 1. |
| `Window` | `TimeSpan` | 30 s | The sliding window; 1 s to 1 hour. |
| `MaxSources` | `int` | 16384 | The most source addresses tracked; beyond it, new sources share one entry. At least 1. |

A limited source is not challenged and its credentials are not checked: its INVITEs to trunks with `Authentication` get 403 without `WWW-Authenticate`, at most 10 per second across the endpoint, and no response beyond that, until its failures leave the window. A source whose credentials verify starts over.

## SipEndpointStatistics

| Property | Type | Meaning |
| --- | --- | --- |
| `ChallengesSent` | `long` | Digest challenges (401) sent. |
| `AuthenticationFailures` | `long` | INVITEs whose credentials failed. |
| `AuthenticationRateLimited` | `long` | INVITEs refused without a challenge because their source was limited. |
| `TrackedSources` | `int` | Sources the limits track at the moment. |

## AddSip

```csharp
public static IAudioCallsBuilder AddSip(this IAudioCallsBuilder builder, IConfigurationSection section, Func<SipEndpointOptions, SipEndpointOptions>? configure = null)
public static IAudioCallsBuilder AddSip(this IAudioCallsBuilder builder, Func<IServiceProvider, SipEndpointOptions> options)
```

Adds a `SipEndpoint` to the application's audio calls (`AddAudioCalls`, in `HPD-RealtimeMedia.Hosting`). The endpoint runs its calls through the application's one handler, starts with the application after the routes added before it, and stops in reverse order: new INVITEs get 503 and its calls end with `HostStopped`. Invalid options fail the application's start, before anything listens.

The first overload builds the options from a configuration section (`SipSettings`), with the `Twilio` and `Telnyx` trunk presets; errors name the configuration key, such as `Sip:Trunks:0:AllowedSources:1`. `configure` receives the options built from the section and returns the options to use, for what configuration does not hold: hooks such as `IncomingCall`, a `TimeProvider`, certificates (`options => options with { ... }`). The second overload creates the options in code; it runs once, before the routes start. Either way, a `LoggerFactory` or `MeterFactory` left null is filled from the application's services. See [Configuration Schema](/reference/configuration-schema) for every key and [Hosting Extensions](/reference/hosting-extensions) for the builder.

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using HPD.Media.Sip;
using HPD.RealtimeMedia;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // Runs once the call connects.
    Console.WriteLine($"{call.Direction} call {call.Id} from {call.From} on {call.Route}");
    await call.WaitForEndAsync(ct);
})
.AddSip(provider => new SipEndpointOptions
{
    Name = "pbx",
    Listeners = SipListenerOptions.Many(new IPEndPoint(IPAddress.Any, 5060), SipTransportProtocol.Udp, SipTransportProtocol.Tcp),
    Calls = RealtimeMediaDefaults.Sip,
    Trunks =
    [
        new SipTrunk
        {
            Name = "office",
            Inbound = new SipInboundTrunk { AllowedSources = [SipAddressRange.Parse("10.0.0.0/8")] },
            Outbound = new SipOutboundTrunk { Address = "pbx.example.internal", NumberFormat = PhoneNumberFormat.AsDialed }
        }
    ]
});
builder.Build().Run();
```

Call `AddSip` once per endpoint, each with a distinct `Name`; two endpoints with one name fail the start. `GetServices<SipEndpoint>()` returns every endpoint, and `GetRequiredKeyedService<SipEndpoint>(name)` one by name. Each endpoint's routes join the application's `IAudioCallDialer`. With `AddHealthChecks().AddAudioCalls()`, each endpoint gets a `sip-{name}` check: Unhealthy before it starts and after it stops, Degraded while a registration trunk is not registered or a trunk with `OptionsPing` stops answering. [Generic Host](/guides/generic-host) shows a complete service.

## Logs And Metrics

With `LoggerFactory` set (`AddSip` sets it from the application's services), the endpoint logs under `HPD.Audio.Sip.SipEndpoint` and its calls under `HPD.Audio.Sip.SipAudioCall`, with event ids 3000-3299; the SIP stack beneath logs under `HPD.Media.Sip.*` with event ids 2000-2999 (see [SipStack](/reference/sip-stack#logs)). Events at Information and above name the endpoint, a trunk, a route, a call id, a SIP Call-ID, a status code, or an address; phone numbers and URIs appear there only with `LogCallerIdentity`. Passwords, digest responses, and keys are never written.

| Ids | Area |
| --- | --- |
| 3000-3049 | Lifecycle: started (with the configuration summary), stopped, shutdown faults. |
| 3050-3099 | Startup configuration checks, and configuration faults found at run time (3060: a `Ring` decision under `HandlerStart.Connected`). |
| 3100-3149 | Trunks: registered, unregistered, registration failures. |
| 3150-3199 | Incoming calls: admission, refusals, decisions, authentication limits. |
| 3200-3249 | Outbound calls and transfers. |
| 3250-3299 | SIP calls. |

The endpoint records on the `HPD.RealtimeMedia` meter: `hpd.sip.trunk.registered` (ObservableGauge, `1`: 1 while a registration trunk is registered, else 0; tags `endpoint`, `trunk`), `hpd.sip.authentication.refused` (Counter, `{request}`: INVITEs refused for failed credentials or a rate-limited source; tags `endpoint`, `limited`), and `hpd.calls.refused` for the calls it refuses before admission (tags `route`, `reason`). [Metrics And Events](/reference/metrics-and-events) lists every event and instrument.

### Startup Warnings

`StartAsync` logs `SipEndpointStarted` (3000, Information): the listeners with their public host, the media bind, advertised address, and port range, the trunks with their registration state, and the limits. It then checks the configuration, without sending anything, and warns at Warning level:

| Id | Name | When | Fix |
| --- | --- | --- | --- |
| 3050 | `SipNoPublicAddress` | A listener or media bind is a wildcard or private address, a trunk is on the public internet, and no public address is set. Calls connect without audio. | Set `PublicAddress`. |
| 3051 | `SipPrivateAdvertisedAddress` | An advertised media address is private, carrier-grade NAT, or link-local while a trunk is on the public internet. | Set `PublicAddress`, or `AdvertisedAddress` to the public address. |
| 3052 | `SipOpenToAnyCaller` | `AcceptCallsWithoutTrunk` is on and a listener is not loopback. Anyone who reaches the port can call. | Configure trunks, or listen on loopback. |
| 3053 | `SipNoMediaPortRange` | Media binds a wildcard address with no port range. Firewalls need a fixed range. | Set `Ports`. |
| 3054 | `SipTrunkTransportNotListening` | A trunk uses a transport no listener serves. | Add a listener for that transport. |

A trunk is on the public internet when its outbound or registrar host is a public address or a host name outside private zones, or one of its allowed sources is public.

## RealtimeMediaDefaults.Sip

```csharp
public static SipAudioCallOptions Sip { get; }
```

In `HPD.RealtimeMedia`: call options with the codecs trunks and PBXs carry, PCMU then PCMA. Opus is not in it; a trunk that carries Opus sets it in its own `Media`. A new instance is returned on each read, and reading it loads no native library.

## Related

- [Answer SIP Calls](/guides/sip-calls): the endpoint in practice.
- [SipAudioCall](/reference/sip-audio-call): the calls the endpoint creates.
- [SIP Trunks](/reference/sip-trunks): trunks, matching, numbers, and limits.
- [SipStack](/reference/sip-stack): the stack beneath the endpoint.
- [Generic Host](/guides/generic-host): `AddSip` in a complete service.
- [Observability](/guides/observability): logs, metrics, and health checks in practice.
