# Standards

This page lists every standard HPD-RealtimeMedia implements, the package that implements it, how
much of it is implemented, and the notable parts that are not.

| Standard | Title | Package | Scope |
| --- | --- | --- | --- |
| [RFC 8866](https://www.rfc-editor.org/rfc/rfc8866) | SDP: Session Description Protocol | `HPD-Media.Sdp` | Parses and writes session descriptions: media sections (including a port count), connection data (`c=`, IPv4 and IPv6, with multicast TTL and address count) at session and media level, `rtpmap`, `fmtp`, `rtcp-fb`, `extmap`, ICE, DTLS, and mux attributes. Writes every line in the order the RFC gives. |
| [RFC 9429](https://www.rfc-editor.org/rfc/rfc9429) | JavaScript Session Establishment Protocol (JSEP) | `HPD-Media.WebRTC` | Offers and answers give every m= section the placeholder connection line `c=IN IP4 0.0.0.0`; the candidates carry the addresses. |
| [RFC 3264](https://www.rfc-editor.org/rfc/rfc3264) | An Offer/Answer Model with SDP | `HPD-Media.Sdp`, `HPD-Media.WebRTC` | Answers the first audio section it can negotiate and rejects every other section (port 0, `inactive`) in the offer's order. Also creates offers. |
| [RFC 4145](https://www.rfc-editor.org/rfc/rfc4145) | TCP-Based Media Transport in SDP | `HPD-Media.WebRTC` | The `a=setup` attribute only, including a session-level default. No TCP media. |
| [RFC 8843](https://www.rfc-editor.org/rfc/rfc8843) | Negotiating Media Multiplexing Using SDP | `HPD-Media.Sdp`, `HPD-Media.WebRTC` | Reads and writes `a=group:BUNDLE`; the answer keeps the group when the offer has one. A call carries one audio stream. |
| [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445) | Interactive Connectivity Establishment (ICE) | `HPD-Media.WebRTC` | Full ICE as controlling or controlled agent: authenticated checks, triggered checks, role conflicts, peer-reflexive candidates, nomination, and ICE restart. The agent also has an ICE-lite mode; `WebRtcAudioCall` runs full ICE. |
| [RFC 8838](https://www.rfc-editor.org/rfc/rfc8838) | Trickle ICE | `HPD-Audio.WebRTC`, `HPD-Media.WebRTC` | Remote candidates may arrive after the description, through `AddRemoteCandidateAsync`. The peer's end-of-candidates, an empty trickled candidate or `a=end-of-candidates` in its description, ends the current ICE generation's remote candidates: once every candidate pair has failed, connecting fails at once. A restart opens a new generation. The call's own description carries all its candidates and `a=end-of-candidates`. |
| [RFC 8489](https://www.rfc-editor.org/rfc/rfc8489) | Session Traversal Utilities for NAT (STUN) | `HPD-Media.WebRTC` | Binding requests to `stun:` servers from the ICE socket, for server-reflexive candidates, retransmitted from 250 ms for up to 3 seconds. Binding requests and responses for ICE, with USERNAME, PRIORITY, USE-CANDIDATE, ICE-CONTROLLING, ICE-CONTROLLED, ERROR-CODE, XOR-MAPPED-ADDRESS, MESSAGE-INTEGRITY (HMAC-SHA1), and FINGERPRINT; the TURN challenge and retry. No SHA-256 message integrity or passwords. |
| [RFC 5389](https://www.rfc-editor.org/rfc/rfc5389) | Session Traversal Utilities for NAT (STUN) | `HPD-Media.WebRTC` | Short-term and long-term credential keys and the MESSAGE-INTEGRITY computation, as the code cites them. |
| [RFC 7675](https://www.rfc-editor.org/rfc/rfc7675) | STUN Usage for Consent Freshness | `HPD-Media.WebRTC` | Consent checks on the selected pair every 0.8 to 1.2 times a 3-second interval; sending stops when consent expires. |
| [RFC 8656](https://www.rfc-editor.org/rfc/rfc8656) | Traversal Using Relays around NAT (TURN) | `HPD-Media.WebRTC` | TURN over UDP: allocation with long-term credentials, the 401 and 438 retry, permissions through ChannelBind, ChannelData (padded or unpadded), and refresh. No TCP or TLS, no `turns:`, no Send or Data indications. |
| [RFC 4013](https://www.rfc-editor.org/rfc/rfc4013) | SASLprep: Stringprep Profile for User Names and Passwords | `HPD-Media.WebRTC` | Prepares TURN passwords before key derivation, with the stringprep tables of [RFC 3454](https://www.rfc-editor.org/rfc/rfc3454). A prohibited password throws `ArgumentException`. |
| [RFC 7983](https://www.rfc-editor.org/rfc/rfc7983) | Multiplexing Scheme Updates for SRTP Extension for DTLS | `HPD-Media.Transport` | Classifies datagrams on the shared socket as STUN, DTLS, or SRTP and SRTCP by their first bytes. The ICE agent separates TURN ChannelData from the relay the same way. |
| [RFC 6347](https://www.rfc-editor.org/rfc/rfc6347) | Datagram Transport Layer Security Version 1.2 | `HPD-Media.Dtls.BouncyCastle` | DTLS 1.2 only, through BouncyCastle. As DTLS server, the handshake from `BouncyCastleDtlsSrtpHandshake.ForCalls` keeps answering a retransmitted final flight. |
| [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763) | Framework for Establishing an SRTP Security Context Using DTLS | `HPD-Media.WebRTC`, `HPD-Audio.WebRTC` | `a=fingerprint` (SHA-256 written; SHA-256, SHA-384, and SHA-512 verified) and DTLS roles from `a=setup`. |
| [RFC 5764](https://www.rfc-editor.org/rfc/rfc5764) | DTLS Extension to Establish Keys for SRTP | `HPD-Media.Dtls.BouncyCastle`, `HPD-Media.WebRTC` | The `use_srtp` extension without MKI, and key export with `EXTRACTOR-dtls_srtp` in `WebRtcSrtpKeySchedule`. |
| [RFC 8827](https://www.rfc-editor.org/rfc/rfc8827) | WebRTC Security Architecture | `HPD-Media.Dtls.BouncyCastle` | Mutual certificate authentication: the server requires a client certificate. Identity comes from the SDP fingerprint, not a certificate chain. |
| [RFC 3711](https://www.rfc-editor.org/rfc/rfc3711) | The Secure Real-time Transport Protocol (SRTP) | `HPD-Media.Srtp` | SRTP and SRTCP with `AES_CM_128_HMAC_SHA1_80` and `AES_CM_128_HMAC_SHA1_32`, key derivation, rollover counter, a replay window of up to 64 packets, and optional MKI. |
| [RFC 7714](https://www.rfc-editor.org/rfc/rfc7714) | AES-GCM Authenticated Encryption in SRTP | `HPD-Media.Srtp` | `AEAD_AES_128_GCM` for SRTP and SRTCP. No `AEAD_AES_256_GCM`. |
| [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550) | RTP: A Transport Protocol for Real-Time Applications | `HPD-Media.Rtp`, `HPD-Media.Rtcp`, `HPD-Audio.Rtp` | RTP headers with CSRCs, padding, and extensions; RTCP SR, RR, and SDES; compound packets; reception statistics and jitter; randomized report intervals; round-trip time from LSR and DLSR. No BYE or APP packets. |
| [RFC 3551](https://www.rfc-editor.org/rfc/rfc3551) | RTP Profile for Audio and Video Conferences with Minimal Control | `HPD-Media.Sdp`, `HPD-Media.Rtp.Audio.Sdp`, `HPD-Audio.Rtp`, `HPD-Audio.Codecs` | Static payload types 0 (PCMU), 8 (PCMA), 9 (G.722), and 10 and 11 (L16 at 44.1 kHz, stereo and mono) when no `rtpmap` is given; a 20 ms default packet time; the L16 payload format (section 4.5.11) at any rate of 8 kHz or more, one or two channels; with pacing, the marker bit and timestamp jump at the start of a talkspurt (section 4.1). |
| [RFC 5761](https://www.rfc-editor.org/rfc/rfc5761) | Multiplexing RTP Data and Control Packets on a Single Port | `HPD-Audio.Rtp` | `a=rtcp-mux`; payload type bytes 64 to 95 are RTCP. |
| [RFC 5506](https://www.rfc-editor.org/rfc/rfc5506) | Support for Reduced-Size RTCP | `HPD-Media.Sdp`, `HPD-Media.WebRTC` | Descriptions carry `a=rtcp-rsize`, and the RTCP reader accepts a single packet. The call's own reports are always compound. |
| [RFC 7022](https://www.rfc-editor.org/rfc/rfc7022) | Guidelines for Choosing RTCP Canonical Names (CNAMEs) | `HPD-Audio.Rtp` | A random CNAME per call. |
| [RFC 4585](https://www.rfc-editor.org/rfc/rfc4585) | Extended RTP Profile for RTCP-Based Feedback (RTP/AVPF) | `HPD-Media.Rtcp.Feedback`, `HPD-Media.WebRTC` | Generic NACK, PLI, and raw transport and payload feedback packets, plus FIR and REMB messages. Answers keep only the `rtcp-fb` the offer had for each codec. `WebRtcAudioCall` declares and sends no feedback. |
| [RFC 4588](https://www.rfc-editor.org/rfc/rfc4588) | RTP Retransmission Payload Format | `HPD-Media.Rtp.Repair` | RTX payloads, RTX packets from media packets and back, and NACK to repair requests. Not used by `WebRtcAudioCall`. |
| [draft-holmer-rmcat-transport-wide-cc-extensions-01](https://datatracker.ietf.org/doc/html/draft-holmer-rmcat-transport-wide-cc-extensions-01) | RTP Extensions for Transport-wide Congestion Control | `HPD-Media.Rtcp.Twcc` | Feedback packets: reader, writer, and a builder from arrival times. No congestion controller. Not used by `WebRtcAudioCall`. |
| [RFC 7587](https://www.rfc-editor.org/rfc/rfc7587) | RTP Payload Format for the Opus Speech and Audio Codec | `HPD-Audio.Rtp` | `opus/48000/2` on payload type 111 with `minptime=10;useinbandfec=1`. |
| [RFC 6716](https://www.rfc-editor.org/rfc/rfc6716) | Definition of the Opus Audio Codec | `HPD-Audio.Codecs.Opus` | Encode and decode through libopus 1.5.2, including in-band FEC on the send side. |
| ITU-T G.711 | Pulse code modulation (PCM) of voice frequencies | `HPD-Audio.Codecs.G711` | Managed PCMU (mu-law) and PCMA (A-law) encode and decode. |
| ITU-T G.711 Appendix I | A high quality low-complexity algorithm for packet loss concealment with G.711 | `HPD-Audio.Codecs` | `PcmLossConcealer`, used by the G.711 and L16 decoders: pitch-period repetition with attenuation to silence at 60 ms and a recovery crossfade, without the appendix's 3.75 ms output delay. |
| [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) | Problem Details for HTTP APIs | `HPD-RealtimeMedia.AspNetCore` | `application/problem+json` bodies for refused signaling requests. |

## Verification Vectors

Some standards are checked against published vectors as well as round trips:

| Vectors | What they check |
| --- | --- |
| [RFC 5769](https://www.rfc-editor.org/rfc/rfc5769), Test Vectors for STUN | Binding requests and responses over IPv4 and IPv6, and the long-term credential MESSAGE-INTEGRITY, with a password that needs SASLprep. |
| RFC 4013 section 3 | SASLprep examples. |
| RFC 3711 appendices B.2 and B.3 | The AES-CM keystream and key derivation. |
| RFC 7714 sections 16.1 and 17.1 | AES-GCM SRTP and SRTCP, protect and unprotect. |
| libsrtp `srtp_driver.c` reference packets | Full SRTP and SRTCP packets for `AES_CM_128_HMAC_SHA1_80` (with and without an MKI) and `AEAD_AES_128_GCM`. |

Against Chrome, calls carried audio with both `AES_CM_128_HMAC_SHA1_80` and `AEAD_AES_128_GCM`,
with RTCP reports read on both sides. See [SRTP](/guides/srtp#what-is-verified).

## Not Implemented

These are absent from the code, though a reader might expect them:

| Feature | Status |
| --- | --- |
| TURN over TCP or TLS, `turns:` URIs | Not implemented. A `turns:` entry allocates nothing. |
| STUN over TLS or DTLS, `stuns:` URIs | Not implemented. A `stuns:` entry is skipped. |
| mDNS resolution in `WebRtcAudioCall` | The call has no mDNS resolver. It rejects `.local` candidates and reaches the browser through peer-reflexive candidates instead. Its own candidates carry IP addresses. |
| Data channels (SCTP) | No SCTP. `HPD-Media.Sdp` parses `application` sections; a call rejects them. |
| Video | No video codecs or packetization. A call rejects `video` sections. |
| Simulcast | No `rid` or simulcast support. |
| RTCP BYE and APP | No reader or writer. The call sends no BYE when it ends. |
| DTMF (`telephone-event`, RFC 4733) | Not implemented on the wire. `AudioCall` has the DTMF model (`ReadDtmfAsync`, `SendDtmfAsync`, `DtmfDigit`). Only `CarrierAudioCall` receives digits, from the carrier's media-stream events; no call kind sends them, and `CanSendDtmf` is false on `WebRtcAudioCall` and `CarrierAudioCall`. |
| DTLS 1.3 | DTLS 1.2 only. |
| AES-256 SRTP profiles | Only the three profiles in the table above. |
| STUN SHA-256 message integrity | HMAC-SHA1 only. |

## Related

- [SRTP](/guides/srtp): the SRTP profiles and what was verified.
- [RTP And RTCP](/guides/rtp-and-rtcp): the packet packages, including feedback, TWCC, and RTX.
- [Connecting](/concepts/connecting): ICE, STUN, TURN, and consent in a call.
- [Turn And Relay](/guides/turn-and-relay): the TURN features in detail.
