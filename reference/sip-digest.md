# SIP Digest

Digest authentication in `HPD-Media.Sip` (RFC 3261 section 22, RFC 7616, RFC 8760): `SipCredentials`, which answer challenges from registrars, proxies, and trunks, and `SipDigestServer`, which challenges and verifies requests that arrive. This page is for developers who register with a PBX, call through an authenticating trunk, or authenticate phones and trunks that send to them.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipCredentials` | sealed record | A username and a password or HA1 values, for a realm and a set of algorithms. |
| `SipDigestAlgorithm` | enum | `Md5`, `Md5Sess`, `Sha256`, `Sha256Sess`, `Sha512_256`, `Sha512_256Sess`. |
| `SipDigestSelection` | enum | Which challenge to answer when a realm offers several. |
| `SipAuthenticationFailedException`, `SipAuthenticationFailureReason` | sealed class, enum | Credentials that did not get through. |
| `SipDigestServer`, `SipDigestServerOptions` | sealed class, sealed record | Stateless nonces, challenges, and verification for one realm. |
| `SipDigestSecret`, `SipDigestSecretLookup` | sealed record, delegate | A user's password or HA1 values, and how the server finds them. |
| `SipDigestVerification`, `SipDigestVerificationStatus` | record struct, enum | The outcome of a verification. |
| `SipInboundAuthenticationOptions` | sealed record | Inbound authentication that the stack applies before handlers run. |

All are in the namespace `HPD.Media.Sip`, package `HPD-Media.Sip`.

## Answer Challenges

`SipCredentials` go wherever the stack may be challenged: `SipSendOptions.Credentials`, `SipInviteOptions.Credentials` (a list), `SipUasOptions.Credentials`, `SipRegistrationOptions.Credentials`, and `SipOptionsPingerOptions.Credentials`.

```csharp
public sealed record SipCredentials
{
    public required string UserName { get; init; }
    public string? Password { get; init; }
    public IReadOnlyDictionary<SipDigestAlgorithm, string>? Ha1 { get; init; }
    public string Realm { get; init; } = "*";
    public IReadOnlyList<SipDigestAlgorithm> Algorithms { get; init; } // MD5, SHA-256, SHA-512-256
    public SipDigestSelection Selection { get; init; } = SipDigestSelection.ServerOrder;
}
```

| Member | Effect |
| --- | --- |
| `UserName` | Sent in `username`, or hashed when the challenge asks for `userhash`. Required. |
| `Password` | The password; null when only `Ha1` values are known. |
| `Ha1` | Precomputed H(username:realm:password) as hexadecimal, keyed by algorithm, for stores that keep only HA1. A `-sess` variant uses its own entry, else its base algorithm's. Used in preference to `Password`. HA1 depends on the realm, so set `Realm` to the realm the values were computed for. |
| `Realm` | The realm these credentials answer, compared without regard to case, or `"*"` for any realm. |
| `Algorithms` | The algorithms these credentials may answer with: MD5, SHA-256, and SHA-512-256 by default. Add the `-sess` variants to allow them. A challenge without `algorithm` means MD5. |
| `Selection` | `ServerOrder`: the first challenge, in the server's order, whose algorithm is allowed (the RFC 8760 recommendation). `ClientOrder`: the first algorithm in `Algorithms` that the server offered. |

Credentials need a `Password` or at least one `Ha1` value, and at least one algorithm; each `Ha1` value must be a hexadecimal digest of its algorithm's length. `ToString` names the username, realm, algorithms, and which kind of secret is present, never the secret.

How challenges are answered:

- `WWW-Authenticate` (401) is answered with `Authorization`, `Proxy-Authenticate` (407) with `Proxy-Authorization`. Each retry is a new transaction with CSeq + 1.
- Exactly one header per realm. Servers that offer several algorithms for one realm get an answer to the one `Selection` picks, because some PBXs fail on several `Authorization` headers.
- `qop=auth` when offered, `auth-int` when it is the only qop offered, and the RFC 2069 form when the challenge has no qop. `nc` counts per nonce; `cnonce` is 16 random bytes per nonce. `opaque` and `algorithm` are echoed as challenged; `algorithm` is omitted when the challenge omitted it.
- The answered challenges are kept for the request, so a proxy's credentials stay on it when a registrar challenges as well.
- A realm challenged again without `stale=true` after it was answered means the credentials were rejected. `stale=true` with a new nonce retries with the same credentials, at most three times. A request is challenged at most five times.

A 401 or 407 for a realm without matching credentials, or with no challenge the credentials can answer, is not an authentication failure: it comes back as the final response. When credentials are rejected, `SendRequestAsync` throws `SipAuthenticationFailedException`, an INVITE ends with `SipSessionEndCause.AuthenticationFailed`, and a registration attempt fails with `SipRegistrationException.AuthenticationFailure` set.

```csharp
public sealed class SipAuthenticationFailedException : Exception
{
    public SipAuthenticationFailedException(string realm, int statusCode, SipAuthenticationFailureReason reason);
    public string Realm { get; }
    public int StatusCode { get; }
    public SipAuthenticationFailureReason Reason { get; }
}
```

| `SipAuthenticationFailureReason` | Meaning |
| --- | --- |
| `CredentialsRejected` | The server challenged again after the credentials were sent. |
| `StaleNonceLimit` | The server answered `stale=true` more than three times in one request. |
| `RoundLimit` | The request was challenged more than five times. |

These credentials answer a trunk that keeps only SHA-256 HA1 values, and nothing else:

```csharp
using HPD.Media.Sip;

public static class TrunkCredentials
{
    public static SipCredentials Create(string ha1Sha256) => new()
    {
        UserName = "trunk-user",
        Realm = "trunk.example.com",
        Ha1 = new Dictionary<SipDigestAlgorithm, string> { [SipDigestAlgorithm.Sha256] = ha1Sha256 },
        Algorithms = [SipDigestAlgorithm.Sha256]
    };
}
```

## Inbound Authentication

Set `SipStackOptions.InboundAuthentication` and the stack challenges out-of-dialog requests before their handler runs:

```csharp
public sealed record SipInboundAuthenticationOptions
{
    public required SipDigestServer Server { get; init; }
    public required SipDigestSecretLookup Lookup { get; init; }
    public IReadOnlyList<SipMethod> Methods { get; init; } = [SipMethod.Invite];
    public bool Proxy { get; init; }
    public Func<SipRequest, SipTransportInfo, bool>? Exempt { get; init; }
}
```

| Option | Effect |
| --- | --- |
| `Server` | Issues the challenges and verifies the credentials. |
| `Lookup` | Finds a user's secret. |
| `Methods` | The methods that require credentials; INVITE by default. ACK and CANCEL are never challenged (RFC 3261 section 22.1) and throw `ArgumentException` when listed. |
| `Proxy` | 407 with `Proxy-Authenticate` instead of 401 with `WWW-Authenticate`. |
| `Exempt` | Exempts a request, for example from a trusted peer address. |

| Verification | Answer |
| --- | --- |
| `Valid` | The request goes on; `SipIncomingRequest.AuthenticatedUserName` holds the user. |
| `Missing`, `StaleNonce`, `AlgorithmNotAllowed` | A fresh challenge, with `stale=true` for a stale nonce. |
| `Malformed` | 400. |
| `UnknownUser`, `WrongResponse`, `ForeignNonce`, `Replayed` | A new challenge while the source's rejection budget (`SipLimits.StatelessErrorsPerSecondPerSource`) lasts, then 403 once, then silence. |

Requests inside a dialog are not challenged. The stack counts verifications in `Statistics.GetAuthenticationVerifications(status)`.

```csharp
using System.Net;
using System.Security.Cryptography;
using HPD.Media.Sip;

public static class AuthenticatedTrunk
{
    public static SipStackOptions Create(IReadOnlyDictionary<string, string> passwords) => new()
    {
        Listeners = [new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }],
        InboundAuthentication = new SipInboundAuthenticationOptions
        {
            Server = new SipDigestServer(new SipDigestServerOptions { Realm = "sip.example.com", Key = RandomNumberGenerator.GetBytes(32) }),
            Lookup = (user, realm, cancellationToken) =>
                ValueTask.FromResult(passwords.TryGetValue(user, out string? password) ? new SipDigestSecret { Password = password } : null),
            Methods = [SipMethod.Invite, SipMethod.Message]
        }
    };
}
```

## SipDigestServer

```csharp
public sealed class SipDigestServer
{
    public SipDigestServer(SipDigestServerOptions options);
    public string Realm { get; }
    public SipResponse CreateChallenge(SipRequest request, bool proxy = false, bool stale = false);
    public ValueTask<SipDigestVerification> VerifyAsync(SipRequest request, SipDigestSecretLookup lookup, bool proxy = false, CancellationToken cancellationToken = default);
}
```

| Member | Summary |
| --- | --- |
| Constructor | Throws `ArgumentException` for an invalid option. |
| `CreateChallenge` | A 401 with one `WWW-Authenticate` per configured algorithm in order, or with `proxy` a 407 with `Proxy-Authenticate`, all sharing one fresh nonce bound to the request's Call-ID. `stale` sets `stale=true`, so the client retries with the new nonce without new credentials. The To tag is left to the layer that sends it. |
| `VerifyAsync` | Verifies the request's `Authorization` headers, or with `proxy` its `Proxy-Authorization` headers, against its method, Request-URI, Call-ID, CSeq, and body. |

Nonces are stateless: the issue time, random bytes, and an HMAC-SHA256 over them, the realm, and the Call-ID, so any instance with the same key verifies any instance's nonces. Verification checks, in order, the HMAC (`ForeignNonce`), the `uri`, the user, the response compared in constant time, the nonce age (`StaleNonce` only for a right response), then replay: with qop the nonce count must grow per nonce; without qop a nonce is accepted once per Call-ID and CSeq. Retransmissions never reach the verifier. Instances are thread safe.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Realm` | `string` | required | The realm challenged for and accepted. |
| `Key` | `ReadOnlyMemory<byte>` | required | At least 32 random bytes that sign nonces. Servers sharing the key verify each other's nonces. |
| `Algorithms` | `IReadOnlyList<SipDigestAlgorithm>` | MD5, SHA-256 | One challenge each, in this order of preference; no duplicates. MD5 comes first because some PBX clients fail when a stronger algorithm leads. |
| `NonceLifetime` | `TimeSpan` | 5 minutes | How long a nonce is accepted; an older one gets a `stale=true` challenge. Positive. |
| `QopAuth` | `bool` | true | Whether challenges offer `qop="auth"`. |
| `BindNonceToCallId` | `bool` | true | Whether a nonce verifies only within the Call-ID it challenged. |
| `ReplayCacheCapacity` | `int` | 100,000 | Nonces the replay cache tracks. When full, the least recently used entry is dropped, and nonces issued before a dropped live entry are answered as stale. At least 1. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock that stamps and ages nonces. |

```csharp
public delegate ValueTask<SipDigestSecret?> SipDigestSecretLookup(string userName, string realm, CancellationToken cancellationToken);

public sealed record SipDigestSecret
{
    public string? Password { get; init; }
    public IReadOnlyDictionary<SipDigestAlgorithm, string>? Ha1 { get; init; }
}

public readonly record struct SipDigestVerification(SipDigestVerificationStatus Status, string? UserName, SipDigestAlgorithm? Algorithm)
{
    public bool IsValid { get; }
    public bool ChallengeStale { get; }
}
```

The lookup returns null for an unknown user; `realm` is always the server's realm. A secret's `Ha1` values are used in preference to its `Password`, and `ToString` reveals neither. `ChallengeStale` is true for `StaleNonce`.

| `SipDigestVerificationStatus` | Meaning |
| --- | --- |
| `Valid` | The right response, a fresh nonce issued for this call, not replayed. |
| `Missing` | No credentials for the server's realm. Challenge. |
| `Malformed` | A parameter missing, `username` with `username*`, a bad `nc`, an unknown `qop`, `userhash`, or a `uri` that differs from the Request-URI. Answer 400. |
| `UnknownUser` | The lookup found no such user. |
| `WrongResponse` | A wrong password, or a request altered on the way. |
| `StaleNonce` | The response is right but the nonce expired. Challenge with `stale: true`. |
| `ForeignNonce` | The nonce was not issued by a server with the key, or was issued for another Call-ID. |
| `Replayed` | The nonce count did not grow, or a nonce without qop was used again for the same request. |
| `AlgorithmNotAllowed` | An algorithm the server does not offer, or one the secret has no HA1 for. |

`SipDigestServer` also works inside your own handler, for a REGISTER you serve as a registrar:

```csharp
using System.Security.Cryptography;
using HPD.Media.Sip;

public static class Registrar
{
    public static void Map(SipStack stack, SipDigestSecretLookup lookup)
    {
        var digest = new SipDigestServer(new SipDigestServerOptions { Realm = "example.com", Key = RandomNumberGenerator.GetBytes(32) });
        stack.MapRequest(SipMethod.Register, async (request, cancellationToken) =>
        {
            SipDigestVerification verification = await digest.VerifyAsync(request.Request, lookup, cancellationToken: cancellationToken);
            if (verification.Status == SipDigestVerificationStatus.Malformed)
            {
                await request.RespondAsync(400, cancellationToken: cancellationToken);
                return;
            }

            if (!verification.IsValid)
            {
                SipResponse challenge = digest.CreateChallenge(request.Request, stale: verification.ChallengeStale);
                SipResponse response = request.CreateResponse(challenge.StatusCode);
                foreach (string value in challenge.Headers.GetAll("WWW-Authenticate"))
                {
                    response.Headers.Add("WWW-Authenticate", value);
                }

                await request.SendResponseAsync(response, cancellationToken);
                return;
            }

            SipResponse ok = request.CreateResponse(200);
            foreach (SipContact contact in request.Request.Contact)
            {
                ok.Headers.Add("Contact", contact.Address + ";expires=300");
            }

            await request.SendResponseAsync(ok, cancellationToken);
        });
    }
}
```

## Related

- [SipStack](/reference/sip-stack): where `InboundAuthentication` and the rate limits are set.
- [SIP Registration](/reference/sip-registration): credentials for a registrar.
- [SipInviteSession](/reference/sip-invite-session): credentials for INVITEs and requests in their dialogs.
