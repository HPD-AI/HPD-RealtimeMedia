# SIP DNS

How a [`SipStack`](/reference/sip-stack) finds the next hop for a SIP URI (RFC 3263): `ISipResolver`, the built-in `SipDnsResolver` with NAPTR, SRV, and A/AAAA, and the types they exchange. This page is for developers who connect to PBXs and trunks by domain name, run behind split DNS, or supply their own resolver.

| Type | Kind | Summary |
| --- | --- | --- |
| `ISipResolver` | interface | Turns a URI into the ordered list of next hops, and hears about failed ones. |
| `SipDnsResolver` | sealed class | The RFC 3263 resolver every stack uses unless you give it another. |
| `SipDnsResolverOptions` | sealed record | Name servers, timeouts, caching, transport preference, demotion. |
| `SipResolveRequest` | record struct | The transports the caller can use, and whether it needs TLS. |
| `SipTarget` | record struct | One next hop: transport, address, TLS identity, domain. |
| `SipResolutionException`, `SipResolutionFailure` | sealed class, enum | A URI that resolves to no usable target. |

All are in the namespace `HPD.Media.Sip`, package `HPD-Media.Sip`.

## How A Request Uses The Resolver

The stack resolves the next hop once per request: the first Route when it is a loose router, else the Request-URI. It walks the returned targets on a transport error, a timeout without any response (Timer B or F, or `SipTimerOptions.InviteFailoverTimeout`), and a 503, each attempt a new transaction with a new Via branch, and calls `ReportFailure` for each target that failed (RFC 3263 section 4.3). `SipSendOptions.Target` bypasses resolution. The request asks only for transports the stack has listeners for, and for TLS when the Request-URI or next hop is `sips`.

## ISipResolver

```csharp
public interface ISipResolver
{
    ValueTask<IReadOnlyList<SipTarget>> ResolveAsync(SipUri target, SipResolveRequest request, CancellationToken cancellationToken);
    void ReportFailure(SipTarget target, TimeSpan? retryAfter);
}

public readonly record struct SipResolveRequest(IReadOnlyList<SipTransportProtocol>? Available, bool Secure);
public readonly record struct SipTarget(SipTransportProtocol Protocol, IPEndPoint EndPoint, string? TlsHost, string Domain);
```

| Member | Summary |
| --- | --- |
| `ResolveAsync` | Returns at least one target, most preferred first. The URI's `maddr` parameter, when present, names the host to resolve. Throws `SipResolutionException` when no usable target exists. |
| `ReportFailure` | Records that a target failed, so later resolutions list it after the others. `retryAfter` is a 503's `Retry-After`; the target stays demoted at least that long. |
| `Available` | The transports the caller can send on, or null for all. No target with another transport is returned; a list of one forces that transport. |
| `Secure` | TLS is required even for a `sip` URI (the `_sips` service). A `sips` URI always requires it. |
| `TlsHost` | For TLS, the identity the server certificate must match: the domain of the resolved URI, never a name learned from DNS (RFC 5922 section 4). Null for UDP and TCP. |
| `Domain` | The host that was resolved, as written (an IPv6 address without brackets). |

Implementations must be safe for concurrent use. Set one as `SipStackOptions.Resolver`; the stack does not dispose a resolver it was given.

| `SipResolutionFailure` | Meaning |
| --- | --- |
| `NotFound` | The name does not exist or has no usable address records. |
| `NoUsableTransport` | The URI requires a transport the caller cannot use: an unsupported or unavailable `transport` parameter, `sips` without TLS, or `sips` with `transport=udp`. |
| `UnsupportedUri` | Not a `sip` or `sips` URI, or no host. |
| `Timeout` | No name server answered in time. |
| `ServerFailure` | Every name server that answered reported SERVFAIL, REFUSED, or NOTIMP, or sent malformed data. |

`SipResolutionException` carries `Failure` and the `Host` that was being resolved. A request whose next hop does not resolve completes with a synthesized 503 and `SipClientTransactionFailure.ResolutionFailed`.

## SipDnsResolver

```csharp
public sealed class SipDnsResolver : ISipResolver, IAsyncDisposable
{
    public const int DefaultPort = 5060;
    public const int DefaultTlsPort = 5061;
    public SipDnsResolver(SipDnsResolverOptions? options = null);
    public ValueTask<IReadOnlyList<SipTarget>> ResolveAsync(SipUri target, SipResolveRequest request, CancellationToken cancellationToken);
    public void ReportFailure(SipTarget target, TimeSpan? retryAfter);
    public ValueTask DisposeAsync();
}
```

The constructor throws `ArgumentException` for an option out of range. `DisposeAsync` cancels lookups in flight and stops accepting resolutions. A stack that creates its own resolver disposes it.

### The Procedure

| Step | Rule (RFC 3263 section 4) |
| --- | --- |
| Transport | The URI's `transport` parameter. Else, for a numeric host or an explicit port, TLS for `sips` and UDP otherwise (the first available transport in `TransportPreference` when UDP is not available). Else NAPTR decides. |
| Numeric host | Used as is, with the URI's port, or 5060 (5061 for TLS). |
| Explicit port | Skips SRV: A/AAAA on that port. |
| Known transport, no port | SRV `_sip._udp`, `_sip._tcp`, or `_sips._tcp`, then A/AAAA on the default port when there are no SRV records or the query fails. |
| Neither | NAPTR, keeping `SIP+D2U`, `SIP+D2T`, and `SIPS+D2T` records with flag `s` and an empty regexp whose transport is available (only `SIPS+D2T` when TLS is required), sorted by order, then preference. Records that share the first usable order are all expanded in preference order; a later order is used only when the earlier ones yield no target. Without a usable NAPTR record, SRV per available transport in `TransportPreference` order; without SRV, A/AAAA on the default port with UDP (TLS when required). |
| SRV order | Ascending priority; within a priority, the RFC 2782 weighted random selection. Every SRV target expands to all its addresses. A single SRV record with target `.` means the service is not offered. |
| Demotion | Targets reported failed are listed last while demoted. |

SRV and address records in a response's additional section are used without new queries. Answers are cached by name and type for their TTL, capped by `MaxTtl`; negative answers for the SOA minimum (RFC 2308), capped by `MaxNegativeTtl`. CNAME chains are followed up to 8 hops, and concurrent identical queries share one network query. Addresses from DNS list IPv4 before IPv6; addresses from the operating system keep its order.

### Queries

NAPTR and SRV go to name servers through a built-in client: UDP with EDNS(0), each attempt from a new ephemeral port with a new random message ID. A response is accepted only from the queried server's address and port, with the query's ID and opcode, echoing the question; anything else, malformed datagrams included, is ignored until the attempt times out. A truncated response is retried over TCP on the same server. Attempts go round the servers in order. SERVFAIL moves to the next server; REFUSED, NOTIMP, and transport errors take a server out of the remaining attempts; FORMERR, NOTIMP, or BADVERS to a query with EDNS repeats it without EDNS.

A and AAAA lookups go through the operating system by default (`Dns.GetHostAddressesAsync`), which honors hosts files, VPN split DNS, and scoped resolvers.

## SipDnsResolverOptions

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `NameServers` | `IReadOnlyList<IPEndPoint>?` | null | The servers for NAPTR and SRV. Null uses the operating system's (interface DNS addresses, then `/etc/resolv.conf`), read again every 30 s. Port 0 means 53. An empty list turns NAPTR and SRV off: every domain resolves through A/AAAA on the default port. |
| `QueryTimeout` | `TimeSpan` | 1 s | How long each attempt waits. Positive. |
| `AttemptsPerServer` | `int` | 2 | How many times each server is tried, 1 to 10. |
| `OperatingSystemAddressLookup` | `bool` | true | Whether A and AAAA go through the operating system. Single-label and `.local` names always do. False sends them to `NameServers`. |
| `OperatingSystemAddressTtl` | `TimeSpan` | 60 s | How long an operating-system lookup is cached, since it reports no TTL. Failed lookups are cached for the smaller of this and `MaxNegativeTtl`. Zero turns caching off. |
| `MaxTtl` | `TimeSpan` | 1 hour | The longest a positive answer is cached, whatever its TTL. |
| `MaxNegativeTtl` | `TimeSpan` | 5 minutes | The longest a negative answer is cached. Answers without an SOA record are not cached. |
| `TransportPreference` | `IReadOnlyList<SipTransportProtocol>` | UDP, TCP, TLS | The order transports are tried in when the URI and NAPTR leave the choice open. Non-empty, no duplicates. |
| `FailedTargetDemotion` | `TimeSpan` | 30 s | How long a reported target is listed last. A longer 503 `Retry-After` extends it, up to `MaxTtl`. Zero turns demotion off. |
| `MaxCacheEntries` | `int` | 1,024 | The most cached answers; at least 1. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock for TTLs, demotion, and timeouts. |

::: info
On macOS the discovered name servers are the primary resolver of `scutil --dns`; per-domain resolvers that a VPN installs are not included. Set `NameServers` when SRV records live behind such a resolver.
:::

This stack resolves through a company resolver and prefers TCP when NAPTR leaves the choice open:

```csharp
using System.Net;
using HPD.Media.Sip;

public static class CompanyDns
{
    public static SipStackOptions Create() => new()
    {
        Listeners =
        [
            new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) },
            new SipListenerOptions { Protocol = SipTransportProtocol.Tcp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }
        ],
        Resolver = new SipDnsResolver(new SipDnsResolverOptions
        {
            NameServers = [new IPEndPoint(IPAddress.Parse("10.0.0.53"), 53)],
            TransportPreference = [SipTransportProtocol.Tcp, SipTransportProtocol.Udp, SipTransportProtocol.Tls]
        })
    };

    public static async Task ShowAsync(SipStack stack, CancellationToken cancellationToken)
    {
        IReadOnlyList<SipTarget> targets = await stack.Resolver.ResolveAsync(
            SipUri.Parse("sip:example.com"), new SipResolveRequest(null, false), cancellationToken);
        foreach (SipTarget target in targets)
        {
            Console.WriteLine($"{target.Protocol} {target.EndPoint} (TLS identity {target.TlsHost ?? "none"})");
        }
    }
}
```

A resolver passed in `SipStackOptions.Resolver` belongs to you: dispose it after the stack.

## Statistics

With the built-in resolver, `SipStackStatistics` reports `DnsQueries`, `DnsCacheHits`, `DnsCacheMisses`, `DnsTimeouts`, `DnsResponsesIgnored` (mismatched responses, a spoofing defense), and `DnsCoalescedLookups`. With another `ISipResolver` implementation they stay 0.

## Related

- [SipStack](/reference/sip-stack): `SipSendOptions.Target` and the failover rules.
- [SIP Registration](/reference/sip-registration): registering to `sip:domain`.
- [SipInviteSession](/reference/sip-invite-session): calls whose INVITEs fail over across targets.
