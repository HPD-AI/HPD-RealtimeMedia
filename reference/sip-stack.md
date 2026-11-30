# SipStack

`SipStack` and the types that configure, observe, and limit it: listeners, TLS, out-of-dialog requests, transaction timers, resource limits, message trace and redaction, and statistics. This page is for developers who speak SIP directly: registering with a registrar, placing and answering INVITE sessions, and handling requests of their own.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipStack` | sealed class | A SIP user agent: listeners, resolver, transactions, dialogs, sessions, registrations, OPTIONS pingers. |
| `SipStackOptions` | sealed record | Everything a stack is started with. |
| `SipListenerOptions`, `SipListener` | sealed record, sealed class | One UDP, TCP, or TLS listener, as configured and as bound. |
| `SipTransportProtocol` | enum | `Udp`, `Tcp`, `Tls`. |
| `SipTlsServerOptions`, `SipTlsClientOptions` | sealed records | TLS for accepted connections and for connections the stack opens. |
| `SipIncomingRequest`, `SipRequestHandler` | sealed class, delegate | An out-of-dialog request delivered to a mapped handler. |
| `SipOutgoingRequest`, `SipSendOptions` | sealed class, sealed record | An out-of-dialog request the stack sends, and how. |
| `SipTimerOptions` | sealed record | The transaction timers of RFC 3261 and RFC 6026. |
| `SipLimits`, `SipParserLimits` | sealed records | Caps, rate limits, and queue sizes. |
| `SipTraceEntry`, `SipTraceDirection`, `SipRedaction` | sealed class, enum, sealed record | The message trace and what it hides. |
| `SipStackStatistics` | sealed class | Counters and gauges. |

All are in the namespace `HPD.Media.Sip`, package `HPD-Media.Sip`:

```bash
dotnet add package HPD-Media.Sip
```

The package references `HPD-Buffers`, `HPD-Media.Diagnostics`, and `HPD-Media.Stun`, and nothing that handles audio. Session descriptions travel as opaque bodies; [SipInviteSession](/reference/sip-invite-session) explains how a description handler supplies them. The package is Native AOT and trim safe.

## Start A Stack

```csharp
using System.Net;
using HPD.Media.Sip;

public static class StartStack
{
    public static async Task RunAsync()
    {
        await using SipStack stack = await SipStack.StartAsync(new SipStackOptions
        {
            Listeners =
            [
                new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) },
                new SipListenerOptions { Protocol = SipTransportProtocol.Tcp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }
            ],
            UserAgent = "MyApp/1.0"
        });

        stack.MapRequest(SipMethod.Message, async (request, cancellationToken) =>
        {
            Console.WriteLine(request.Request.GetBody()?.GetText());
            await request.RespondAsync(200, cancellationToken: cancellationToken);
        });

        SipUri target = SipUri.Parse("sip:pbx.example.com");
        SipRequest options = stack.CreateRequest(
            SipMethod.Options, target, SipNameAddress.Parse("<sip:monitor@example.com>"), new SipNameAddress(target));
        SipResponse response = await stack.SendRequestAsync(options);
        Console.WriteLine($"{response.StatusCode} {response.ReasonPhrase}");
    }
}
```

`StartAsync` validates every option, binds every listener, and starts the stack. A listener that cannot bind throws `SocketException`, and nothing stays bound.

## SipStack

```csharp
public sealed partial class SipStack : IAsyncDisposable
{
    public static ValueTask<SipStack> StartAsync(SipStackOptions options, CancellationToken cancellationToken = default);

    public SipStackOptions Options { get; }
    public IReadOnlyList<SipListener> Listeners { get; }
    public SipStackStatistics Statistics { get; }
    public ISipResolver Resolver { get; }
    public SipTimerOptions Timers { get; set; }

    public SipIncomingInviteHandler? IncomingInvite { get; set; }
    public void MapRequest(SipMethod method, SipRequestHandler handler);
    public bool UnmapRequest(SipMethod method);
    public SipDialog? FindDialogForReplaces(SipReplaces replaces);
    public bool TryFindDialogForReplaces(SipRequest invite, out SipDialog? dialog, out int rejectStatus);

    public SipRequest CreateRequest(SipMethod method, SipUri requestUri, SipNameAddress from, SipNameAddress to);
    public SipOutgoingRequest SendRequest(SipRequest request, SipSendOptions? options = null);
    public ValueTask<SipResponse> SendRequestAsync(SipRequest request, SipSendOptions? options = null, CancellationToken cancellationToken = default);
    public SipInviteSession CreateInvite(SipInviteOptions options, ISipSessionDescriptionHandler descriptions);
    public SipRegistration CreateRegistration(SipRegistrationOptions options);
    public SipOptionsPinger CreateOptionsPinger(SipOptionsPingerOptions options);

    public ValueTask DisposeAsync();
}
```

| Member | Summary |
| --- | --- |
| `Options` | The options the stack was started with. |
| `Listeners` | The bound listeners, with the ports the operating system assigned for port 0. |
| `Statistics` | The counters described in [Statistics](#statistics). |
| `Resolver` | The next-hop resolver: `SipStackOptions.Resolver`, or a `SipDnsResolver` the stack creates, owns, and disposes. See [SIP DNS](/reference/sip-dns). |
| `Timers` | The transaction timer values. Each new transaction reads the current value, so a change applies to transactions started afterwards. Throws `ArgumentOutOfRangeException` for a value out of range. |
| `IncomingInvite` | The handler of new INVITEs. Null answers them 480 Temporarily Unavailable. Re-INVITEs go to their session, never here. See [SipInviteSession](/reference/sip-invite-session#answer-an-invite). |
| `MapRequest` | Maps the handler of out-of-dialog requests of one method: OPTIONS (replacing the stack's answer), MESSAGE, REFER, SUBSCRIBE, NOTIFY, INFO, REGISTER, PUBLISH, or an extension method. The method then appears in `Allow`. Throws `ArgumentException` for INVITE, ACK, CANCEL, BYE, UPDATE, and PRACK, which the stack handles. |
| `UnmapRequest` | Removes a handler. Afterwards the stack answers the method itself: 405, or 200 for OPTIONS. Returns true when a handler was removed. |
| `FindDialogForReplaces` | The dialog a `Replaces` value names (RFC 3891): its Call-ID, the header's `to-tag` as the local tag, its `from-tag` as the peer's. Null when none matches, it has terminated, `early-only` names a confirmed dialog, or it is an early dialog this side did not originate. |
| `TryFindDialogForReplaces` | The same for an incoming INVITE, with the status to reject it with: 400 for several or a malformed `Replaces` header, 481 when no dialog matches or it is an early dialog this side did not originate, 603 when it has terminated, 486 when `early-only` names a confirmed dialog. `rejectStatus` is 0 when the INVITE carries no `Replaces`. |
| `CreateRequest` | Builds an out-of-dialog request (RFC 3261 section 8.1.1): a new Call-ID, a From tag (unless `from` has one), a random initial CSeq, `Max-Forwards: 70`, and `User-Agent`. INVITE, OPTIONS, REGISTER, SUBSCRIBE, REFER, NOTIFY, and UPDATE also get a Contact with the address advertised toward the Request-URI. Via is added when the request is sent. Throws `ArgumentException` for ACK and CANCEL. |
| `SendRequest` | Sends an out-of-dialog request and returns its transaction to observe. Challenges are not answered. Throws `ArgumentException` for ACK or a received request, and `ObjectDisposedException` after disposal. |
| `SendRequestAsync` | Sends an out-of-dialog non-INVITE request and returns its final response. A 401 or 407 is answered with `SipSendOptions.Credentials`, each retry a new transaction with CSeq + 1, and targets fail over in RFC 3263 order. Returns the 401 or 407 when no credentials answer it; throws `SipAuthenticationFailedException` when the credentials are rejected or a retry limit is reached. Throws `ArgumentException` for INVITE, ACK, and CANCEL. |
| `CreateInvite` | Creates a user agent client INVITE session. See [SipInviteSession](/reference/sip-invite-session). |
| `CreateRegistration` | Creates a registration; call its `StartAsync` to register. See [SIP Registration](/reference/sip-registration). |
| `CreateOptionsPinger` | Creates an OPTIONS pinger and starts pinging; dispose it to stop. |
| `DisposeAsync` | Stops the stack. See [Threading And Disposal](#threading-and-disposal). |

Out-of-dialog requests are preloaded with `SipSendOptions.Route` when given, else with `SipStackOptions.OutboundProxy`. A loose-routing proxy (`;lr`) becomes the Route header; a strict one becomes the Request-URI, and the original Request-URI the last Route.

### Requests The Stack Answers

Every out-of-dialog request passes these checks, in RFC 3261 section 8.2 order, before a handler sees it:

| Status | When |
| --- | --- |
| 501 | An extension method without a handler. |
| 405 | A known method without a handler, with `Allow` listing only the methods the stack handles or has handlers for. |
| 481 | BYE, UPDATE, or PRACK outside any dialog. |
| 416 | A Request-URI scheme other than `sip`, `sips`, or `tel`. |
| 404 | A Request-URI host that is not a listener address, a public host, or one of `LocalDomains`, only when `AcceptAnyRequestUri` is false. |
| 420 | A `Require` option tag the stack does not support, listed in `Unsupported`. |
| 401, 407, 400, 403 | Inbound authentication, when configured. See [SIP Digest](/reference/sip-digest#inbound-authentication). |
| 415 | A `Content-Encoding` other than `identity` (with `Accept-Encoding: identity`), or an INVITE body of a type not in `SessionContentTypes` (with `Accept`). |
| 406 | An INVITE whose `Accept` excludes every type in `SessionContentTypes`. |
| 400 | An INVITE with more than one `Replaces` header. |
| 200 | OPTIONS without a handler: `Allow`, `Accept`, `Supported`, `Accept-Encoding`, and `Accept-Language`, no body. |
| 480 | An INVITE while `IncomingInvite` is null. |

`Supported` and the `Require` check list `replaces`, `100rel` unless `ReliableProvisionals` is `Never`, and `timer` unless the session timer mode is `Off`; REFER handling adds `norefersub`. A request with `Max-Forwards: 0` is still processed (RFC 4475 section 3.3.11). Merged requests get 482. Responses and ACKs never get a response.

## SipStackOptions

```csharp
public sealed record SipStackOptions
{
    public required IReadOnlyList<SipListenerOptions> Listeners { get; init; }
    // every other option, below
    public void Validate();
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Listeners` | `IReadOnlyList<SipListenerOptions>` | required | At least one listener. |
| `UserAgent` | `string` | `"HPD"` | `User-Agent` on requests and `Server` on responses. No CR or LF. |
| `Timers` | `SipTimerOptions` | `new()` | The transaction timers; changeable later through `SipStack.Timers`. |
| `Limits` | `SipLimits` | `new()` | The resource limits. |
| `TlsClient` | `SipTlsClientOptions` | `new()` | TLS for connections the stack opens. |
| `Resolver` | `ISipResolver?` | null | The next-hop resolver; null creates a `SipDnsResolver` with the stack's `TimeProvider`. |
| `OutboundProxy` | `SipUri?` | null | Preloaded on every out-of-dialog request. Must be `sip` or `sips`. |
| `UdpSizeThreshold` | `int` | 1300 | The encoded size at or above which a request for a UDP target goes over TCP first (RFC 3261 section 18.1.1). 1 to 65535. |
| `SwitchLargeRequestsToTcp` | `bool` | true | Whether large requests switch from UDP to TCP, falling back to UDP. |
| `AdvertiseAlias` | `bool` | true | Whether the Via of connections the stack opens carries `;alias` (RFC 5923), so the peer reuses the connection. |
| `TryingDelay` | `TimeSpan` | zero | How long an INVITE server transaction waits before sending 100 Trying itself; zero sends it at once. |
| `StreamKeepAliveInterval` | `TimeSpan` | 90 s | The send idleness after which a registration-pinned TCP or TLS connection sends a CRLF ping (RFC 5626 section 4.4.1). |
| `UdpKeepAliveInterval` | `TimeSpan` | 30 s | The interval of CRLF keep-alives on UDP registration flows behind NAT. |
| `RespondToStunBindingRequests` | `bool` | true | Whether STUN Binding requests on a SIP UDP port are answered (RFC 5626 section 8). |
| `AcceptAnyRequestUri` | `bool` | true | Whether requests are accepted whatever host their Request-URI names. Trunks address a user agent by number at their own domain. |
| `LocalDomains` | `IReadOnlyList<string>` | empty | Further host names the stack answers for when `AcceptAnyRequestUri` is false. |
| `SessionContentTypes` | `IReadOnlyList<string>` | `["application/sdp"]` | The session description types incoming INVITEs may carry, in preference order. `multipart/mixed` is always accepted as well (RFC 5621). OPTIONS answers list them in `Accept`. |
| `ReliableProvisionals` | `SipReliableProvisionals` | `WhenRequired` | When incoming INVITEs get reliable provisional responses (RFC 3262). See [Reliable Provisional Responses](/reference/sip-invite-session#reliable-provisional-responses). |
| `OfferReliableProvisionals` | `bool` | true | Whether INVITEs the stack sends carry `Supported: 100rel`. |
| `SessionTimers` | `SipSessionTimerOptions` | `new()` | The session timer policy (RFC 4028): honor the peer, request nothing. See [Session Timers](/reference/sip-invite-session#session-timers). |
| `InboundAuthentication` | `SipInboundAuthenticationOptions?` | null | Digest authentication of out-of-dialog requests. See [SIP Digest](/reference/sip-digest#inbound-authentication). |
| `Trace` | `Action<SipTraceEntry>?` | null | The message trace handler. See [Trace And Redaction](#trace-and-redaction). |
| `TraceRedaction` | `SipRedaction` | `SipRedaction.Default` | What traces hide. |
| `Telemetry` | `SipTelemetryEmitters?` | null | Telemetry emitters, created with `SipTelemetry.CreateEmitters`. See [Telemetry](#telemetry). |
| `LoggerFactory` | `ILoggerFactory?` | null (no logs) | The loggers of every component the stack creates. See [Logs](#logs). |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock of every timer in the stack. |

Durations must be positive and finite. `Validate` throws `ArgumentException` (or `ArgumentOutOfRangeException`) naming the first invalid option; `StartAsync` calls it.

## Listeners

```csharp
public sealed record SipListenerOptions
{
    public required SipTransportProtocol Protocol { get; init; }
    public IPEndPoint EndPoint { get; init; } = new(IPAddress.Any, 5060);
    public string? PublicHost { get; init; }
    public int? PublicPort { get; init; }
    public SipTlsServerOptions? Tls { get; init; }
}
```

| Option | Effect |
| --- | --- |
| `Protocol` | `Udp` binds a datagram socket; `Tcp` and `Tls` bind a listening socket. |
| `EndPoint` | The local address and port. A specific address is advertised as is. A wildcard address (`0.0.0.0`, `::`) advertises the local address the operating system routes toward each destination. Port 0 binds an ephemeral port. |
| `PublicHost` | A host advertised in Via and Contact instead of the bound or routed address: a public address or name in front of a one-to-one NAT. Never an unspecified, multicast, or broadcast address. |
| `PublicPort` | A port advertised in Via and Contact instead of the bound port, 1 to 65535. |
| `Tls` | Required for `Tls`, refused for the others. |

`SipListenerOptions.Many` builds one listener per transport on one address, in the order given:

```csharp
public static IReadOnlyList<SipListenerOptions> Many(IPEndPoint endPoint, params SipTransportProtocol[] protocols)
public static IReadOnlyList<SipListenerOptions> Many(IPEndPoint endPoint, SipTlsServerOptions tls, params SipTransportProtocol[] protocols)
public static IReadOnlyList<SipListenerOptions> Many(IPEndPoint endPoint, SipTlsServerOptions tls, int tlsPort, params SipTransportProtocol[] protocols)
```

With TLS, the TLS listener takes 5061 when the address's port is 5060, and the same port otherwise; TCP and TLS cannot share a port, so another port with both needs `tlsPort` (0 for an ephemeral port). Each throws `ArgumentException` for no transport, a transport listed twice, an undefined transport, TLS without TLS options, or TCP and TLS on one port.

A stack takes any number of listeners, IPv4 and IPv6. A wildcard IPv6 listener is not dual-mode: IPv4 needs a listener of its own. A listener cannot bind a multicast or broadcast address, or an IPv4 address written as IPv4-mapped IPv6. The stack never writes `0.0.0.0` or `::` into a header.

```csharp
public sealed class SipListener
{
    public string Id { get; }
    public SipTransportProtocol Protocol { get; }
    public IPEndPoint BoundEndPoint { get; }
    public AddressFamily AddressFamily { get; }
    public string? PublicHost { get; }
    public int AdvertisedPort { get; }
    public bool IsWildcard { get; }
    public SipListenerOptions Options { get; }
    public bool IsReliable { get; }
}
```

`Id` is unique within the stack, for example `udp-0`. `PublicHost` is the configured host without IPv6 brackets. `AdvertisedPort` is `PublicPort`, else the bound port. `IsReliable` is true for TCP and TLS, over which transactions do not retransmit.

TCP and TLS messages are framed by `Content-Length`. Connections are reused in both directions: a request goes over an open connection to its target, and responses go back over the connection the request arrived on.

## TLS

```csharp
public sealed record SipTlsServerOptions
{
    public X509Certificate2? Certificate { get; init; }
    public ServerCertificateSelectionCallback? CertificateSelection { get; init; }
    public bool RequireClientCertificate { get; init; }
    public RemoteCertificateValidationCallback? ClientCertificateValidation { get; init; }
    public X509ChainPolicy? ChainPolicy { get; init; }
    public SslProtocols Protocols { get; init; } = SslProtocols.None;
    public TimeSpan HandshakeTimeout { get; init; } = TimeSpan.FromSeconds(10);
}
```

| Option | Effect |
| --- | --- |
| `Certificate` | The server certificate, with its private key. This or `CertificateSelection` is required. |
| `CertificateSelection` | Picks the certificate from the client's SNI host name. |
| `RequireClientCertificate` | Clients must present a certificate (mutual TLS trunks). Without it, no client certificate is requested. |
| `ClientCertificateValidation` | Replaces the default client check, which requires a chain to a trusted root (or to `ChainPolicy`'s trust store). |
| `ChainPolicy` | The chain policy for client certificates, such as a custom trust store for a private CA; null for the system policy. |
| `Protocols` | The TLS versions to allow. `None` leaves the choice to the operating system (TLS 1.2 and 1.3). |
| `HandshakeTimeout` | How long the handshake of an accepted connection may take. |

```csharp
public sealed record SipTlsClientOptions
{
    public X509CertificateCollection? ClientCertificates { get; init; }
    public RemoteCertificateValidationCallback? ServerCertificateValidation { get; init; }
    public bool RequireRfc5922Identity { get; init; }
    public X509RevocationMode Revocation { get; init; } = X509RevocationMode.NoCheck;
    public X509ChainPolicy? ChainPolicy { get; init; }
    public SslProtocols Protocols { get; init; } = SslProtocols.None;
    public TimeSpan HandshakeTimeout { get; init; } = TimeSpan.FromSeconds(10);
}
```

The stack sends the SIP domain of the target URI as the SNI host name, not the resolved address (RFC 5922 section 4). By default the server certificate must chain to a trusted root and match that domain: SubjectAltName URI entries of the `sip` or `sips` scheme and DNS entries, IP address entries for an address, and the subject common name only when the certificate has none of those (RFC 5922 section 7.1). Wildcard DNS entries are accepted, because carrier certificates use them; `RequireRfc5922Identity` refuses them (RFC 5922 section 7.2). `ServerCertificateValidation` replaces the whole default check. `Revocation` is `NoCheck` by default because online checks stall calls. `ClientCertificates` are offered to servers that ask for one.

This stack accepts TLS on 5061 with a certificate from a file, and trusts a private CA for the connections it opens:

```csharp
using System.Net;
using System.Security.Cryptography.X509Certificates;
using HPD.Media.Sip;

public static class TlsStack
{
    public static SipStackOptions Create(string certificatePath, string password, X509Certificate2 privateRoot)
    {
        X509Certificate2 certificate = X509CertificateLoader.LoadPkcs12FromFile(certificatePath, password);
        var trust = new X509ChainPolicy { TrustMode = X509ChainTrustMode.CustomRootTrust };
        trust.CustomTrustStore.Add(privateRoot);

        return new SipStackOptions
        {
            Listeners =
            [
                new SipListenerOptions
                {
                    Protocol = SipTransportProtocol.Tls,
                    EndPoint = new IPEndPoint(IPAddress.Any, 5061),
                    PublicHost = "sip.example.com",
                    Tls = new SipTlsServerOptions { Certificate = certificate }
                }
            ],
            TlsClient = new SipTlsClientOptions { ChainPolicy = trust }
        };
    }
}
```

A stack sends over the transports it has listeners for, so a stack that places calls over TLS needs a TLS listener.

## Out-Of-Dialog Requests

### SipRequestHandler And SipIncomingRequest

```csharp
public delegate ValueTask SipRequestHandler(SipIncomingRequest request, CancellationToken cancellationToken);

public sealed class SipIncomingRequest
{
    public SipRequest Request { get; }
    public SipTransportInfo Source { get; }
    public SipServerTransactionState State { get; }
    public SipResponse? LastResponse { get; }
    public string? AuthenticatedUserName { get; }

    public SipResponse CreateResponse(int statusCode, string? reasonPhrase = null);
    public ValueTask SendResponseAsync(SipResponse response, CancellationToken cancellationToken = default);
    public ValueTask RespondAsync(int statusCode, string? reasonPhrase = null, CancellationToken cancellationToken = default);
}
```

The server transaction absorbs retransmissions, so a handler answers once. `CreateResponse` copies Via, From, To (adding a To tag above 100), Call-ID, and CSeq, and sets `Server`. `SendResponseAsync` adds `Server` when missing, and the stack's `Allow` to a 2xx to OPTIONS or a 405 that carries none; it throws `InvalidOperationException` after a final response. `AuthenticatedUserName` is the user whose digest credentials the stack verified, or null.

The token fires when the stack is disposed. A handler that throws before answering gets a 500 sent for it. A handler that has not answered when `SipTimerOptions.NonInviteHandlerDeadline` passes (at most 60·T1) gets a 500 with `Retry-After: 5` from the stack.

### SipOutgoingRequest

```csharp
public sealed class SipOutgoingRequest
{
    public SipRequest Request { get; }
    public SipClientTransactionState State { get; }
    public SipClientTransactionFailure Failure { get; }
    public SipTransportInfo? Transport { get; }
    public Task<SipResponse> FinalResponse { get; }

    public IAsyncEnumerable<SipResponse> ReadResponsesAsync(CancellationToken cancellationToken = default);
    public ValueTask CancelAsync(SipReason? reason = null);
}
```

| Member | Summary |
| --- | --- |
| `Request` | The request as sent, with the top Via the stack added. |
| `State` | `Calling`, `Trying`, `Proceeding`, `Accepted` (INVITE, after a 2xx), `Completed`, or `Terminated`. |
| `Failure` | Why the transaction ended without a final response from the peer: `None`, `Timeout`, `TransportError`, `ResolutionFailed`, `Disposed`, or `LimitReached`. |
| `Transport` | The transport the request was last sent on; null before the first send. |
| `FinalResponse` | The peer's final response, or a synthesized 408 (`Timeout`) or 503 (the other failures). |
| `ReadResponsesAsync` | The responses in arrival order: provisionals, then the final. Single reader. |
| `CancelAsync` | INVITE only: sends CANCEL once a provisional response has arrived (RFC 3261 section 9.1). |

### SipSendOptions

```csharp
public sealed record SipSendOptions
{
    public SipCredentials? Credentials { get; init; }
    public IReadOnlyList<SipUri>? Route { get; init; }
    public SipTransportProtocol? Transport { get; init; }
    public SipTarget? Target { get; init; }
    public string? ConnectionId { get; init; }
    public SipUri? NextHop { get; init; }
}
```

| Option | Effect |
| --- | --- |
| `Credentials` | Answer 401 and 407 challenges (`SendRequestAsync` only). See [SIP Digest](/reference/sip-digest). |
| `Route` | The route to preload as Route headers, instead of the stack's outbound proxy. |
| `Transport` | The transport to use, overriding RFC 3263 selection. |
| `Target` | A next hop that bypasses resolution. |
| `ConnectionId` | An open connection to send on, such as a registration's flow. |
| `NextHop` | The URI to resolve as the next hop; null takes the first Route when it is a loose router, else the Request-URI. |

The stack resolves the next hop once per request and walks the resolved targets on a transport error, a timeout without any response, and a 503 (RFC 3263 section 4.3). Each attempt is a new transaction with a new Via branch.

## SipTimerOptions

```csharp
public sealed record SipTimerOptions
{
    public TimeSpan T1 { get; init; } = TimeSpan.FromMilliseconds(500);
    public TimeSpan T2 { get; init; } = TimeSpan.FromSeconds(4);
    public TimeSpan T4 { get; init; } = TimeSpan.FromSeconds(5);
    public TimeSpan? InviteFailoverTimeout { get; init; }
    public TimeSpan ProvisionalRefreshInterval { get; init; } = TimeSpan.FromMinutes(1);
    public TimeSpan NonInviteHandlerDeadline { get; init; } = TimeSpan.FromSeconds(30);
}
```

| Option | Effect |
| --- | --- |
| `T1` | The round-trip estimate (RFC 3261 section 17.1.1.1). Timers A, E, and G start at T1; B, F, H, J (unreliable), L, and M are 64·T1. |
| `T2` | The longest retransmission interval of non-INVITE requests and INVITE responses. |
| `T4` | The longest time a message stays in the network: timers I and K on unreliable transports. |
| `InviteFailoverTimeout` | How long an INVITE waits for any response from one resolved target before the next is tried; null waits for Timer B. On the last target the transaction then times out. |
| `ProvisionalRefreshInterval` | How often an unanswered INVITE re-sends its last provisional response, so proxies keep the transaction (RFC 3261 section 13.3.1.1). |
| `NonInviteHandlerDeadline` | How long a non-INVITE request waits for its handler before the stack answers 500 with `Retry-After: 5`; the stack answers at the earlier of this and 60·T1. |

Timer D is at least 32 s and at least 64·T1 on unreliable transports. Timers D, I, J, and K are 0 on reliable ones. The derived values are readable as `TimerA`, `TimerB`, and so on, and `MinimumTimerD` is 32 s.

```csharp
using HPD.Media.Sip;

public static class FastTimers
{
    public static void Apply(SipStack stack) =>
        stack.Timers = stack.Timers with { T1 = TimeSpan.FromMilliseconds(250), InviteFailoverTimeout = TimeSpan.FromSeconds(2) };
}
```

## SipLimits

| Option | Default | Effect |
| --- | --- | --- |
| `Parser` | `new()` | The parser limits below. `MaxMessageBytes` also bounds stream messages. |
| `MaxServerTransactions` | 10,000 | Live server transactions; new requests beyond it get 503 with `Retry-After`. |
| `MaxClientTransactions` | 10,000 | Live client transactions; requests beyond it complete with a synthesized 503. |
| `MaxDialogs` | 10,000 | Dialogs in the table, lingering ones included; dialog-creating requests beyond it get 503. |
| `MaxConnections` | 1,024 | Open TCP and TLS connections. |
| `MaxConnectionsPerRemoteAddress` | 32 | Open connections to or from one remote IP address. |
| `MaxConnectionReceiveBytes` | 128 KiB | The receive buffer of one connection; at least `Parser.MaxMessageBytes`. |
| `MaxConnectionWriteQueueBytes` | 1 MiB | Bytes one connection may have queued for sending. A peer that does not read is disconnected. |
| `NewRequestsPerSecondPerSource` | 100 | Sustained new requests accepted from one source address. Requests over it get 503 with `Retry-After` while the error budget lasts, and are dropped after that. Every message also counts against a flood threshold of four times this rate and burst, above which messages are dropped unparsed. |
| `NewRequestBurstPerSource` | 200 | The burst above the sustained rate. |
| `StatelessErrorsPerSecondPerSource` | 10 | Error responses sent to one source without serving its request (400, 481, 482, 503, 513, and rate-limit 503s), and inbound authentication rejections. Beyond it the stack stays silent. |
| `InboundQueueCapacity` | 4,096 | Out-of-dialog requests waiting for a worker; when full, new ones get 503. |
| `DialogQueueCapacity` | 256 | Each dialog's work queue; when full, new requests in the dialog get 500 with `Retry-After: 1`. |

Responses and ACKs are never dropped for queue pressure. Every limit hit is counted in `Statistics`.

`SipParserLimits` bounds what the parser accepts. A request whose message, start line, or a header line is too long is answered 513; a response, an ACK, or a message without a Via that fails parsing is dropped:

| Option | Default |
| --- | --- |
| `MaxMessageBytes` | 65,535 |
| `MaxStartLineBytes` | 8,192 |
| `MaxHeaderLineBytes` | 8,192, folded continuation lines included |
| `MaxHeaders` | 256 |
| `MaxParametersPerValue` | 100 |
| `MaxVia` | 70 |
| `MaxBodyParts` | 16 |

`SipMessageParser.Parse` takes the same limits when you parse messages yourself.

## Trace And Redaction

```csharp
public sealed class SipTraceEntry
{
    public SipTraceDirection Direction { get; }
    public SipTransportProtocol Protocol { get; }
    public IPEndPoint? LocalEndPoint { get; }
    public IPEndPoint RemoteEndPoint { get; }
    public string? ConnectionId { get; }
    public DateTimeOffset Timestamp { get; }
    public ReadOnlyMemory<byte> Message { get; }
    public string? Error { get; }
    public string Text { get; }
}
```

The stack produces an entry for every message its transports receive or send, only while `SipStackOptions.Trace` is set; without a handler tracing costs nothing. `Direction` is `Received` or `Sent`. `RemoteEndPoint` is the source of a received message and the destination of a sent one. `ConnectionId` is set for TCP and TLS. `Timestamp` comes from the stack's `TimeProvider`. `Message` holds the bytes after redaction and stays valid; `Text` decodes them as UTF-8. A message that could not be parsed or framed is traced with `Error` naming the parse error kind and detail. `ToString` writes a header line (time, transport, arrow, remote endpoint, connection, error) and the text.

The handler runs on the receive loop or the sending thread, so it must return quickly. An exception it throws is caught and logged once, as `SipTraceHandlerFailed` (2901, Warning) under `HPD.Media.Sip.SipTrace`.

```csharp
public sealed record SipRedaction
{
    public const string Mask = "***";
    public static SipRedaction Default { get; }
    public static SipRedaction None { get; }
    public bool Credentials { get; init; } = true;
    public bool SdesKeys { get; init; } = true;
    public ReadOnlyMemory<byte> Apply(ReadOnlyMemory<byte> message);
    public string Apply(string message);
}
```

| Setting | What is masked |
| --- | --- |
| `Credentials` | In `Authorization`, `Proxy-Authorization`, and `Authentication-Info`: the digest `response`, `cnonce`, `nonce`, `nextnonce`, and `rspauth` become `***`. `username`, `realm`, `uri`, `algorithm`, and the other parameters stay readable. A value of another scheme (Basic, Bearer) is masked after its scheme name. Folded lines are unfolded first. |
| `SdesKeys` | Every `inline:` key of an SDP `a=crypto` line becomes `inline:***`, its lifetime and MKI included, in a plain body and in every part of a multipart body. The suite and tag stay readable. |

`Default` masks both. `None` masks nothing; use it for local debugging only. `Apply` returns the same memory when nothing needs masking.

```csharp
using System.Net;
using HPD.Media.Sip;

public static class TracedStack
{
    public static SipStackOptions Create() => new()
    {
        Listeners = [new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }],
        Trace = entry =>
        {
            if (entry.Error is not null || entry.Text.StartsWith("INVITE ", StringComparison.Ordinal))
            {
                Console.WriteLine(entry);
            }
        }
    };
}
```

## Statistics

`SipStackStatistics` counters are totals since the stack started; gauges are current values. Every member may be read from any thread at any time.

| Area | Members |
| --- | --- |
| Messages | `GetRequestsReceived(method)`, `GetRequestsSent(method)` (retransmissions included; extension methods count together), `GetResponsesReceived(statusClass)`, `GetResponsesSent(statusClass)` (status class 1 to 6, else `ArgumentOutOfRangeException`) |
| Parsing | `ParseFailures`, `GetParseFailures(kind)`, `FramingErrors`, `ReceiveFailures` (messages dropped because handling them failed unexpectedly; nonzero points at a bug worth reporting) |
| Responses without a handler | `GetStatelessResponses(statusCode)` (400, 481, 482, 503, 513), `StatelessResponsesSuppressed`, `GetCoreResponses(statusCode)` |
| Transactions | `ServerTransactions`, `ClientTransactions` (gauges), `RetransmissionsSent`, `RetransmissionsAbsorbed`, `GetTransactionTimeouts(timer)`, `MergedRequests`, `UnmatchedResponses`, `UnmatchedAcks`, `TransactionLimitRejections`, `StrayResponsesAcknowledged` |
| Transport | `TransportErrors`, `Failovers`, `ConnectionsOpen` (gauge), `ConnectionsOpened`, `ConnectionsAccepted`, `ConnectionsClosed`, `ConnectionsRefused`, `TlsHandshakeFailures`, `KeepAlivePingsSent`, `StunRequestsAnswered`, `TcpSwitches` |
| Authentication | `AuthenticationChallengesReceived`, `AuthenticationChallengesAnswered`, `AuthenticationFailures`, `GetAuthenticationVerifications(status)` |
| Dialogs and sessions | `DialogsActive`, `SessionsActive` (gauges), `SessionsCreated`, `GetSessionsEnded(cause)` |
| Registrations and pings | `GetRegistrations(state)` (gauge), `RegistrationRefreshes`, `RegistrationFailures`, `KeepAliveFailures`, `OptionsPings`, `OptionsPingFailures` |
| DNS | `DnsQueries`, `DnsCacheHits`, `DnsCacheMisses`, `DnsTimeouts`, `DnsResponsesIgnored`, `DnsCoalescedLookups` (0 unless the resolver is a `SipDnsResolver`) |
| Protection | `RateLimited`, `FloodDropped`, `InboundQueueRejections`, `HandlerFailures` |

`GetTransactionTimeouts` takes a `SipTransactionTimer` from `HPD.Media.Diagnostics`: `A`, `B`, `D` through `M`, `InviteFailover`, or `HandlerDeadline`. `StrayResponsesAcknowledged` counts 2xx responses to INVITE that no dialog took any more; the stack acknowledges each and ends it with BYE.

## Telemetry

`SipTelemetry.CreateEmitters(IStructEventHub hub)` in `HPD.Media.Diagnostics` creates the emitters for `SipStackOptions.Telemetry`. The stack emits six samples:

| Sample | Fields |
| --- | --- |
| `SipTransactionTimeoutSample` | `Method`, `Timer`, `Retransmissions` |
| `SipMessageRejectedSample` | `Reason` (`SipRejectReason`), `StatusCode` (0 for a dropped message) |
| `SipTransportFailureSample` | `Protocol`, `Error` (`SipTransportError`) |
| `SipAuthenticationSample` | `Direction` (`Client` or `Server`), `Status` |
| `SipRetransmissionSample` | `Method`, `Count` |
| `SipSessionEndSample` | `Cause` (`SipTelemetrySessionEndCause`), `DurationMs` |

Emitting with no subscribers allocates nothing. Conditions that need a person, such as a failed TLS handshake or a registration keep-alive that failed, are also logged at Warning; see [Logs](#logs).

## Logs

With `LoggerFactory` set, every component the stack creates logs through it, under a category named after its type, with event ids 2000-2999. A `SipEndpoint` gives the stack its own `LoggerFactory` unless `Stack.LoggerFactory` is set. Filter by category to see one area, for example `"HPD.Media.Sip.SipRegistration": "Debug"`.

| Category | Ids | What |
| --- | --- | --- |
| `HPD.Media.Sip.SipStack`, `HPD.Media.Sip.SipLimiter` | 2000-2099 | Request dispatch, handlers, stray responses, and the per-source rate limiter. |
| `HPD.Media.Sip.SipRegistration` | 2100-2149 | Registrations. |
| `HPD.Media.Sip.SipOptionsPinger` | 2150-2199 | OPTIONS pingers. |
| `HPD.Media.Sip.SipUdpTransport`, `HPD.Media.Sip.SipTlsTransport` | 2200-2299 | UDP listeners, TLS listeners and connectors. |
| `HPD.Media.Sip.SipTransactionLayer` | 2300-2399 | Transactions. |
| `HPD.Media.Sip.SipDialogLayer`, `HPD.Media.Sip.SipDialog`, `HPD.Media.Sip.SipSerialExecutor` | 2400-2499 | Dialogs and the serial executors of dialog sets. |
| `HPD.Media.Sip.SipInviteSession` | 2500-2599 | INVITE sessions. |
| `HPD.Media.Sip.SipReliableProvisionals` | 2600-2649 | Reliable provisional responses (RFC 3262). |
| `HPD.Media.Sip.SipSessionTimer` | 2650-2699 | Session timers (RFC 4028). |
| `HPD.Media.Sip.SipRefer` | 2700-2749 | REFER (RFC 3515). |
| `HPD.Media.Sip.SipTrace` | 2900-2999 | Every SIP message sent and received, at Trace level (`SipMessage`, 2900). |

Warning and Error report faults and protocol problems an operator acts on; Debug reports decisions and retries; Trace carries every message. No event is written per media packet. Events at Information and above carry no URIs or phone numbers: they name a host, an endpoint, a Call-ID, a method, or a status code. Passwords, digest responses, nonces, credential header values, and SDES keys are never written: messages logged under `HPD.Media.Sip.SipTrace` always pass through `SipRedaction.Default`, whatever `TraceRedaction` says. The message log costs nothing unless that category is enabled at Trace or a `Trace` handler is set. [Metrics And Events](/reference/metrics-and-events) lists every event.

```csharp
using System.Net;
using HPD.Media.Sip;
using Microsoft.Extensions.Logging;

public static class LoggedStack
{
    public static SipStackOptions Create(ILoggerFactory loggerFactory) => new()
    {
        Listeners = SipListenerOptions.Many(new IPEndPoint(IPAddress.Any, 5060), SipTransportProtocol.Udp, SipTransportProtocol.Tcp),
        LoggerFactory = loggerFactory
    };
}
```

## Threading And Disposal

Every member of `SipStack` may be called from any thread. One receive loop runs per UDP socket and per connection. Requests in a dialog go to that dialog's serial queue, so a slow handler delays only its own dialog; out-of-dialog requests wait in a bounded queue served by a pool of workers.

`DisposeAsync` stops the stack in this order: new requests get 503; pingers stop; registrations unregister and sessions end (CANCEL while calling, a final response while unanswered, BYE once confirmed) in parallel within 5 s; in-flight handlers are cancelled and awaited; then transactions, dialogs, listeners, connections (draining writes for up to 1 s), the owned resolver, and every timer are released. A second call waits for the first. After disposal, `SendRequest`, `SendRequestAsync`, `CreateInvite`, `CreateRegistration`, and `CreateOptionsPinger` throw `ObjectDisposedException`.

## Related

- [SipInviteSession](/reference/sip-invite-session): placing and answering calls over the stack.
- [SIP Registration](/reference/sip-registration): registering, OPTIONS pings, and NAT.
- [SIP DNS](/reference/sip-dns): how the next hop is found.
- [Observability](/guides/observability): logs and metrics in an application.
- [SIP Digest](/reference/sip-digest): credentials and inbound authentication.
