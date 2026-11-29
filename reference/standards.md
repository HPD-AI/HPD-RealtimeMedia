# Standards

This page lists every standard HPD-RealtimeMedia implements, the package that implements it, how
much of it is implemented, and the notable parts that are not.

| Standard | Title | Package | Scope |
| --- | --- | --- | --- |
| [RFC 8866](https://www.rfc-editor.org/rfc/rfc8866) | SDP: Session Description Protocol | `HPD-Media.Sdp` | Parses and writes session descriptions: media sections (including a port count), connection data (`c=`, IPv4 and IPv6, with multicast TTL and address count) at session and media level, `rtpmap`, `fmtp`, `rtcp-fb`, `extmap`, ICE, DTLS, and mux attributes. Writes every line in the order the RFC gives. A session-level direction applies to media sections without one, m-lines of any media token (such as `m=image`) round-trip, and a tolerant mode accepts the deviations SIP equipment sends. |
| [RFC 9429](https://www.rfc-editor.org/rfc/rfc9429) | JavaScript Session Establishment Protocol (JSEP) | `HPD-Media.WebRTC` | Offers and answers give every m= section the placeholder connection line `c=IN IP4 0.0.0.0`; the candidates carry the addresses. |
| [RFC 3264](https://www.rfc-editor.org/rfc/rfc3264) | An Offer/Answer Model with SDP | `HPD-Media.Sdp`, `HPD-Media.WebRTC`, `HPD-Audio.Sip` | Answers the first audio section it can negotiate and rejects every other section (port 0, `inactive`) in the offer's order. Also creates offers. Telephone-event and comfort noise follow the chosen codec's clock rate; an answer needs a real codec. The SIP profile adds hold and resume re-offers (section 8.4), `o=` versioning (section 8), early media, and offer-less exchanges. |
| [RFC 4145](https://www.rfc-editor.org/rfc/rfc4145) | TCP-Based Media Transport in SDP | `HPD-Media.WebRTC` | The `a=setup` attribute only, including a session-level default. No TCP media. |
| [RFC 8843](https://www.rfc-editor.org/rfc/rfc8843) | Negotiating Media Multiplexing Using SDP | `HPD-Media.Sdp`, `HPD-Media.WebRTC` | Reads and writes `a=group:BUNDLE`; the answer keeps the group when the offer has one. A call carries one audio stream. |
| [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445) | Interactive Connectivity Establishment (ICE) | `HPD-Media.WebRTC` | Full ICE as controlling or controlled agent: authenticated checks, triggered checks, role conflicts, peer-reflexive candidates, nomination, and ICE restart. The agent also has an ICE-lite mode; `WebRtcAudioCall` runs full ICE. |
| [RFC 8838](https://www.rfc-editor.org/rfc/rfc8838) | Trickle ICE | `HPD-Audio.WebRTC`, `HPD-Media.WebRTC` | Remote candidates may arrive after the description, through `AddRemoteCandidateAsync`. The peer's end-of-candidates, an empty trickled candidate or `a=end-of-candidates` in its description, ends the current ICE generation's remote candidates: once every candidate pair has failed, connecting fails at once. A restart opens a new generation. The call's own description carries all its candidates and `a=end-of-candidates`. |
| [RFC 8489](https://www.rfc-editor.org/rfc/rfc8489) | Session Traversal Utilities for NAT (STUN) | `HPD-Media.Stun`, `HPD-Media.WebRTC` | Binding requests to `stun:` servers from the ICE socket, for server-reflexive candidates, retransmitted from 250 ms for up to 3 seconds. Binding requests and responses for ICE, with USERNAME, PRIORITY, USE-CANDIDATE, ICE-CONTROLLING, ICE-CONTROLLED, ERROR-CODE, XOR-MAPPED-ADDRESS, MESSAGE-INTEGRITY (HMAC-SHA1), and FINGERPRINT; the TURN challenge and retry. No SHA-256 message integrity or passwords. |
| [RFC 5389](https://www.rfc-editor.org/rfc/rfc5389) | Session Traversal Utilities for NAT (STUN) | `HPD-Media.Stun`, `HPD-Media.WebRTC`, `HPD-Media.Sip` | The message codec: header, attributes with padding, MAPPED-ADDRESS and XOR'd addresses for IPv4 and IPv6, ERROR-CODE, short-term and long-term credential keys, MESSAGE-INTEGRITY, and FINGERPRINT. A SIP stack answers Binding requests on its UDP ports and sends them as RFC 5626 keep-alives. |
| [RFC 7675](https://www.rfc-editor.org/rfc/rfc7675) | STUN Usage for Consent Freshness | `HPD-Media.WebRTC` | Consent checks on the selected pair every 0.8 to 1.2 times a 3-second interval; sending stops when consent expires. |
| [RFC 8656](https://www.rfc-editor.org/rfc/rfc8656) | Traversal Using Relays around NAT (TURN) | `HPD-Media.WebRTC` | TURN over UDP: allocation with long-term credentials, the 401 and 438 retry, permissions through ChannelBind, ChannelData (padded or unpadded), and refresh. No TCP or TLS, no `turns:`, no Send or Data indications. |
| [RFC 4013](https://www.rfc-editor.org/rfc/rfc4013) | SASLprep: Stringprep Profile for User Names and Passwords | `HPD-Media.Stun` | Prepares TURN passwords before key derivation, with the stringprep tables of [RFC 3454](https://www.rfc-editor.org/rfc/rfc3454). A prohibited password throws `ArgumentException`. |
| [RFC 7983](https://www.rfc-editor.org/rfc/rfc7983) | Multiplexing Scheme Updates for SRTP Extension for DTLS | `HPD-Media.Transport` | Classifies datagrams on the shared socket as STUN, DTLS, or SRTP and SRTCP by their first bytes. The ICE agent separates TURN ChannelData from the relay the same way. |
| [RFC 6347](https://www.rfc-editor.org/rfc/rfc6347) | Datagram Transport Layer Security Version 1.2 | `HPD-Media.Dtls.BouncyCastle` | DTLS 1.2 only, through BouncyCastle. As DTLS server, the handshake from `BouncyCastleDtlsSrtpHandshake.ForCalls` keeps answering a retransmitted final flight. |
| [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763) | Framework for Establishing an SRTP Security Context Using DTLS | `HPD-Media.WebRTC`, `HPD-Audio.WebRTC` | `a=fingerprint` (SHA-256 written; SHA-256, SHA-384, and SHA-512 verified) and DTLS roles from `a=setup`. |
| [RFC 5764](https://www.rfc-editor.org/rfc/rfc5764) | DTLS Extension to Establish Keys for SRTP | `HPD-Media.Dtls.BouncyCastle`, `HPD-Media.WebRTC` | The `use_srtp` extension without MKI, and key export with `EXTRACTOR-dtls_srtp` in `WebRtcSrtpKeySchedule`. |
| [RFC 8827](https://www.rfc-editor.org/rfc/rfc8827) | WebRTC Security Architecture | `HPD-Media.Dtls.BouncyCastle` | Mutual certificate authentication: the server requires a client certificate. Identity comes from the SDP fingerprint, not a certificate chain. |
| [RFC 3711](https://www.rfc-editor.org/rfc/rfc3711) | The Secure Real-time Transport Protocol (SRTP) | `HPD-Media.Srtp` | SRTP and SRTCP with `AES_CM_128_HMAC_SHA1_80` and `AES_CM_128_HMAC_SHA1_32`, key derivation, rollover counter, a replay window of up to 64 packets, an MKI per direction, and master key lifetimes counted per key (section 9.2). |
| [RFC 6188](https://www.rfc-editor.org/rfc/rfc6188) | The Use of AES-192 and AES-256 in SRTP | `HPD-Media.Srtp` | `AES_192_CM_HMAC_SHA1_80/_32` and `AES_256_CM_HMAC_SHA1_80/_32`, with the AES-192 and AES-256 CM PRF key derivation. |
| [RFC 4568](https://www.rfc-editor.org/rfc/rfc4568) | SDP Security Descriptions for Media Streams (SDES) | `HPD-Media.Sdes`, `HPD-Audio.Sip` | `a=crypto` parse and format with lifetime, MKI, and session parameters; offer/answer with tags; best-effort and required modes; rekeying. Only `inline` keys; lines with several keys, `KDR`, `UNENCRYPTED_*`, `UNAUTHENTICATED_SRTP`, or `FEC_*` are skipped. |
| [RFC 7714](https://www.rfc-editor.org/rfc/rfc7714) | AES-GCM Authenticated Encryption in SRTP | `HPD-Media.Srtp` | `AEAD_AES_128_GCM` and `AEAD_AES_256_GCM` for SRTP and SRTCP. |
| [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550) | RTP: A Transport Protocol for Real-Time Applications | `HPD-Media.Rtp`, `HPD-Media.Rtcp`, `HPD-Audio.Rtp` | RTP headers with CSRCs, padding, and extensions; RTCP SR, RR, and SDES; compound packets; reception statistics and jitter; randomized report intervals; round-trip time from LSR and DLSR; a BYE when an `RtpAudioSession` is disposed (section 6.6); RTCP on its own port or multiplexed; an RTP/RTCP port pair on an even and the next odd port (section 11). No APP packets. |
| [RFC 3551](https://www.rfc-editor.org/rfc/rfc3551) | RTP Profile for Audio and Video Conferences with Minimal Control | `HPD-Media.Sdp`, `HPD-Media.Rtp.Audio.Sdp`, `HPD-Audio.Rtp`, `HPD-Audio.Codecs` | Static payload types 0 (PCMU), 8 (PCMA), 9 (G.722), and 10 and 11 (L16 at 44.1 kHz, stereo and mono) when no `rtpmap` is given; a 20 ms default packet time; the L16 payload format (section 4.5.11) at any rate of 8 kHz or more, one or two channels; with pacing, the marker bit and timestamp jump at the start of a talkspurt (section 4.1). |
| [RFC 5761](https://www.rfc-editor.org/rfc/rfc5761) | Multiplexing RTP Data and Control Packets on a Single Port | `HPD-Audio.Rtp`, `HPD-Audio.Sip` | `a=rtcp-mux`; payload type bytes 64 to 95 are RTCP. SIP media answers an offered `a=rtcp-mux` and offers it only when configured. |
| [RFC 3605](https://www.rfc-editor.org/rfc/rfc3605) | RTCP Attribute in SDP | `HPD-Media.Sdp`, `HPD-Audio.Sip` | `a=rtcp` with a port and an optional address, read and written. |
| [RFC 4733](https://www.rfc-editor.org/rfc/rfc4733) | RTP Payload for DTMF Digits, Telephony Tones, and Telephony Signals | `HPD-Media.Rtp.Audio`, `HPD-Audio.Rtp`, `HPD-Audio.WebRTC`, `HPD-Audio.Sip` | DTMF events 0 to 15, sent and received: start packet with the marker, growing durations, three end packets, long events in segments, the `0x3F` volume mask, and the fmtp event list. Other event codes are ignored. |
| [RFC 3389](https://www.rfc-editor.org/rfc/rfc3389) | RTP Payload for Comfort Noise (CN) | `HPD-Media.Rtp.Audio`, `HPD-Audio.Codecs`, `HPD-Audio.Rtp` | Comfort-noise payloads with reflection coefficients; rendered on receive with the jitter buffer, sent as idle fill when negotiated. |
| [RFC 5506](https://www.rfc-editor.org/rfc/rfc5506) | Support for Reduced-Size RTCP | `HPD-Media.Sdp`, `HPD-Media.WebRTC` | Descriptions carry `a=rtcp-rsize`, and the RTCP reader accepts a single packet. The call's own reports are always compound. |
| [RFC 7022](https://www.rfc-editor.org/rfc/rfc7022) | Guidelines for Choosing RTCP Canonical Names (CNAMEs) | `HPD-Audio.Rtp` | A random CNAME per call. |
| [RFC 4585](https://www.rfc-editor.org/rfc/rfc4585) | Extended RTP Profile for RTCP-Based Feedback (RTP/AVPF) | `HPD-Media.Rtcp.Feedback`, `HPD-Media.WebRTC` | Generic NACK, PLI, and raw transport and payload feedback packets, plus FIR and REMB messages. Answers keep only the `rtcp-fb` the offer had for each codec. `WebRtcAudioCall` declares and sends no feedback. |
| [RFC 4588](https://www.rfc-editor.org/rfc/rfc4588) | RTP Retransmission Payload Format | `HPD-Media.Rtp.Repair` | RTX payloads, RTX packets from media packets and back, and NACK to repair requests. Not used by `WebRtcAudioCall`. |
| [draft-holmer-rmcat-transport-wide-cc-extensions-01](https://datatracker.ietf.org/doc/html/draft-holmer-rmcat-transport-wide-cc-extensions-01) | RTP Extensions for Transport-wide Congestion Control | `HPD-Media.Rtcp.Twcc` | Feedback packets: reader, writer, and a builder from arrival times. No congestion controller. Not used by `WebRtcAudioCall`. |
| [RFC 7587](https://www.rfc-editor.org/rfc/rfc7587) | RTP Payload Format for the Opus Speech and Audio Codec | `HPD-Audio.Rtp` | `opus/48000/2` on payload type 111 with `minptime=10;useinbandfec=1`. |
| [RFC 6716](https://www.rfc-editor.org/rfc/rfc6716) | Definition of the Opus Audio Codec | `HPD-Audio.Codecs.Opus` | Encode and decode through libopus 1.5.2, including in-band FEC on the send side. |
| ITU-T G.711 | Pulse code modulation (PCM) of voice frequencies | `HPD-Audio.Codecs.G711` | Managed PCMU (mu-law) and PCMA (A-law) encode and decode. |
| ITU-T G.711 Appendix I | A high quality low-complexity algorithm for packet loss concealment with G.711 | `HPD-Audio.Codecs` | `PcmLossConcealer`, used by the G.711 and L16 decoders: pitch-period repetition with attenuation to silence at 60 ms and a recovery crossfade, without the appendix's 3.75 ms output delay. |
| [RFC 3261](https://www.rfc-editor.org/rfc/rfc3261) | SIP: Session Initiation Protocol | `HPD-Media.Sip` | A user agent: the parser and writer, UDP, TCP, and TLS transports with the size switch to TCP, the four transaction state machines and their timers, merged-request detection, dialogs with route sets and target refresh, INVITE, ACK, CANCEL, BYE, OPTIONS, and the REGISTER client, and digest authentication. Requests with `Max-Forwards: 0` are still processed. No proxy, registrar, or B2BUA functions: a registrar is a REGISTER handler you write. |
| [RFC 6026](https://www.rfc-editor.org/rfc/rfc6026) | Correct Transaction Handling for 2xx Responses to INVITE | `HPD-Media.Sip` | The Accepted state on both INVITE transactions, timers L and M, and forked 2xx responses passed up until Timer M. |
| [RFC 3262](https://www.rfc-editor.org/rfc/rfc3262) | Reliability of Provisional Responses in SIP (100rel, PRACK) | `HPD-Media.Sip` | Both roles: RSeq and RAck, retransmission until PRACK, the 64·T1 limit with 504, one unacknowledged response at a time, offer/answer in PRACK, and a 2xx held for provisional responses with a body. |
| [RFC 3263](https://www.rfc-editor.org/rfc/rfc3263) | Locating SIP Servers | `HPD-Media.Sip` | NAPTR, SRV, and A/AAAA with RFC 2782 weighted selection, caching with TTLs, failover across targets on transport errors, timeouts, and 503, and demotion of failed targets. |
| [RFC 3311](https://www.rfc-editor.org/rfc/rfc3311) | The SIP UPDATE Method | `HPD-Media.Sip` | Sent and received, with and without an offer, in confirmed dialogs and in early dialogs after a reliable exchange. |
| [RFC 4028](https://www.rfc-editor.org/rfc/rfc4028) | Session Timers in SIP | `HPD-Media.Sip` | Negotiation in both roles, 422 with Min-SE, refresh at half the interval by UPDATE or re-INVITE, and BYE at expiry. |
| [RFC 6337](https://www.rfc-editor.org/rfc/rfc6337) | SIP Usage of the Offer/Answer Model | `HPD-Media.Sip` | The offer/answer state of each dialog over opaque bodies: offers and answers in INVITE, 2xx, ACK, reliable provisionals, PRACK, and UPDATE, preview answers in unreliable provisionals, rollback of failed offers, and glare with 491 and the RFC 3261 retry delays. |
| [RFC 3515](https://www.rfc-editor.org/rfc/rfc3515) | The SIP Refer Method | `HPD-Media.Sip` | Sending and receiving REFER in a dialog, the implicit subscription, and `message/sipfrag` NOTIFY progress. What a received transfer does is the application's. |
| [RFC 4488](https://www.rfc-editor.org/rfc/rfc4488) | Suppression of SIP REFER Method Implicit Subscription | `HPD-Media.Sip` | `Refer-Sub: false` and `norefersub`, both directions. |
| [RFC 3891](https://www.rfc-editor.org/rfc/rfc3891) | The SIP "Replaces" Header | `HPD-Media.Sip` | Parsing, finding the dialog an incoming INVITE replaces with the RFC's rejection codes, and Replaces in a `Refer-To` URI for attended transfer. |
| [RFC 6665](https://www.rfc-editor.org/rfc/rfc6665) | SIP-Specific Event Notification | `HPD-Media.Sip` | Only the implicit `refer` subscription: `Subscription-State`, Timer N, and unsubscribing. No other event packages. |
| [RFC 3326](https://www.rfc-editor.org/rfc/rfc3326) | The Reason Header Field for SIP | `HPD-Media.Sip` | Written on CANCEL and BYE, read from received ones. |
| [RFC 3581](https://www.rfc-editor.org/rfc/rfc3581) | Symmetric Response Routing (rport) | `HPD-Media.Sip` | `rport` on our Via; responses go to the source address and port. |
| [RFC 5057](https://www.rfc-editor.org/rfc/rfc5057) | Multiple Dialog Usages in SIP | `HPD-Media.Sip` | The INVITE usage and subscription usages of one dialog, and the responses that end a usage or the dialog. |
| [RFC 5626](https://www.rfc-editor.org/rfc/rfc5626) | Managing Client-Initiated Connections in SIP (Outbound) | `HPD-Media.Sip` | The client part: `+sip.instance`, `reg-id`, `ob`, flow keep-alives (CRLF on TCP and TLS, STUN on UDP) at the `Flow-Timer`, and re-registration when a flow fails. |
| [RFC 5922](https://www.rfc-editor.org/rfc/rfc5922) | Domain Certificates in SIP | `HPD-Media.Sip` | Server certificate identity from SubjectAltName URI and DNS entries; wildcards accepted unless strict matching is set. |
| [RFC 5923](https://www.rfc-editor.org/rfc/rfc5923) | Connection Reuse in SIP | `HPD-Media.Sip` | `;alias` on our Via and reuse of a peer's aliased connection; on TLS only when its certificate identifies the host. |
| [RFC 7616](https://www.rfc-editor.org/rfc/rfc7616) | HTTP Digest Access Authentication | `HPD-Media.Sip` | Client and server: `qop` `auth` and `auth-int`, the RFC 2069 form, `-sess` algorithms, `userhash` on the client, nonce counts, stale nonces, and stateless server nonces bound to the Call-ID with replay protection. |
| [RFC 8760](https://www.rfc-editor.org/rfc/rfc8760) | Using Digest Access Authentication with SHA-256 and SHA-512/256 in SIP | `HPD-Media.Sip` | MD5, SHA-256, and SHA-512/256 (FIPS 180-4), one answer per realm chosen by server or client order. |
| [RFC 5621](https://www.rfc-editor.org/rfc/rfc5621) | Message Body Handling in SIP | `HPD-Media.Sip` | A session description is taken from the first matching part of a `multipart/mixed` body. |
| [RFC 6086](https://www.rfc-editor.org/rfc/rfc6086) | SIP INFO Method and Package Framework | `HPD-Media.Sip` | INFO in a dialog is delivered to a handler; without one it gets 405. INFO packages and DTMF bodies are not interpreted. |
| [RFC 3608](https://www.rfc-editor.org/rfc/rfc3608) | SIP Extension Header Field for Service Route Discovery | `HPD-Media.Sip` | `Service-Route` from a registration's 2xx, preloaded on requests made on its behalf. |
| [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) | Problem Details for HTTP APIs | `HPD-RealtimeMedia.AspNetCore` | `application/problem+json` bodies for refused signaling requests. |

## Verification Vectors

Some standards are checked against published vectors as well as round trips:

| Vectors | What they check |
| --- | --- |
| [RFC 5769](https://www.rfc-editor.org/rfc/rfc5769), Test Vectors for STUN | Binding requests and responses over IPv4 and IPv6, and the long-term credential MESSAGE-INTEGRITY, with a password that needs SASLprep. |
| RFC 4013 section 3 | SASLprep examples. |
| RFC 3711 appendices B.2 and B.3 | The AES-CM keystream and key derivation. |
| RFC 7714 sections 16.1, 16.2, and 17.1 | AES-128-GCM SRTP and SRTCP, and AES-256-GCM SRTP, protect and unprotect. |
| RFC 6188 section 7 | The AES-192 and AES-256 keystreams and key derivation. |
| [RFC 4475](https://www.rfc-editor.org/rfc/rfc4475) and [RFC 5118](https://www.rfc-editor.org/rfc/rfc5118), SIP torture tests | Every message of both archives, parsed or rejected as the RFCs describe. |
| RFC 7616 sections 3.9.1 and 3.9.2, and FIPS 180-4 | Digest responses for MD5, SHA-256, and SHA-512/256, and the SHA-512/256 hash itself. |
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
| RTCP APP | No reader or writer. |
| SIP proxy, registrar, and B2BUA functions | `HPD-Media.Sip` is a user agent. It does not insert Record-Route or forward requests. |
| SIP over WebSocket (RFC 7118) or SCTP | UDP, TCP, and TLS only. |
| SIP event packages other than `refer`, GRUU, MESSAGE and PUBLISH clients | Not implemented. A handler mapped with `MapRequest` receives such requests. |
| DTMF in SIP INFO | INFO reaches the session's handler; its body is not turned into digits. |
| DTLS-SRTP, T.38, video, and RED on SIP media | Rejected with port 0. |
| G.722 and G.729 | No codec implementations. |
| DTLS 1.3 | DTLS 1.2 only. |
| STUN SHA-256 message integrity | HMAC-SHA1 only. |

## Related

- [SRTP](/guides/srtp): the SRTP profiles and what was verified.
- [RTP And RTCP](/guides/rtp-and-rtcp): the packet packages, including feedback, TWCC, and RTX.
- [Connecting](/concepts/connecting): ICE, STUN, TURN, and consent in a call.
- [Turn And Relay](/guides/turn-and-relay): the TURN features in detail.
