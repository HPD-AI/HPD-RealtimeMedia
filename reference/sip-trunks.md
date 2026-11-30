# SIP Trunks

Every public type that configures a SIP trunk for `SipEndpoint`: the trunk and its inbound, outbound, and registration parts, provider presets, how incoming calls are matched to trunks, phone numbers, address ranges, the outbound addressing, the call limiter, and the trunk status. This page is for developers who configure providers and PBXs and need the exact rules.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipTrunk` | sealed record | One provider or PBX, in both directions. |
| `SipInboundTrunk` | sealed record | Who may send calls through the trunk, and how they authenticate. |
| `SipOutboundTrunk` | sealed record | Where calls through the trunk go, as whom, and the provider's limits. |
| `SipTrunkRegistration` | sealed record | A registration that receives calls on a registered contact. |
| `SipTrunkPresets`, `TwilioSipEdge`, `TelnyxRegion` | static class, enums | Trunks preconfigured for Twilio Elastic SIP Trunking and Telnyx. |
| `SipTrunkMatcher`, `SipTrunkMatch`, `SipTrunkMatchStatus`, `SipTrunkMatchContext`, `SipRegistrationBinding` | class, records, enum | Matches an incoming INVITE to a trunk. |
| `SipUriPhoneNumbers` | static class | Reads the telephone number of a `sip:`, `sips:`, or `tel:` URI as a `PhoneNumber`. |
| `SipAddressRange` | sealed class | An IPv4 or IPv6 address or CIDR block. |
| `SipOutboundAddressing` | sealed record | The Request-URI, From, To, and headers of an outbound INVITE. |
| `SipCallIdentity` | sealed record | The identity read from an incoming INVITE. |
| `SipHistoryInfoEntry` | sealed record | One `History-Info` entry (RFC 7044). |
| `SipCallLimiter`, `SipCallLease` | sealed classes | Concurrency and calls-per-second limits of a trunk. |
| `SipTrunkStatus` | sealed record | A snapshot of a trunk's registration and calls. |

All are in the namespace `HPD.Audio.Sip`, package `HPD-Audio.Sip`. The numbers they use, `PhoneNumber` and `PhoneNumberFormat`, are in `HPD.Audio.Calls`, shared with carrier calls. Trunks are configuration: immutable records validated when the `SipEndpoint` (or a `SipTrunkMatcher`) is built, which throws `ArgumentException` naming the trunk and the problem.

```csharp
using HPD.Audio.Sip;
using HPD.Media.Sip;

public static class Trunks
{
    public static IReadOnlyList<SipTrunk> All { get; } =
    [
        new SipTrunk
        {
            Name = "provider",
            DefaultCountryCode = "1",
            Inbound = new SipInboundTrunk
            {
                AllowedSources = [SipAddressRange.Parse("198.51.100.0/30")],
                Numbers = ["+15551230000", "+15551230001"]
            },
            Outbound = new SipOutboundTrunk
            {
                Address = "sip.provider.test",
                Transport = SipTransportProtocol.Tls,
                Credentials = new SipCredentials { UserName = "app", Password = "secret" },
                Numbers = ["+15551230000"],
                MaxConcurrentCalls = 20,
                MaxCallsPerSecond = 1
            },
            Media = new SipAudioCallOptions { Encryption = SipMediaEncryption.Required }
        },
        new SipTrunk
        {
            Name = "extension-1001",
            Registration = new SipTrunkRegistration
            {
                Registrar = SipUri.Parse("sip:pbx.example.com"),
                AddressOfRecord = SipNameAddress.Parse("<sip:1001@pbx.example.com>"),
                Credentials = new SipCredentials { UserName = "1001", Password = "secret" }
            }
        }
    ];
}
```

## SipTrunk

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Name` | `string` | required | Unique among the endpoint's trunks, compared without regard to case; no leading or trailing spaces or control characters. Shown in status and call information, and part of the route of its calls: `sip:{Name}` in `AudioCall.Route`, in metric tags, and in `AudioCallDialRequest.Route`. |
| `Inbound` | `SipInboundTrunk?` | null | The calls this trunk sends you. |
| `Outbound` | `SipOutboundTrunk?` | null | Where your calls through it go. |
| `Registration` | `SipTrunkRegistration?` | null | Registers to receive calls on a contact. |
| `DefaultCountryCode` | `string?` | null | The E.164 country code (1 to 3 digits, no plus) of national numbers written without one. See [Numbers](#numbers). |
| `Media` | `SipAudioCallOptions?` | null | Call options of this trunk's calls in both directions; null uses the endpoint's `Calls`. |

A trunk has at least one of `Inbound`, `Outbound`, and `Registration`. Credentials on any part need a `UserName` and a `Password` (or `Ha1` values), and a realm or `*`.

## SipInboundTrunk

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `AllowedSources` | `IReadOnlyList<SipAddressRange>` | empty (any source) | The addresses and CIDR blocks calls may come from. |
| `Numbers` | `IReadOnlyList<string>` | empty (any number) | The called numbers this trunk accepts, compared by digits. The called number is the Request-URI user, else the To user. |
| `AllowedCallers` | `IReadOnlyList<string>` | empty (any caller) | Caller numbers allowed; others get 403. The caller is the From user, or the asserted identity when `TrustIdentity` is set. |
| `Authentication` | `SipCredentials?` | null | Credentials callers must prove with digest: an INVITE without them gets 401 with `WWW-Authenticate`. |
| `TrustIdentity` | `bool` | false | Uses this trunk's `P-Asserted-Identity` for the caller (RFC 3325). Set it only for trunks whose sources or digest authenticate them. |
| `Realm` | `string?` | null | The challenge realm; null uses the realm of `Authentication`, else `SipEndpointOptions.DigestRealm`. Needs `Authentication`. |

With both `AllowedSources` and `Authentication`, a call must pass both.

## SipOutboundTrunk

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Address` | `string` | required | The provider's host name or IP address with an optional port, such as `acme.pstn.twilio.com`, `sip.telnyx.com:5061`, or `[2001:db8::10]:5060`; no scheme, user, or parameters. |
| `Transport` | `SipTransportProtocol?` | null | The transport; null selects by RFC 3263 (NAPTR, then SRV, then UDP). When set, number Request-URIs carry `;transport=`. |
| `Credentials` | `SipCredentials?` | null | Answers the provider's 401 and 407 challenges. |
| `Numbers` | `IReadOnlyList<string>` | empty | Caller IDs this trunk may present. When not empty, a call's `From` must be one of them, and the first is the default. |
| `FromHost` | `string?` | null | The host in the From URI; null uses the host of `Address`. |
| `NumberFormat` | `PhoneNumberFormat` | `E164WithPlus` | How numbers are written in the Request-URI, To, and From. |
| `UserEqualsPhone` | `bool` | false | Adds `;user=phone` to number URIs (RFC 3261 section 19.1.6). |
| `OutboundProxy` | `IReadOnlyList<SipUri>` | empty | Proxies to send through, as a preloaded Route. |
| `Headers` | `IReadOnlyDictionary<string, string>` | empty | Headers added to every INVITE; reserved headers are refused; a header also set on a call takes the call's value. |
| `MaxConcurrentCalls` | `int?` | null | The most calls through the trunk at once; a call over it fails with `busy`. |
| `MaxCallsPerSecond` | `double?` | null | The most new calls per second; calls start at least `1 / MaxCallsPerSecond` seconds apart. |
| `CallsPerSecondWait` | `TimeSpan` | 10 s | How long a call waits for its calls-per-second slot before failing with `busy`; zero fails at once. |

```csharp
public static bool IsReservedHeader(string name)
```

True for the headers the SIP stack writes itself, which `Headers` on a trunk or a dial request may not set: Via, From, To, Call-ID, CSeq, Contact, Route, Record-Route, Max-Forwards, Authorization, Proxy-Authorization, every `Content-` header, and the compact forms `v`, `f`, `t`, `i`, `m`, `l`, `c`, `e`.

## SipTrunkRegistration

| Property | Type | Default | Meaning |
| --- | --- | --- | --- |
| `Registrar` | `SipUri` | required | The Request-URI of every REGISTER, normally `sip:domain`. |
| `AddressOfRecord` | `SipNameAddress` | required | The To of every REGISTER, such as `<sip:1001@pbx.example.com>`; it needs a user part. |
| `Credentials` | `SipCredentials` | required | Answers the registrar's challenges. |
| `Expires` | `TimeSpan` | 10 minutes | The requested binding lifetime in whole seconds; a 423 raises it to the registrar's `Min-Expires`. |
| `Advanced` | `SipRegistrationOptions?` | null | Refresh ratio, transport, outbound proxy, Contact rewrite, RFC 5626 instance id and reg-id, keep-alive, Contact parameters. Its `Registrar`, `AddressOfRecord`, `Credentials`, and `Expires` are replaced by this record's. |

`ToRegistrationOptions()` builds the `SipRegistrationOptions` the endpoint registers with. The endpoint registers at `StartAsync` and keeps the binding up with [`SipRegistration`](/reference/sip-registration): refreshes, retries with backoff, NAT Contact rewrite. A failed registration shows in `SipEndpoint.Trunks`. A registration trunk without `Outbound` places calls through its registrar: the registrar's host is the target, numbers are written as dialed, the address of record is the From, and the registration's Service-Route and connection are reused.

## PhoneNumberFormat

In `HPD.Audio.Calls`.

| Value | Writes | For |
| --- | --- | --- |
| `E164WithPlus` (default) | `+15551234567` | Providers that require E.164 with a plus in the Request-URI. |
| `E164` | `15551234567` | Providers that expect E.164 digits without the plus. |
| `AsDialed` | The number as dialed, separators removed, no country code added | PBX extensions, short codes, and dial plans. |

## Presets

`SipTrunkPresets` builds trunks for two providers from their own documentation, read on 2026-11-29. Each returns an ordinary `SipTrunk`, so every value can be changed with `with`. The values are pinned by a test in the library; providers change their hosts and ranges, so check them against the provider before going live.

```csharp
public static SipTrunk TwilioElasticSipTrunking(string name, string terminationName, SipCredentials? credentials,
    IReadOnlyList<string> numbers, TwilioSipEdge edge = TwilioSipEdge.Default, bool secure = false, SipAudioCallOptions? media = null)
public static SipTrunk Telnyx(string name, SipCredentials credentials, IReadOnlyList<string> numbers,
    TelnyxRegion region = TelnyxRegion.UnitedStates, bool register = false, SipAudioCallOptions? media = null)
public static IReadOnlyList<SipAddressRange> TwilioSignalingAddresses { get; }
public static IReadOnlyList<SipAddressRange> TelnyxSignalingAddresses(TelnyxRegion region)
```

| Preset | Sets |
| --- | --- |
| `TwilioElasticSipTrunking` | `Outbound.Address` `{terminationName}.pstn.twilio.com`, or `{terminationName}.pstn.{edge}.twilio.com` for an edge; with `secure`, port 5061 over TLS. `NumberFormat` `E164WithPlus` (Twilio refuses other numbers with 400). `Numbers` as given, at least one (Twilio accepts only the account's numbers and verified caller IDs). `MaxCallsPerSecond` 1, Twilio's default per trunk and region. `Inbound.AllowedSources` `TwilioSignalingAddresses`. Media: PCMU then PCMA when `media` is given; with `secure`, also `Encryption` `Required` with `AesCm128HmacSha1_80` then `AesCm128HmacSha1_32` (Secure Trunking refuses unencrypted calls). `credentials` null means Twilio authorizes the endpoint by its IP address. |
| `Telnyx` | `Outbound.Address` the region's proxy (`sip.telnyx.com` for the United States), resolved by NAPTR and SRV. `Credentials` the connection's user name and password. `NumberFormat` `E164WithPlus`. `MaxCallsPerSecond` 20, Telnyx's limit per source address or user name. The header `X-Telnyx-Username` with the user name. `Inbound.AllowedSources` the region's `TelnyxSignalingAddresses`. With `register`, a `Registration` of `sip:{user}@{proxy}` at the proxy. No media: `media` becomes the trunk's media as given, since Telnyx states no codec order. |

| `TwilioSipEdge` | Termination host |
| --- | --- |
| `Default` | `{name}.pstn.twilio.com` |
| `Ashburn`, `Umatilla` | North America Virginia, Oregon |
| `Dublin`, `Frankfurt` | Europe Ireland, Frankfurt |
| `Singapore`, `Tokyo`, `Sydney` | Asia Pacific |
| `SaoPaulo` | South America São Paulo (`sao-paulo`) |

| `TelnyxRegion` | Proxy | Signaling addresses |
| --- | --- | --- |
| `UnitedStates` | `sip.telnyx.com` | 192.76.120.10, 64.16.250.10 |
| `Europe` | `sip.telnyx.eu` | 185.246.41.140, 185.246.41.141 |
| `Australia` | `sip.telnyx.com.au` | 103.115.244.145, 103.115.244.146 |
| `Canada` | `sip.telnyx.ca` | 192.76.120.31, 64.16.250.13 |
| `MiddleEast` | `sip.telnyx.me` | 185.246.42.128, 185.246.42.129, 185.246.43.0/24 |
| `Asia` | `sip.telnyx.asia` | 103.115.244.158, 103.115.244.159 |

`TwilioSignalingAddresses` holds one /30 per Twilio edge: 54.172.60.0/30, 54.244.51.0/30, 54.171.127.192/30, 35.156.191.128/30, 54.65.63.192/30, 54.169.127.128/30, 54.252.254.64/30, and 177.71.206.192/30. A trunk's `Media` replaces the endpoint's `Calls` for its calls, so pass the endpoint's call options as `media` to keep their ports, bind address, and timers. `TwilioElasticSipTrunking` throws `ArgumentException` for a name that is empty or not a host label, or no caller ID; both throw `ArgumentOutOfRangeException` for an undefined edge or region.

```csharp
using HPD.Audio.Sip;
using HPD.Media.Sip;

SipTrunk twilio = SipTrunkPresets.TwilioElasticSipTrunking(
    "twilio", terminationName: "acme", credentials: null, numbers: ["+15551230000"], edge: TwilioSipEdge.Dublin);
SipTrunk telnyx = SipTrunkPresets.Telnyx(
    "telnyx", new SipCredentials { UserName = "acme", Password = "secret" }, ["+15557654321"], TelnyxRegion.Europe, register: true);

// Providers change their ranges: add one before this library follows.
SipTrunk widened = twilio with
{
    Inbound = twilio.Inbound! with { AllowedSources = [.. SipTrunkPresets.TwilioSignalingAddresses, SipAddressRange.Parse("203.0.113.0/30")] }
};
Console.WriteLine($"{twilio.Outbound!.Address} {telnyx.Outbound!.Address} {widened.Inbound!.AllowedSources.Count}");
```

In configuration, `"Preset": "Twilio"` or `"Telnyx"` on a trunk selects a preset, and every trunk key set beside it overrides the preset's value; see [Configuration Schema](/reference/configuration-schema). [SIP Trunk Providers](/guides/sip-trunk-providers) has the provider-side setup. No call through either provider's trunk is verified by these docs.

## Matching

`SipTrunkMatcher` picks the trunk of an incoming INVITE. `SipEndpoint` builds one from `Trunks`; build your own to test a configuration:

```csharp
using System.Net;
using HPD.Audio.Sip;
using HPD.Media.Sip;

public static class MatchCheck
{
    public static string Describe(IReadOnlyList<SipTrunk> trunks, IPAddress source, SipRequest invite)
    {
        var matcher = new SipTrunkMatcher(trunks); // throws ArgumentException for an ambiguous set
        SipTrunkMatch match = matcher.Match(new IPEndPoint(source, 5060), invite);
        return match.IsMatched ? $"trunk {match.Trunk.Name}" : $"{match.Status}: answer {match.ResponseStatus}";
    }
}
```

The rules, in order:

1. **Registration trunks.** A trunk with `Registration` matches the INVITEs its registrar delivers: those whose Request-URI user is the registered Contact user or the address-of-record user, or that arrive on the registration's connection. A user match outranks a connection match, and a registration match outranks every other trunk. Such a trunk matches nothing else; its `Inbound` part, when present, filters those calls.
2. **Source.** Among trunks with `Inbound`, the longest matching source prefix wins, and any source match beats an any-source trunk. A trunk with `10.1.2.3/32` takes the calls from that address while a trunk with `10.0.0.0/8` takes the rest.
3. **Number.** Then a trunk that lists the called number beats one that accepts any number.
4. **Authentication.** The chosen trunk's `Authentication` must be satisfied (401 challenge; 403 for another user's credentials).
5. **Caller.** `AllowedCallers` filters the caller (403). It runs only after authentication, so an unauthenticated request learns nothing about it.

| `SipTrunkMatchStatus` | Response |
| --- | --- |
| `Matched` | None: the call proceeds. |
| `UnknownSource` | 403 |
| `NumberNotAccepted` | 404 |
| `AuthenticationRequired` | 401 with a challenge |
| `AuthenticationFailed` | 403 |
| `CallerNotAllowed` | 403 |

The constructor refuses trunk sets in which a call could match two trunks with neither winning: the same source range (or both any source) with equal number specificity and overlapping numbers; or one trunk more specific in source and the other in number, unless a third trunk covers the overlap; and two registration trunks with the same address-of-record user. `Match` therefore never guesses. The matcher is immutable and thread-safe.

| Member | Meaning |
| --- | --- |
| `SipTrunkMatcher(IReadOnlyList<SipTrunk> trunks)` | Validates the trunks and builds the matcher. |
| `Trunks` | The trunks, in configuration order. |
| `TryGetTrunk(name, out trunk)` | Finds a trunk by name, without regard to case. |
| `TryGetOutboundTrunk(name, out trunk)` | The named trunk if it can place calls; with a null name, the only trunk that can (one with `Outbound` or `Registration`). |
| `Match(source, invite, context)` | Matches an INVITE. `SipTrunkMatchContext` carries the connection it arrived on, the registrations' live `SipRegistrationBinding`s, and the user whose digest credentials verified. |
| `SipTrunkMatch` | `Status`, `Trunk`, `CalledNumber`, `CallerNumber`, `IsMatched`, and `ResponseStatus` (null, 401, 403, or 404). |

## Numbers

`PhoneNumber` (in `HPD.Audio.Calls`) parses what people and trunks write: `+1 (555) 123-4567`, `15551234567`, `tel:+1-555-123-4567`, and local numbers with a `phone-context` such as `8631234;phone-context=+1-914-555`. Parsing removes the separators `- . ( )` (and spaces in typed text), keeps a leading `+`, and reads the `ext` and `phone-context` parameters. A global number has 1 to 15 digits.

| Member | Meaning |
| --- | --- |
| `Parse(text)`, `TryParse(text, out number)` | Parses a number; `Parse` throws `FormatException`. |
| `TryParseSubscriber(subscriber, allowHexDigits, out number)` | Parses an RFC 3966 telephone-subscriber (a number and its parameters, no spaces), as it appears after `tel:` or in a SIP user part. |
| `TryWithParameters(phoneContext, extension, out number)` | The number with its `phone-context` and `ext` replaced. |
| `Digits` | The digits without the plus or separators. |
| `IsGlobal` | Written with a leading `+`. |
| `PhoneContext`, `Extension` | The `phone-context` and `ext` of a local number, or null. |
| `IsDecimal` | `Digits` holds only decimal digits. |
| `E164Digits` | The E.164 digits when the number states them, else null. |
| `Matches(other, defaultCountryCode)` | The comparison trunks use, by digits. |
| `Format(format, defaultCountryCode)`, `TryFormat(...)` | Writes the number in a `PhoneNumberFormat`; `Format` throws `FormatException` when the number has no E.164 form. |
| `Equals` | The exact RFC 3966 comparison. |
| `IsValidCountryCode(code)` | 1 to 3 digits, not starting with 0. |
| `MaxE164Digits` | 15. |

`Matches` compares digits only, so `+15551234567`, `15551234567`, and `tel:+1-555-123-4567` match: a decimal number without a plus is taken as E.164 digits. A national number without its country code (`5551234567`) never matches an E.164 number, unless the trunk's `DefaultCountryCode` is set; then it matches as a national number of that country, and outbound numbers without a plus get the code in the E.164 formats. Local numbers with a domain context match only the same digits in the same domain. Extensions are ignored.

`SipUriPhoneNumbers.TryGetPhoneNumber(this SipUri? uri, out PhoneNumber? number)` reads the number of a URI: the subscriber of a `tel:` URI, or a `sip:`/`sips:` user part that is a number (with `user=phone`, an RFC 3966 subscriber that may hold the hexadecimal digits of local numbers; without, decimal digits, `*`, and `#` with an optional plus). `sip:anonymous@...` and other names are not numbers.

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using HPD.Media.Sip;

PhoneNumber typed = PhoneNumber.Parse("+1 (555) 123-4567");
Console.WriteLine(typed.Format(PhoneNumberFormat.E164)); // 15551234567

if (SipUri.Parse("sip:5551234567@sip.example.com;user=phone").TryGetPhoneNumber(out PhoneNumber? fromUri))
{
    Console.WriteLine(fromUri.Matches(typed, defaultCountryCode: "1")); // True
}
```

A call's `From.Number` and `To.Number` are these numbers in E.164 with the plus, using the trunk's `DefaultCountryCode` for national numbers; see [Call Identity](/guides/call-identity).

## SipAddressRange

A single address (`203.0.113.7`, `2001:db8::7`) or a CIDR block (`54.172.60.0/30`, `2001:db8::/32`). `Parse` and `TryParse` read one, with surrounding whitespace allowed and no brackets; `FromAddress` and `Create(address, prefixLength)` build one. Bits after the prefix are cleared, so `192.0.2.77/24` is `192.0.2.0/24`. IPv4-mapped IPv6 addresses count as the IPv4 address they carry, so a dual-stack socket's peer matches IPv4 ranges. `Contains`, `Overlaps`, `AddressFamily`, `Network`, `PrefixLength`, and `IsSingleAddress` read it.

## SipOutboundAddressing

`SipOutboundAddressing.Create(trunk, to, from, displayName, assertIdentity, anonymous, headers)` builds what `PlaceCallAsync` sends, which is useful to check a trunk's addressing without placing a call:

| Property | Value |
| --- | --- |
| `RequestUri` | A number target: `sip:<number>@<Address>[;transport=...][;user=phone]` in the trunk's `NumberFormat`. A `sip:`/`sips:` target as given. |
| `To` | The Request-URI without its routing parameters (`user=phone` stays). |
| `From` | `<sip:<caller>@<FromHost>>` with an optional display name; for an anonymous call `"Anonymous" <sip:anonymous@anonymous.invalid>`. |
| `AssertedIdentity` | The `P-Asserted-Identity` with the real caller, or null. |
| `Anonymous` | Whether `Privacy: id` is added. |
| `Headers` | The trunk's headers, then the call's. |

`ApplyHeaders(request)` adds `Headers`, the asserted identity, and the privacy header to a request. `Create` throws `ArgumentException` when the trunk cannot place calls, the target or caller ID is malformed or not allowed, or a header is reserved.

## SipCallIdentity

`SipCallIdentity.FromInvite(invite, trustIdentity)` reads an incoming INVITE: `CallerNumber`, `CalledNumber`, `CallerUri`, `CalledUri`, `ToUri`, `CallerDisplayName`, `AssertedIdentities` (only with `trustIdentity`), `Privacy`, `IsPrivate`, `Diversion`, and `HistoryInfo`, the same values as [`SipCallInfo`](/reference/sip-audio-call#sipcallinfo). `IsAnonymous(uri)` tells whether a URI is an anonymous caller's. `SipHistoryInfoEntry` gives one `History-Info` entry's `Target`, `Index`, `Rc`, `Mp`, `Np`, `Reason`, and `IsPrivate`.

## SipCallLimiter

The limits of one outbound trunk. `SipEndpoint` creates one per trunk; `new SipCallLimiter(outboundTrunk)` or `new SipCallLimiter(maxConcurrentCalls, maxCallsPerSecond, callsPerSecondWait)` creates one on its own.

| Member | Meaning |
| --- | --- |
| `AcquireAsync(ct)` | Takes a slot for an outbound call: fails at once with `AudioCallException` (`Busy`) at the concurrency limit; otherwise reserves the next calls-per-second start and waits for it, or fails with `Busy` when it is more than `CallsPerSecondWait` away. A waiting call already counts against the concurrency limit; a cancelled wait gives its slot back. |
| `TryAcquire(out lease)` | Takes a concurrency slot without pacing, as the endpoint does for incoming calls. |
| `ActiveCalls`, `WaitingCalls`, `RefusedCalls` | The calls holding a slot, those waiting for their start, and how many were refused. |
| `MaxConcurrentCalls`, `MaxCallsPerSecond`, `CallsPerSecondWait` | The limits. |

`SipCallLease` holds the slot until it is disposed, when the call ends; `IsReleased` tells whether it was. Disposing twice releases once.

## SipTrunkStatus

`SipEndpoint.Trunks` returns one per trunk:

| Property | Type | Meaning |
| --- | --- | --- |
| `Name` | `string` | The trunk's name. |
| `RegistrationState` | `SipRegistrationState?` | `Idle`, `Registering`, `Registered`, `Failed`, `Unregistering`, `Unregistered`; null for a trunk that does not register. |
| `RegistrationFailureStatus` | `int?` | The status of the last failed registration attempt, or null. |
| `ActiveCalls` | `int` | Calls holding a slot of the trunk's limiter, waiting ones included. |
| `WaitingCalls` | `int` | Outbound calls waiting for their calls-per-second start. |
| `RefusedCalls` | `long` | Calls the trunk's limits refused. |
| `MaxConcurrentCalls`, `MaxCallsPerSecond` | `int?`, `double?` | The limits, or null. |

## Related

- [SipEndpoint](/reference/sip-endpoint): the endpoint the trunks configure.
- [Answer SIP Calls](/guides/sip-calls): trunks for incoming calls.
- [SIP Trunk Providers](/guides/sip-trunk-providers): settings per provider.
- [SIP Registration](/reference/sip-registration): the registration behind `SipTrunkRegistration`.
- [Configuration Schema](/reference/configuration-schema): trunks and presets from configuration.
