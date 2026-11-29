# DTMF, SIP Media, And SDES

On 2026-11-28 HPD-RealtimeMedia added DTMF on every call kind, the media half of SIP calls (`HPD-Audio.Sip`), SDES keying (`HPD-Media.Sdes`), more SRTP profiles, and the RTP session features SIP equipment expects. This entry lists what changed, what was added, and how to move code across. It is for developers upgrading code written against the [Carrier Calls](/changelog/2026-11-28-carrier-calls) release.

## Why It Changed

**Digits travelled one way, on one call kind.** Only a carrier call received digits, and no call kind could send any, so a menu could not answer with tones and a bridge could not relay a browser's key to a phone. RTP calls now send and receive RFC 4733 telephone events, carrier calls send digits as dual tones, any call can detect tones in its audio, and the TypeScript client sends digits through the browser's `RTCDTMFSender`.

**SIP equipment speaks a different SDP.** PBXs, trunks, and SIP phones offer plain `RTP/AVP` with static payload types, `a=ptime`, separate RTCP on the next port, hold re-offers, early media, offer-less INVITEs, and SDES `a=crypto` keys. The strict WebRTC parser refused much of that, and the session knew one payload type, one path, and one keying. `HPD-Audio.Sip` adds the SIP offer/answer profile and the media binding; the session gains what they need.

**A peer that answers with other payload type numbers decoded with the wrong map.** The media map was built from the answer alone. It is now built from both sections: receive with the local numbers plus the remote numbers for the same codecs, send with the remote numbers.

**SRTP lacked the suites SIP peers offer.** Only AES-128 profiles were implemented, and one MKI served both directions although SDES gives each side its own. AES-192, AES-256, and AES-256-GCM are added, with per-direction MKIs and key lifetimes.

## Breaking Changes

| Before | After |
| --- | --- |
| `RtpAudioMediaMap.TryCreate(SdpMediaSection negotiated, SdpMediaDirection localDirection, string? mid, ulong mediaGeneration, RtpAudioMediaMap? previous, out RtpAudioMediaMap? map)` | `TryCreate(in SdpMediaSection local, in SdpMediaSection remote, RtpAudioNegotiationRole localRole, SdpMediaDirection localDirection, string? mid, ulong mediaGeneration, RtpAudioMediaMap? previous, out RtpAudioMediaMap? map)`, plus an overload that also takes each description's session-level attributes after its section. |
| `RtpAudioMediaMap.FormatMap` | `ReceiveFormats` (local numbers plus the remote's numbers for the same codecs) and `SendFormats` (the remote's numbers). `PrimaryFormat` and `PrimarySendPayloadType` name the codec both sides send. |
| `RtpAudioMediaMap.NegotiatedMedia` | `LocalMedia` and `RemoteMedia`. `ExtMaps` is the answer's. |
| `RtpAudioSessionOptions.SendPayloadType` in the negotiated section's numbering; null sent the first payload type | In `SendFormats` numbering; null sends `PrimarySendPayloadType`. |
| `SrtpProtectionMaterial.Mki` | `OutboundMki` (written into every protected packet) and `InboundMki` (required in every accepted one). `OutboundKeyLifetime` and `InboundKeyLifetime` are added. |
| `AesCmSha1SrtpPacketProtectorFactoryBuilder` | `SrtpPacketProtectorFactoryBuilder`, for every profile. |
| `new UdpDatagramPath(Socket socket, IPEndPoint remoteEndPoint, bool ownsSocket)` | `new UdpDatagramPath(Socket socket, IPEndPoint? remote, UdpDatagramPathOptions options, bool ownsSocket)`. The other two constructors take a nullable remote; null suspends sending. |
| `UdpDatagramPath.RemoteEndPoint` was fixed | It is the current remote, or the unspecified address with port 0 while sending is suspended. `SetRemoteEndPoint` and `CurrentRemoteEndPoint` (`ILatchingDatagramPath`) change and read it. `SendAsync` completes synchronously. |
| `RtpAudioInboundPump` took a non-null `IPacketProtector` | It takes `IPacketProtector?`; the session unprotects once per SSRC before the pump. |
| `CarrierAudioCall.CanSendDtmf` was false | `CarrierAudioCallOptions.SendDtmfAsTones`, true by default: `SendDtmfAsync` sends tones instead of throwing `NotSupportedException`. |
| `RtpAudioCall` (and `WebRtcAudioCall`) did not override `CanSendDtmf` | It returns the session's `CanSendDtmf`, true once connected with telephone-event negotiated. |
| WebRTC descriptions listed codecs only | They add `telephone-event/48000` on 110 beside Opus and `telephone-event/8000` on 126 beside G.711, with `a=fmtp:... 0-15` (`RtpAudioCallOptions.TelephoneEvents`, true by default). |
| `SdpAudioNegotiation.TryAnswer` treated telephone-event and comfort noise as codecs | An answer needs a real codec; telephone-event and comfort noise follow the chosen codec's clock rate; the telephone-event fmtp is the intersection of both sets. |
| A media section without a direction attribute was `sendrecv`, and a session-level direction was refused | It inherits `SdpSessionDescription.Direction`, else `sendrecv`. |
| `SdpAudioOfferOptions.Mid` was `string` | `string?`; null writes no `a=mid`. |
| `AudioCallFailure` had ten values | It adds `MediaTimeout` (`media_timeout`). The signaling contract is `2.2.0`, with 19 conformance fixtures. |
| `RealtimeMediaClientReason` had three values | It adds `dtmf_unavailable`. |
| An inbound packet of another payload type recreated the stream's decoder, SRTP context, and jitter buffer | Packets are unprotected once per SSRC and classified; a codec switch swaps decoders without a restart, and unknown payload types are counted in `UnknownPayloadPackets` and dropped. |
| An Opus `RecoverPreviousFromFec` decode from a packet without in-band FEC data ran anyway | It returns `AudioCodecStatus.InvalidInput` with libopus 1.5 or later; the caller conceals instead, and only real FEC counts as recovered. |

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `SipSdpNegotiator`, `SipRtpMedia`, `SipRtpMediaHandlers`, `SipMediaOptions`, `SipMediaAddresses`, `SipNegotiatedMedia`, `SipMediaChange`, `SipSdpException`, `SipSdpFailure`, `SdesMode`, `SipHoldStyle` | `HPD-Audio.Sip` | SIP SDP offer/answer and the RTP media of one SIP call. See [SIP Media](/guides/sip-media). |
| `SdesCrypto`, `SdesCryptoAttribute`, `SdesKeyParameter`, `SdesParseError`, `SdesCryptoSuite`, `SdesCryptoSuites` | `HPD-Media.Sdes` | RFC 4568 `a=crypto` lines and SRTP material. See [SDES](/reference/sdes). |
| `RtpKeying.Sdes` | `HPD-Audio.Rtp` | Session keying from signaled keys. |
| `RtpAudioSessionOptions.RtcpPath`, `Latching`, `Inactivity`, `Dtmf`, `SendPacketTime`, `IdleFill`, `RemoteChanged`, `TelephoneEventReceived`, `Alert`, `TimeProvider` | `HPD-Audio.Rtp` | Separate RTCP with a closing BYE, symmetric RTP latching, a media timeout, DTMF, packet-time regrouping, and idle fill. |
| `RtpAudioSession.SendDtmfAsync`, `CanSendDtmf`, `UpdateRemote`, `UpdateKeyingAsync`, `SendPacketTime`, `RtcpPath`, `RemoteRtpEndPoint`, `RemoteRtcpEndPoint`, `UnknownPayloadPackets`, `RemoteSwitches`, `PacketsFromUnexpectedSource`, `SuppressedOutboundFrames` | `HPD-Audio.Rtp` | Digits, mid-call remote and key changes, and counters. |
| `RtpLatchingOptions`, `RtpLatchingMode`, `RtpInactivityOptions`, `RtpIdleFill`, `RtpDtmfOptions`, `RtpDtmfMode`, `RtpRemoteChange`, `RtpRemoteChangeReason`, `RtpSessionAlert` | `HPD-Audio.Rtp` | The option and event types. |
| `RtpAudioMediaMap.ReceiveTelephoneEvents`, `SendTelephoneEvent`, `ReceiveComfortNoisePayloadType`, `SendComfortNoisePayloadType`, `RemotePacketTime`, `RemoteMaxPacketTime`, `Role`, `Classify`, `TryGetTelephoneEventClockRate`; `RtpAudioNegotiationRole`, `RtpPayloadKind`, `RtpTelephoneEventFormat` | `HPD-Audio.Rtp` | Auxiliary payload types and classification. |
| `RtpAudioCallOptions.TelephoneEvents`, `Dtmf` | `HPD-Audio.Rtp` | DTMF on RTP calls. |
| `AudioCallOptions.DetectInBandDtmf`, `DtmfSource.InBand`, `AudioCallFailure.MediaTimeout` | `HPD-Audio.Calls` | In-band detection on any call, and the media-timeout reason. |
| `DtmfToneGenerator`, `DtmfToneOptions`, `DtmfToneDetector`, `DtmfDetectorOptions`, `DtmfDeduplicator` | `HPD-Audio.Calls` | Q.23 tones, their detection, and merging in-band with out-of-band digits. |
| `CarrierAudioCallOptions.SendDtmfAsTones` | `HPD-Audio.Carriers` | Digits to the caller as tones. |
| `RtpTelephoneEvent`, `RtpEventSet`, `RtpTelephoneEventSender`, `RtpTelephoneEventPacket`, `RtpTelephoneEventReceiver`, `RtpTelephoneEventObservation`, `RtpComfortNoisePayload` | `HPD-Media.Rtp.Audio` | RFC 4733 and RFC 3389 payloads, sending, and receiving. |
| `ComfortNoiseGenerator` | `HPD-Audio.Codecs` | RFC 3389 comfort noise rendering. |
| `RtpJitterBuffer.MarkSkipped` | `HPD-Media.Rtp` | Non-audio packets of the stream leave playout without a loss step. |
| `SdpParserOptions`, `SdpParser(SdpParserOptions)`, `SdpSessionDescription.Direction`, `SdpMediaSection.MediaToken`, `SdpMediaAttributes`, `SdpRtcpAttribute`, `SdpAudioOfferOptions.SingleCodec`, `PreferRemoteOrder` | `HPD-Media.Sdp` | Tolerant parsing, session direction, any media token, `a=ptime`/`a=maxptime`/`a=rtcp`, and answer shaping. |
| `SdpRtpAudioAuxiliaryFormat`, `SdpRtpAudioAuxiliaryKind` | `HPD-Media.Rtp.Audio.Sdp` | Telephone-event and comfort-noise formats read from a section. |
| `SrtpProtectionProfile.Aes192CmHmacSha1_80`, `_32`, `Aes256CmHmacSha1_80`, `_32`, `AeadAes256Gcm`; `PacketProtectionStatus.KeyExpired`; `SrtpPacketProtectorFactoryBuilder.IsSupported`, `TryGetMasterLengths` | `HPD-Media.Transport`, `HPD-Media.Srtp` | More profiles and key lifetimes. See [SRTP](/guides/srtp). |
| `SrtpRejectKind.KeyExpired` | `HPD-Media.Diagnostics` | The telemetry reject kind for an expired key. |
| `ILatchingDatagramPath`, `UdpDatagramPathOptions`, `UdpDatagramPath.SuspendedSendsDropped`, `OtherSourceDatagramsDropped`, `OtherSourceDatagramsAccepted`, `UdpPortRange.BindUdpSocketPair` | `HPD-Media.Transport` | Changeable remotes, any-source receive, and RTP/RTCP port pairs. |
| `LibOpusCodecProviderFactory.CanInspectLbrr`, `OpusDecoder.PacketHasLbrr` | `HPD-Audio.Codecs.Opus` | Whether a packet carries in-band FEC data. |
| `call.sendDtmf(tones, durationMs, gapMs)` | `@hpd/realtime-media-client` | Digits from the browser. See [DTMF](/guides/dtmf#send-digits-from-the-browser). |

## Move Code Across

**Building a media map.** Pass both sections and your role. For a session whose peers share one section, pass it twice:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.Sdp;

public static class MediaMapUpgrade
{
    public static RtpAudioMediaMap Create(SdpMediaSection local, SdpMediaSection remote, bool weOffered, SdpMediaDirection direction, string? mid, ulong generation)
    {
        RtpAudioMediaMapStatus status = RtpAudioMediaMap.TryCreate(
            local, remote, weOffered ? RtpAudioNegotiationRole.Offerer : RtpAudioNegotiationRole.Answerer,
            direction, mid, generation, previous: null, out RtpAudioMediaMap? map);
        return status == RtpAudioMediaMapStatus.Success ? map! : throw new InvalidOperationException(status.ToString());
    }
}
```

Replace `map.FormatMap` with `map.ReceiveFormats` for decoding and `map.SendFormats` for sending, and `map.NegotiatedMedia.PayloadTypes.Span[0]` with `map.PrimarySendPayloadType`.

**SRTP material.** Rename `Mki` to `OutboundMki` and `InboundMki`, one per direction; DTLS material sets neither. Rename `AesCmSha1SrtpPacketProtectorFactoryBuilder` to `SrtpPacketProtectorFactoryBuilder`. A switch on `PacketProtectionStatus` gains `KeyExpired`.

**`UdpDatagramPath` over an existing socket.** Replace `new UdpDatagramPath(socket, remote, ownsSocket)` with `new UdpDatagramPath(socket, remote, new UdpDatagramPathOptions(), ownsSocket)`.

**Carrier calls that relied on `CanSendDtmf` being false.** `SendDtmfAsync` now plays tones to the caller, and an `AudioBridge` with `ForwardWhenSupported` forwards digits to a carrier leg instead of passing them to `DtmfReceived`. Set `SendDtmfAsTones = false` to keep the previous behavior.

**Code that inspects WebRTC SDP.** Answers and offers carry the telephone-event payload types. Set `TelephoneEvents = false` to leave them out.

**Clients.** Regenerate or update clients for contract `2.2.0`; a client that does not know `media_timeout` treats it as `unexpected_response`. A `switch` over `RealtimeMediaClientReason` gains `dtmf_unavailable`.

## Next

- [DTMF](/guides/dtmf): digits on every call kind.
- [SIP Media](/guides/sip-media): SIP offer/answer and media.
- [SRTP With SDES](/guides/srtp-sdes): SDES keying and its security limits.
- [Changelog](/changelog/): every release.
