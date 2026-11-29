# SDES

Every public member of `HPD-Media.Sdes`, which reads and writes the SDP security descriptions of RFC 4568 (`a=crypto`) and turns them into SRTP key material. This page is for developers who negotiate SDP themselves; [SRTP With SDES](/guides/srtp-sdes) explains the modes and rules `SipSdpNegotiator` builds on them.

| Type | Kind | Summary |
| --- | --- | --- |
| `SdesCrypto` | static class | Parses, formats, generates, reads, checks, and turns lines into material. |
| `SdesCryptoAttribute` | sealed record | One parsed `a=crypto` value. |
| `SdesKeyParameter` | record struct | One key of a line: key, salt, lifetime, MKI. |
| `SdesParseError` | enum | Why a value failed to parse. |
| `SdesCryptoSuite` | enum | The eight suites. |
| `SdesCryptoSuites` | static class | Suite names, key and salt lengths, and SRTP profiles. |

All are in the namespace `HPD.Media.Sdes`, package `HPD-Media.Sdes`:

```bash
dotnet add package HPD-Media.Sdes
```

The package references only `HPD-Media.Sdp` and `HPD-Media.Transport`. Pair the material it creates with `HPD-Media.Srtp`, or with `RtpKeying.Sdes` from `HPD-Audio.Rtp`. All members are thread-safe.

::: warning
SDES keys are only as confidential as the signaling that carries the SDP. Use them with SIP over TLS.
:::

## SdesCrypto

```csharp
public static class SdesCrypto
{
    public const string AttributeName = "crypto";
    public const ulong MaximumLifetime = 1UL << 48;
    public const int MaximumMkiLength = 128;
    public const int MinimumWindowSizeHint = 64;

    public static bool TryParse(ReadOnlySpan<char> value, out SdesCryptoAttribute? attribute, out SdesParseError error);
    public static string Format(SdesCryptoAttribute attribute);
    public static SdesKeyParameter Generate(SdesCryptoSuite suite);
    public static IReadOnlyList<SdesCryptoAttribute> Read(in SdpMediaSection media);
    public static bool IsUsable(SdesCryptoAttribute attribute, ReadOnlySpan<SdesCryptoSuite> accepted);
    public static SrtpProtectionMaterial CreateMaterial(SdesCryptoAttribute local, SdesCryptoAttribute remote);
}
```

| Constant | Value | Meaning |
| --- | --- | --- |
| `AttributeName` | `crypto` | The SDP attribute name. |
| `MaximumLifetime` | 2^48 | The largest lifetime a line can signal, in packets. |
| `MaximumMkiLength` | 128 | The longest MKI, in bytes. |
| `MinimumWindowSizeHint` | 64 | The smallest `WSH=n` an answerer accepts. |

### TryParse

Parses the text after `a=crypto:` with the RFC 4568 grammar: `tag 1*WSP crypto-suite 1*WSP key-params *(1*WSP session-param)`. Fields may be separated by several spaces or tabs. The tag is 1 to 9 digits, not zero. Each key is `inline:<base64 key||salt>`, optionally followed by `|lifetime` and `|value:length`, in either order (the one with a `:` is the MKI); several keys are separated by `;`. Base64 may omit its padding and must decode to exactly the suite's key length plus salt length. A lifetime is `2^n` with n at most 48, or a decimal from 1 to 2^48. An MKI length is 1 to 128 bytes and must hold the value; on a line with several keys every key needs an MKI of the same length.

A suite this library does not implement parses with `Suite` null and `Keys[0].Key` holding the whole decoded value, so an answerer can skip it. On failure `attribute` is null and `error` says why.

### Format

Writes a value back, without `a=crypto:`: the tag, the suite name, base64 with padding, a lifetime as `2^n` when it is a power of two and as a decimal otherwise, an MKI as `value:length`, then the session parameters. Throws `ArgumentException` when the attribute is not a valid line: a tag outside 1 to 999,999,999, a suite name that is not letters, digits, and underscores, no key, a bad key, or a session parameter with whitespace.

### Generate

A fresh key and salt of the suite's lengths from the operating system's cryptographically secure random number generator, with no lifetime and no MKI. Throws `ArgumentOutOfRangeException` for an undefined suite.

### Read

The media-level `a=crypto` lines of a section, in order. Lines that do not parse are skipped, as RFC 4568 section 7.1.1 has an answerer ignore lines it does not understand.

### IsUsable

True when the line can key SRTP here: its suite is implemented and in `accepted`; it has exactly one key of the suite's lengths with a valid lifetime and MKI; and its only session parameters are `WSH=n` with n of at least 64. Lines with `KDR`, `UNENCRYPTED_SRTP`, `UNENCRYPTED_SRTCP`, `UNAUTHENTICATED_SRTP`, `FEC_ORDER`, `FEC_KEY`, any unknown parameter, or several keys are not usable.

### CreateMaterial

Builds `SrtpProtectionMaterial` from your line (outbound) and the peer's line (inbound). Each direction keeps its own key, salt, MKI (`OutboundMki`, `InboundMki`), and lifetime (`OutboundKeyLifetime`, `InboundKeyLifetime`), so the result needs `AllowMki` when either line carries an MKI; `RtpKeying.Sdes` always allows it. Throws `ArgumentException` when the lines name different or unimplemented suites, or either does not have exactly one valid key.

## SdesCryptoAttribute

```csharp
public sealed record SdesCryptoAttribute(
    int Tag,
    string SuiteName,
    SdesCryptoSuite? Suite,
    IReadOnlyList<SdesKeyParameter> Keys,
    IReadOnlyList<string> SessionParameters);
```

| Member | Meaning |
| --- | --- |
| `Tag` | Pairs an answer line with the offered line, 1 to 999,999,999. |
| `SuiteName` | The suite name as it appeared on the line. |
| `Suite` | The suite, or null for one this library does not implement. |
| `Keys` | The keys; more than one only with MKIs. A line with several keys is not usable. |
| `SessionParameters` | The session parameters as written, such as `WSH=128` or `UNENCRYPTED_SRTCP`. |

## SdesKeyParameter

```csharp
public readonly record struct SdesKeyParameter(ReadOnlyMemory<byte> Key, ReadOnlyMemory<byte> Salt, ulong? Lifetime, ReadOnlyMemory<byte> Mki);
```

| Member | Meaning |
| --- | --- |
| `Key` | The master key; for an unimplemented suite, the whole decoded value. |
| `Salt` | The master salt; empty for an unimplemented suite. |
| `Lifetime` | The master key lifetime in packets, or null when the line gives none (the RFC 3711 maxima apply). |
| `Mki` | The master key identifier, big-endian in its signaled length, or empty. |

## SdesParseError

| Value | Meaning |
| --- | --- |
| `None` | The value parsed. |
| `Syntax` | A missing field, an invalid character, or a malformed key parameter. |
| `Tag` | The tag is not 1 to 9 digits, or is zero. |
| `KeyMethod` | A key method other than `inline`. |
| `Base64` | The key and salt are not valid base64. |
| `KeyLength` | The decoded key and salt are not exactly the suite's key length plus salt length. |
| `Lifetime` | Not `2^n` with n at most 48 or a decimal from 1 to 2^48, or given twice. |
| `Mki` | Not `value:length` with a length of 1 to 128 that holds the value, given twice, or missing or of differing lengths on a line with several keys. |

## SdesCryptoSuite

```csharp
public enum SdesCryptoSuite
{
    AesCm128HmacSha1_80 = 0,
    AesCm128HmacSha1_32 = 1,
    Aes192CmHmacSha1_80 = 2,
    Aes192CmHmacSha1_32 = 3,
    Aes256CmHmacSha1_80 = 4,
    Aes256CmHmacSha1_32 = 5,
    AeadAes128Gcm = 6,
    AeadAes256Gcm = 7
}
```

| Value | Name | Key | Salt | SRTP profile | Standard |
| --- | --- | --- | --- | --- | --- |
| `AesCm128HmacSha1_80` | `AES_CM_128_HMAC_SHA1_80` | 16 | 14 | `Aes128CmHmacSha1_80` | RFC 4568 |
| `AesCm128HmacSha1_32` | `AES_CM_128_HMAC_SHA1_32` | 16 | 14 | `Aes128CmHmacSha1_32` | RFC 4568 |
| `Aes192CmHmacSha1_80` | `AES_192_CM_HMAC_SHA1_80` | 24 | 14 | `Aes192CmHmacSha1_80` | RFC 6188 |
| `Aes192CmHmacSha1_32` | `AES_192_CM_HMAC_SHA1_32` | 24 | 14 | `Aes192CmHmacSha1_32` | RFC 6188 |
| `Aes256CmHmacSha1_80` | `AES_256_CM_HMAC_SHA1_80` | 32 | 14 | `Aes256CmHmacSha1_80` | RFC 6188 |
| `Aes256CmHmacSha1_32` | `AES_256_CM_HMAC_SHA1_32` | 32 | 14 | `Aes256CmHmacSha1_32` | RFC 6188 |
| `AeadAes128Gcm` | `AEAD_AES_128_GCM` | 16 | 12 | `AeadAes128Gcm` | RFC 7714 |
| `AeadAes256Gcm` | `AEAD_AES_256_GCM` | 32 | 12 | `AeadAes256Gcm` | RFC 7714 |

Key and salt lengths are in bytes. The `_32` suites shorten the SRTP tag to 32 bits; SRTCP keeps the 80-bit tag.

## SdesCryptoSuites

```csharp
public static class SdesCryptoSuites
{
    public static ReadOnlySpan<SdesCryptoSuite> All { get; }
    public static bool TryParse(ReadOnlySpan<char> name, out SdesCryptoSuite suite);
    public static string GetName(SdesCryptoSuite suite);
    public static SrtpProtectionProfile GetProfile(SdesCryptoSuite suite);
    public static int GetKeyLength(SdesCryptoSuite suite);
    public static int GetSaltLength(SdesCryptoSuite suite);
}
```

| Member | Summary |
| --- | --- |
| `All` | Every suite, in enum order. |
| `TryParse` | Reads a registered name, or the `AES_CM_192_HMAC_SHA1_80`, `AES_CM_192_HMAC_SHA1_32`, `AES_CM_256_HMAC_SHA1_80`, and `AES_CM_256_HMAC_SHA1_32` spellings some peers send, without regard to case. False for any other name. |
| `GetName` | The registered name. |
| `GetProfile` | The `SrtpProtectionProfile` the suite keys. |
| `GetKeyLength`, `GetSaltLength` | The master key length (16, 24, or 32) and salt length (14, or 12 for AEAD) in bytes. |

`GetName`, `GetProfile`, `GetKeyLength`, and `GetSaltLength` throw `ArgumentOutOfRangeException` for an undefined suite.

## Related

- [SRTP With SDES](/guides/srtp-sdes): modes, suites offered and accepted, lifetimes, and rekeying.
- [SRTP](/guides/srtp): the profiles and protectors the material keys.
- [SipSdpNegotiator](/reference/sip-sdp-negotiator): SDES inside SIP offer/answer.
- [Standards](/reference/standards): RFC 4568 and the other RFCs implemented.
