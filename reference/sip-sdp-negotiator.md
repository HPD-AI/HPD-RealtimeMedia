# SipSdpNegotiator

Every public member of `HPD-Calls.Sip`: `SipSdpNegotiator`, `SipRtpMedia`, and the types they exchange. This page is for developers wiring SIP signaling to HPD-RealtimeMedia media. [SIP Media](/guides/sip-media) shows them working together.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipSdpNegotiator` | sealed class | RFC 3264 offer/answer for the audio of one SIP dialog. |
| `SipRtpMedia` | sealed class | The UDP port pair, the `RtpTransport`, and the `AudioPipeline` of one SIP call. |
| `SipRtpMediaHandlers` | sealed record | Callbacks: telephone events, alerts, remote changes. |
| `SipMediaOptions` | sealed record | What is offered and accepted, and how media runs. |
| `SipMediaAddresses` | sealed record | The address and ports a call advertises. |
| `SipNegotiatedMedia` | sealed class | The media one exchange produced. |
| `SipMediaChange` | flags enum | What changed compared with the previous exchange. |
| `SipSdpException` | sealed class | A description that cannot be used. |
| `SipSdpFailure` | enum | Why a description cannot be used. |
| `SdesMode` | enum | How media is keyed with SDES. |
| `SipHoldStyle` | enum | How a hold re-offer is written. |

All are in the namespace `HPD.Calls.Sip`, package `HPD-Calls.Sip`, which references `HPD-Calls.Rtp`, `HPD-Audio.Rtp`, `HPD-Media.RtpTransport`, `HPD-Media.Sdes`, `HPD-Media.Sdp`, `HPD-Media.Sip`, `HPD-Media.Srtp`, and `HPD-Media.Transport`. It does not reference the WebRTC, DTLS, Opus, or carrier packages. To run the negotiator under the SIP stack, put it behind the `ISipSessionDescriptionHandler` of a [`SipInviteSession`](/reference/sip-invite-session#the-offer-answer-handler).

## SipSdpNegotiator

```csharp
public sealed class SipSdpNegotiator
{
    public SipSdpNegotiator(SipMediaOptions options, SipMediaAddresses local);

    public string? LocalDescription { get; }
    public SdpSessionDescription? RemoteDescription { get; }
    public SipNegotiatedMedia? CurrentMedia { get; }
    public ulong SessionId { get; }
    public ulong SessionVersion { get; }
    public bool HasOutstandingOffer { get; }
    public bool CanRollbackAnswer { get; }

    public string CreateOffer(SdpMediaDirection direction = SdpMediaDirection.SendRecv);
    public ValueTask<SipNegotiatedMedia> ApplyAnswerAsync(string answer, bool provisional = false, CancellationToken cancellationToken = default);
    public ValueTask<(string Answer, SipNegotiatedMedia Media)> AnswerAsync(
        string offer,
        SdpMediaDirection preferred = SdpMediaDirection.SendRecv,
        CancellationToken cancellationToken = default);
    public void RenewKeys();
    public SipNegotiatedMedia? RollbackOffer();
    public SipNegotiatedMedia? RollbackAnswer();
}
```

One negotiator serves one dialog. Calls are serialized: a call made while another runs waits for it. Descriptions are parsed by a tolerant `SdpParser` and written by `SdpWriter`.

| Member | Summary |
| --- | --- |
| Constructor | Checks `options` and throws `ArgumentException` naming a bad option. `local` is normally `SipRtpMedia.LocalAddresses`. Picks a random 63-bit `o=` session id. |
| `LocalDescription` | The last description this negotiator wrote, offer or answer; null before the first. |
| `RemoteDescription` | The last remote description applied; null before the first. |
| `CurrentMedia` | The media of the last completed exchange or provisional answer; null before the first. |
| `SessionId`, `SessionVersion` | The `o=` session id, and the version of the last local description. The version increases only when the local description changes. |
| `CreateOffer` | Writes an offer: the initial INVITE, the 200 OK to an INVITE without SDP, or a re-INVITE. `SendOnly` or `Inactive` holds; `SendRecv` resumes. Throws `ArgumentOutOfRangeException` for an undefined direction and `InvalidOperationException` when no configured codec is available. |
| `ApplyAnswerAsync` | Applies the answer to the outstanding offer. With `provisional` true (a 183), the offer stays outstanding; a later final answer with SDP replaces the provisional media. Throws `InvalidOperationException` when no offer is outstanding, and `SipSdpException` when the answer cannot be used; the negotiated state is then unchanged. |
| `AnswerAsync` | Answers an offer: an initial INVITE, or a re-INVITE or UPDATE. `preferred` is the direction this side wants; a peer's hold narrows it. A peer's offer supersedes an outstanding offer of yours. Throws `SipSdpException` when the offer cannot be accepted; the negotiated state is then unchanged. |
| `RenewKeys` | Discards the local SDES keys, so the next offer or answer carries fresh ones. |
| `HasOutstandingOffer` | Whether an offer from `CreateOffer` waits for its final answer, so `RollbackOffer` can withdraw it. |
| `CanRollbackAnswer` | Whether the last exchange was this side's answer from `AnswerAsync`, so `RollbackAnswer` can withdraw it. Any later `CreateOffer`, `ApplyAnswerAsync`, or rollback clears it. |
| `RollbackOffer` | Withdraws the outstanding offer after the peer rejected it: a 488 or 491 to a re-INVITE or UPDATE, a failure after a provisional answer, or an initial INVITE that failed. See [Rolling Back](#rolling-back). Throws `InvalidOperationException` when no offer is outstanding. |
| `RollbackAnswer` | Withdraws this side's last answer after the signaling discarded it unsent (`AnswerDiscarded`), such as a re-INVITE cancelled before its 2xx was sent. See [Rolling Back](#rolling-back). Throws `InvalidOperationException` when the last exchange was not this side's answer. |

### What Offers Contain

`o=<OriginUserName> <session id> <version> IN IP4|IP6 <address>`, `s=<SessionName>`, a session-level `c=` with the local address, `t=0 0`, and one `m=audio <RTP port> RTP/AVP` (`RTP/SAVP` with `SdesMode.Required`). The m-line lists the available codecs in order, then telephone-event (`TelephoneEventPayloadType` at 8 kHz, a dynamic number at each other codec clock rate, `a=fmtp:... 0-15`), then comfort noise when `ComfortNoise` is set (13 at 8 kHz; none beside Opus). Attributes: the media-level direction, an `a=rtpmap` for every payload type, `a=ptime`, `a=maxptime` when set, `a=rtcp:<RTCP port>`, `a=rtcp-mux` when offered, and, unless `Sdes` is `Off` (the default), one `a=crypto` line per offered suite. No `a=mid`.

A re-offer keeps the payload type numbers the session already uses. Once rtcp-mux is in use, later offers keep offering it. A hold with `SipHoldStyle.LegacyZeroAddress` writes `c=IN IP4 0.0.0.0` (or `::`).

### How Offers Are Answered

The answer keeps the offer's m-lines in number and order. The first usable audio line is accepted with the offer's transport profile: `RTP/AVP`, `RTP/SAVP`, `RTP/AVPF`, or `RTP/SAVPF`. Video, `m=image` (T.38), `m=text`, further audio lines, multicast connections, and DTLS-SRTP (`UDP/TLS/RTP/SAVP` and `UDP/TLS/RTP/SAVPF`) lines are answered with port 0 and `a=inactive`, keeping their media token, transport, and formats.

The accepted line carries one codec plus the telephone-event and comfort-noise formats at its clock rate (all matches with `AnswerWithSingleCodec` false), in `Codecs` order or the offer's with `PreferRemoteCodecOrder`, with the offer's payload type numbers. The telephone-event fmtp is the intersection of both event sets. `a=rtcp` is written unless mux is answered, and one `a=crypto` line when SDES applies. An `a=mid` is echoed when the offer has one.

The remote RTP address is the m-line's `c=`, else the session's, and its port. A host name goes through `ResolveHost` and the first address of the line's family is used. The remote RTCP address is the `a=rtcp` address and port, else the RTP address with the `a=rtcp` port, else the RTP port + 1.

### Rolling Back

A rollback returns the negotiator to the state before the withdrawn exchange: the local description, its `o=` version, the local SDES keys, the outstanding offer, the remote description, and the negotiated media. The next description is numbered as if the withdrawn one had never been written, so the version sequence the peer sees stays continuous (RFC 3264 section 8). A key renewal requested with `RenewKeys` before a withdrawn offer stays requested: the next offer carries fresh keys.

Each rollback returns the media to run again, with `Changes` relative to the media it replaces, or null:

| Method | Returns media when | Returns null when |
| --- | --- | --- |
| `RollbackOffer` | A provisional answer to the withdrawn offer had changed the media (early media on a re-INVITE): apply the result with `SipRtpMedia.ApplyAsync`. | No answer had been applied, so the running media is still right; or the offer was the dialog's first, so there is no earlier media. `CurrentMedia` is then null, and the caller releases what a provisional answer started. |
| `RollbackAnswer` | Always, unless the discarded answer was the dialog's first. | The discarded answer was the dialog's first: `CurrentMedia` is null and the caller releases the media. |

```csharp
// The peer answered our hold re-INVITE with 488 Not Acceptable Here.
if (negotiator.HasOutstandingOffer && negotiator.RollbackOffer() is { } restored)
{
    await media.ApplyAsync(restored);
}
```

## SipRtpMedia

```csharp
public sealed class SipRtpMedia : IAsyncDisposable
{
    public static SipRtpMedia Bind(SipMediaOptions options, IPAddress bind, IPAddress? advertised, UdpPortRange? ports);

    public SipMediaAddresses LocalAddresses { get; }
    public AudioPipeline? Pipeline { get; }
    public RtpTransport? Transport { get; }

    public ValueTask<AudioPipeline> StartAsync(
        SipNegotiatedMedia media,
        IAudioFrameViewSink? inbound,
        SipRtpMediaHandlers? handlers = null,
        CancellationToken cancellationToken = default);
    public ValueTask<AudioPipeline> ApplyAsync(SipNegotiatedMedia updated, CancellationToken cancellationToken = default);
    public ValueTask DisposeAsync();
}
```

Every member may be called from any thread; calls are serialized.

| Member | Summary |
| --- | --- |
| `Bind` | Binds RTP on an even port and RTCP on the next (RFC 3550 section 11), from `ports` or any free pair. `advertised` null advertises `bind`, or for a wildcard bind the address of the interface that routes to the internet (loopback when there is none). Throws `ArgumentException` for a bad option or an `advertised` of another address family, `IOException` naming the range when no pair is free, and `InvalidOperationException` when `ports` holds no even/odd pair. |
| `LocalAddresses` | The addresses to pass to the `SipSdpNegotiator` constructor. |
| `Pipeline`, `Transport` | The running audio pipeline and its RTP transport; null before `StartAsync` and after disposal. |
| `StartAsync` | Starts the transport and the pipeline for the first negotiated media. `inbound` is a sink for decoded frames, or null to read `Pipeline.InboundAudio`. `inbound` and `handlers` carry over to replacements. Throws `InvalidOperationException` when already started or when `media` is a removed stream, and `ObjectDisposedException` after disposal. |
| `ApplyAsync` | Applies a later exchange. Media with `Changes` of `None` changes nothing; a removed stream suspends sending. Returns the same pipeline when it took the change in place, else its replacement. Throws `InvalidOperationException` before `StartAsync`. |
| `DisposeAsync` | Disposes the pipeline and the transport, which sends RTCP BYE, and closes both sockets. |

The transport runs with latching when `SipMediaOptions.Latching` is set, a separate RTCP path unless rtcp-mux was negotiated (the RTCP socket closes as soon as mux is in use), `RtpKeying.Sdes` or `RtpKeying.None`, and the negotiated send packet time, media timeout, idle fill, and DTMF settings.

`ApplyAsync` takes a new remote through `RtpTransport.UpdateRemote`, new codecs or a narrower direction through `RtpTransport.Apply` and `AudioPipeline.UpdateMediaMap`, and new SDES keys through `RtpTransport.UpdateKeyingAsync`. These replace the transport and the pipeline instead: rtcp-mux turned on or off, plain RTP to SRTP or back, a new send packet time, a send or receive direction the pipeline did not start with, and a new sending codec. When the peer drops rtcp-mux, the RTCP port is bound again; when it was taken meanwhile, RTCP stays on the RTP port.

## SipRtpMediaHandlers

```csharp
public sealed record SipRtpMediaHandlers
{
    public Action<RtpTelephoneEventObservation>? TelephoneEventReceived { get; init; }
    public Action<RtpTransportAlert>? Alert { get; init; }
    public Action<RtpRemoteChange>? RemoteChanged { get; init; }
}
```

Passed to every pipeline and transport `SipRtpMedia` runs, as `AudioPipelineOptions.TelephoneEventReceived` and the transport's `Alert` and `RemoteChanged`. They run on media threads and must not block. `TelephoneEventReceived` gets each completed RFC 4733 event once. `Alert` gets `MediaTimeout` and `KeyExpired`, each once until it clears. `RemoteChanged` gets every change of the address media is sent to, with the reason: `InitialLatch`, `Switch`, `RtcpFollowsRtp`, or `Signaled`.

## SipMediaOptions

```csharp
public sealed record SipMediaOptions
```

Every option, type, default, and effect is in [SIP Media](/guides/sip-media#options). The checks, made by `Bind` and the negotiator's constructor:

| Option | Rule |
| --- | --- |
| `Codecs` | At least one; no null; a valid rtpmap; no two on one payload type; not `telephone-event`, `CN`, or `red`. |
| `TelephoneEventPayloadType` | 96 to 127; not a codec's payload type when `TelephoneEvents` is on. |
| `ComfortNoise` | No codec on payload type 13. |
| `PacketTime` | A multiple of 10 ms from 10 to 200 ms. |
| `MaxPacketTime` | Whole milliseconds, from `PacketTime` to 200 ms. |
| `CryptoSuites`, `AcceptedCryptoSuites` | Defined suites, none twice, at least one while `Sdes` is not `Off`. |
| `OriginUserName` | Non-empty, no whitespace. |
| `SessionName` | Non-empty, no line breaks. |
| `IdleFill` | `ComfortNoise` needs `ComfortNoise = true`. |
| `Scheduling.MaxQueuedDuration`, `RtcpInterval` | Positive. |

## SipMediaAddresses

```csharp
public sealed record SipMediaAddresses
{
    public SipMediaAddresses(IPAddress address, int rtpPort, int rtcpPort);
    public IPAddress Address { get; }
    public int RtpPort { get; }
    public int RtcpPort { get; }
}
```

The address of the `o=` and `c=` lines, the m-line's port, and the `a=rtcp` port. The constructor throws `ArgumentException` for an address that is a wildcard, multicast, or neither IPv4 nor IPv6, or for equal ports, and `ArgumentOutOfRangeException` for a port outside 1 to 65535.

## SipNegotiatedMedia

```csharp
public sealed class SipNegotiatedMedia
{
    public required RtpAudioMediaMap MediaMap { get; init; }
    public IPEndPoint? RemoteRtp { get; init; }
    public IPEndPoint? RemoteRtcp { get; init; }
    public bool RtcpMux { get; init; }
    public bool RemoteLegacyHold { get; init; }
    public SrtpProtectionMaterial? Srtp { get; init; }
    public SdesCryptoSuite? Suite { get; init; }
    public TimeSpan SendPacketTime { get; init; }
    public bool Provisional { get; init; }
    public SipMediaChange Changes { get; init; }
}
```

Immutable and safe to share between threads.

| Member | Meaning |
| --- | --- |
| `MediaMap` | Codecs, payload types, telephone events, comfort noise, and the local direction. |
| `RemoteRtp` | The remote RTP address; null while sending is suspended (`c=0.0.0.0`, or a removed stream). |
| `RemoteRtcp` | The remote RTCP address; null with `RtcpMux` or while sending is suspended. |
| `RtcpMux` | RTCP is multiplexed on the RTP port (RFC 5761). |
| `RemoteLegacyHold` | The peer holds with `c=0.0.0.0` (or `::`). |
| `Srtp` | The SRTP keys, ours outbound and the peer's inbound; null for plain RTP. |
| `Suite` | The negotiated SDES suite; null for plain RTP. |
| `SendPacketTime` | The peer's `a=ptime` (else `PacketTime`), rounded to 10 ms, clamped to its `a=maxptime`, to what the codec carries (Opus 10, 20, 40, or 60 ms), to a 1400-byte payload, and to 200 ms. |
| `Provisional` | The media comes from a provisional answer (early media). |
| `Changes` | What changed; the first negotiation reports every flag but `Removed`. |

## SipMediaChange

```csharp
[Flags]
public enum SipMediaChange
{
    None = 0, Remote = 1, Direction = 2, Codecs = 4, Keys = 8, Rtcp = 16, Removed = 32
}
```

| Value | Meaning |
| --- | --- |
| `None` | Nothing changed: an unchanged re-offer, or a final answer equal to the provisional one. |
| `Remote` | The remote RTP or RTCP address changed, including a hold with `c=0.0.0.0` or its resume. |
| `Direction` | The local direction changed: hold, resume, `inactive`. |
| `Codecs` | Codecs, payload types, telephone-event or comfort-noise formats, or the send packet time changed. |
| `Keys` | The SRTP keys or suite changed, including a switch between plain RTP and SRTP. |
| `Rtcp` | RTCP multiplexing changed. |
| `Removed` | The peer set the stream's port to 0. The signaling ends the call or keeps it without media. |

## SipSdpException And SipSdpFailure

```csharp
public sealed class SipSdpException : Exception
{
    public SipSdpException(SipSdpFailure failure, string message);
    public SipSdpException(SipSdpFailure failure, string message, Exception? innerException);
    public SipSdpFailure Failure { get; }
}
```

The message names the offending line or value. A host name that cannot be resolved is the inner exception.

| `SipSdpFailure` | Meaning |
| --- | --- |
| `Malformed` | The SDP does not parse, the audio stream has no `c=` line, or a re-offer has fewer m-lines than the session. |
| `NoAudio` | No audio stream can be accepted, or the answer rejected the audio stream. |
| `NoCommonCodec` | No codec in common. |
| `CryptoRequired` | SDES is required and the peer offered or answered without `a=crypto`. |
| `CryptoUnusable` | The peer's `a=crypto` lines name no usable suite, key, or parameters, or an `RTP/SAVP` offer arrived with SDES off. |
| `AnswerMismatch` | The answer does not match the offer: other m-lines, a non-RTP transport, `RTP/SAVP` with no keys offered, several `a=crypto` lines, or a tag or suite that was not offered. |
| `UnsupportedTransport` | DTLS-SRTP or another non-RTP profile, multicast, an address family other than the local one, or a host name that does not resolve. |

## SdesMode

| Value | Meaning |
| --- | --- |
| `Off` | The default. Plain RTP: offers use `RTP/AVP` without `a=crypto`, and offered keys are ignored. |
| `BestEffort` | Offers use `RTP/AVP` with `a=crypto`; SRTP when the peer answers with a usable key, plain RTP otherwise. `RTP/SAVP` offers are answered with SRTP. |
| `Required` | Offers use `RTP/SAVP`; a peer without a usable key fails negotiation. Meaningful only when SIP runs over TLS. |

## SipHoldStyle

| Value | Meaning |
| --- | --- |
| `SendOnly` | A `sendonly` re-offer with the real connection address (RFC 3264 section 8.4). |
| `LegacyZeroAddress` | A `sendonly` re-offer with `c=IN IP4 0.0.0.0`, the RFC 2543 form. |

## Related

- [SIP Media](/guides/sip-media): the flows and every option.
- [SRTP With SDES](/guides/srtp-sdes): modes, suites, and rekeying.
- [SDES](/reference/sdes): the `a=crypto` types underneath.
- [Audio Pipeline](/guides/audio-pipeline): the pipeline `SipRtpMedia` runs.
