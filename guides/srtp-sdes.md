# SRTP With SDES

This guide encrypts SIP media with SRTP keyed by SDES, the RFC 4568 `a=crypto` lines that carry master keys inside the SDP. It covers the modes, the suites offered and accepted, key lifetimes and MKIs, rekeying, and what SDES does and does not protect. It is for developers running [SIP media](/guides/sip-media).

## When To Use This

PBXs, SIP trunks, and SIP phones key SRTP with SDES. `SipSdpNegotiator` writes and reads the `a=crypto` lines for you, and `SipRtpMedia` keys its transport with `RtpKeying.Sdes`. Use the lower-level `HPD-Media.Sdes` package directly when you negotiate SDP yourself. WebRTC calls do not use SDES; they key SRTP with DTLS ([Securing](/concepts/securing)).

## Security

::: warning
SDES keys travel in the SDP body, in the clear unless the signaling is encrypted. Anyone who can read the SIP messages can decrypt the media. `SdesMode.Required` is meaningful only when SIP runs over TLS; over UDP or TCP signaling it protects media from an observer of the media path who does not also see the signaling, and from nothing else.
:::

SDES also gives no identity check: whoever writes the SDP chooses the keys. Treat SRTP over SDES as exactly as trustworthy as the signaling channel and the peer at the other end of it.

## Choose A Mode

`SipMediaOptions.Sdes` takes an `SdesMode`:

| Mode | Offers | Answers an offer | Applying an answer |
| --- | --- | --- | --- |
| `Off` (default) | `RTP/AVP`, no `a=crypto` | Ignores offered keys; an `RTP/SAVP` offer fails with `CryptoUnusable` | Plain RTP |
| `BestEffort` | `RTP/AVP` with `a=crypto` lines | SRTP when a line is usable; plain RTP for an `RTP/AVP` offer without one; an `RTP/SAVP` offer without one fails with `CryptoUnusable` | SRTP when the answer carries a key, plain RTP when it carries none |
| `Required` | `RTP/SAVP` with `a=crypto` lines | Fails with `CryptoRequired` when the offer has no `a=crypto`, `CryptoUnusable` when no line is usable | Fails with `CryptoRequired` when the answer carries no key |

`Off` is the default because it is what every PBX and trunk accepts, and because SDES protects nothing over signaling an attacker can read. `BestEffort` is not universally accepted either: some peers refuse `a=crypto` in an `RTP/AVP` offer, and stock FreeSWITCH answers such an offer with 488. A caller that gets 488 to a best-effort offer re-offers with `SdesMode.Off` options. Use `Required` when SIP runs over TLS and the peer is configured for SRTP; use `BestEffort` toward peers you know accept it, such as Asterisk with `media_encryption_optimistic`.

`SipNegotiatedMedia.Suite` is the negotiated suite and `Srtp` the key material, both null for plain RTP. A switch between plain RTP and SRTP in a re-offer replaces the transport and the pipeline.

```csharp
using HPD.Calls.Sip;
using HPD.Media.Sdes;

// Only over SIP with TLS: SRTP or nothing, AES-256 first.
SipMediaOptions options = new()
{
    Sdes = SdesMode.Required,
    CryptoSuites = [SdesCryptoSuite.Aes256CmHmacSha1_80, SdesCryptoSuite.AesCm128HmacSha1_80]
};
```

## Suites

`SdesCryptoSuites` names eight suites. While `Sdes` is not `Off`, offers carry one `a=crypto` line per entry of `CryptoSuites`, tagged 1 to N in order, each with a fresh key and no lifetime or MKI. Answers accept any suite in `AcceptedCryptoSuites`.

| Suite name | `SdesCryptoSuite` | Key | Salt | Offered by default | Accepted by default |
| --- | --- | --- | --- | --- | --- |
| `AES_CM_128_HMAC_SHA1_80` | `AesCm128HmacSha1_80` | 16 | 14 | Yes, tag 1 | Yes |
| `AES_256_CM_HMAC_SHA1_80` | `Aes256CmHmacSha1_80` | 32 | 14 | Yes, tag 2 | Yes |
| `AES_CM_128_HMAC_SHA1_32` | `AesCm128HmacSha1_32` | 16 | 14 | Yes, tag 3 | Yes |
| `AES_256_CM_HMAC_SHA1_32` | `Aes256CmHmacSha1_32` | 32 | 14 | No | Yes |
| `AES_192_CM_HMAC_SHA1_80` | `Aes192CmHmacSha1_80` | 24 | 14 | No | Yes |
| `AES_192_CM_HMAC_SHA1_32` | `Aes192CmHmacSha1_32` | 24 | 14 | No | Yes |
| `AEAD_AES_128_GCM` | `AeadAes128Gcm` | 16 | 12 | No | Yes |
| `AEAD_AES_256_GCM` | `AeadAes256Gcm` | 32 | 12 | No | Yes |

Key and salt lengths are in bytes. The names are those of RFC 4568, RFC 6188, and RFC 7714. Parsing also accepts the `AES_CM_192_HMAC_SHA1_*` and `AES_CM_256_HMAC_SHA1_*` spellings some peers send, and compares names without regard to case. A suite outside the table, such as `F8_128_HMAC_SHA1_80`, parses with `Suite` null and is skipped.

## What An Answer Accepts

An answer takes the first offered line that is usable and answers it with the same tag and suite and a fresh local key. A line is usable when:

- its suite is implemented and in `AcceptedCryptoSuites`;
- it has exactly one key, of the suite's exact key and salt length, with a valid lifetime and MKI;
- its only session parameters, if any, are `WSH=n` with n of at least 64.

Lines with several keys, `KDR`, `UNENCRYPTED_SRTP`, `UNENCRYPTED_SRTCP`, `UNAUTHENTICATED_SRTP`, `FEC_ORDER`, `FEC_KEY`, or any unknown session parameter are skipped. MKIs are accepted. Lines that do not parse are skipped, as RFC 4568 section 7.1.1 asks.

Applying an answer to your offer, the answer may carry at most one `a=crypto` line, and its tag and suite must match an offered line; anything else fails with `AnswerMismatch`.

## Lifetimes And MKIs

Each key may carry a lifetime (`|2^20` or a decimal) and an MKI (`|1:4`, value and byte length), for example `a=crypto:1 AES_CM_128_HMAC_SHA1_80 inline:<key>|2^20|1:4`. Both are parsed and honored:

- **Lifetime.** The packets a master key may protect. Without one, the RFC 3711 maxima apply: 2^48 SRTP and 2^31 SRTCP packets. The SRTP layer counts per master key, across every SSRC, and a key that reaches its lifetime stops working: its protectors return `PacketProtectionStatus.KeyExpired`, and the session's `Alert` reports `RtpSessionAlert.KeyExpired` once.
- **MKI.** Each direction has its own. Your key's MKI is written into every packet you send (`OutboundMki`); the peer's must be in every packet you accept (`InboundMki`), and packets with another are rejected.

`SdesCrypto.CreateMaterial` keeps both per direction: your line's key, salt, MKI, and lifetime protect outbound packets, and the peer's protect inbound ones.

## Rekey

**The peer rekeys.** A re-offer with a new key, suite, or MKI arrives as media whose `Changes` has `SipMediaChange.Keys`. `SipRtpMedia.ApplyAsync` passes the new material to `RtpTransport.UpdateKeyingAsync` without replacing the transport: outbound packets use the new keys from the next one, and inbound packets try the new keys first and the previous ones for a 2 s grace period, or until a packet authenticates with the new keys. Each key gets a fresh replay window and rollover counter; SSRCs, sequence numbers, and timestamps carry on.

**You rekey.** Local keys stay the same across exchanges, so an unchanged re-offer gets a byte-identical answer. `SipSdpNegotiator.RenewKeys()` discards them, so the next offer or answer carries fresh ones. Do that when a key expires, or to rotate keys on a schedule:

```csharp
using HPD.Calls.Sip;
using HPD.Media.RtpTransport;

public static class Rekeying
{
    // Pass as SipRtpMediaHandlers.Alert. The handler runs on a media thread and must not block.
    public static Action<RtpTransportAlert> OnAlert(SipSdpNegotiator negotiator, Func<string, Task<string>> sendReInvite, SipRtpMedia media) =>
        alert =>
        {
            if (alert != RtpTransportAlert.KeyExpired)
            {
                return;
            }

            _ = Task.Run(async () =>
            {
                negotiator.RenewKeys();
                string answer = await sendReInvite(negotiator.CreateOffer()); // your signaling: re-INVITE, then the 200's SDP
                await media.ApplyAsync(await negotiator.ApplyAnswerAsync(answer));
            });
        };
}
```

## Key SRTP From SDES Yourself

Without `SipSdpNegotiator`, `HPD-Media.Sdes` gives you the pieces: `SdesCrypto.Generate` makes a key and salt from the operating system's cryptographically secure random number generator, `Format` writes a line's value, `TryParse` reads one, `Read` collects the `a=crypto` lines of an `SdpMediaSection`, `IsUsable` applies the rules above, and `CreateMaterial` builds `SrtpProtectionMaterial`. `RtpKeying.Sdes` turns the material into a session's keying:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.Sdes;
using HPD.Media.Transport;

SdesCryptoSuite suite = SdesCryptoSuite.AesCm128HmacSha1_80;

// Our line: tag 1, a fresh key and salt.
var local = new SdesCryptoAttribute(1, SdesCryptoSuites.GetName(suite), suite, [SdesCrypto.Generate(suite)], []);
string localValue = SdesCrypto.Format(local); // written as a=crypto:<localValue>

// The peer's line, as its SDP carries it: here with a 2^20 lifetime and a 4-byte MKI of 1.
SdesKeyParameter peerKey = SdesCrypto.Generate(suite) with { Lifetime = 1UL << 20, Mki = new byte[] { 0, 0, 0, 1 } };
string peerValue = SdesCrypto.Format(new SdesCryptoAttribute(1, "AES_CM_128_HMAC_SHA1_80", suite, [peerKey], []));

if (!SdesCrypto.TryParse(peerValue, out SdesCryptoAttribute? remote, out SdesParseError error))
{
    throw new InvalidOperationException($"The peer's a=crypto line does not parse ({error}).");
}

if (!SdesCrypto.IsUsable(remote!, [suite]))
{
    throw new InvalidOperationException("The peer's a=crypto line cannot key SRTP here.");
}

SrtpProtectionMaterial material = SdesCrypto.CreateMaterial(local, remote!);
RtpKeying keying = RtpKeying.Sdes(material); // RtpTransportOptions.Keying

Console.WriteLine($"tag {remote!.Tag}, {remote.SuiteName}, lifetime {remote.Keys[0].Lifetime}, MKI {Convert.ToHexString(remote.Keys[0].Mki.Span)}");
Console.WriteLine($"{material.Profile}: outbound MKI '{Convert.ToHexString(material.OutboundMki.Span)}', inbound MKI {Convert.ToHexString(material.InboundMki.Span)}, inbound lifetime {material.InboundKeyLifetime}");
```

It prints:

```text:no-line-numbers
tag 1, AES_CM_128_HMAC_SHA1_80, lifetime 1048576, MKI 00000001
Aes128CmHmacSha1_80: outbound MKI '', inbound MKI 00000001, inbound lifetime 1048576
```

`RtpKeying.Sdes` copies the material, always allows MKIs, and takes an optional `SrtpPacketProtectionOptions` for the replay window (64 by default, up to 1024). It throws `ArgumentException` when the key or salt lengths do not match the profile, an MKI is longer than 128 bytes, a lifetime is zero, or the replay window is outside 1 to 64. The session protects packets from the first one and runs no handshake. All its sessions count against the same key lifetimes.

`SdesParseError` says why a value failed: `Syntax`, `Tag` (not 1 to 9 digits, or zero), `KeyMethod` (anything but `inline`), `Base64`, `KeyLength`, `Lifetime` (not `2^n` with n at most 48, or a decimal from 1 to 2^48), or `Mki` (not `value:length` with a length of 1 to 128). [SDES](/reference/sdes) lists every member.

## What Is Verified

Transport pairs over loopback UDP ran with all eight suites, with an MKI in one direction, with `a=crypto` lines formatted, parsed, and turned into material. Two `SipRtpMedia` bindings negotiated PCMU with telephone-event and SDES and carried audio both ways, a digit, a hold, and a resume. The AES-192 and AES-256 key derivation and keystreams were checked against the RFC 6188 known answers, and AES-256-GCM against RFC 7714.

Against Asterisk 22.11.0 (pjsip, res_srtp) and FreeSWITCH 1.11.3 in Docker, `Required` calls ran with `AES_CM_128_HMAC_SHA1_80` and `AES_CM_128_HMAC_SHA1_32` on both, and FreeSWITCH also with `AES_256_CM_HMAC_SHA1_80`, `AES_256_CM_HMAC_SHA1_32`, `AEAD_AES_128_GCM`, and `AEAD_AES_256_GCM`; a rekey through a re-INVITE worked on both. The Asterisk image refuses AES-192, AES-256, and AES-GCM with 488, because they are not built into its res_srtp. FreeSWITCH accepts AES-192 but its bundled libsrtp derives AES-192 keys differently from RFC 6188, so AES-192 does not interoperate with it. `BestEffort` gave SRTP with Asterisk (`media_encryption_optimistic`) and 488 from FreeSWITCH. See [Compatibility](/reference/compatibility#sip-equipment).

## Pitfalls

### AnswerMismatch From ApplyAnswerAsync

The peer answered with a tag it was not offered, a different suite under an offered tag, or several `a=crypto` lines. Compare its answer with your offer.

### Plain RTP Where You Expected SRTP

With `BestEffort`, an answer without `a=crypto` gives plain RTP and `Suite` null. Check `Suite`, or use `Required` over TLS.

### Packets Rejected After A Peer's Key Expires

When the peer's lifetime runs out, inbound packets stop authenticating with `KeyExpired`. Handle `RtpTransportAlert.KeyExpired` and rekey.

## Next

- [SIP Media](/guides/sip-media): the offer/answer and media these keys protect.
- [SRTP](/guides/srtp): the profiles, MKIs, lifetimes, and protectors underneath.
- [SDES](/reference/sdes): every member of `HPD-Media.Sdes`.
- [SipSdpNegotiator](/reference/sip-sdp-negotiator): `RenewKeys` and the SDES failures.
