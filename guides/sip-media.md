# SIP Media

This guide runs the media of a SIP call yourself with `SipSdpNegotiator` and `SipRtpMedia`: the SDP offer and answer for one audio stream, and the RTP transport and audio pipeline that carry it. It is for developers who bring their own SIP signaling, or who need the layer beneath `SipCall`.

## When To Use This

Most applications do not need this page. [`SipEndpoint`](/guides/sip-calls) answers and places SIP calls through trunks, and each [`SipCall`](/reference/sip-call) runs its media with exactly these two types: a `SipSdpNegotiator` behind its session's description handler and a `SipRtpMedia` beneath its audio endpoints. Use them directly when the call model does not fit: another SIP stack, a B2BUA of your own, or media tests.

On their own, the negotiator and the media handle SDP and RTP and send no SIP messages. The signaling hands them the SDP bodies of INVITE, re-INVITE, UPDATE, 183, 200, and ACK, and sends the SDP they write. With `HPD-Media.Sip`, [`SipInviteSession`](/reference/sip-invite-session) carries session descriptions as opaque bodies through an `ISipSessionDescriptionHandler`: put a `SipSdpNegotiator` behind that handler, as `SipCall` does.

`HPD-RealtimeMedia` brings the package; a project without it adds it:

```bash
dotnet add package HPD-Calls.Sip
```

The package is Native AOT and trim safe. Its types are in `HPD.Calls.Sip`:

| Type | Job |
| --- | --- |
| [`SipSdpNegotiator`](/reference/sip-sdp-negotiator) | RFC 3264 offer/answer for one dialog: creates offers, answers offers, applies answers, including provisional ones. |
| `SipRtpMedia` | Binds the RTP/RTCP port pair, starts the `RtpTransport` and the `AudioPipeline` for negotiated media, and applies renegotiations. |
| `SipMediaOptions` | Codecs, telephone events, packet time, rtcp-mux, SDES, hold style, latching, media timeout, idle fill, DTMF, jitter buffer, send scheduling. |
| `SipNegotiatedMedia` | What one exchange produced: the media map, remote addresses, rtcp-mux, SRTP keys, the send packet time, and what changed. |
| `SipSdpException` | A description that cannot be used, with a `SipSdpFailure` your signaling turns into a status such as 488. |

## Run An Exchange

This program binds two media endpoints on loopback, has one offer and the other answer, sends an RFC 4733 digit, then holds and resumes the call:

```csharp
using System.Net;
using HPD.Audio.Rtp;
using HPD.Calls;
using HPD.Calls.Sip;
using HPD.Media.Rtp.Audio;
using HPD.Media.Sdp;

var options = new SipMediaOptions();
await using SipRtpMedia aliceMedia = SipRtpMedia.Bind(options, IPAddress.Loopback, advertised: null, ports: null);
await using SipRtpMedia bobMedia = SipRtpMedia.Bind(options, IPAddress.Loopback, advertised: null, ports: null);
var alice = new SipSdpNegotiator(options, aliceMedia.LocalAddresses);
var bob = new SipSdpNegotiator(options, bobMedia.LocalAddresses);

// Alice sends the offer in an INVITE; Bob answers it in the 200 OK.
string offer = alice.CreateOffer();
(string answer, SipNegotiatedMedia bobNegotiated) = await bob.AnswerAsync(offer);
SipNegotiatedMedia aliceNegotiated = await alice.ApplyAnswerAsync(answer);

var received = new TaskCompletionSource<RtpTelephoneEventObservation>();
AudioPipeline alicePipeline = await aliceMedia.StartAsync(aliceNegotiated, inbound: null);
AudioPipeline bobPipeline = await bobMedia.StartAsync(
    bobNegotiated,
    inbound: null,
    new SipRtpMediaHandlers { TelephoneEventReceived = digit => received.TrySetResult(digit) });

Console.WriteLine($"{aliceNegotiated.MediaMap.PrimaryFormat.EncodedFormat.Encoding}, {aliceNegotiated.Suite?.ToString() ?? "plain RTP"}, " +
    $"{aliceNegotiated.SendPacketTime.TotalMilliseconds} ms packets, rtcp-mux {aliceNegotiated.RtcpMux}");

await alicePipeline.SendDtmfAsync(new[] { DtmfDigit.Five }, TimeSpan.FromMilliseconds(100));
RtpTelephoneEventObservation digit = await received.Task.WaitAsync(TimeSpan.FromSeconds(2));
Console.WriteLine($"Bob received event {digit.Code}, {digit.Duration.TotalMilliseconds} ms");

// Alice puts Bob on hold with a sendonly re-offer, then resumes.
(string holdAnswer, SipNegotiatedMedia bobHeld) = await bob.AnswerAsync(alice.CreateOffer(SdpMediaDirection.SendOnly));
bobPipeline = await bobMedia.ApplyAsync(bobHeld);
alicePipeline = await aliceMedia.ApplyAsync(await alice.ApplyAnswerAsync(holdAnswer));
Console.WriteLine($"Bob on hold: {bobHeld.MediaMap.LocalDirection}, changed {bobHeld.Changes}");

(string resumeAnswer, SipNegotiatedMedia bobResumed) = await bob.AnswerAsync(alice.CreateOffer());
bobPipeline = await bobMedia.ApplyAsync(bobResumed);
alicePipeline = await aliceMedia.ApplyAsync(await alice.ApplyAnswerAsync(resumeAnswer));
Console.WriteLine($"Bob resumed: {bobResumed.MediaMap.LocalDirection}, changed {bobResumed.Changes}");
```

It prints:

```text:no-line-numbers
Pcmu, plain RTP, 20 ms packets, rtcp-mux False
Bob received event 5, 100 ms
Bob on hold: RecvOnly, changed Direction
Bob resumed: SendRecv, changed Direction
```

Read and write audio on the pipeline as on any [audio pipeline](/guides/audio-pipeline): `InboundAudio` gives decoded 8 kHz frames, and `OutboundAudio` takes frames of any size, regrouped into packets of the send packet time. `SipRtpMedia.Transport` is the pipeline's [`RtpTransport`](/reference/rtp-transport).

With the defaults, Alice's offer looks like this (the session id and ports differ every run):

```text:no-line-numbers
v=0
o=- 1950845253245454253 1 IN IP4 127.0.0.1
s=HPD
c=IN IP4 127.0.0.1
t=0 0
m=audio 51084 RTP/AVP 0 8 101
a=sendrecv
a=rtpmap:0 PCMU/8000
a=rtpmap:8 PCMA/8000
a=rtpmap:101 telephone-event/8000
a=fmtp:101 0-15
a=ptime:20
a=rtcp:51085
```

Bob's answer keeps one codec and the telephone-event format at its clock rate: `m=audio 61666 RTP/AVP 0 101`. The media is plain RTP, because `Sdes` is `SdesMode.Off` by default; [SRTP With SDES](/guides/srtp-sdes) turns on `a=crypto` keying. Descriptions write an `a=rtpmap` for every payload type, static ones included, and no `a=mid` unless the offer carries one.

## Answer An Incoming Call

A UAS answers the INVITE's offer and starts media. A `SipSdpException` means the offer cannot be accepted; answer 488 Not Acceptable Here. A re-INVITE that fails leaves the negotiated state unchanged, so the call goes on:

```csharp
using System.Net;
using HPD.Audio.Rtp;
using HPD.Calls.Sip;
using HPD.Media.Transport;

public sealed class SipCallMedia : IAsyncDisposable
{
    private readonly SipRtpMedia media;
    private readonly SipSdpNegotiator negotiator;

    public SipCallMedia(SipMediaOptions options, IPAddress publicAddress)
    {
        // RTP on an even port and RTCP on the next, inside the range the firewall opens.
        media = SipRtpMedia.Bind(options, IPAddress.Any, publicAddress, new UdpPortRange(40000, 40099));
        negotiator = new SipSdpNegotiator(options, media.LocalAddresses);
    }

    public AudioPipeline? Pipeline { get; private set; }

    // The SDP for the 200 OK, or null to answer 488.
    public async Task<string?> AnswerInviteAsync(string offer, CancellationToken cancellationToken)
    {
        try
        {
            (string answer, SipNegotiatedMedia negotiated) = await negotiator.AnswerAsync(offer, cancellationToken: cancellationToken);
            Pipeline = await media.StartAsync(
                negotiated,
                inbound: null,
                new SipRtpMediaHandlers { Alert = alert => Console.WriteLine($"media alert: {alert}") },
                cancellationToken);
            return answer;
        }
        catch (SipSdpException ex)
        {
            Console.WriteLine($"488: {ex.Failure}: {ex.Message}");
            return null;
        }
    }

    // A re-INVITE or UPDATE: hold, resume, a new address, new keys, or new codecs.
    public async Task<string?> AnswerReInviteAsync(string offer, CancellationToken cancellationToken)
    {
        try
        {
            (string answer, SipNegotiatedMedia updated) = await negotiator.AnswerAsync(offer, cancellationToken: cancellationToken);
            if ((updated.Changes & SipMediaChange.Removed) != 0)
            {
                Console.WriteLine("The peer removed the audio stream; end the call or keep it without media.");
            }

            // The same pipeline when it took the change in place, else its replacement.
            Pipeline = await media.ApplyAsync(updated, cancellationToken);
            return answer;
        }
        catch (SipSdpException ex)
        {
            Console.WriteLine($"488: {ex.Failure}: {ex.Message}");
            return null;
        }
    }

    public ValueTask DisposeAsync() => media.DisposeAsync(); // sends RTCP BYE, closes both sockets
}
```

`Bind` binds `bind` and advertises `advertised`; with a null `advertised`, it advertises the bind address, or for a wildcard bind the address of the interface that routes to the internet (loopback when there is none). With a null port range it binds any free even/odd pair. It throws `IOException` naming the range when no pair is free, and `InvalidOperationException` when the range holds no even/odd pair.

## Place A Call, With Early Media

A UAC offers in the INVITE. A 183 Session Progress with SDP is a provisional answer: apply it with `provisional: true` and start media to hear ringback or announcements. The offer stays outstanding. A 200 OK without SDP keeps the provisional media, so do not call `ApplyAnswerAsync` again; a 200 with SDP replaces it, and `Changes` says what differs:

```csharp
using HPD.Audio.Rtp;
using HPD.Calls.Sip;

public static class OutboundMedia
{
    // A 183 Session Progress with SDP.
    public static async Task<AudioPipeline> OnSessionProgressAsync(SipSdpNegotiator negotiator, SipRtpMedia media, string answer)
    {
        SipNegotiatedMedia early = await negotiator.ApplyAnswerAsync(answer, provisional: true);
        return await media.StartAsync(early, inbound: null);
    }

    // A 200 OK. Pass null for a 200 without SDP.
    public static async Task<AudioPipeline> OnOkAsync(SipSdpNegotiator negotiator, SipRtpMedia media, string? answer)
    {
        if (answer is null)
        {
            return media.Pipeline ?? throw new InvalidOperationException("No early media was started.");
        }

        SipNegotiatedMedia final = await negotiator.ApplyAnswerAsync(answer);
        return media.Pipeline is null
            ? await media.StartAsync(final, inbound: null)
            : await media.ApplyAsync(final);
    }
}
```

An INVITE without SDP asks this side to offer: send `CreateOffer()` in the 200 OK and apply the ACK's SDP with `ApplyAnswerAsync`. A peer's offer that arrives while one of yours waits, such as an UPDATE during early media, supersedes yours.

## Hold And Resume

`CreateOffer(SdpMediaDirection.SendOnly)` writes a hold re-offer and `CreateOffer()` resumes. `SipHoldStyle.SendOnly` (the default) keeps the real connection address, as RFC 3264 section 8.4 describes; `SipHoldStyle.LegacyZeroAddress` also writes `c=IN IP4 0.0.0.0`, the RFC 2543 form some older peers expect. `SdpMediaDirection.Inactive` works too.

The negotiator detects every hold form a peer sends:

| The peer's offer | This side's answer | Media |
| --- | --- | --- |
| `a=sendonly` | `recvonly` | This side receives and does not send. |
| `a=recvonly` | `sendonly` | This side sends; the media timeout is suspended. |
| `a=inactive` | `inactive` | Nothing flows; the media timeout is suspended. |
| `c=0.0.0.0` (or `::`) | `recvonly`, or `inactive` when the peer does not send | Sending is suspended whatever the attribute; `RemoteLegacyHold` is true. |
| Port 0 on the accepted stream | The stream rejected | `Changes` has `Removed`; `ApplyAsync` suspends sending. |

A direction stated at the session level applies to every media section that states none.

## Apply Renegotiations

`ApplyAsync` keeps the running transport and pipeline when it can: a new remote goes through `RtpTransport.UpdateRemote`, new codecs or a narrower direction through `RtpTransport.Apply` and `AudioPipeline.UpdateMediaMap`, and new SDES keys through `RtpTransport.UpdateKeyingAsync`. A change the session cannot take in place replaces it: rtcp-mux turned on or off, plain RTP to SRTP or back, a new send packet time, a direction the session did not start with, or a new sending codec. Use the session `ApplyAsync` returns; the inbound sink and handlers passed to `StartAsync` carry over to a replacement.

An unchanged re-offer gets a byte-identical answer, with the same `o=` version and the same keys, and media whose `Changes` is `SipMediaChange.None`. The `o=` version increases only when the local description changes.

## RTCP, Latching, And The Media Timeout

**RTCP.** By default RTCP runs on the RTP port + 1, advertised with `a=rtcp`. The remote RTCP address is the peer's `a=rtcp` address and port (RFC 3605), or its RTP address and that port, or else its RTP port + 1. An offer with `a=rtcp-mux` is answered with mux (`AcceptRtcpMux`), and the RTCP socket is closed. `OfferRtcpMux` offers it; the RTCP port stays reserved until the answer says which is used. Disposing sends an RTCP BYE.

**Latching.** With `Latching` set (the default, `RtpLatchingMode.Follow`), the transport sends media back to the address the peer's valid packets come from, so audio flows when a NAT rewrites the peer's signaled address. [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) covers the probation rules and the security trade-off.

**Idle fill.** `IdleFill = RtpIdleFill.Silence` (the default) sends encoded silence every packet time while you write nothing, because PBX RTP timeouts and NAT bindings expect continuous RTP. `RtpIdleFill.ComfortNoise` sends an RFC 3389 packet when idling starts and every second after; it needs `ComfortNoise = true` so comfort noise is negotiated. Received comfort noise is rendered whenever the peer lists it and the jitter buffer is on.

**Media timeout.** `Inactivity` waits 30 s for the first packet and 15 s between packets, suspended while this side does not receive. When it expires, the `Alert` handler gets `RtpTransportAlert.MediaTimeout`, once until media resumes; your signaling decides whether to send BYE. The same handler gets `RtpTransportAlert.KeyExpired` when an SDES key reaches its lifetime; see [SRTP With SDES](/guides/srtp-sdes#rekey).

## Options

`SipMediaOptions` is an immutable record, safe to share between calls. `Bind` and the negotiator's constructor check it and throw `ArgumentException` naming the bad option.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Codecs` | `IReadOnlyList<RtpAudioCodec>` | PCMU (0), PCMA (8) | Codecs to offer and accept, in preference order. Unavailable codecs are left out. |
| `TelephoneEvents` | `bool` | true | Offers and accepts RFC 4733 `telephone-event/8000` with `a=fmtp:... 0-15`. |
| `TelephoneEventPayloadType` | `byte` | 101 | The telephone-event payload type, 96 to 127. Events at another codec's clock rate take the first free dynamic number. |
| `ComfortNoise` | `bool` | false | Offers RFC 3389 `CN/8000` on payload type 13. |
| `PacketTime` | `TimeSpan` | 20 ms | Written as `a=ptime`, the packets this side wants; a multiple of 10 ms from 10 to 200 ms. |
| `MaxPacketTime` | `TimeSpan?` | null | Written as `a=maxptime`; from `PacketTime` to 200 ms. |
| `AnswerWithSingleCodec` | `bool` | true | An answer keeps one codec plus telephone-event and comfort noise at its clock rate. |
| `PreferRemoteCodecOrder` | `bool` | false | An answer picks codecs in the offer's order instead of `Codecs` order. |
| `OfferRtcpMux` | `bool` | false | Offers `a=rtcp-mux`. |
| `AcceptRtcpMux` | `bool` | true | Answers an offered `a=rtcp-mux` with mux. |
| `Sdes` | `SdesMode` | `Off` | SDES keying: `Off` (plain `RTP/AVP`), `BestEffort`, or `Required`; see [SRTP With SDES](/guides/srtp-sdes). |
| `CryptoSuites` | `IReadOnlyList<SdesCryptoSuite>` | AES-128-CM-80, AES-256-CM-80, AES-128-CM-32 | Suites offered while `Sdes` is not `Off`, one `a=crypto` line each, tagged 1 to N. |
| `AcceptedCryptoSuites` | `IReadOnlyList<SdesCryptoSuite>` | all eight suites | Suites accepted in a peer's offer. |
| `HoldStyle` | `SipHoldStyle` | `SendOnly` | How a hold re-offer is written. |
| `OriginUserName`, `SessionName` | `string` | `-`, `HPD` | The `o=` user name and the `s=` line. |
| `Latching` | `RtpLatchingOptions?` | `new()` (`Follow`) | Symmetric RTP latching; null sends to the signaled address only. |
| `Inactivity` | `RtpInactivityOptions?` | `new()` (30 s, 15 s) | The media timeout; null for none. |
| `IdleFill` | `RtpIdleFill` | `Silence` | What is sent while you write no audio. |
| `Dtmf` | `RtpDtmfOptions` | `new()` | How DTMF is sent and received; see [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#options). |
| `JitterBuffer` | `RtpJitterBufferOptions?` | null | The inbound jitter buffer. |
| `Scheduling` | `AudioSendScheduling?` | `new()` | Outbound scheduling one frame duration apart; null sends each frame as written. |
| `RtcpInterval` | `TimeSpan` | 5 s | The mean RTCP report interval. |
| `ResolveHost` | `Func<string, CancellationToken, ValueTask<IPAddress[]>>?` | null | Resolves a host name in `c=` or `a=rtcp`; null uses `Dns.GetHostAddressesAsync`. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind latching, the media timeout, and DTMF timing. |

## Pitfalls

### A Wildcard Or Private Address In The SDP

`advertised` is what the peer sends media to. Behind a NAT that forwards the ports, pass the public address; a private address the peer cannot reach means no audio arrives. Latching solves the other direction only: a peer whose own signaled address is wrong.

### Ignoring The Pipeline ApplyAsync Returns

After a replacement, the old transport and pipeline are disposed. Keep writing to the returned pipeline's `OutboundAudio`.

### Calling ApplyAnswerAsync For A 200 Without SDP

An empty body throws `SipSdpException` with `Malformed`. A 200 without SDP keeps the provisional media; skip the call.

### SDES Over Plain UDP Signaling

SDES is off by default. When you turn it on, remember that the keys travel in the SDP: over SIP without TLS, anyone who reads the signaling can decrypt the media. See [SRTP With SDES](/guides/srtp-sdes#security).

## Next

- [Answer SIP Calls](/guides/sip-calls): SIP calls through `SipEndpoint`, which runs this media for you.
- [SipSdpNegotiator](/reference/sip-sdp-negotiator): every member, `SipRtpMedia`, and the failures.
- [SRTP With SDES](/guides/srtp-sdes): keying SIP media with `a=crypto`.
- [DTMF](/guides/dtmf): digits on SIP media and every other call kind.
