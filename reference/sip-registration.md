# SIP Registration

`SipRegistration`, which keeps one Contact registered with a registrar, and `SipOptionsPinger`, which watches a peer with OPTIONS. This page is for developers who register a [`SipStack`](/reference/sip-stack) with a PBX or carrier trunk, or monitor one, including from behind NAT.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipRegistration` | sealed class | Registers, refreshes, recovers, and unregisters one Contact. |
| `SipRegistrationOptions` | sealed record | The registrar, address of record, credentials, lifetime, and NAT behavior. |
| `SipRegistrationState` | enum | `Idle`, `Registering`, `Registered`, `Failed`, `Unregistering`, `Unregistered`. |
| `SipRegistrationException` | sealed class | A failed registration attempt. |
| `SipContactRewrite` | enum | Whether the Contact follows the public address the registrar saw. |
| `SipKeepAliveMode` | enum | When the registration flow sends keep-alives. |
| `SipOptionsPinger`, `SipOptionsPingerOptions` | sealed class, sealed record | OPTIONS at an interval, and the peer's health. |
| `SipPeerHealth` | enum | `Unknown`, `Up`, `Down`. |

All are in the namespace `HPD.Media.Sip`, package `HPD-Media.Sip`.

## Register

```csharp
using HPD.Media.Sip;

public static class Register
{
    public static async Task<SipRegistration> RunAsync(SipStack stack, CancellationToken cancellationToken)
    {
        SipRegistration registration = stack.CreateRegistration(new SipRegistrationOptions
        {
            Registrar = SipUri.Parse("sip:pbx.example.com"),
            AddressOfRecord = SipNameAddress.Parse("<sip:1001@pbx.example.com>"),
            Credentials = new SipCredentials { UserName = "1001", Password = "secret" },
            Expires = TimeSpan.FromMinutes(5)
        });

        _ = Task.Run(async () =>
        {
            await foreach (SipRegistrationState state in registration.ReadStateChangesAsync())
            {
                Console.WriteLine($"Registration: {state}");
            }
        });

        try
        {
            await registration.StartAsync(cancellationToken);
            Console.WriteLine($"Registered {registration.Contact} for {registration.Granted}");
        }
        catch (SipRegistrationException failure)
        {
            Console.WriteLine($"Attempt failed with {failure.StatusCode}; retrying in the background.");
        }

        return registration;
    }
}
```

`CreateRegistration` throws `ArgumentException` for invalid options and `ObjectDisposedException` after the stack is disposed. Nothing is sent until `StartAsync`.

## SipRegistration

```csharp
public sealed class SipRegistration : IAsyncDisposable
{
    public SipRegistrationState State { get; }
    public TimeSpan? Granted { get; }
    public SipUri? Contact { get; }
    public IReadOnlyList<SipNameAddress> ServiceRoute { get; }
    public SipResponse? LastResponse { get; }
    public bool BehindNat { get; }
    public bool OutboundNegotiated { get; }

    public IAsyncEnumerable<SipRegistrationState> ReadStateChangesAsync(CancellationToken cancellationToken = default);
    public ValueTask StartAsync(CancellationToken cancellationToken = default);
    public ValueTask UnregisterAsync(CancellationToken cancellationToken = default);
    public SipSendOptions CreateSendOptions();
    public ValueTask DisposeAsync();
}
```

| Member | Summary |
| --- | --- |
| `State` | The current state. A refresh in progress stays `Registered`. |
| `Granted` | The lifetime the registrar granted in the last 2xx; null before the first. |
| `Contact` | The Contact URI registered, or being registered; null before the first attempt. |
| `ServiceRoute` | The `Service-Route` of the last 2xx (RFC 3608). |
| `LastResponse` | The last final response. |
| `BehindNat` | The registrar saw another source address than the Contact. |
| `OutboundNegotiated` | The registrar confirmed RFC 5626 outbound (`Require: outbound`). |
| `ReadStateChangesAsync` | The current state, then every change; ends when the registration is disposed. Any number of readers. |
| `StartAsync` | Registers and waits for the outcome of the attempt. Throws `SipRegistrationException` when it fails; the registration keeps retrying with backoff in the background. Completes at once while registered. The token abandons the wait only. |
| `UnregisterAsync` | Removes the binding with `Expires: 0` on this Contact only, never `Contact: *`, so other devices of the address of record stay registered, and stops refreshing. A later `StartAsync` registers again. |
| `CreateSendOptions` | Send options for requests made on behalf of the registration: the outbound proxy and `Service-Route` as preloaded route, the credentials, and the registration's connection when it is pinned to one. |
| `DisposeAsync` | Unregisters (bounded by 64·T1), stops the keep-alive and timers, and ends every state reader. Disposing the stack unregisters its registrations too. |

### How A Registration Runs

Every REGISTER of a registration shares one Call-ID, and each increments CSeq. The first attempt that gets a 2xx sets `Granted` from the Contact's `expires`, else the `Expires` header, else the requested lifetime. A 2xx that lists bindings without this Contact, or grants it no lifetime, fails the attempt.

| Situation | What happens |
| --- | --- |
| A 401 or 407 | Answered with `Credentials`; rejected credentials fail the attempt with `AuthenticationFailure` set. |
| A 423 | Retried at once with the registrar's `Min-Expires`, or with double the lifetime when it gives none. |
| Refresh | At `RefreshRatio` of the granted lifetime, and at least 5 s before it expires. |
| A failure (transport, timeout, 5xx, 403, 404, rejected credentials) | Retried after `min(1800, 30 × 2^min(n, 6))` seconds times a random factor from 0.5 to 1.0, where n counts consecutive failures, or after the `Retry-After` of a 500 or 503 when that is longer. |
| Several resolved targets | Transport errors, timeouts, and 503 fail over in RFC 3263 order. The flow that succeeded is kept for refreshes. |
| The pinned TCP or TLS connection closes, or a keep-alive fails | Registers again at once, on a new flow. |

All work runs on one sequential loop, so attempts never overlap.

## SipRegistrationOptions

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Registrar` | `SipUri` | required | The REGISTER Request-URI, normally `sip:domain`. Must be `sip` or `sips`. |
| `AddressOfRecord` | `SipNameAddress` | required | The To, and with a tag the From, of every REGISTER. Must be a `sip` or `sips` URI. |
| `Credentials` | `SipCredentials?` | null | Answer the registrar's or a proxy's challenges. See [SIP Digest](/reference/sip-digest). |
| `Expires` | `TimeSpan` | 10 minutes | The requested lifetime, whole seconds, at least 1 s. |
| `RefreshRatio` | `double` | 0.9 | The fraction of the granted lifetime after which the binding is refreshed; between 0 and 1. |
| `Transport` | `SipTransportProtocol?` | null | The only transport to register over; null selects by RFC 3263 among the listeners' transports. |
| `OutboundProxy` | `SipUri?` | null | An edge proxy to send through; null uses the stack's. |
| `ContactRewrite` | `SipContactRewrite` | `Auto` | Whether the Contact follows the public address the registrar saw. |
| `InstanceId` | `string?` | null | The RFC 5626 instance identifier, `urn:uuid:...`, with or without angle brackets. Set with `RegId`. |
| `RegId` | `int?` | null | The RFC 5626 `reg-id`, 1 or more. Set with `InstanceId`. |
| `KeepAlive` | `SipKeepAliveMode` | `Auto` | When the flow sends keep-alives. |
| `ContactParameters` | `IReadOnlyList<SipParameter>` | empty | Extra Contact parameters: feature tags, `q`. |
| `Decorate` | `Action<SipRequest>?` | null | Adjusts each REGISTER before it is sent. |

`InstanceId` and `RegId` together enable RFC 5626 outbound: the Contact carries `+sip.instance`, `reg-id`, and `ob`, the REGISTER carries `Supported: outbound, path`, and a confirmed flow sends keep-alives at the registrar's `Flow-Timer`.

## NAT

When the top Via of a 2xx carries a `received` or `rport` that differs from the Contact's host and port, the registrar saw another source address: `BehindNat` becomes true.

| `SipContactRewrite` | Behavior |
| --- | --- |
| `Auto` | On UDP, registers the public address instead, and removes the old binding in the same REGISTER, at most twice per registration. Never on TCP or TLS, where the registrar reaches the stack over the connection, and never for a listener with a configured `PublicHost`. |
| `Never` | Always registers the advertised address. |

| `SipKeepAliveMode` | Keep-alives |
| --- | --- |
| `Auto` | CRLF pings on registration-pinned TCP and TLS connections (after `StreamKeepAliveInterval` of send idleness); a CRLF every `UdpKeepAliveInterval` on UDP when the registrar saw a different source address (NAT); with RFC 5626 outbound confirmed, keep-alives at the `Flow-Timer` interval (STUN Binding on UDP, CRLF on streams). |
| `Always` | Keep-alives on every flow, behind NAT or not. |
| `Never` | No keep-alives; received pings are still answered. |

A keep-alive that gets no answer, a changed NAT mapping seen in a STUN answer, or a closed connection fails the flow, and the registration registers again at once.

To send other requests on behalf of the registration, through the same proxy and connection:

```csharp
using System.Text;
using HPD.Media.Sip;

public static class SendThroughRegistration
{
    public static async Task<int> MessageAsync(SipStack stack, SipRegistration registration, string text)
    {
        SipUri target = SipUri.Parse("sip:1002@pbx.example.com");
        SipRequest message = stack.CreateRequest(
            SipMethod.Message, target, SipNameAddress.Parse("<sip:1001@pbx.example.com>"), new SipNameAddress(target));
        message.SetBody(new SipBody("text/plain", Encoding.UTF8.GetBytes(text)));
        SipResponse response = await stack.SendRequestAsync(message, registration.CreateSendOptions());
        return response.StatusCode;
    }
}
```

`SipInviteOptions.ConnectionId` and `Route` place a call on the same flow.

## SipRegistrationException

```csharp
public sealed class SipRegistrationException : Exception
{
    public SipRegistrationException(int statusCode, string message, SipResponse? response = null, Exception? innerException = null);
    public int StatusCode { get; }
    public SipResponse? Response { get; }
    public SipAuthenticationFailedException? AuthenticationFailure { get; }
}
```

`StatusCode` is the final status of the failed attempt, a synthesized 408 or 503 for timeouts and transport failures. `AuthenticationFailure` is set when the credentials were rejected.

## OPTIONS Pinger

```csharp
using HPD.Media.Sip;

public static class WatchTrunk
{
    public static SipOptionsPinger Start(SipStack stack)
    {
        SipOptionsPinger pinger = stack.CreateOptionsPinger(new SipOptionsPingerOptions
        {
            Target = SipUri.Parse("sip:trunk.example.com"),
            Interval = TimeSpan.FromSeconds(20)
        });

        _ = Task.Run(async () =>
        {
            await foreach (SipPeerHealth health in pinger.ReadStateChangesAsync())
            {
                Console.WriteLine($"Trunk is {health}, round trip {pinger.LastRoundTrip}");
            }
        });

        return pinger;
    }
}
```

`CreateOptionsPinger` starts pinging at once; dispose the pinger to stop. Any final response means the peer is alive, 403, 404, 405, 501, and challenges included. Only a timeout or a transport failure counts as a failure. A ping that times out is abandoned (its transaction still finishes its timers) and the next starts on schedule; pings never overlap, and every ping of a pinger shares one Call-ID with CSeq + 1. Toward a peer over UDP, a pinger also keeps a NAT mapping open.

```csharp
public sealed class SipOptionsPinger : IAsyncDisposable
{
    public SipPeerHealth State { get; }
    public TimeSpan? LastRoundTrip { get; }
    public SipResponse? LastResponse { get; }
    public IAsyncEnumerable<SipPeerHealth> ReadStateChangesAsync(CancellationToken cancellationToken = default);
    public ValueTask DisposeAsync();
}
```

| `SipPeerHealth` | Meaning |
| --- | --- |
| `Unknown` | No ping has completed yet. |
| `Up` | The peer answers. The first answer makes an `Unknown` peer `Up`. |
| `Down` | `FailureThreshold` consecutive pings failed. |

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Target` | `SipUri` | required | The Request-URI and To of each OPTIONS. Must be `sip` or `sips`. |
| `Interval` | `TimeSpan` | 30 s | From the start of one ping to the next. |
| `Timeout` | `TimeSpan` | 5 s | How long a ping waits for its final response before it counts as failed; shorter than Timer F, so a dead peer is seen sooner. |
| `FailureThreshold` | `int` | 3 | Consecutive failures that make an `Up` or `Unknown` peer `Down`; at least 1. |
| `RecoveryThreshold` | `int` | 1 | Consecutive answers that make a `Down` peer `Up`; at least 1. |
| `Credentials` | `SipCredentials?` | null | For peers that challenge OPTIONS; a challenge counts as an answer either way. |
| `From` | `SipNameAddress?` | null | The From; null uses `sip:ping@` the advertised host. |
| `Route` | `IReadOnlyList<SipUri>?` | null | The route to preload; null uses the stack's outbound proxy. |
| `Transport` | `SipTransportProtocol?` | null | The only transport to use; null selects by RFC 3263. |

`LastRoundTrip` is the time from sending the last answered ping to its final response. The stack counts pings and failures in `Statistics.OptionsPings` and `OptionsPingFailures`.

## Related

- [SipStack](/reference/sip-stack): listeners, keep-alive intervals, and the outbound proxy.
- [SIP Digest](/reference/sip-digest): the credentials a registration answers challenges with.
- [SIP DNS](/reference/sip-dns): how `sip:domain` resolves to the registrar.
- [SipInviteSession](/reference/sip-invite-session): calls over the registered flow.
