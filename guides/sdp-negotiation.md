# SDP Negotiation

This guide runs the offer and answer yourself with `WebRtcSessionState`, `WebRtcSessionDescriptionBuilder`, `SdpAudioNegotiation`, and `RtpAudioMediaMap`, the types `WebRtcPeerConnection` builds on. It is for engineers who start an [RTP audio session](/guides/rtp-audio-session) on a path of their own, or who need to read or shape the SDP.

## When To Use This

Use these types when you compose the layers below the peer connection for one audio m-line on an ICE path of your own, or when you need a non-default `a=setup`, extra attributes, or the parsed descriptions. For bundled descriptions with several audio m-lines, header extensions, `a=msid`, `a=ssrc`, and NACK, use [`WebRtcPeerConnection`](/reference/peer-connection#offers-and-answers), which also numbers offers and settles glare for you. [Signaling](/concepts/signaling) explains what an offer and answer carry.

The four types split the work:

| Type | Package | Job |
| --- | --- | --- |
| `WebRtcSessionState` | `HPD-Media.WebRTC` | Tracks the offer/answer state, numbers offers, and completes a `WebRtcMediaGeneration` per exchange. Performs no I/O and is not thread-safe: call it from one signaling loop. |
| `WebRtcSessionDescriptionBuilder` | `HPD-Media.WebRTC` | Writes a local offer, or an answer to a parsed offer, from `WebRtcDescriptionOptions`: the WebRTC profile (ICE, DTLS, BUNDLE) over `SdpAudioNegotiation`. |
| `SdpAudioNegotiation` | `HPD-Media.Sdp` | The profile-agnostic audio offer and answer for one m-line: the offered section, the codec intersection, the answer direction, and rejected m-lines. |
| `RtpAudioMediaMap` | `HPD-Audio.Rtp` | Turns the offered and answered audio m-lines into the receive and send payload maps, telephone-event and comfort-noise payload types, and direction an `RtpAudioSession` uses. |

## Describe The Local Side

Both offers and answers start from `WebRtcDescriptionOptions`. Its `Audio` member, an `SdpAudioOfferOptions`, holds the codecs, direction, and header extensions; the rest is the WebRTC profile. This builds a description with one audio m-line from a list of `RtpAudioCodec`, the ICE factory's credentials, the DTLS certificate, and the gathered candidates:

```csharp
using System.Security.Cryptography.X509Certificates;
using HPD.Audio.Rtp;
using HPD.Media.Sdp;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class LocalDescription
{
    // Your available codecs in order, ICE credentials, the certificate's fingerprint, and every
    // local candidate. WebRtcAudioCall also appends telephone-event (see below).
    public static WebRtcDescriptionOptions Create(
        IReadOnlyList<RtpAudioCodec> codecs,
        IceCredentials localIce,
        X509Certificate2 certificate,
        IReadOnlyList<IceCandidate> localCandidates)
    {
        RtpAudioCodec[] available = codecs.Where(codec => codec.IsAvailable()).ToArray();
        return new WebRtcDescriptionOptions
        {
            Audio = new SdpAudioOfferOptions
            {
                PayloadTypes = available.Select(codec => codec.RtpMap.PayloadType).ToArray(),
                RtpMaps = available.Select(codec => codec.RtpMap).ToArray(),
                Fmtps = available
                    .Where(codec => codec.FmtpParameters is not null)
                    .Select(codec => new SdpFmtp { PayloadType = codec.RtpMap.PayloadType, Parameters = codec.FmtpParameters! })
                    .ToArray()
            },
            LocalIceCredentials = localIce,
            LocalCertificate = new LocalCertificate { Certificate = certificate },
            LocalCandidates = localCandidates.ToArray(),
            EndOfCandidates = true
        };
    }
}
```

`IsAvailable` leaves out a codec that cannot run, such as the defaults' Opus where libopus does not load, as the call does. Calling it on the defaults' Opus loads libopus.

`WebRtcAudioCall` offers the same codecs plus RFC 4733 telephone events when `RtpAudioCallOptions.TelephoneEvents` is true (the default): `telephone-event/48000` on payload type 110 when Opus is listed, and `telephone-event/8000` on 126 when PCMU or PCMA is, each with `a=fmtp:... 0-15`. When a codec already uses that number, the first free dynamic payload type is taken. To match it, append those payload types, rtpmaps, and fmtps to `Audio`.

`localIce` is the ICE factory's `LocalCredentials` and `localCandidates` are its gathered candidates; [ICE Agent](/guides/ice-agent#create-a-factory-and-gather) shows both.

## Answer An Offer

Apply the remote offer, write the answer, then record it. Recording it completes the generation:

```csharp
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class Answering
{
    public static (WebRtcMediaGeneration Generation, string AnswerSdp) Answer(
        WebRtcSessionState state,
        string offerSdp,
        WebRtcDescriptionOptions local)
    {
        var offer = new WebRtcSessionDescription { Type = WebRtcSessionDescriptionType.Offer, Sdp = offerSdp };
        WebRtcSessionStatus status = state.ApplyRemoteOffer(offer, null, out WebRtcParsedSessionDescription parsed);
        if (status != WebRtcSessionStatus.Success)
        {
            throw new InvalidOperationException($"The offer was not applied ({status}).");
        }

        if (!WebRtcSessionDescriptionBuilder.TryCreateAnswer(parsed, local, new SdpWriter(), out WebRtcSessionDescription answer, out SdpStatus sdpStatus))
        {
            // Back to Stable, with the previous remote ICE credentials restored.
            state.ApplyRemoteRollback();
            throw new InvalidOperationException($"The offer could not be answered ({sdpStatus}).");
        }

        status = state.ApplyLocalAnswer(answer, out WebRtcMediaGeneration? generation);
        if (status != WebRtcSessionStatus.Success || generation is null)
        {
            throw new InvalidOperationException($"The answer was not accepted ({status}).");
        }

        return (generation, answer.Sdp);
    }
}
```

Create the state once per session: `new WebRtcSessionState(new WebRtcSessionStateOptions { SdpParser = new SdpParser() })`.

`TryCreateAnswer` accepts the first live audio m-line whose DTLS setup it can resolve and whose codecs `SdpAudioNegotiation.TryAnswer` can negotiate, and answers every other m-line as rejected (port 0, `inactive`) in the offer's order. It fails with `SdpStatus.UnsupportedMediaProfile` when no audio m-line qualifies or an m-line has an unknown media type. `WebRtcPeerConnection` answers differently: each further audio m-line gets a transceiver and is answered `inactive` unless you accept it, and only other media types are rejected. Within the accepted m-line:

| Part | How the answer is chosen |
| --- | --- |
| Codecs | Your codecs that the offer also has, in your order (the offer's with `PreferRemoteOrder`), matched by encoding name, clock rate, and channel count, with the offer's payload type numbers. With `SingleCodec`, only the first match. Payload types 0, 8, 9, 13, and 18 match without an `a=rtpmap` line. The answer needs at least one real codec: an offer that matches only telephone-event or comfort noise gets no answer, and RED is never answered. |
| Telephone events, comfort noise | Kept only when their clock rate equals a chosen codec's, one per clock rate. When no telephone-event matches a codec's clock, the first matched one is kept so DTMF still works. The telephone-event fmtp is the intersection of your event set and the offer's (an absent fmtp means 0-15); a format whose intersection is empty is dropped. |
| fmtp | Your `Audio.Fmtps`, renumbered to the offer's payload types. |
| RTCP feedback, header extensions | Only those the offer also lists, with the offer's payload types and extension ids. |
| `a=setup` | `passive` to `active`, `active` to `passive`. To `actpass` it answers `active`, or `passive` when `Setup` is `WebRtcDtlsSetup.Passive`. |
| Direction | `SdpAudioNegotiation.AnswerDirection`: `sendrecv` gets your `Audio.Direction`; `sendonly` gets `recvonly` and `recvonly` gets `sendonly` when your `Audio.Direction` allows; anything else is `inactive`. |
| `a=mid`, BUNDLE | The offer's mid; a BUNDLE group only when the offer bundled that mid. |

## Make An Offer

The offering side writes the offer, records it to get a negotiation id, and applies the answer that names that id:

```csharp
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class Offering
{
    public static (string OfferSdp, string NegotiationId) CreateOffer(
        WebRtcSessionState state,
        WebRtcDescriptionOptions local)
    {
        if (!WebRtcSessionDescriptionBuilder.TryCreateOffer(local, new SdpWriter(), out WebRtcSessionDescription offer, out SdpStatus sdpStatus))
        {
            throw new InvalidOperationException($"The offer could not be written ({sdpStatus}).");
        }

        WebRtcSessionStatus status = state.ApplyLocalOffer(offer, out string negotiationId);
        if (status != WebRtcSessionStatus.Success)
        {
            throw new InvalidOperationException($"The offer was not recorded ({status}).");
        }

        return (offer.Sdp, negotiationId);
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

`TryCreateOffer` writes one audio m-line with `Audio.Mid`, a BUNDLE group of that mid, and `a=setup:actpass` by default. Offers and answers from the builder give every m= section the connection line `c=IN IP4 0.0.0.0`, as JSEP (RFC 9429) requires; the candidates carry the real addresses. Local offers are numbered `"1"`, `"2"`, and so on. Send the id with the offer and have the peer return it with the answer. An answer that names an older offer is `StaleAnswer`, a repeat is `DuplicateAnswer`, and an answer passed with a null id is not checked for either.

### Glare

When a remote offer arrives while your own offer is outstanding, `WebRtcSessionStateOptions.Polite` decides. A polite peer (the default) rolls its offer back, applies the remote one, and reports `NegotiationNeeded` once that exchange completes, so you offer again. An impolite peer returns `WebRtcSessionStatus.Glare` and keeps its offer. Exactly one side must be polite.

## Negotiate Audio Without WebRTC

`SdpAudioNegotiation` is the audio offer and answer that `WebRtcSessionDescriptionBuilder` wraps. It works on one `SdpMediaSection` and knows no transport, so it serves any RTP profile, such as `RTP/AVP` for plain RTP. The WebRTC builder adds ICE, DTLS, and BUNDLE attributes to its result.

| Method | What it does |
| --- | --- |
| `CreateOffer(local, protocol)` | Returns the audio section to offer from an `SdpAudioOfferOptions`, with `protocol` on the m-line. |
| `TryAnswer(in remote, local, protocol, out answer)` | Answers an offered audio section with the codec intersection, as the table above describes. Returns false when the section is not audio or shares no codec. |
| `CreateRejected(in remote)` | Answers an m-line of any kind that you do not accept: port 0, `inactive`, its media token, transport, formats, and mid echoed, such as `m=image 0 udptl t38`. |
| `AnswerDirection(remote, preferredLocal)` | The answer's direction from the offered one and your preference. |
| `TryResolveRtpMap(maps, payloadType, out map)` | Finds the rtpmap for a payload type, falling back to the static assignments for 0, 8, 9, 13, and 18. |

This answers each offered m-line for a plain RTP profile, accepting the first audio m-line that shares a codec:

```csharp
using HPD.Media.Sdp;

public static class PlainRtpAnswer
{
    public static SdpMediaSection[] Answer(ReadOnlySpan<SdpMediaSection> offered, SdpAudioOfferOptions local)
    {
        var answer = new SdpMediaSection[offered.Length];
        bool accepted = false;
        for (int i = 0; i < offered.Length; i++)
        {
            if (!accepted && SdpAudioNegotiation.TryAnswer(offered[i], local, "RTP/AVP", out SdpMediaSection section))
            {
                answer[i] = section;
                accepted = true;
            }
            else
            {
                answer[i] = SdpAudioNegotiation.CreateRejected(offered[i]);
            }
        }

        return answer;
    }
}
```

The answered section takes the offer's mid, or `local.Mid` when the offer has none, and `local.Port`. Rejected sections keep their media token, so an offered `m=image` is answered `m=image 0 udptl t38`. Write the sections into a description with your own profile's transport attributes and a connection address, as the next section shows.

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

The answer's audio m-line becomes an `RtpAudioMediaMap`. Select the first accepted audio m-line, work out its direction from your side, and pass the previous map on renegotiation:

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
            local: answerer ? answer.SdpMedia : offer.SdpMedia,
            remote: answerer ? offer.SdpMedia : answer.SdpMedia,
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

`TryCreate` takes the local section (the offer when you offered, the answer when you answered), the remote section, your role, your direction, the mid, and the exchange number (`MediaGeneration` on the map). An overload also takes each description's session-level attributes, so a session-level `a=ptime` or `a=maxptime` applies to sections that state none. It returns `AudioMediaNotFound` when a section is not audio, and `InvalidRtpAudioFormatMap` when the sections share no audio codec or a section does not form an RTP audio map.

Both sections take part (RFC 3264 section 6.1):

| Member | What it holds |
| --- | --- |
| `ReceiveFormats` | The payload map inbound audio is decoded with: the local section's codecs plus the remote section's numbers for the same codecs, so a peer that answers with other numbers than were offered still decodes. When one number means different codecs, the local meaning wins. |
| `SendFormats` | The payload map outbound audio is sent with: the remote section's numbers and parameters, for codecs both sections list. |
| `PrimaryFormat`, `PrimarySendPayloadType` | The first codec of the answer both sections list, which both peers send; it sets the encoder and the decoded inbound format. |
| `ReceiveTelephoneEvents`, `SendTelephoneEvent` | The telephone-event payload types inbound events may use, and the one to send with: the one at the primary codec's clock rate, else the first. |
| `ReceiveComfortNoisePayloadType`, `SendComfortNoisePayloadType` | The comfort-noise payload types, when both sections list comfort noise for sending. |
| `RemotePacketTime`, `RemoteMaxPacketTime` | The remote `a=ptime` and `a=maxptime`, with session-level fallback. |
| `LocalMedia`, `RemoteMedia`, `Role` | The sections the map was built from, and your side of the exchange. |
| `Classify(payloadType)` | `Audio`, `TelephoneEvent`, `ComfortNoise`, or `Unknown` (`RtpPayloadKind`), a table lookup that does not allocate. |

`LocalDirection` is the direction you passed, so `CanSend` and `CanReceive` follow it, and an `RtpAudioSession` sends with `PrimarySendPayloadType`. `Version` starts at 1 and rises only when the negotiated audio changes in either section: payload types, codecs, fmtp, `ptime`, `maxptime`, header extensions, direction, or the m-line. A renegotiation that keeps all of these, such as an ICE restart, reuses the previous `ReceiveFormats` and `SendFormats`.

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

`SdpAudioOfferOptions.Mid` is nullable: null writes no `a=mid`, as SIP offers usually have none. An answer echoes the offer's mid when it has one.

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

When `IceRestart` is true, restart ICE with `RemoteIceCredentials` (see [ICE Agent](/guides/ice-agent#restart)). Either way, build the next map from the session's current one and apply it with `UpdateMediaMap` (see [RTP Audio Session](/guides/rtp-audio-session)).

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

## Options

`WebRtcDescriptionOptions`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Audio` | `SdpAudioOfferOptions` | required | The audio m-line: codecs, direction, header extensions. |
| `LocalIceCredentials` | `IceCredentials` | required | Written as `a=ice-ufrag` and `a=ice-pwd`. |
| `LocalCertificate` | `LocalCertificate` | required | Its fingerprint is written as `a=fingerprint`. |
| `LocalCandidates` | `ReadOnlyMemory<IceCandidate>` | empty | `a=candidate` lines. |
| `EndOfCandidates` | `bool` | false | Writes `a=end-of-candidates`. |
| `Setup` | `WebRtcDtlsSetup` | `ActPass` | The offer's `a=setup`; in an answer, only `Passive` changes the result. |
| `FingerprintAlgorithm` | `CertificateFingerprintAlgorithm` | `Sha256` | `Sha384` and `Sha512` also work. |
| `Origin`, `SessionName` | `string` | `- 0 0 IN IP4 127.0.0.1`, `-` | The `o=` and `s=` lines. |
| `Protocol` | `string` | `UDP/TLS/RTP/SAVPF` | The m-line's transport profile. |
| `RtcpMux`, `RtcpReducedSize` | `bool` | true, true | `a=rtcp-mux` and `a=rtcp-rsize`. |
| `Msids` | `ReadOnlyMemory<SdpMsid>` | empty | `a=msid` lines. |

`SdpAudioOfferOptions`, a record:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `PayloadTypes` | `ReadOnlyMemory<byte>` | required | Payload types in preference order. |
| `RtpMaps` | `ReadOnlyMemory<SdpRtpMap>` | required | Encoding, clock rate, and channels per payload type. |
| `Fmtps` | `ReadOnlyMemory<SdpFmtp>` | empty | `a=fmtp` lines. |
| `RtcpFeedback` | `ReadOnlyMemory<SdpRtcpFeedback>` | empty | `a=rtcp-fb` lines. |
| `ExtMaps` | `ReadOnlyMemory<SdpExtMap>` | empty | RTP header extensions. |
| `Direction` | `SdpMediaDirection` | `SendRecv` | The preferred direction. |
| `Mid` | `string?` | `"0"` | The offer's mid, or null to write none; an answer uses the offer's when it has one. |
| `SingleCodec` | `bool` | false | An answer keeps only the first matching codec, plus the telephone-event and comfort-noise formats that go with it. Answers only. |
| `PreferRemoteOrder` | `bool` | false | An answer orders matches by the offer's preference instead of yours. Answers only. |
| `Port` | `int` | 9 | The m-line's port. |
| `SsrcAttributes`, `Attributes` | `ReadOnlyMemory<...>` | empty | Extra media-level lines. |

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

These samples read remote candidates and the fingerprint from `RemoteDescription.MediaDescriptions.Span[0]`. That fits a bundled offer whose first m-line is audio. For other offers, find the audio m-line by `map.Mid`. `WebRtcPeerConnection` takes the fingerprint from the first m-line that is not rejected and the candidates from every one.

### Parsing Without State

To inspect SDP without changing any state, call `WebRtcSdpNegotiation.TryParse` with an `SdpParser`. It returns the same `WebRtcParsedSessionDescription` the state produces.

## Next

- [RTP Audio Session](/guides/rtp-audio-session): start RTP and RTCP with the generation and map.
- [ICE Agent](/guides/ice-agent): the credentials and candidates the descriptions carry.
- [Signaling](/concepts/signaling): what the offer and answer contain, and how they travel.
- [Place A Call](/guides/place-a-call): the offering side with `WebRtcAudioCall`.
