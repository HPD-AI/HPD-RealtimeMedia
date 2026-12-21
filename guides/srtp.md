# SRTP

This guide uses the SRTP layer directly: choosing a protection profile, keying it from DTLS, from SDES, or
from keys you hold, and protecting and unprotecting RTP and RTCP packets. It is for media engineers
building their own media path on HPD-RealtimeMedia's packages.

## When To Use This

`WebRtcCall` runs SRTP for you. Its [`WebRtcPeerConnection`](/reference/peer-connection) runs the
DTLS handshake, derives keys with `WebRtcSrtpKeySchedule`, and protects every packet with
`SrtpPacketProtectorFactoryBuilder`, one context per SSRC, with the replay window of the media kind (64 for audio). Its
`RtpTransport` holds the protectors: the connection gives it `RtpKeying.Srtp(factory)` when DTLS completes, and an
`AudioPipeline` on the transport's sender and receiver sees plaintext.
[Securing](/concepts/securing) explains what that protects.

Use the layer directly when you carry media over your own transport, key an
[`RtpTransport`](/reference/rtp-transport) with your own `RtpKeying.Srtp(factory)`, or need to protect
packets in tests and tools. The types live in two packages, both referenced by `HPD-RealtimeMedia`:

| Package | Namespace | Types |
| --- | --- | --- |
| `HPD-Media.Transport` | `HPD.Media.Transport` | `SrtpProtectionProfile`, `SrtpProtectionMaterial`, `IPacketProtectorFactory`, `IPacketProtector`, `PacketProtectionStatus`, `ISrtpKeySchedule` |
| `HPD-Media.Srtp` | `HPD.Media.Srtp` | `SrtpPacketProtectorFactoryBuilder`, `SrtpPacketProtectionOptions` |

`WebRtcSrtpKeySchedule` is in `HPD-Media.WebRTC` (`HPD.Media.WebRTC`).

## Protection Profiles

`SrtpPacketProtectorFactoryBuilder` supports every `SrtpProtectionProfile`:

| Profile | `SrtpProtectionProfile` | Master key | Master salt | Bytes added to RTP | Bytes added to RTCP |
| --- | --- | --- | --- | --- | --- |
| `AES_CM_128_HMAC_SHA1_80` (RFC 3711) | `Aes128CmHmacSha1_80` | 16 | 14 | 10 (tag) | 14 (index, tag) |
| `AES_CM_128_HMAC_SHA1_32` (RFC 3711) | `Aes128CmHmacSha1_32` | 16 | 14 | 4 (tag) | 14 (index, 80-bit tag) |
| `AES_192_CM_HMAC_SHA1_80` (RFC 6188) | `Aes192CmHmacSha1_80` | 24 | 14 | 10 (tag) | 14 (index, tag) |
| `AES_192_CM_HMAC_SHA1_32` (RFC 6188) | `Aes192CmHmacSha1_32` | 24 | 14 | 4 (tag) | 14 (index, 80-bit tag) |
| `AES_256_CM_HMAC_SHA1_80` (RFC 6188) | `Aes256CmHmacSha1_80` | 32 | 14 | 10 (tag) | 14 (index, tag) |
| `AES_256_CM_HMAC_SHA1_32` (RFC 6188) | `Aes256CmHmacSha1_32` | 32 | 14 | 4 (tag) | 14 (index, 80-bit tag) |
| `AEAD_AES_128_GCM` (RFC 7714) | `AeadAes128Gcm` | 16 | 12 | 16 (tag) | 20 (tag, index) |
| `AEAD_AES_256_GCM` (RFC 7714) | `AeadAes256Gcm` | 32 | 12 | 16 (tag) | 20 (tag, index) |

The 32-bit profiles shorten only the SRTP tag; SRTCP keeps the 80-bit tag, as RFC 5764 section
4.1.2 specifies. The AES counter-mode key derivation uses the AES-CM PRF of the master key length
(RFC 6188), so session keys are as long as the master key. An MKI, when present, adds its own length.

DTLS-SRTP negotiates the AES-128 profiles: `WebRtcCall` offers `AeadAes128Gcm` and
`Aes128CmHmacSha1_80`. SDES ([SRTP With SDES](/guides/srtp-sdes)) keys any of them.
`SrtpPacketProtectorFactoryBuilder.TryGetMasterLengths(profile, out keyLength, out saltLength)` gives the
lengths a profile needs.

## Supply Keys Directly

An `SrtpProtectionMaterial` holds one master key and salt for each direction. Each peer sends with
its own key and receives with the other's, so the two peers' materials mirror each other. The
factory makes one protector per purpose (`Rtp` or `Rtcp`), direction, and SSRC:

```csharp
using System.Security.Cryptography;
using HPD.Media.Rtcp;
using HPD.Media.Rtp;
using HPD.Media.Srtp;
using HPD.Media.Transport;

// AES_CM_128_HMAC_SHA1_80 takes a 16-byte master key and a 14-byte master salt per direction.
byte[] aliceKey = RandomNumberGenerator.GetBytes(16);
byte[] aliceSalt = RandomNumberGenerator.GetBytes(14);
byte[] bobKey = RandomNumberGenerator.GetBytes(16);
byte[] bobSalt = RandomNumberGenerator.GetBytes(14);

var srtp = new SrtpPacketProtectorFactoryBuilder();
var options = new SrtpPacketProtectionOptions(); // 64-packet replay window, no MKI.

// Each side sends with its own key and receives with the other side's.
IPacketProtectorFactory alice = srtp.Create(new SrtpProtectionMaterial
{
    Profile = SrtpProtectionProfile.Aes128CmHmacSha1_80,
    OutboundMasterKey = aliceKey,
    OutboundMasterSalt = aliceSalt,
    InboundMasterKey = bobKey,
    InboundMasterSalt = bobSalt
}, options);
IPacketProtectorFactory bob = srtp.Create(new SrtpProtectionMaterial
{
    Profile = SrtpProtectionProfile.Aes128CmHmacSha1_80,
    OutboundMasterKey = bobKey,
    OutboundMasterSalt = bobSalt,
    InboundMasterKey = aliceKey,
    InboundMasterSalt = aliceSalt
}, options);

const uint aliceSsrc = 0x11223344;
IPacketProtector aliceRtpOut = alice.Create(PacketProtectionPurpose.Rtp, PacketDirection.Outbound, aliceSsrc);
IPacketProtector bobRtpIn = bob.Create(PacketProtectionPurpose.Rtp, PacketDirection.Inbound, aliceSsrc);

// Write a plain RTP packet, leaving room after it for the authentication tag.
byte[] payload = [0x01, 0x02, 0x03, 0x04];
byte[] packet = new byte[1200];
RtpPacketWriter.TryWrite(
    new RtpHeader { PayloadType = 111, SequenceNumber = 1, Timestamp = 960, Ssrc = aliceSsrc },
    csrcs: [],
    payload,
    extensionData: [],
    packet.AsSpan(0, packet.Length - aliceRtpOut.MaximumExpansionBytes),
    out int plainLength);

PacketProtectionStatus status = aliceRtpOut.Protect(packet, plainLength, out int protectedLength);
Console.WriteLine($"protect: {status}, {plainLength} -> {protectedLength} bytes");

byte[] received = packet[..protectedLength]; // What crosses the network.
byte[] replay = received.ToArray();
status = bobRtpIn.Unprotect(received, received.Length, out int unprotectedLength);
RtpPacketReader.TryParse(received.AsSpan(0, unprotectedLength), out RtpPacketView view);
Console.WriteLine($"unprotect: {status}, sequence {view.Header.SequenceNumber}, payload {Convert.ToHexString(view.Payload)}");

status = bobRtpIn.Unprotect(replay, replay.Length, out _);
Console.WriteLine($"same packet again: {status}");

// SRTCP: a protector per sender SSRC and direction, created with the Rtcp purpose.
IPacketProtector aliceRtcpOut = alice.Create(PacketProtectionPurpose.Rtcp, PacketDirection.Outbound, aliceSsrc);
IPacketProtector bobRtcpIn = bob.Create(PacketProtectionPurpose.Rtcp, PacketDirection.Inbound, aliceSsrc);
byte[] rtcp = new byte[256];
RtcpPacketWriter.TryWriteReceiverReport(
    new RtcpReceiverReport { ReporterSsrc = aliceSsrc, Reports = Array.Empty<RtcpReceptionReportBlock>() },
    rtcp,
    out int rtcpLength);
status = aliceRtcpOut.Protect(rtcp, rtcpLength, out int srtcpLength);
Console.WriteLine($"protect RTCP: {status}, {rtcpLength} -> {srtcpLength} bytes");
status = bobRtcpIn.Unprotect(rtcp, srtcpLength, out rtcpLength);
Console.WriteLine($"unprotect RTCP: {status}, {rtcpLength} bytes");
```

It prints:

```text:no-line-numbers
protect: Success, 16 -> 26 bytes
unprotect: Success, sequence 1, payload 01020304
same packet again: ReplayRejected
protect RTCP: Success, 8 -> 22 bytes
unprotect RTCP: Success, 8 bytes
```

`Protect` and `Unprotect` work in place. `Protect` needs `MaximumExpansionBytes` of free space
after the packet in the same span; `outputLength` is the protected length. `Unprotect` returns the
plain length, with the tag (and SRTCP index) stripped. A protector keeps per-stream state: the
rollover counter and the replay window for RTP, the SRTCP index for RTCP. Keep one for the life of
each stream. After warm-up, neither call allocates.

## Derive Keys From DTLS

In WebRTC, the keys come from the DTLS handshake. `WebRtcSrtpKeySchedule.Derive` takes the
`SecureHandshakeResult` any `ISecureHandshake` returns and exports RFC 5764 keying material with
the label `EXTRACTOR-dtls_srtp` and no context. The output is the client key, the server key, the
client salt, then the server salt; the negotiated `LocalRole` decides which pair is outbound.

This method runs the BouncyCastle handshake on a datagram path you already have, checks the peer's
certificate against the fingerprint from its SDP, and returns a factory:

```csharp
using System.Security.Cryptography.X509Certificates;
using HPD.Media.Dtls.BouncyCastle;
using HPD.Media.Srtp;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class SrtpKeying
{
    public static async Task<IPacketProtectorFactory> SecureAsync(
        IDatagramPath path,
        X509Certificate2 certificate,
        DtlsRole role,
        ReadOnlyMemory<byte> remoteSha256Fingerprint,
        CancellationToken cancellationToken)
    {
        var handshake = new BouncyCastleDtlsSrtpHandshake();
        SecureHandshakeResult result = await handshake.HandshakeAsync(
            path,
            new LocalCertificate { Certificate = certificate },
            new SecureHandshakeOptions
            {
                PreferredLocalRole = role,
                SrtpProfiles = new[] { SrtpProtectionProfile.AeadAes128Gcm, SrtpProtectionProfile.Aes128CmHmacSha1_80 }
            },
            cancellationToken);

        // The handshake does not chain-validate the peer certificate: check it against the SDP fingerprint.
        PeerIdentityVerificationResult identity = new CertificateFingerprintPeerIdentityVerifier().Verify(
            result.PeerProof,
            new ExpectedPeerIdentity
            {
                FingerprintAlgorithm = CertificateFingerprintAlgorithm.Sha256,
                Fingerprint = remoteSha256Fingerprint
            });
        if (!identity.IsVerified)
        {
            throw new InvalidOperationException(identity.FailureReason);
        }

        // RFC 5764 key export, split into outbound and inbound keys by the negotiated role.
        SrtpProtectionMaterial material = new WebRtcSrtpKeySchedule().Derive(result);
        return new SrtpPacketProtectorFactoryBuilder().Create(material, new SrtpPacketProtectionOptions());
    }
}
```

For WebRTC media you do not write this method: a `WebRtcPeerConnection` runs the same steps (handshake,
fingerprint check against the remote description's `a=fingerprint`, `WebRtcSrtpKeySchedule`, and the factory
from its `WebRtcPeerConnectionOptions.Srtp` provider) and fails with `WebRtcPeerConnectionFailure.DtlsFailed` when
any of them fails. Its `Handshake` holds the completed handshake, so for a call
`(call as WebRtcCall)?.PeerConnection.Handshake?.NegotiatedSrtpProfile` is the profile in use.
[Peer Connection](/reference/peer-connection#create-a-connection) shows the provider in place.

With `SecureHandshakeOptions.ApplicationData = true`, the association stays open after the handshake and
`result.ApplicationData` (an `ISecureApplicationDataTransport`) carries its application data, such as SCTP for data
channels (RFC 8261). `BouncyCastleDtlsSrtpHandshake` then keeps reading the path for DTLS records, which also answers a
retransmitted final flight, until that transport is disposed, which sends `close_notify`. The peer's `close_notify` or a
fatal alert ends it with that reason, and the cancellation token bounds only the handshake. A `WebRtcPeerConnection`
sets it on every connection, with or without data channels, and reports the peer's close as its `RemoteClosed` event;
see [Data Channels](/guides/data-channels).

`result.NegotiatedSrtpProfile` is the profile the DTLS server chose from the client's offer.
`Derive` throws `NotSupportedException` for a profile it does not know and
`InvalidOperationException` if the exporter produces nothing. To key from another source, implement
`ISrtpKeySchedule` or build `SrtpProtectionMaterial` yourself.

## Protection Results

Both calls return a `PacketProtectionStatus` instead of throwing:

| Status | Meaning |
| --- | --- |
| `Success` | The packet was protected or unprotected; `outputLength` is valid. |
| `InvalidPacket` | Not an RTP or RTCP version 2 packet, too short, `inputLength` beyond the span, or the wrong call for the protector's direction. |
| `DestinationTooSmall` | No room for `MaximumExpansionBytes` after the packet. |
| `AuthenticationFailed` | The tag, or the MKI, did not match. |
| `ReplayRejected` | A duplicate, or older than the replay window. |
| `UnsupportedProfile` | The factory could not be built from the material and options; every protector it makes returns this. |
| `WrongSsrc` | The packet's SSRC differs from the protector's. |
| `KeyExpired` | The master key reached its lifetime; it protects and accepts no more packets. |

`Create` never throws for bad material. A key or salt of the wrong length, an unknown profile, an
MKI when `AllowMki` is false, an MKI longer than 128 bytes, a zero key lifetime, or a replay window
outside 1 to 1024 all produce protectors that return `UnsupportedProfile`.
`SrtpPacketProtectorFactoryBuilder.IsSupported(material, options)` checks the same rules up front.

The `Create` overload that takes `RealtimeMediaTelemetryEmitters` reports each rejected packet as an
`SrtpRejectSample` (`HPD-Media.Diagnostics`), whose `SrtpRejectKind` is `AuthenticationFailed`,
`ReplayRejected`, `Duplicate`, `InvalidPacket`, `WrongSsrc`, `UnsupportedProfile`, `MkiRejected`, or
`KeyExpired`.

## MKIs And Key Lifetimes

`SrtpProtectionMaterial` holds a master key identifier and a lifetime for each direction:

| Member | Type | Meaning |
| --- | --- | --- |
| `OutboundMki` | `ReadOnlyMemory<byte>` | Written into every protected SRTP and SRTCP packet; empty for none. |
| `InboundMki` | `ReadOnlyMemory<byte>` | Must be in every accepted packet; a packet with another fails with `AuthenticationFailed`. Empty for none. |
| `OutboundKeyLifetime` | `ulong?` | Packets the outbound master key may protect; null for the RFC 3711 maxima. |
| `InboundKeyLifetime` | `ulong?` | Authenticated packets the inbound master key may accept; null for the RFC 3711 maxima. |

Material with either MKI needs `AllowMki`. SDES carries both per direction; DTLS-SRTP uses neither.

Each factory counts the packets its master keys protect and accept across every protector it
creates, because RFC 3711 section 9.2 counts per master key, not per SSRC. The SRTP and SRTCP counts
are each capped at the smaller of the lifetime and their maximum, 2^48 SRTP and 2^31 SRTCP packets.
When either count reaches its cap, the key expires: `Protect` and `Unprotect` return `KeyExpired` and
touch nothing, and new keys must replace the factory. An `RtpTransport` reports it once through
`RtpTransportOptions.Alert` as `RtpTransportAlert.KeyExpired`, and `UpdateKeyingAsync` installs new
keys. Protectors from one factory may run on different threads; a single protector is not thread-safe.

## The Replay Window

Each inbound protector remembers the last 64 packet indexes by default, and up to 1024 when `ReplayWindowSize` says so (RFC 3711 section 3.3.2 sets 64 as a minimum, not a maximum). A repeat of an accepted
packet, or one more than the window behind the newest, is rejected before decryption. Packets
inside the window may arrive out of order, across a sequence number rollover too. A packet counts
as seen only once it authenticates, so a forged packet cannot block the real one.

## Options

`SrtpPacketProtectionOptions` applies to every protector a factory makes:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `ReplayWindowSize` | `int` | `64` | Packets remembered for replay rejection. 1 to 1024. The peer connection passes the window of the media kind: audio stays at 64. |
| `AllowMki` | `bool` | `false` | Accepts material with an `OutboundMki` or `InboundMki`. The MKI sits between the authenticated portion and the tag, unauthenticated. WebRTC uses none; `RtpKeying.Sdes` turns it on. |

## What Is Verified

- **External known-answer vectors.** The AES-CM keystream against RFC 3711 Appendix B.2, key
  derivation against Appendix B.3, and AES-GCM SRTP and SRTCP against RFC 7714 sections 16.1 and
  17.1, protect and unprotect. The AES-192 and AES-256 keystreams and key derivation against RFC
  6188 section 7, and AES-256-GCM SRTP against RFC 7714 section 16.2.
- **SDES session pairs.** Two transports with an `AudioPipeline` each, paired over loopback UDP with every profile, keyed with
  `RtpKeying.Sdes`, with an MKI in one direction. Key lifetimes reaching `KeyExpired` are covered by
  unit tests.
- **libsrtp's reference packets**, the ones libsrtp (the SRTP stack in Chrome) validates itself
  against: full RTP and SRTCP packets for `AES_CM_128_HMAC_SHA1_80`, with and without an MKI, and
  for `AEAD_AES_128_GCM`. The 32-bit profile is checked as the 4-byte prefix of the 80-bit tag, and
  its SRTCP against the 80-bit reference. The Native AOT smoke test repeats a libsrtp packet check
  in a published binary.
- **Chrome.** SRTP and SRTCP carried audio in both directions with `AES_CM_128_HMAC_SHA1_80` and
  `AEAD_AES_128_GCM` with HPD as DTLS client, and with `AEAD_AES_128_GCM` with HPD as DTLS server.
  Chrome built its remote statistics from HPD's SRTCP reports, and HPD authenticated Chrome's.
  `AES_CM_128_HMAC_SHA1_32` has not been run against a browser. The AES-192, AES-256, and
  AES-256-GCM profiles are not used by WebRTC calls and have not been run against a browser.

The AES-GCM layout with an MKI has no external vector.

## Pitfalls

- **`DestinationTooSmall` on every packet.** The span ends at the packet. Pass a span with
  `MaximumExpansionBytes` free after it, as the sample does.
- **`WrongSsrc` after a stream change.** A protector serves one SSRC. Create one per remote sender.
- **Swapped directions.** If both peers use the same material instead of mirrored material, every
  packet fails with `AuthenticationFailed`. With DTLS, `Derive` handles this from the role.
- **A new protector for a running stream.** It starts with a fresh rollover counter, replay window,
  and SRTCP index. A new outbound protector's packets can then fail at the peer, as replays or with
  `AuthenticationFailed` after a rollover.

## Next

- [RTP And RTCP](/guides/rtp-and-rtcp): writing and reading the packets SRTP protects.
- [Peer Connection](/reference/peer-connection): the bundled connection that keys SRTP per SSRC from DTLS.
- [SRTP With SDES](/guides/srtp-sdes): keying these profiles from SIP `a=crypto` lines.
- [Standards](/reference/standards): every RFC implemented and what is not.
