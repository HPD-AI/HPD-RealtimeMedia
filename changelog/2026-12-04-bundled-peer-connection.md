# Bundled Peer Connection

On 2026-12-04 HPD-RealtimeMedia gained `WebRtcPeerConnection`, one ICE path and one DTLS association carrying any number of audio streams, and moved `WebRtcAudioCall` onto it. `DtlsSrtpKeying` was removed. This entry lists what changed and how to move code across. It is for developers upgrading code written against the [RTP Stream Restarts](/changelog/2026-11-30-rtp-stream-restarts) release.

## Why It Changed

**One connection, many streams.** A media server such as LiveKit sends every participant's audio on one connection, as separate m-lines bundled onto one transport, and expects each published track on an m-line of its own. A `WebRtcAudioCall` ran one audio stream on its own ICE path, with DTLS run inside its RTP session, so it could not carry a second stream. `WebRtcPeerConnection` holds the transport (ICE, DTLS, SRTP per SSRC) and the audio transceivers on it, and does the negotiation: offers and answers in both directions, renegotiation, trickle, and ICE restarts.

**One implementation for every WebRTC call.** Browser calls now run on the same connection, with one transceiver, so they share the TURN, relay-only, and ICE-lite handling, and there is no second WebRTC path to keep in step. SRTP moved from the RTP session to the connection, so the session on a stream sees plaintext, and the DTLS keying the session used to run is gone.

## Changed Behavior

| Before | After |
| --- | --- |
| `WebRtcAudioCall` ran its own ICE path and an `RtpAudioSession` keyed by `DtlsSrtpKeying` | It runs on a `WebRtcPeerConnection` with one transceiver, exposed as `call.PeerConnection`. Its session runs on the transceiver's stream with `RtpKeying.ProtectedByPath`, so `call.Session.Keying` is `RtpKeying.ProtectedByPath`. |
| The negotiated DTLS role and SRTP profile were read from the session's `DtlsSrtpKeying` | They are `call.PeerConnection.Handshake` (`SecureHandshakeResult?`: `LocalRole`, `NegotiatedSrtpProfile`) |
| A WebRTC call's audio m-line carried its codecs, ICE, and DTLS attributes | It also carries `a=msid`, `a=ssrc` with a cname, the `ssrc-audio-level` (id 1) and `sdes:mid` (id 4) header extensions, and `nack` feedback for every codec |
| Lost packets of sent audio were not resent | The last 512 sent packets are kept, and each one a peer asks for with a generic NACK is resent at most once per 100 ms |
| RTP of an SSRC no description named was dropped | It is held for `UnknownSsrc.HoldTime` (1 s, at most 64 packets) and delivered once a description or mapping names it, then dropped and counted in `hpd.webrtc.unknown_ssrc.dropped` |
| A trickled candidate the call could not use was logged as event 5006 `WebRtcCandidateIgnored`, category `HPD.Audio.WebRTC.WebRtcAudioCall` | It is event 5735 `WebRtcRemoteCandidateIgnored`, category `HPD.Media.WebRTC.WebRtcPeerConnection`. Event 5006 is gone. |
| An RTP session's RTCP CNAME was its own | On a peer connection stream, with `RtpAudioSessionOptions.CanonicalName` null, it is the stream's (`IRtpStreamPath.CanonicalName`), so RTCP SDES matches the description's `a=ssrc` lines |

The call's existing options, its signaling contract, its states, and its failures are unchanged.

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `WebRtcPeerConnection`, `WebRtcPeerConnectionOptions` | `HPD-Media.WebRTC` | The bundled connection: `Create`, `AddTransceiver`, `CreateOfferAsync`, `SetRemoteAnswerAsync`, `SetRemoteOfferAsync`, `CreateAnswerAsync`, `RollbackLocalOfferAsync`, `AddRemoteCandidateAsync`, `ReadEventAsync`, `SetIceServers`. |
| `WebRtcTransceiver`, `WebRtcTransceiverInit`, `WebRtcTransceiverNegotiation`, `WebRtcMediaStream` | `HPD-Media.WebRTC` | One audio m-line and its plaintext RTP and RTCP stream. |
| `WebRtcLocalOffer`, `WebRtcRemoteOfferResult`, `WebRtcPeerConnectionEvent`, `WebRtcPeerConnectionState`, `WebRtcPeerConnectionFailure`, `WebRtcPeerConnectionException`, `WebRtcUnknownSsrcOptions`, `WebRtcHeaderExtensions` | `HPD-Media.WebRTC` | Offers with their `OfferId`, events, states, failures, and the header extensions. |
| `WebRtcAudioCall.PeerConnection` | `HPD-Audio.WebRTC` | The connection the call runs on. |
| `IRtpStreamPath`, `RtpAudioLevel` | `HPD-Media.Transport` | A path whose owner applies SRTP and header extensions, and the audio level sent with each packet. |
| `RtpKeying.ProtectedByPath` | `HPD-Audio.Rtp` | Keying for a session on an `IRtpStreamPath`: plaintext at the session. |
| `RtpAudioSessionOptions.CanonicalName` | `HPD-Audio.Rtp` | The RTCP CNAME, or null for the stream's. |
| `RtpAudioLevelMeter` | `HPD-Audio.Rtp` | Measures a frame's RFC 6464 audio level before it is encoded. |
| Log events 5710 to 5737 | `HPD-Media.WebRTC` | The peer connection: transceivers, offers and answers, glare, ICE, DTLS, consent, restarts, and unknown SSRCs. See [Metrics And Events](/reference/metrics-and-events). |
| `hpd.webrtc.unknown_ssrc.dropped` | `HPD-Media.WebRTC` | RTP packets of SSRCs nothing named in time. |

## Move Code Across

**Code that read the DTLS result from the session's keying.** Read it from the call's connection.

```csharp
using HPD.Audio.WebRTC;
using HPD.Media.Transport;

static string DescribeSecurity(WebRtcAudioCall call) =>
    call.PeerConnection.Handshake is SecureHandshakeResult handshake
        ? $"DTLS {handshake.LocalRole}, SRTP {handshake.NegotiatedSrtpProfile}"
        : "not keyed yet";
```

**Code that keyed an `RtpAudioSession` with `DtlsSrtpKeying`.** Create a `WebRtcPeerConnection`, add a transceiver, negotiate it, and start the session on `transceiver.Stream` with `RtpKeying.ProtectedByPath`. The connection runs the handshake and checks the peer's fingerprint. [RTP Audio Session](/guides/rtp-audio-session#run-on-a-peer-connection-stream) shows the session and [WebRtcPeerConnection](/reference/peer-connection#create-a-connection) the connection.

**A log filter or alert on event 5006.** Use event 5735 in the category `HPD.Media.WebRTC.WebRtcPeerConnection`.

## Next

- [WebRtcPeerConnection](/reference/peer-connection): every member of the connection.
- [RTP Audio Session](/guides/rtp-audio-session): a session on a peer connection stream.
- [Changelog](/changelog/): every release that changed the API.
