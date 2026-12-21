# Glossary

Every term these docs use, defined once: what it means in WebRTC or telephony generally, then how HPD-RealtimeMedia uses it. Use it as a lookup while reading any other page.

**Answer**: The session description that replies to an offer and settles what the call uses. `WebRtcCall.AnswerAsync` writes one, and `WebRtcCallEndpoint` returns it as the `sdp` of a `POST /offer` response. See [Signaling](/concepts/signaling#what-the-answer-contains).

**Audio pipeline**: The audio layer of an RTP call: the codecs, jitter buffer, concealment, DTMF, and send schedule, running on the `RtpSender` and `RtpReceiver` of an `RtpTransport`. A connected `WebRtcCall` exposes it as `Pipeline`, with counters and the peer's `RemoteReceptionReport`. See [Audio Pipeline](/guides/audio-pipeline).

**Bridge**: Two calls connected so each party hears the other. `AudioBridge` forwards each call's inbound audio to the other's outbound audio, converting rate and channels, and ends both calls together. See [Bridge Calls](/guides/bridge-calls).

**Call**: One call of any kind, the type your handler receives. It says who it is between (`From`, `To`, `Route`), what it carries (`Media`), and where it is (`State`, `Failure`, `End`, `Statistics`), and holds its audio in `Audio` (`Inbound` and `Outbound` PCM frames, playback, and counters) and its digits in `Dtmf`. See [Call Model](/concepts/call-model) and [Call](/reference/call).

**CallHost**: The object that runs your handler once per call, whatever signaling admitted the call. It ends a call when its handler returns, reports a handler that throws through `CallHostOptions.HandlerFailed`, and limits concurrent calls with `MaxCalls`. Several endpoints can share one host. See [CallHost](/reference/call-host).

**Candidate**: An address and port at which a peer may be reachable, exchanged in SDP or trickled later. ICE tests pairs of local and remote candidates to find one that works. See [Connecting](/concepts/connecting).

**Carrier**: A telephone company or service, such as Twilio, that connects calls on the phone network and hands their audio to your server. A provider package, such as `HPD-Calls.Carriers.Twilio`, implements one as a `Carrier`. See [CarrierCallEndpoint](/reference/carrier-call-endpoint#carrier).

**Carrier call**: A phone call whose audio a carrier sends over a WebSocket, a `CarrierCall`. It is connected when it reaches your handler, gives G.711 audio decoded to PCM at 8 kHz unless its options set another rate, and receives the caller's DTMF. See [Answer A Phone Call](/getting-started/answer-a-phone-call).

**Codec**: The encoder and decoder that turn PCM audio into compressed packets and back. A call negotiates one from `WebRtcCallOptions.Codecs`, in your order. The defaults are Opus, then PCMU; where libopus does not load, calls offer and accept PCMU alone. See [Codecs](/guides/codecs).

**Consent freshness**: The ICE rule that a peer keeps sending only while the other side keeps answering its checks (RFC 7675). HPD sends a consent check every few seconds; with no response for 8 seconds the call moves to `Disconnected`, and at 16 seconds it moves to `Failed` with `ice_failed`. See [How A Call Works](/concepts/how-a-call-works#the-call-states).

**DTLS**: Datagram TLS, the handshake WebRTC runs on the selected path to authenticate each peer by certificate and derive SRTP keys. HPD-RealtimeMedia's default handshake comes from `HPD-Media.Dtls.BouncyCastle`, and each call uses a fresh self-signed ECDSA P-256 certificate unless `Certificate` is set. See [Securing](/concepts/securing).

**DTLS role**: Which side of the DTLS handshake is the client and which the server, chosen by `a=setup` in the SDP. When HPD answers a browser's `actpass` it answers `active` and is the client; when HPD offers and the peer answers `active`, HPD is the server.

**DTMF**: The telephone keypad tones, sent in RTP as RFC 4733 telephone events or by a carrier's own signaling. Every `Call` has `Dtmf.ReadAsync`, `Dtmf.CanSend`, and `Dtmf.SendAsync`; digits can also travel as tones in the audio (in-band). A `WebRtcCall` sends and receives RFC 4733 events; a `CarrierCall` receives the caller's digits from the carrier's media stream, as `DtmfSource.Carrier`, and sends digits as tones. See [DTMF](/guides/dtmf).

**End-of-candidates**: The marker that says a peer has no more candidates to send. HPD writes `a=end-of-candidates` after its candidates in every description; a browser signals it as a trickled candidate with an empty `candidate` string. Once the peer's candidates have ended and every candidate pair has failed, a call fails with `ice_failed` at once instead of after 16 seconds.

**Endpoint**: `WebRtcCallEndpoint`, which turns HTTP signaling into calls: it answers each new offer with a `WebRtcCall`, admits it to a `CallHost` that runs your handler, and routes later offers, candidates, and hang-ups by `pc_id`. `AddWebRtc` adds one to the hosted calls and `MapCalls` maps it into ASP.NET Core. See [Signaling API](/reference/signaling-api).

**Failure reason**: The `CallFailure` value that says why a call or a request failed, such as `ice_failed` or `unknown_call`. It is on `CallException.Reason`, on `call.Failure`, and in the `reason` of a refusal body. See [Failure Reasons](/reference/failure-reasons).

**Fingerprint**: A hash of a peer's DTLS certificate, published in its SDP as `a=fingerprint`, so the other side can check the certificate it sees in the handshake. HPD publishes a SHA-256 fingerprint and fails the call with `dtls_failed` when the peer's certificate does not match its fingerprint.

**Frame**: A fixed-duration block of decoded PCM audio. In HPD-RealtimeMedia it is an `AudioFrame`, read from `Audio.Inbound` and written to `Audio.Outbound`; outbound frames are 20 ms long. See [Audio Frames](/concepts/audio-frames).

**G.711**: The telephone-quality codec at 8000 Hz, mono, in two variants: PCMU (µ-law, payload type 0) and PCMA (A-law, payload type 8). HPD-RealtimeMedia supports both through `RtpAudioCodec.Pcmu()` and `RtpAudioCodec.Pcma()`; PCMU is in the defaults.

**Host candidate**: A candidate on one of the machine's own interfaces. Each call advertises one, at `AdvertisedAddress`, the bound address, or `127.0.0.1` when bound to the wildcard address. See [Network Scenarios](/guides/network-scenarios).

**ICE**: Interactive Connectivity Establishment (RFC 8445), which gathers candidates, sends STUN checks between pairs of them, and selects the pair the call uses. Each call runs a full ICE agent on one UDP socket; it is controlled when it answers and controlling when it offers. See [Connecting](/concepts/connecting).

**ICE-lite**: A reduced ICE agent that only answers checks and never sends its own, announced with `a=ice-lite` in its description (RFC 8445 section 2.5). Facing an ICE-lite peer, a call is controlling whatever its offer/answer role and selects a pair from its own checks. See [Connecting](/concepts/connecting#roles-and-nomination).

**ICE restart**: Starting ICE again with new credentials to find a new path for a running call, for example after a network change. HPD restarts when a later offer carries a new `a=ice-ufrag`, keeps audio on the old path until the new one is selected, and keeps its DTLS keys. HPD cannot start a restart itself. See [Restart And Recovery](/guides/restart-and-recovery).

**Jitter buffer**: A buffer that holds received packets briefly and releases them in order on a steady clock, so variable network delay and reordering do not reach playout. A call has one only when `JitterBuffer` is set on its options; it is off by default. See [Call Quality](/guides/call-quality#smooth-playout).

**L16**: Uncompressed 16-bit linear PCM over RTP, in network byte order (RFC 3551). `RtpAudioCodec.L16` adds it to a call or session; it is not in the defaults. See [Codecs](/guides/codecs#l16).

**Loss concealment**: Audio a decoder makes up for a lost packet so the listener hears no gap. With a jitter buffer, Opus uses its own concealment or in-band FEC, and G.711 and L16 use `PcmLossConcealer`. Concealed frames carry `RecoveryKind` `PacketLossConcealment`. See [Codecs](/guides/codecs#loss-recovery-in-the-decoders).

**mDNS candidate**: A host candidate whose address is hidden behind a random `.local` name, as Chrome signals its host candidates. HPD does not resolve these names and ignores such candidates; it learns the browser's address from its connectivity checks instead.

**Media stream**: A carrier's WebSocket that carries one call's audio, key presses, and control messages, such as Twilio Media Streams. The carrier opens it to the stream URL your webhook answered with. See [How A Call Works](/concepts/how-a-call-works#phone-calls).

**NAT**: Network address translation, which lets devices with private addresses share a public one and blocks unsolicited inbound traffic. It is why a call may need `AdvertisedAddress`, a `stun:` entry, or TURN. See [Network Scenarios](/guides/network-scenarios).

**Offer**: The session description that proposes a call: its media, codecs, ICE credentials, fingerprint, and candidates. A browser usually writes it; `WebRtcCall.OfferAsync` writes one when HPD places the call. See [Place A Call](/guides/place-a-call).

**Opus**: The speech and music codec WebRTC browsers offer, carried at 48000 Hz on two channels. HPD-RealtimeMedia negotiates it on payload type 111 with in-band FEC, using the libopus 1.5.2 that `HPD-Audio.Codecs.Opus.Native` bundles. See [Codecs](/guides/codecs).

**pc_id**: The id `WebRtcCallEndpoint` gives each call, from `WebRtcCall.NewId()`: `pc_` followed by 16 lowercase hex digits. Clients send it with later offers and candidates for the same call. See [Signaling API](/reference/signaling-api#the-pc-id-format).

**PCM**: Uncompressed audio as a sequence of sample values. Every frame a call hands you or takes from you is signed 16-bit little-endian PCM, interleaved when it has two channels.

**Peer-reflexive candidate**: A remote candidate learned from the source address of an incoming connectivity check rather than from signaling. HPD often reaches a browser this way, since Chrome hides its host address behind mDNS.

**Relay candidate**: A candidate on a TURN server, through which traffic is relayed. A call gathers one for each transport to the TURN server, UDP, TCP, and TLS, on which a `turn:` or `turns:` entry in `IceServers` allocates; with `IceGatheringPolicy.RelayOnly` relay candidates are the only candidates. See [TURN And Relay](/guides/turn-and-relay).

**Renegotiation**: A new offer and answer for a call that is already running. A later offer goes to `RenegotiateAsync`, which applies most changes, restarts ICE on new credentials, and refuses a change of the sending codec with `renegotiation_rejected`. See [Signaling](/concepts/signaling#renegotiation-and-ice-restart).

**Resampling**: Converting audio from one sample rate to another, such as a call's 48 kHz to a recognizer's 16 kHz. `HPD-Audio.Resampling` does it for sources, sinks, and buffers. See [Resample Audio](/guides/resample-audio).

**RTCP**: The RTP Control Protocol (RFC 3550), which carries sender and receiver reports about loss, jitter, and timing. Each call sends a report every 5 seconds on average (`RtcpInterval`) on the same path as its audio, and reads `Statistics.RoundTripTime` from the peer's reports. See [Realtime Networking](/concepts/realtime-networking).

**RTP**: The Real-time Transport Protocol (RFC 3550), which carries encoded media in numbered, timestamped packets. A call sends and receives one audio stream as RTP, protected by SRTP. See [Realtime Networking](/concepts/realtime-networking).

**RtpTransport**: One media path: a BUNDLE group, or one SIP media section. It owns the path, the keys, the SSRCs and sequence numbers, RTCP, retransmission, repair requests, congestion control, and the pacer for the senders and receivers on it, and it follows the W3C sender and receiver model. See [RtpTransport](/reference/rtp-transport).

**Scheduling**: Sending audio one frame duration apart, at the rate it plays, whatever rate it is written at. Calls schedule by default (`RtpCallOptions.Scheduling`), with a queue of up to 2 s that `WriteAsync` waits on and `Audio.ClearAsync` drops. See [Call Options](/guides/call-options#scheduling).

**SDP**: The Session Description Protocol, the text format of offers and answers. HPD writes one audio section per description, with `UDP/TLS/RTP/SAVPF`, `a=rtcp-mux`, and every local candidate. See [Signaling](/concepts/signaling).

**Server-reflexive candidate**: A candidate showing the public address and port a NAT gives a peer, learned from a STUN server. Browsers gather them, and so does each call for every `stun:` entry in `IceServers`, sending the request from the call's own ICE socket, when `IcePolicy` is `All`. See [Connecting](/concepts/connecting#candidates).

**Signaling**: Carrying offers, answers, and candidates between the peers, which WebRTC leaves to the application. HPD-RealtimeMedia supplies HTTP signaling through `WebRtcCallEndpoint`, and works with any transport you bring. See [Signaling](/concepts/signaling).

**SRTP**: Secure RTP (RFC 3711), which encrypts and authenticates RTP and RTCP packets with keys exported from the DTLS handshake. Every call protects its audio and its reports with SRTP. See [Securing](/concepts/securing).

**SRTP profile**: The cipher and authentication suite SRTP uses, agreed during the DTLS handshake. `WebRtcCallOptions.SrtpProfiles` lists the ones HPD accepts, `AeadAes128Gcm` then `Aes128CmHmacSha1_80` by default, and the DTLS server picks among them.

**Stream token**: The single-use token in a media stream's URL path, which binds the stream to the call its webhook announced. It expires after `TokenLifetime`, 60 seconds by default. See [Carrier Security](/guides/carrier-security#stream-tokens).

**STUN**: Session Traversal Utilities for NAT, the message format of ICE connectivity checks and of servers that tell a peer its public address. HPD uses STUN for its checks and consent, and asks each `stun:` server in `IceServers` for the call's server-reflexive address.

**Transceiver**: One m-line of a peer connection, the W3C `RTCRtpTransceiver`: a `Sender` and a `Receiver` of the connection's transport with a direction and a media identifier. See [WebRtcPeerConnection](/reference/peer-connection#transceivers).

**Trickle**: Sending candidates after the description, as they are gathered (RFC 8838). HPD accepts trickled remote candidates through `AddRemoteCandidateAsync` or `PATCH /offer`, but never trickles its own: its descriptions already carry every local candidate.

**TURN**: Traversal Using Relays around NAT (RFC 8656), a server that relays traffic when the peers cannot reach each other directly. HPD's TURN client uses long-term credentials and reaches the TURN server over UDP (`turn:`), TCP (`turn:host?transport=tcp`), or TLS (`turns:`); the relay talks UDP to peers. See [TURN And Relay](/guides/turn-and-relay).

**TwiML**: Twilio's XML for telling a call what to do. `TwilioCarrier` answers a webhook with TwiML that connects the call to a media stream, or rejects it. See [TwilioCarrier](/reference/twilio-carrier#connect-and-reject).

**Webhook**: An HTTP request a service sends to your server when something happens. A carrier posts one when a call comes in, signed so your server can check it came from the carrier. See [Carrier Security](/guides/carrier-security#webhook-signatures).

**WebRtcCall**: One WebRTC audio call in HPD-RealtimeMedia: ICE, offer and answer, DTLS-SRTP, RTP, RTCP, and the codecs, with PCM frames on `Audio.Inbound` and `Audio.Outbound`. Create it with `AnswerAsync` or `OfferAsync`, or let `WebRtcCallEndpoint` create it and admit it to a `CallHost`. See [How A Call Works](/concepts/how-a-call-works).

## Next

- [How A Call Works](/concepts/how-a-call-works): the terms in order, as one call uses them.
- [Getting Started](/getting-started/): put the terms to work in a first call.
