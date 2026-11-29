# SipEndpoint

Every public member of `SipEndpoint`, the SIP user agent that answers and places calls through trunks, and the types it uses: its options, the incoming-call decision, dial requests, transfer requests, authentication limits, statistics, and the ASP.NET Core registration. This page is for developers who run SIP calls and need the exact behavior behind them.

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
| `SipEndpointServiceCollectionExtensions` | static class | `HPD.RealtimeMedia.AspNetCore` | `AddSipEndpoint`. |

The `HPD.Audio.Sip` types are in the `HPD-Audio.Sip` package; `AddSipEndpoint` is in `HPD-RealtimeMedia.AspNetCore`. Both arrive through `HPD-RealtimeMedia` and `HPD-RealtimeMedia.AspNetCore`. The trunk types are on [SIP Trunks](/reference/sip-trunks), the call on [SipAudioCall](/reference/sip-audio-call).

## SipEndpoint

```csharp
public sealed partial class SipEndpoint : IAsyncDisposable
```

| Member | Kind | Summary |
| --- | --- | --- |
| Constructor | | Validates the options and trunks. |
| `StartAsync` | method | Binds the listeners and starts the trunks' registrations. |
| `PlaceCallAsync` | method | Places an outbound call. |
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

Starts the SIP stack on `Listeners`, starts taking INVITEs, and starts registering every trunk with a `Registration`. A registration that fails is retried with backoff and reported in `Trunks`; it never fails the start. Throws `InvalidOperationException` when already started, `ObjectDisposedException` after disposal, and `SocketException` when a listener cannot bind.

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

Observe the outcome with `WaitForConnectedAsync`, which throws an `AudioCallException` with the mapped reason, or with the state feed; the exact SIP outcome is on `SipAudioCall.Termination`. [Place SIP Calls](/guides/sip-outbound-calls#outcomes) lists the mapping.

| Exception | When |
| --- | --- |
| `ArgumentException` | No target, a reserved header, malformed `DigitsAfterAnswer`, a caller ID the trunk does not list, an unknown trunk, or a number target with no trunk to route it. |
| `AudioCallException` with `Busy` | The trunk is at its concurrency limit, its next calls-per-second slot is further away than its wait, no RTP port pair is free, or the host is full. |
| `AudioCallException` with `InvalidState` | The call id is in use. |
| `AudioCallException` with `NotAcceptable` | The call requires SRTP over signaling that may not carry keys. |
| `InvalidOperationException` | The endpoint is not started. |
| `ObjectDisposedException` | The endpoint is disposed. |

The trunk is `request.Trunk`, else the endpoint's only trunk that can place calls (one with an `Outbound` or a `Registration` part). Without such a trunk, a `sip:` or `sips:` target is called directly, routed by RFC 3263 to its host, with a From at the first listener's `PublicHost` or its bound address. A registration trunk without an `Outbound` part sends through its registrar, with the registration's Service-Route and connection.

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
| The RTP port pair is bound. | 503, `Retry-After: 5`, when no pair is free. |
| The call is admitted to the host. | 503 when the host filled up meanwhile. |

Then the call rings (`Ring`) or is answered (`Answer`, and every INVITE with Replaces) without waiting, and the handler starts. Refusals that are final answers (403, 404, 488, wrong credentials, `Reject`, `Redirect`, and a ringing call the handler refused or let time out) are replayed for 32 s; 401 and 503 are not.

## SipEndpointOptions

```csharp
public sealed record SipEndpointOptions
```

Validated by the `SipEndpoint` constructor, which throws `ArgumentException` naming the option.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Listeners` | `IReadOnlyList<SipListenerOptions>` | required | Addresses and transports (UDP, TCP, TLS); at least one. `PublicHost` advertises another host in Via and Contact. |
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

## SipIncomingCall

| Property | Type | Meaning |
| --- | --- | --- |
| `Info` | `SipCallInfo` | Who the call is from and to, the trunk, and the INVITE. See [SipCallInfo](/reference/sip-audio-call#sipcallinfo). |
| `Trunk` | `SipTrunk?` | The matched trunk; null for a call accepted without one. |
| `CallerNumber` | `SipPhoneNumber?` | The caller's number; null when anonymous or not a number. |
| `CalledNumber` | `SipPhoneNumber?` | The called number; null when not a number. |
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
| `Ring` | Admits the call and sends 180 Ringing, refreshed while it rings; the handler answers, refuses, redirects, or starts early media. Unanswered within `RingingTimeout`, the call is refused with 480 and fails with `no_answer`. `StatusCode` is 180. |
| `Reject` | A final response, 400-699 (486 by default); never admitted. Throws `ArgumentOutOfRangeException` outside 400-699, `ArgumentException` for an empty reason phrase or one with CR or LF. |
| `Redirect` | A 3xx, 300-399 (302 by default), with `Contact: <target>`; never admitted. A target with the host 0.0.0.0 or `::` throws `ArgumentException`. |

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

## AddSipEndpoint

```csharp
public static IServiceCollection AddSipEndpoint(this IServiceCollection services, Func<IServiceProvider, SipEndpointOptions> options)
```

Adds a `SipEndpoint` singleton that runs its calls through the application's `AudioCallHost` singleton, and a hosted service that starts it with the application and disposes it when the application stops. `options` runs once, when the endpoint is first resolved; invalid options throw then, at the latest when the application starts. Each call adds another endpoint on the same host; `GetServices<SipEndpoint>()` returns them all, and `GetRequiredService<SipEndpoint>()` the last one added. Register an `AudioCallHost` singleton too.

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
