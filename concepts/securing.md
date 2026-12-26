# Securing

This page explains how a call encrypts its media with DTLS-SRTP, what that protects, and what it leaves to your application. It is for anyone deploying calls or deciding what the signaling server must guard.

## What Needs Solving

Once two peers have a network path, anyone on that path can read or change their packets. Voice needs encryption and integrity, and the peers need keys to do it.

The peers could agree on keys over the path itself, but then each needs proof that the other end is the peer it negotiated with, and not someone in the middle. Neither side has a certificate from an authority: browsers make throwaway self-signed certificates. The proof has to come from somewhere both peers already trust.

## How HPD-RealtimeMedia Solves It

A call uses DTLS-SRTP (RFC 5763, RFC 5764). Each side puts the SHA-256 fingerprint of its certificate in its SDP as `a=fingerprint`. After ICE selects a path, the two sides run a DTLS 1.2 handshake over it. Both present certificates, and each checks the other's against the fingerprint from the SDP. The handshake then exports keys for SRTP, which protects every RTP and RTCP packet that follows.

```text:no-line-numbers
  Signaling (your HTTP)                  Media path (UDP, after ICE)

  offer   a=fingerprint:sha-256 AA:..   DTLS 1.2 handshake
          a=setup:actpass                 certificates exchanged,
  answer  a=fingerprint:sha-256 BB:..     each checked against the
          a=setup:active                  fingerprint from the SDP
              |                                     |
              +--------- binds the two -------------+
                                                    |
                                          SRTP keys exported (RFC 5764)
                                                    |
                                          SRTP and SRTCP packets
```

The fingerprint is what ties the encrypted media to the signaling. Peer certificates are not chain-validated; the fingerprint check is the identity check. The call's [`WebRtcPeerConnection`](/reference/peer-connection) runs the handshake and always checks the peer's certificate against the `a=fingerprint` of its description before it derives keys, so no call skips the check.

### The Certificate

Unless you set `WebRtcCallOptions.Certificate`, each call creates its own self-signed ECDSA P-256 certificate, valid for 30 days, and disposes it when the call ends. A certificate you set is used for every call made with those options, and the call does not dispose it.

### DTLS Roles

One side is the DTLS client and the other the server. The role follows the `a=setup` attribute of the media section (RFC 5763 section 5):

| Local `a=setup` | Remote `a=setup` | Local DTLS role |
| --- | --- | --- |
| `active` | any | Client |
| `passive` | any | Server |
| `actpass` | `passive` | Client |
| `actpass` | anything else | Server |

When HPD answers, it answers `active` to an offer of `actpass` and `passive` to an offer of `active`. A browser offers `actpass`, so when HPD answers a browser it is the DTLS client. When HPD offers, it offers `actpass` and the browser's answer decides; Chrome answers `active`, which makes HPD the server.

As a server, the default handshake keeps reading after the handshake completes, for at least the handshake timeout (10 seconds by default). If the server's last flight is lost, the client retransmits its own final flight, and the lingering server answers it again instead of leaving the client to time out. As a client it does not linger. `BouncyCastleDtlsSrtpHandshake.ForCalls` sets this per role, and `RealtimeMediaDefaults.WebRtc` uses it.

### SRTP

The DTLS handshake also picks the SRTP protection profile. `SrtpProfiles` lists the profiles the call accepts, in preference order:

| Profile | Value in `SrtpProfiles` | Protection |
| --- | --- | --- |
| `AEAD_AES_128_GCM` (RFC 7714) | `SrtpProtectionProfile.AeadAes128Gcm` | AES-GCM authenticated encryption. First by default. |
| `AES_CM_128_HMAC_SHA1_80` (RFC 3711) | `SrtpProtectionProfile.Aes128CmHmacSha1_80` | AES counter mode with an 80-bit HMAC-SHA1 tag. Second by default. |

The DTLS server chooses: it takes the first profile in its own list that the client offered. So the order in `SrtpProfiles` decides only when HPD is the server. When HPD answers Chrome, HPD is the client and Chrome chooses; in testing Chrome chose `AES_CM_128_HMAC_SHA1_80`. Both profiles have carried audio against Chrome.

Every inbound SRTP and SRTCP packet is authenticated before it is used. Packets that fail authentication are dropped, and a replay window drops packets that repeat one already received: 1024 packets on WebRTC and LiveKit calls, 64 on SIP calls. `Statistics.RefusedPackets` on the call counts them.

### When The Check Fails

If the DTLS handshake fails, or the peer's certificate does not match its SDP fingerprint, the call fails with `dtls_failed`: `call.Failure` is `DtlsFailed`, `call.State` is `Failed`, `call.End` is `CallEnd.Failed`, and `WaitForConnectedAsync` throws a `CallException`. The tests cause this by replacing the fingerprint in an answer with one from another certificate. Anything that rewrites the SDP between the peers does the same. [Failure Reasons](/reference/failure-reasons#dtls-failed) covers where the reason surfaces.

## What Is Not Protected

DTLS-SRTP secures the media path between the two peers that exchanged SDP. It cannot check that the SDP itself came from the right party:

- **Signaling.** Whoever can change the SDP in transit can put in their own fingerprint and sit in the middle of the call. Serve the offer endpoint over HTTPS in production, so the fingerprints arrive intact.
- **Who may call.** The endpoint answers any valid offer it receives. Authentication, authorization, and rate limits belong to your web application; see [ASP.NET Core](/guides/aspnet-core).
- **ICE traffic.** Connectivity checks are authenticated with the ICE password from the SDP, not encrypted. They reveal the candidate addresses. See [Connecting](/concepts/connecting).
- **RTP headers.** SRTP encrypts the payload, the audio and video itself. The RTP header, with its sequence number, timestamp, and SSRC, is authenticated but sent in the clear.

## Options

These options on `WebRtcCallOptions` control DTLS and SRTP:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Dtls` | `Func<DtlsRole, ISecureHandshake>` | `BouncyCastleDtlsSrtpHandshake.ForCalls()` in `RealtimeMediaDefaults.WebRtc` | Creates the DTLS-SRTP handshake for the role the SDP resolved. Required. |
| `Certificate` | `X509Certificate2?` | `null` | The DTLS certificate. Null creates a self-signed ECDSA P-256 certificate per call. |
| `SrtpProfiles` | `IReadOnlyList<SrtpProtectionProfile>` | `AeadAes128Gcm`, then `Aes128CmHmacSha1_80` | The SRTP profiles, in preference order. |

`Dtls` is a factory, not a handshake, because the role is known only after the descriptions are exchanged. To bring another DTLS implementation, return your own `ISecureHandshake` from it.

This sample reuses one certificate for every call and gives the handshake more time:

```csharp
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using HPD.Calls.WebRTC;
using HPD.Media.Dtls.BouncyCastle;
using HPD.RealtimeMedia;

using ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
using X509Certificate2 certificate = new CertificateRequest("CN=Calls", key, HashAlgorithmName.SHA256)
    .CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddDays(30));

WebRtcCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Certificate = certificate,
    Dtls = BouncyCastleDtlsSrtpHandshake.ForCalls(new BouncyCastleDtlsOptions { HandshakeTimeout = TimeSpan.FromSeconds(15) })
};
```

Keep the certificate alive for as long as calls use it.

## Where To Learn More

- [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763): DTLS-SRTP keying, fingerprints in SDP, and the `setup` roles.
- [RFC 5764](https://www.rfc-editor.org/rfc/rfc5764): the DTLS `use_srtp` extension and key export.
- [RFC 6347](https://www.rfc-editor.org/rfc/rfc6347): DTLS 1.2, including retransmission of the final flight.
- [RFC 3711](https://www.rfc-editor.org/rfc/rfc3711): SRTP and SRTCP, and the replay window.
- [RFC 7714](https://www.rfc-editor.org/rfc/rfc7714): AES-GCM for SRTP.
- [RFC 8827](https://www.rfc-editor.org/rfc/rfc8827): WebRTC security architecture, including mutual certificate authentication.

## Next

- [Connecting](/concepts/connecting): how ICE finds the path DTLS runs on.
- [Failure Reasons](/reference/failure-reasons): `dtls_failed` and the other reasons a call fails.
- [ASP.NET Core](/guides/aspnet-core): authorization and HTTPS around the offer endpoint.
- [Call Options](/guides/call-options): every `WebRtcCallOptions` option.
