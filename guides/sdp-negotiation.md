# SDP Negotiation

This guide runs the offer and answer yourself with `SdpMediaNegotiator`, `RtpAudioMediaMap`, and `WebRtcSessionState`, the types `WebRtcPeerConnection` and `SipSdpNegotiator` build on. It is for engineers who start an [audio pipeline](/guides/audio-pipeline) on a path of their own, or who need to read or shape the SDP.

## When To Use This

Use these types when you compose the layers below the peer connection for one audio m-line, such as plain RTP under your own signaling, or when you need the parsed descriptions. For bundled descriptions with several m-lines, header extensions, `a=msid`, `a=ssrc`, and NACK, use [`WebRtcPeerConnection`](/reference/peer-connection#offers-and-answers), which writes WebRTC descriptions itself and also numbers its offers, handles glare, and applies each exchange to its transport. For SIP, [`SipSdpNegotiator`](/reference/sip-sdp-negotiator) applies the SIP profile.

The types split the work:

| Type | Package | Job |
| --- | --- | --- |
| `SdpMediaNegotiator` | `HPD-Media.Sdp` | The profile-agnostic offer and answer for one RTP m-line of any media kind: the offered section, the format intersection, the answer direction, and rejected m-lines. |
| `SdpFormatRules`, `AudioSdpFormatRules` | `HPD-Media.Sdp`, `HPD-Media.Rtp.Audio.Sdp` | The per-format rules, keyed by encoding name. `AudioSdpFormatRules.Default` covers Opus, PCMU, PCMA, G722, L16, telephone-event, comfort noise, and RED. |
| `WebRtcSessionState` | `HPD-Media.WebRTC` | Tracks the offer/answer state, numbers offers, and completes a `WebRtcMediaGeneration` per exchange. Performs no I/O and is not thread-safe: call it from one signaling loop. |
| `RtpAudioMediaMap` | `HPD-Audio.Rtp` | Turns the local and remote audio m-lines into the receive and send payload maps, telephone-event and comfort-noise payload types, and direction an `AudioPipeline` uses. |

## Offer And Answer A Section

`SdpMediaNegotiator` works on one `SdpMediaSection` and knows no transport, so it serves any RTP profile, such as `RTP/AVP` for plain RTP. A profile adds its own transport attributes to the result.

| Method | What it does |
| --- | --- |
| `CreateOffer(local, protocol)` | Returns the section to offer from an `SdpMediaOfferOptions`, with `protocol` on the m-line. |
| `TryAnswer(in remote, local, protocol, policy, rules, out answer)` | Answers an offered section with the format intersection. Returns false when the kind differs, the offer cannot be applied, or no primary format is shared. |
| `CreateRejected(in remote)` | Answers an m-line you do not accept: port 0, `inactive`, its media token, transport, formats, and mid echoed, such as `m=image 0 udptl t38`. |
| `AnswerDirection(remote, preferredLocal)` | The answer's direction from the offered one and your preference. |
| `TryValidateRemote(in remote, rules, out error)`, `TryValidateAnswer(in offered, in answer, out error)` | Check a description the way RFC 9429 sections 5.10 and 5.11 do before it is applied: an RTX whose `apt` primary the section lacks, or RTCP feedback an answer declares that the offer did not, is an error. |
| `TryResolveRtpMap(maps, payloadType, rules, out map)` | Finds the rtpmap for a payload type, falling back to the static assignments for 0, 8, 9, 10, 11, 13, and 18. |

`SdpMediaOfferOptions` describes your side: `Kind`, `Mid`, `Port`, `Direction`, and `Formats`, a list of `SdpMediaFormat` in preference order, each with its `RtpMap`, optional `Fmtp`, and `RtcpFeedback`. It takes `ExtMaps`, `SsrcAttributes`, and `Attributes` for the extra lines. Offering an audio section with PCMU and PCMA:

```csharp
using HPD.Media.Rtp.Audio.Sdp;
using HPD.Media.Sdp;

SdpMediaOfferOptions local = new()
{
    Kind = SdpMediaKind.Audio,
    Mid = "0",
    Formats = new[]
    {
        new SdpMediaFormat { RtpMap = new SdpRtpMap { PayloadType = 0, EncodingName = "PCMU", ClockRate = 8000 } },
        new SdpMediaFormat { RtpMap = new SdpRtpMap { PayloadType = 8, EncodingName = "PCMA", ClockRate = 8000 } }
    }
};

SdpMediaSection offer = SdpMediaNegotiator.CreateOffer(local, "RTP/AVP");
Console.WriteLine($"offering {offer.RtpMaps.Length} formats on port {offer.Port}");
```

This answers each offered m-line for a plain RTP profile, accepting the first audio m-line that shares a codec:

```csharp
using HPD.Media.Rtp.Audio.Sdp;
using HPD.Media.Sdp;

public static class PlainRtpAnswer
{
    public static SdpMediaSection[] Answer(ReadOnlySpan<SdpMediaSection> offered, SdpMediaOfferOptions local)
    {
        var answer = new SdpMediaSection[offered.Length];
        bool accepted = false;
        for (int i = 0; i < offered.Length; i++)
        {
            if (!accepted && SdpMediaNegotiator.TryAnswer(
                    offered[i], local, "RTP/AVP", SdpAnswerPolicy.Default, AudioSdpFormatRules.Default, out SdpMediaSection section))
            {
                answer[i] = section;
                accepted = true;
            }
            else
            {
                answer[i] = SdpMediaNegotiator.CreateRejected(offered[i]);
            }
        }

        return answer;
    }
}
```

The answered section takes the offer's mid, or `local.Mid` when the offer has none, and `local.Port`. Rejected sections keep their media token, so an offered `m=image` is answered `m=image 0 udptl t38`. Write the sections into a description with your own profile's transport attributes and a connection address, as [Read And Write Connection Data](#read-and-write-connection-data) shows.

### How The Answer Is Chosen

`TryAnswer` follows RFC 9429 section 5.3.1 and RFC 8285 section 7:

| Part | How the answer is chosen |
| --- | --- |
| Formats | Your formats that the offer also has, in your order (the offer's with `SdpAnswerPolicy.PreferRemoteOrder`), matched by the rules of their encoding, with the offer's payload type numbers. The answer includes at least one offered primary format, or `TryAnswer` returns false. With `SdpAnswerPolicy.SingleCodec`, only the first match. Payload types 0, 8, 9, 10, 11, 13, and 18 match without an `a=rtpmap`. |
| Telephone events, comfort noise | Auxiliary formats, kept only when offered and paired with an answered primary at the same clock rate, one per clock rate. Without `RequireTelephoneEventClockMatch`, when no telephone-event matches a codec's clock, the first matched one is kept so DTMF still works. The telephone-event fmtp is the intersection of your event set and the offer's. |
| RTX | Added for an answered primary only when it was offered, through `apt`. |
| fmtp | Your `Fmtp`, renumbered to the offer's payload types, through each format's rules. |
| RTCP feedback, header extensions | Only those both sides have, with the offer's payload types and extension identifiers. A direction qualifier on an extension is answered in reverse, and identifiers 4096 to 4351 are renumbered into the valid range (RFC 8285 section 7). |
| `a=extmap-allow-mixed` | Only when offered (RFC 8285 section 6). `AnswersExtmapAllowMixed` says whether to write it. |
| Direction | `AnswerDirection`: `sendrecv` gets your `Direction`; `sendonly` gets `recvonly` and `recvonly` gets `sendonly` when your `Direction` allows; anything else is `inactive`. |

A known gap stays open: RFC 9429 section 5.3.1 says locally available formats that were not offered are added after the existing ones in an answer, and the answer does not add them. SIP answers never add them, because RFC 3264 section 6.1 makes it optional.

`SdpAnswerPolicy` has three flags: `SingleCodec`, `PreferRemoteOrder`, and `RequireTelephoneEventClockMatch`. `SdpAnswerPolicy.Default` sets none.

## Read And Write Connection Data

A plain RTP description says where to send media with a `c=` line, at session level, per m= section, or both. The parser reads it into `SdpConnectionData`, on `SdpSessionDescription.Connection` and `SdpMediaSection.Connection`; a section without its own uses the session's. The writer takes the same members:

```csharp
using System.Buffers;
using HPD.Media.Sdp;

public static class PlainRtpDescription
{
    // A plain RTP audio offer: PCMU at 203.0.113.10:49170.
    public static string Write()
    {
        var description = new SdpSessionDescription
        {
            Origin = "- 1 1 IN IP4 203.0.113.10",
            SessionName = "-",
            Connection = new SdpConnectionData { AddressType = SdpAddressType.IP4, Address = "203.0.113.10" },
            MediaSections = new[]
            {
                new SdpMediaSection
                {
                    Kind = SdpMediaKind.Audio,
                    Protocol = "RTP/AVP",
                    Port = 49170,
                    PayloadTypes = new byte[] { 0 },
                    RtpMaps = new[] { new SdpRtpMap { PayloadType = 0, EncodingName = "PCMU", ClockRate = 8000 } }
                }
            }
        };

        var buffer = new ArrayBufferWriter<char>();
        SdpStatus status = new SdpWriter().TryWrite(description, buffer);
        return status == SdpStatus.Success
            ? new string(buffer.WrittenSpan)
            : throw new InvalidOperationException($"The description could not be written ({status}).");
    }
}
```

| `SdpConnectionData` member | Type | Meaning |
| --- | --- | --- |
| `AddressType` | `SdpAddressType` | `IP4` or `IP6`. |
| `Address` | `string` | The address or host name, without the `/ttl` or `/count` suffixes. |
| `Ttl` | `byte?` | The multicast TTL, IPv4 only. |
| `AddressCount` | `int?` | The number of multicast addresses. IPv4 needs `Ttl` with it. |

`SdpMediaSection.PortCount` holds the count of an `m=audio 49170/2 ...` line, with `Port` the first port; null when the line has none.

The writer puts every line where RFC 8866 orders it: `v`, `o`, `s`, then `i`, `u`, `e`, `p`, `c`, `b`, `t`, `r`, `z`, `k`, and the attributes; in each m= section, `m`, then `i`, `c`, `b`, `k`, and the attributes. Other one-letter lines, such as `b=`, travel in `Attributes` with the letter as the name and are written at their positions. An entry in `Attributes` named `v`, `o`, `s`, `t`, `m`, or `c` is refused with `SdpStatus.InvalidSyntax`; for `c`, set `Connection` instead. So are connection data the writer cannot express, such as an empty address or a TTL on IPv6, and a `PortCount` below 1. The parser refuses a malformed `c=` line, or a second one at the same level, the same way.

## Build The Media Map

The audio m-lines of an exchange become an `RtpAudioMediaMap`. Each side is an `RtpAudioMediaMapSide`, built from a section with `RtpAudioMediaMapSide.FromSdp(section)`. Select the first accepted audio m-line, work out its direction from your side, and pass the previous map on renegotiation:

```csharp
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class MediaMaps
{
    // Pass the previous generation's map on renegotiation, null the first time.
    public static RtpAudioMediaMap Create(WebRtcMediaGeneration generation, RtpAudioMediaMap? previous)
    {
        ReadOnlySpan<WebRtcMediaDescription> answered = generation.Answer.MediaDescriptions.Span;
        ReadOnlySpan<WebRtcMediaDescription> offered = generation.Offer.MediaDescriptions.Span;
        int index = -1;
        for (int i = 0; i < answered.Length; i++)
        {
            if (answered[i].SdpMedia.Kind == SdpMediaKind.Audio && !answered[i].IsRejected)
            {
                index = i;
                break;
            }
        }

        // An answer keeps the offer's m-lines in order (RFC 3264 section 6).
        if (index < 0 || index >= offered.Length)
        {
            throw new InvalidOperationException("The answer accepted no audio m-line.");
        }

        WebRtcMediaDescription answer = answered[index];
        WebRtcMediaDescription offer = offered[index];
        bool answerer = generation.LocalRole == WebRtcNegotiationRole.Answerer;

        // The answer's direction is the answerer's; the offerer sees it reversed.
        SdpMediaDirection direction = answer.SdpMedia.Direction;
        if (!answerer)
        {
            direction = direction switch
            {
                SdpMediaDirection.SendOnly => SdpMediaDirection.RecvOnly,
                SdpMediaDirection.RecvOnly => SdpMediaDirection.SendOnly,
                _ => direction
            };
        }

        RtpAudioMediaMapStatus status = RtpAudioMediaMap.TryCreate(
            local: RtpAudioMediaMapSide.FromSdp(answerer ? answer.SdpMedia : offer.SdpMedia),
            remote: RtpAudioMediaMapSide.FromSdp(answerer ? offer.SdpMedia : answer.SdpMedia),
            answerer ? RtpAudioNegotiationRole.Answerer : RtpAudioNegotiationRole.Offerer,
            direction,
            answer.Mid,
            generation.Generation,
            previous,
            out RtpAudioMediaMap? map);
        if (status != RtpAudioMediaMapStatus.Success || map is null)
        {
            throw new InvalidOperationException($"The negotiated audio has no usable codec ({status}).");
        }

        return map;
    }

    public static string Describe(RtpAudioMediaMap map)
    {
        EncodedAudioFormat format = map.PrimaryFormat.EncodedFormat;
        string events = map.SendTelephoneEvent is { } dtmf ? $"telephone-event on {dtmf.PayloadType}" : "no telephone-event";
        return $"mid {map.Mid}, version {map.Version}, {map.LocalDirection}, " +
            $"sends payload type {map.PrimarySendPayloadType} at {format.SampleRate} Hz, {format.ChannelCount} ch, {events}";
    }
}
```

On a `WebRtcPeerConnection`, `transceiver.Negotiation.LocalSection` and `RemoteSection` are the two sections already, and [Audio Pipeline](/guides/audio-pipeline#run-on-a-peer-connection-transceiver) builds the map from them.

`TryCreate` takes the local side (the offer when you offered, the answer when you answered), the remote side, your role, your direction, the mid, the exchange number (`MediaGeneration` on the map), and the previous map. `RtpAudioMediaMapSide.FromSdp(section, sessionAttributes)` also takes the description's session-level attributes, so a session-level `a=ptime` or `a=maxptime` applies to sections that state none. A side is also a plain record: `Codecs` (a list of `RtpCodecParameters`), `PacketTime`, and `MaxPacketTime`, so you can build one without SDP. `TryCreate` returns `AudioMediaNotFound` when a side lists codecs and none is audio, and `InvalidRtpAudioFormatMap` when the sides share no audio codec or a side is malformed.

Both sides take part (RFC 3264 section 6.1):

| Member | What it holds |
| --- | --- |
| `ReceiveFormats` | The payload map inbound audio is decoded with: the local side's codecs plus the remote side's numbers for the same codecs, so a peer that answers with other numbers than were offered still decodes. When one number means different codecs, the local meaning wins. |
| `SendFormats` | The payload map outbound audio is sent with: the remote side's numbers and parameters, for codecs both sides list. |
| `PrimaryFormat`, `PrimarySendPayloadType` | The first codec of the answer both sides list, which both peers send; it sets the encoder and the decoded inbound format. |
| `ReceiveTelephoneEvents`, `SendTelephoneEvent` | The telephone-event payload types inbound events may use, and the one to send with: the one at the primary codec's clock rate, else the first. |
| `ReceiveComfortNoisePayloadType`, `SendComfortNoisePayloadType` | The comfort-noise payload types, when both sides list comfort noise for sending. |
| `RemotePacketTime`, `RemoteMaxPacketTime` | The remote `a=ptime` and `a=maxptime`, with session-level fallback. |
| `Mid`, `Role`, `MediaGeneration` | The media identifier, your side of the exchange, and the exchange number. |
| `Classify(payloadType)` | `Audio`, `TelephoneEvent`, `ComfortNoise`, or `Unknown` (`RtpPayloadKind`), a table lookup that does not allocate. |
| `CreateTransportParameters(sender, receiver)` | The `RtpTransportParameters` for `RtpTransport.Apply`: the sender's codec and auxiliary codecs, the receiver's payload types, and the direction. |

`LocalDirection` is the direction you passed, so `CanSend` and `CanReceive` follow it, and an `AudioPipeline` sends with `PrimarySendPayloadType`. `Version` starts at 1 and rises only when the negotiated audio changes in either side: payload types, codecs, fmtp, `ptime`, `maxptime`, header extensions, direction, or the m-line. A renegotiation that keeps all of these, such as an ICE restart, reuses the previous `ReceiveFormats` and `SendFormats`.

## Parse SIP Descriptions

`SdpParser` is strict by default, which fits WebRTC: browsers write well-formed SDP. SIP equipment bends RFC 8866, so `new SdpParser(new SdpParserOptions { Tolerant = true })` accepts what it sends. In tolerant mode the parser:

- skips whitespace at the start of a line;
- drops `a=rtpmap`, `a=fmtp`, and `a=rtcp-fb` lines whose payload type the m-line does not list;
- keeps the first of several `a=fmtp` lines for one payload type;
- stores media-level attributes found at the session level (`a=mid`, `a=rtcp-mux`, `a=rtcp-rsize`, `a=rtpmap`, `a=fmtp`, `a=rtcp-fb`, `a=extmap`, `a=candidate`, `a=end-of-candidates`, `a=ssrc`, `a=msid`) as untyped session attributes instead of refusing the description.

Every other rule stays as strict as the default. [SIP Media](/guides/sip-media) uses a tolerant parser for every description.

Both modes read the rest of what SIP descriptions carry:

| Feature | Where it lands |
| --- | --- |
| A session-level `a=sendrecv`, `a=sendonly`, `a=recvonly`, or `a=inactive` | `SdpSessionDescription.Direction`. Media sections without their own direction carry it; without either, `SendRecv`. The writer writes it only when set. |
| An m-line of a kind the model does not name, such as `m=image` (T.38), `m=text`, or `m=message` | `Kind` is `SdpMediaKind.Unknown` and `SdpMediaSection.MediaToken` holds the token, with `Protocol` and `Formats` as written, so the section round-trips unchanged. The writer refuses an `Unknown` section without a token, and a named kind with one. |
| `a=ptime`, `a=maxptime` | `SdpMediaAttributes.TryGetPacketTime` and `TryGetMaxPacketTime`, with session-level fallback; `CreatePacketTime` and `CreateMaxPacketTime` write them. |
| `a=rtcp` (RFC 3605) | `SdpMediaAttributes.TryGetRtcp` gives an `SdpRtcpAttribute` with `Port` and an optional `Connection`; `CreateRtcp` writes it. |

`SdpMediaOfferOptions.Mid` is nullable: null writes no `a=mid`, as SIP offers usually have none. An answer echoes the offer's mid when it has one.

## Renegotiation And ICE Generations

Each completed exchange produces a new `WebRtcMediaGeneration`, also available as `state.CurrentGeneration`:

| Member | Meaning |
| --- | --- |
| `Generation` | 1 for the first exchange, then one more for each. |
| `NegotiationId` | The id that tied offer and answer: your local offer's number, the id you passed to `ApplyRemoteOffer`, or `remote-1`, `remote-2`, and so on when you passed null. |
| `LocalRole` | `Offerer` or `Answerer`. |
| `Offer`, `Answer` | The parsed descriptions. |
| `LocalDescription`, `RemoteDescription` | The same two, by side. |
| `RemoteIceCredentials` | The peer's ICE username fragment and password for this generation. |
| `IceGeneration` | 1 at first; one more each time the remote ICE credentials change. |
| `IceRestart` | True when this exchange changed the remote ICE credentials. |

When `IceRestart` is true, restart ICE with `RemoteIceCredentials` (see [ICE Agent](/guides/ice-agent#restart)). Either way, build the next map from the session's current one and apply it with `UpdateMediaMap` (see [Audio Pipeline](/guides/audio-pipeline#apply-a-renegotiation)).

`WebRtcPeerConnection` compares the offer's credentials itself before writing the answer, because the answer must carry the new local credentials. Do the same: when the parsed offer's credentials differ from the current ones, begin the ICE restart, then write the answer with the factory's new `LocalCredentials`.

## Trickled Candidates

`WebRtcPeerConnection` sorts trickled candidates through the session state, which you can use the same way: it holds candidates that arrive before a remote description supplies ICE credentials, or while your own ICE restart offer awaits its answer, and drops candidates whose `ufrag` attribute names a retired ICE generation:

```csharp
using HPD.Media.WebRTC;

public static class TrickledCandidates
{
    // A candidate from your signaling, such as "candidate:1 1 udp 2122260223 192.0.2.4 54400 typ host".
    public static async Task AddAsync(
        WebRtcSessionState state,
        IIceDatagramPathFactory ice,
        string line,
        string? sdpMid,
        CancellationToken cancellationToken = default)
    {
        if (!IceCandidateParser.TryParse(line, sdpMid, out IceCandidate candidate, out IceCandidateRejectReason reason))
        {
            throw new ArgumentException($"The candidate could not be parsed ({reason}).", nameof(line));
        }

        state.AddRemoteCandidate(candidate, out WebRtcRemoteCandidateDisposition disposition);
        if (disposition == WebRtcRemoteCandidateDisposition.Accepted)
        {
            await ice.AddRemoteCandidateAsync(candidate, cancellationToken);
        }
    }

    // Call after applying a remote description: hands ICE what arrived too early.
    public static async Task DrainAsync(WebRtcSessionState state, IIceDatagramPathFactory ice, CancellationToken cancellationToken = default)
    {
        while (state.TryTakePendingRemoteCandidate(out IceCandidate candidate))
        {
            await ice.AddRemoteCandidateAsync(candidate, cancellationToken);
        }
    }
}
```

The disposition is `Accepted` (pass it to ICE now), `Queued` (released by `TryTakePendingRemoteCandidate`), or `Stale` (dropped). At most `MaxPendingRemoteCandidates` (256) are held, oldest dropped first. `AddRemoteEndOfCandidates` and `TryTakePendingEndOfCandidates` do the same for the end-of-candidates signal.

## Track The Exchange State

`WebRtcSessionState` tracks which offer and answer are outstanding, for descriptions you write or receive yourself. Create it once per session: `new WebRtcSessionState(new WebRtcSessionStateOptions { SdpParser = new SdpParser() })`. It parses each description as WebRTC, so every live m-line needs ICE credentials, a fingerprint, and `a=setup`.

```csharp
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class ExchangeState
{
    // Records the peer's offer and the answer you wrote for it. Recording the answer completes the generation.
    public static WebRtcMediaGeneration Answer(WebRtcSessionState state, string offerSdp, string answerSdp)
    {
        var offer = new WebRtcSessionDescription { Type = WebRtcSessionDescriptionType.Offer, Sdp = offerSdp };
        WebRtcSessionStatus status = state.ApplyRemoteOffer(offer, null, out WebRtcParsedSessionDescription parsed);
        if (status != WebRtcSessionStatus.Success)
        {
            throw new InvalidOperationException($"The offer was not applied ({status}).");
        }

        var answer = new WebRtcSessionDescription { Type = WebRtcSessionDescriptionType.Answer, Sdp = answerSdp };
        status = state.ApplyLocalAnswer(answer, out WebRtcMediaGeneration? generation);
        if (status != WebRtcSessionStatus.Success || generation is null)
        {
            // Back to Stable, with the previous remote ICE credentials restored.
            state.ApplyRemoteRollback();
            throw new InvalidOperationException($"The answer was not accepted ({status}).");
        }

        return generation;
    }

    // The offering side: record the offer you sent, then the answer that names its id.
    public static string RecordOffer(WebRtcSessionState state, string offerSdp)
    {
        var offer = new WebRtcSessionDescription { Type = WebRtcSessionDescriptionType.Offer, Sdp = offerSdp };
        WebRtcSessionStatus status = state.ApplyLocalOffer(offer, out string negotiationId);
        return status == WebRtcSessionStatus.Success
            ? negotiationId
            : throw new InvalidOperationException($"The offer was not recorded ({status}).");
    }

    // Returns null for an answer to an older offer, or a repeat; ignore those.
    public static WebRtcMediaGeneration? AcceptAnswer(WebRtcSessionState state, string answerSdp, string negotiationId)
    {
        var answer = new WebRtcSessionDescription { Type = WebRtcSessionDescriptionType.Answer, Sdp = answerSdp };
        WebRtcSessionStatus status = state.ApplyRemoteAnswer(answer, negotiationId, out WebRtcMediaGeneration? generation);
        return status switch
        {
            WebRtcSessionStatus.Success => generation,
            WebRtcSessionStatus.StaleAnswer or WebRtcSessionStatus.DuplicateAnswer => null,
            _ => throw new InvalidOperationException($"The answer was rejected ({status}).")
        };
    }
}
```

Local offers are numbered `"1"`, `"2"`, and so on. Send the id with the offer and have the peer return it with the answer; `ApplyRemoteAnswer` ignores an answer that names an older offer than the latest.

### Glare

When a remote offer arrives while your own offer is outstanding, `WebRtcSessionStateOptions.Polite` decides. A polite peer (the default) rolls its offer back, applies the remote one, and reports `NegotiationNeeded` once that exchange completes, so you offer again. An impolite peer returns `WebRtcSessionStatus.Glare` and keeps its offer. Exactly one side must be polite.

## Options

`SdpMediaOfferOptions`, a record:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Kind` | `SdpMediaKind` | required | The media kind of the section. |
| `Formats` | `ReadOnlyMemory<SdpMediaFormat>` | required | The formats in preference order: `RtpMap`, `Fmtp`, and `RtcpFeedback` each. |
| `WildcardRtcpFeedback` | `ReadOnlyMemory<SdpRtcpFeedback>` | empty | `a=rtcp-fb:*` lines. |
| `ExtMaps` | `ReadOnlyMemory<SdpExtMap>` | empty | RTP header extensions. |
| `Direction` | `SdpMediaDirection` | `SendRecv` | The preferred direction. |
| `Mid` | `string?` | `"0"` | The offer's mid, or null to write none; an answer uses the offer's when it has one. |
| `Port` | `int` | 9 | The m-line's port. |
| `SsrcAttributes`, `Attributes` | `ReadOnlyMemory<...>` | empty | Extra media-level lines. |
| `Rids`, `Simulcast` | `ReadOnlyMemory<SdpRid>`, `SdpSimulcast?` | empty, null | `a=rid` and `a=simulcast` lines, written only when set. No call, peer connection, or SIP media sets them in this release: simulcast is not yet supported. |

`SdpAnswerPolicy`: `SingleCodec` (an answer keeps only the first matching codec, plus the telephone-event and comfort-noise formats that go with it), `PreferRemoteOrder` (an answer orders matches by the offer's preference instead of yours), and `RequireTelephoneEventClockMatch`.

`WebRtcSessionStateOptions`: `SdpParser` (required), `Polite` (true), `MaxPendingRemoteCandidates` (256).

### Statuses

| `WebRtcSessionStatus` | Meaning |
| --- | --- |
| `Success` | Applied. |
| `InvalidDescription` | Wrong type, or SDP that does not parse as WebRTC: every live m-line needs ICE credentials, a fingerprint, and `a=setup`, at media or session level. |
| `InvalidState` | Not allowed now, such as a second remote offer before answering the first. |
| `StaleAnswer`, `DuplicateAnswer` | An answer to an older offer, or a repeat; ignored. |
| `Glare` | An impolite peer ignored a colliding remote offer. |
| `Closed` | `Close` was called. |

`SdpStatus` is `Success`, `InvalidSyntax`, `UnsupportedVersion`, `DestinationTooSmall`, `UnsupportedAttribute`, `MissingRequiredAttribute`, or `UnsupportedMediaProfile`.

## Pitfalls

### Leaving The State In HaveRemoteOffer

If you cannot answer an applied offer, call `ApplyRemoteRollback`. Otherwise the state stays in `HaveRemoteOffer` and refuses the next offer with `InvalidState`.

### Candidates In The First M-Line

The candidate and fingerprint reads in these samples take `RemoteDescription.MediaDescriptions.Span[0]`. That fits a bundled offer whose first m-line is audio. For other offers, find the audio m-line by `map.Mid`. `WebRtcPeerConnection` takes the fingerprint from the first m-line that is not rejected and the candidates from every one.

### Parsing Without State

To inspect SDP without changing any state, call `WebRtcSdpNegotiation.TryParse` with an `SdpParser`. It returns the same `WebRtcParsedSessionDescription` the state produces.

### Answering A Format You Were Not Offered

`TryAnswer` never adds a format the offer did not list. An answer always answers the offer's payload types, so a media map built from it receives and sends with the offer's numbers.

## Next

- [Audio Pipeline](/guides/audio-pipeline): start RTP and RTCP with the generation and map.
- [ICE Agent](/guides/ice-agent): the credentials and candidates the descriptions carry.
- [Signaling](/concepts/signaling): what the offer and answer contain, and how they travel.
- [Place A Call](/guides/place-a-call): the offering side with `WebRtcCall`.
