# RTP Audio Session

This guide runs RTP, RTCP, and the codecs over a datagram path you supply, by starting an `RtpAudioSession` yourself, with plain RTP or with DTLS-SRTP keying. It is for engineers who need a layer below `WebRtcAudioCall`: their own ICE or transport, their own keying, or control over a step the call fixes.

## When To Use This

An `RtpAudioSession` carries one audio stream over one `IDatagramPath`. It does not negotiate and does not find a path; it takes a negotiated media map and a connected path, gets packet protection from an `IRtpKeying`, and turns RTP into `InboundAudio` and `OutboundAudio`. Every RTP call kind runs on one, and `WebRtcAudioCall` composes it with the WebRTC layers like this:

```text:no-line-numbers
WebRtcSessionState + WebRtcSessionDescriptionBuilder   offer and answer
        |  WebRtcMediaGeneration
        v
RtpAudioMediaMap.TryCreate                            negotiated audio
        |
FullIceDatagramPathFactory.ConnectAsync               ICE -> IDatagramPath
        |
        v
RtpAudioSession.StartAsync + DtlsSrtpKeying           DTLS, SRTP, RTP, RTCP
        |
        +--> InboundAudio, OutboundAudio, counters, RTCP figures
```

Start a session yourself when:

- You have your own `IDatagramPath`: another ICE implementation, a TURN path you allocated, a plain UDP socket pair, or a test transport.
- You need plain RTP, with no protection, on a network where you control both ends. `RtpKeying.None` does that.
- You bring your own keying or DTLS. `Keying` takes any `IRtpKeying`, and `DtlsSrtpKeying.Handshake` takes any `ISecureHandshake`.
- You want something the call fixes: the send payload type, the local SSRC, or the ICE timeouts on the factory.

A running call already exposes its session as `Session` on `RtpAudioCall`, so read that instead when you only need the session's properties. [SDP Negotiation](/guides/sdp-negotiation) and [ICE Agent](/guides/ice-agent) cover the layers above the session.

## Choose The Keying

`RtpAudioSessionOptions.Keying` decides how packets are protected:

| Keying | Type | Packets | Use it for |
| --- | --- | --- | --- |
| `RtpKeying.None` | `IRtpKeying` | Plain RTP and RTCP, unprotected | Trusted networks, tests, and peers that speak plain RTP. |
| `RtpKeying.Sdes(material)` | `IRtpKeying` | SRTP and SRTCP with keys exchanged in signaling (SDES, RFC 4568); no handshake | SIP peers that send `a=crypto`. See [SRTP With SDES](/guides/srtp-sdes). |
| `DtlsSrtpKeying` | class, `HPD.Audio.WebRTC` | SRTP and SRTCP, keyed by a DTLS handshake on the path (RFC 5764) | WebRTC peers, and anything that negotiates `a=fingerprint` and `a=setup`. |

`IRtpKeying` has one method, `EstablishAsync(IDatagramPath keyingPath, CancellationToken)`, which returns the `IPacketProtectorFactory` the session protects packets with. `keyingPath` carries only DTLS-class datagrams (RFC 7983); keying that does not handshake ignores it.

## Run Plain RTP

With `RtpKeying.None`, a session needs a path, a media map, and a codec factory. This program runs two sessions on loopback UDP, each sending to the other, with a media map built from a plain `RTP/AVP` section:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Media.Sdp;
using HPD.Media.Transport;

RtpAudioCodec codec = RtpAudioCodec.Pcmu();
var left = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
var right = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
left.Bind(new IPEndPoint(IPAddress.Loopback, 0));
right.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var leftPath = new UdpDatagramPath(left, (IPEndPoint)right.LocalEndPoint!);
await using var rightPath = new UdpDatagramPath(right, (IPEndPoint)left.LocalEndPoint!);

SdpMediaSection section = SdpAudioNegotiation.CreateOffer(
    new SdpAudioOfferOptions { PayloadTypes = new[] { codec.RtpMap.PayloadType }, RtpMaps = new[] { codec.RtpMap } },
    "RTP/AVP");
// Both peers use the same section here, so it serves as the local and the remote one.
if (RtpAudioMediaMap.TryCreate(section, section, RtpAudioNegotiationRole.Offerer, SdpMediaDirection.SendRecv, section.Mid,
        mediaGeneration: 1, previous: null, out RtpAudioMediaMap? map) != RtpAudioMediaMapStatus.Success)
{
    throw new InvalidOperationException("The section is not an RTP audio map.");
}

RtpAudioSessionOptions Options(IDatagramPath path) => new()
{
    Path = path,
    Keying = RtpKeying.None,
    MediaMap = map!,
    Codecs = codec.Factory
};

await using RtpAudioSession a = await RtpAudioSession.StartAsync(Options(leftPath));
await using RtpAudioSession b = await RtpAudioSession.StartAsync(Options(rightPath));

// 20 ms of silence at 8000 Hz, mono, 16-bit.
AudioFormat format = a.OutboundAudio!.PreferredFormat!.Value;
var silence = new AudioFrame
{
    Data = new byte[format.SampleRate / 50 * format.ChannelCount * 2],
    Format = format,
    SamplesPerChannel = format.SampleRate / 50
};
for (int i = 0; i < 50; i++)
{
    a.OutboundAudio.TryWrite(silence);
    await Task.Delay(20);
}

Console.WriteLine($"b received {b.ReceivedRtpPackets} RTP packets");
```

`SdpAudioNegotiation` and `RtpAudioMediaMap.TryCreate` are in [SDP Negotiation](/guides/sdp-negotiation). Plain RTP has no handshake, so `StartAsync` returns at once.

## Key With DTLS-SRTP

For a WebRTC peer, the keying is a `DtlsSrtpKeying`. It runs the handshake on the session's keying view of the path, checks the peer's certificate against the fingerprint from the remote description, and derives the SRTP keys. This is the session `WebRtcAudioCall` starts once ICE connects:

```csharp
using System.Security.Cryptography.X509Certificates;
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.Media.Dtls.BouncyCastle;
using HPD.Media.Srtp;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class SecureSessionStart
{
    public static ValueTask<RtpAudioSession> StartAsync(
        IDatagramPath path,
        WebRtcMediaGeneration generation,
        RtpAudioMediaMap map,
        X509Certificate2 certificate,
        IAudioCodecFactory codecs,
        CancellationToken cancellationToken = default)
    {
        DtlsRole role = DtlsRoles.Resolve(generation);
        return RtpAudioSession.StartAsync(new RtpAudioSessionOptions
        {
            Path = path,
            Keying = new DtlsSrtpKeying
            {
                Handshake = BouncyCastleDtlsSrtpHandshake.ForCalls()(role),
                Certificate = new LocalCertificate { Certificate = certificate },
                Options = new SecureHandshakeOptions
                {
                    PreferredLocalRole = role,
                    SrtpProfiles = new[] { SrtpProtectionProfile.AeadAes128Gcm, SrtpProtectionProfile.Aes128CmHmacSha1_80 }
                },
                ExpectedPeerIdentity = generation.RemoteDescription.MediaDescriptions.Span[0].ExpectedPeerIdentity!.Value
            },
            MediaMap = map,
            Codecs = codecs
        }, cancellationToken);
    }
}
```

The DTLS role follows `a=setup` in the two descriptions, as [Securing](/concepts/securing) explains:

```csharp
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class DtlsRoles
{
    // a=setup:active is the DTLS client, passive the server; an offerer's actpass follows the answer.
    public static DtlsRole Resolve(WebRtcMediaGeneration generation)
    {
        WebRtcDtlsSetup local = generation.LocalDescription.MediaDescriptions.Span[0].Setup;
        WebRtcDtlsSetup remote = generation.RemoteDescription.MediaDescriptions.Span[0].Setup;
        return local switch
        {
            WebRtcDtlsSetup.Active => DtlsRole.Client,
            WebRtcDtlsSetup.Passive => DtlsRole.Server,
            _ => remote == WebRtcDtlsSetup.Passive ? DtlsRole.Client : DtlsRole.Server
        };
    }
}
```

`Codecs` must create a decoder and an encoder for whichever codec was negotiated. To support every codec your description offered, pass `RtpAudioCodec.Combine(codecs)`, one factory over the list; `RtpAudioCodec.Combine(RealtimeMediaDefaults.Codecs)` gives the same codecs as the defaults. `Combine` skips a codec whose `IsAvailable` returns false, so the defaults' Opus loads libopus when the session first creates a codec.

| `DtlsSrtpKeying` member | Type | Default | Effect |
| --- | --- | --- | --- |
| `Handshake` | `ISecureHandshake` | required | The DTLS-SRTP handshake provider. |
| `Certificate` | `LocalCertificate` | required | The local certificate; its fingerprint is in the local description. |
| `Options` | `SecureHandshakeOptions` | required | `PreferredLocalRole` (the DTLS role) and `SrtpProfiles`. |
| `ExpectedPeerIdentity` | `ExpectedPeerIdentity` | required | The fingerprint from the remote description that the peer's certificate must match. The check always runs. |
| `Verifier` | `IPeerIdentityVerifier` | `CertificateFingerprintPeerIdentityVerifier` | Matches the peer's certificate to `ExpectedPeerIdentity`. |
| `KeySchedule` | `ISrtpKeySchedule` | `WebRtcSrtpKeySchedule` | Derives the SRTP keys from the handshake. |
| `Result` | `SecureHandshakeResult?` | null | The completed handshake, once it has completed. |

### What StartAsync Returns

`StartAsync` starts reading the path at once, so the peer's ICE checks keep being answered and media that arrives early is kept, then runs the keying. It returns the running session once the keying has produced packet protection. It never returns null.

When the keying fails, the session disposes itself and `StartAsync` throws what the keying threw; the path is not disposed. `DtlsSrtpKeying` throws `AudioCallException` with `DtlsFailed` when the handshake fails, the peer's certificate does not match `ExpectedPeerIdentity`, or the SRTP keys cannot be derived. `StartAsync` also throws `ArgumentNullException` when `Path`, `Keying`, `MediaMap`, or `Codecs` is null, `ArgumentOutOfRangeException` when `InboundFrameCapacity`, `RtcpInterval`, or `Pacing.MaxQueuedDuration` is not positive, or `JitterBuffer`, `Latching`, `Inactivity`, `Dtmf`, or `SendPacketTime` is out of range, `ArgumentException` when `RtcpPath` is the same object as `Path` or latching is on without `ILatchingDatagramPath` paths, and `OperationCanceledException` when the token is canceled.

## Use The Session

`InboundAudio` and `OutboundAudio` behave as on a call (see [Audio Frames](/concepts/audio-frames)):

```csharp
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;

public static class SessionAudio
{
    public static async Task EchoAsync(RtpAudioSession session, CancellationToken cancellationToken = default)
    {
        // InboundAudio completes when the session is disposed.
        while (await session.InboundAudio!.ReadAsync(cancellationToken) is { HasFrame: true } read)
        {
            session.OutboundAudio!.TryWrite(read.Frame);
        }
    }

    public static void Report(RtpAudioSession session)
    {
        Console.WriteLine(
            $"rtp in {session.ReceivedRtpPackets}, dropped {session.DroppedRtpPackets}; " +
            $"rtcp in {session.ReceivedRtcpPackets}, rejected {session.RejectedRtcpPackets}, sent {session.SentRtcpPackets}; " +
            $"rtt {session.RoundTripTime?.TotalMilliseconds.ToString() ?? "-"} ms; " +
            $"peer saw {session.RemoteReceptionReport?.CumulativePacketsLost.ToString() ?? "-"} lost; " +
            $"path {session.Path.State} to {session.Path.RemoteEndPoint}");

        if ((session.Keying as DtlsSrtpKeying)?.Result is { } handshake)
        {
            Console.WriteLine($"srtp {handshake.NegotiatedSrtpProfile}, dtls {handshake.LocalRole}");
        }
    }
}
```

| Property | What it holds |
| --- | --- |
| `InboundAudio` | Decoded 16-bit PCM frames. Null when the map does not receive, or when `InboundAudioSink` is set. |
| `OutboundAudio` | The `IClearableAudioSink` for frames to send. Null when the map does not send, or the codec factory has no encoder for the sending payload type. |
| `ReceivedRtpPackets`, `DroppedRtpPackets` | RTP packets accepted on arrival (audio, telephone events, and comfort noise), and dropped for protection, format, unknown payload types, another stream from an address latching does not take, or backpressure, plus, with a jitter buffer, duplicates and packets that arrived after their playout time. |
| `UnknownPayloadPackets` | Authenticated packets of a payload type the map does not receive, such as RED or stray video; dropped without restarting the stream. |
| `RemoteRtpEndPoint`, `RemoteRtcpEndPoint` | Where RTP and the separate RTCP path send now; null while sending is suspended, or without a separate RTCP path. |
| `RemoteSwitches`, `PacketsFromUnexpectedSource` | With latching: how many times the destination changed, and packets from an address other than the current remote. |
| `CanSendDtmf`, `SuppressedOutboundFrames` | Whether `SendDtmfAsync` can send now; frames dropped, without pacing, because a digit owned their slots. See [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#send-digits-from-an-rtp-session). |
| `SendPacketTime` | The packet time outbound audio is regrouped to, or null when frames go out as written. |
| `JitterBufferStatistics` | The jitter buffer's delay and counters, or null without `JitterBuffer`. Counters start afresh when the remote stream's RTP clock rate changes. |
| `ReceivedRtcpPackets`, `RejectedRtcpPackets`, `SentRtcpPackets` | RTCP packets accepted, failed protection or parsing, and sent. |
| `RoundTripTime`, `RemoteReceptionReport` | From the peer's reports about the local stream; null until one arrives, which needs the session to have sent RTP. |
| `Keying` | The `IRtpKeying` the session was started with. With DTLS, cast it to `DtlsSrtpKeying`: its `Result` is the `SecureHandshakeResult`, whose `NegotiatedSrtpProfile` and `LocalRole` say what the handshake negotiated. |
| `Path`, `RtcpPath` | The path the session reads and sends on now, and the separate RTCP path or null. |
| `MediaMap` | The media map in force. |

From a call handler, the same keying is one cast away: `((call as RtpAudioCall)?.Session?.Keying as DtlsSrtpKeying)?.Result`.

Inbound packets are unprotected once per remote SSRC and then classified by payload type (`MediaMap.Classify`): audio goes to a decoder chosen by codec, RFC 4733 telephone events to `TelephoneEventReceived`, RFC 3389 comfort noise to a noise generator, and anything else is counted in `UnknownPayloadPackets` and dropped. A payload type switch on the same SSRC swaps decoders without restarting the stream; one remote SSRC plays at a time, and a new SSRC restarts the inbound stream. Outbound frames must match `OutboundAudio.PreferredFormat`; [RTP And RTCP](/guides/rtp-and-rtcp) covers the reports the session sends every `RtcpInterval`, and [Realtime Networking](/concepts/realtime-networking) the figures they produce.

## Pace Sending And Smooth Playout

A session has two options that a call sets for you but a session leaves off:

- `Pacing` (`RtpPacingOptions`) queues frames written ahead of real time and sends them one frame duration apart. Without it, each frame goes out as it is written, so a burst leaves as a burst.
- `JitterBuffer` (`RtpJitterBufferOptions`, from `HPD.Media.Rtp`) buffers inbound packets and decodes them on a 10 ms playout loop, in order, concealing lost ones. Without it, each packet decodes on arrival.

This program sends one second of a 440 Hz tone over L16 at 16 kHz in a single burst. The sender paces it; the receiver plays it out through a jitter buffer:

```csharp
using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Media.Rtp;
using HPD.Media.Sdp;
using HPD.Media.Transport;

RtpAudioCodec codec = RtpAudioCodec.L16(16000);
var left = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
var right = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
left.Bind(new IPEndPoint(IPAddress.Loopback, 0));
right.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var leftPath = new UdpDatagramPath(left, (IPEndPoint)right.LocalEndPoint!);
await using var rightPath = new UdpDatagramPath(right, (IPEndPoint)left.LocalEndPoint!);

SdpMediaSection section = SdpAudioNegotiation.CreateOffer(
    new SdpAudioOfferOptions { PayloadTypes = new[] { codec.RtpMap.PayloadType }, RtpMaps = new[] { codec.RtpMap } },
    "RTP/AVP");
// Both peers use the same section here, so it serves as the local and the remote one.
if (RtpAudioMediaMap.TryCreate(section, section, RtpAudioNegotiationRole.Offerer, SdpMediaDirection.SendRecv, section.Mid,
        mediaGeneration: 1, previous: null, out RtpAudioMediaMap? map) != RtpAudioMediaMapStatus.Success)
{
    throw new InvalidOperationException("The section is not an RTP audio map.");
}

await using RtpAudioSession sender = await RtpAudioSession.StartAsync(new RtpAudioSessionOptions
{
    Path = leftPath,
    Keying = RtpKeying.None,
    MediaMap = map!,
    Codecs = codec.Factory,
    Pacing = new RtpPacingOptions()
});
await using RtpAudioSession receiver = await RtpAudioSession.StartAsync(new RtpAudioSessionOptions
{
    Path = rightPath,
    Keying = RtpKeying.None,
    MediaMap = map!,
    Codecs = codec.Factory,
    JitterBuffer = new RtpJitterBufferOptions()
});

AudioFormat format = sender.OutboundAudio!.PreferredFormat!.Value;
int samples = format.SampleRate / 50; // 20 ms
var clock = Stopwatch.StartNew();
for (int frame = 0; frame < 50; frame++)
{
    byte[] pcm = new byte[samples * 2];
    for (int i = 0; i < samples; i++)
    {
        double t = (double)((frame * samples) + i) / format.SampleRate;
        BinaryPrimitives.WriteInt16LittleEndian(pcm.AsSpan(i * 2), (short)(Math.Sin(2 * Math.PI * 440 * t) * 8000));
    }

    await sender.OutboundAudio.WriteAsync(new AudioFrame { Data = pcm, Format = format, SamplesPerChannel = samples });
}

Console.WriteLine($"written after {clock.ElapsedMilliseconds} ms, {sender.OutboundAudio.QueuedDuration.TotalMilliseconds:F0} ms queued");
await sender.OutboundAudio.FlushAsync();
Console.WriteLine($"sent after {clock.ElapsedMilliseconds} ms");
await Task.Delay(200);

RtpJitterBufferStatistics playout = receiver.JitterBufferStatistics!.Value;
Console.WriteLine($"received {receiver.ReceivedRtpPackets}, played {playout.PlayedPackets}, concealed {playout.ConcealedFrames}, delay {playout.CurrentDelay.TotalMilliseconds:F0} ms");
```

On loopback it prints lines like these; your numbers differ:

```text:no-line-numbers
written after 1 ms, 980 ms queued
sent after 981 ms
received 50, played 50, concealed 0, delay 60 ms
```

`WriteAsync` returns as soon as each frame is queued, so all fifty are written at once and the queue holds the audio not yet sent. `FlushAsync` waits until the pacer has sent the last one. With `RtpPacingOptions.MaxQueuedDuration` lower than the burst, `TryWrite` would return false and `WriteAsync` would wait for room. `OutboundAudio.ClearAsync` drops the queue, and the next frame starts a new talkspurt with the marker bit set.

With `JitterBuffer`, the inbound sink, whether `InboundAudio`'s copy or your `InboundAudioSink`, runs on the playout loop. A frame the decoder made up for a lost packet carries `RecoveryKind` `PacketLossConcealment` or `ForwardErrorCorrection`, and the first frame after the remote stream changes or restarts carries `AudioFrameFlags.Discontinuity`. [Call Quality](/guides/call-quality#smooth-playout) lists the buffer's options and statistics.

## Run SIP-Style Media

A SIP peer expects RTCP on its own port, sends media from an address its SDP may not name, and sends RTP continuously. The session covers each with an option; [SIP Media](/guides/sip-media) sets all of them for you through `SipRtpMedia`. This method starts one on an RTP/RTCP port pair:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.Transport;

public static class SipStyleSession
{
    public static ValueTask<RtpAudioSession> StartAsync(
        IPEndPoint remoteRtp,
        IPEndPoint remoteRtcp,
        RtpAudioMediaMap map,
        IAudioCodecFactory codecs,
        IRtpKeying keying,
        CancellationToken cancellationToken = default)
    {
        // RTP on an even port, RTCP on the next (RFC 3550 section 11).
        (Socket rtp, Socket rtcp) = new UdpPortRange(40000, 40099).BindUdpSocketPair(IPAddress.Any);

        // Latching needs paths that report every source.
        var anySource = new UdpDatagramPathOptions { AcceptAnySource = true };
        var rtpPath = new UdpDatagramPath(rtp, remoteRtp, anySource, ownsSocket: true);
        var rtcpPath = new UdpDatagramPath(rtcp, remoteRtcp, anySource, ownsSocket: true);

        return RtpAudioSession.StartAsync(new RtpAudioSessionOptions
        {
            Path = rtpPath,
            RtcpPath = rtcpPath,
            Keying = keying,
            MediaMap = map,
            Codecs = codecs,
            Pacing = new RtpPacingOptions(),
            Latching = new RtpLatchingOptions(),
            Inactivity = new RtpInactivityOptions(),
            SendPacketTime = TimeSpan.FromMilliseconds(20),
            IdleFill = RtpIdleFill.Silence,
            RemoteChanged = change => Console.WriteLine($"{(change.IsRtcp ? "RTCP" : "RTP")} now goes to {change.New} ({change.Reason})"),
            Alert = alert => Console.WriteLine($"alert: {alert}")
        }, cancellationToken);
    }
}
```

The session does not dispose the paths; dispose them after the session.

- **`RtcpPath`.** RTCP reads and sends on its own path, including the final report with BYE the session sends when disposed. Null multiplexes RTCP on `Path` (RFC 5761).
- **`Latching`.** The session sends to the address the peer's valid packets come from. [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) explains the probation rules and the security trade-off.
- **`Inactivity`.** No inbound RTP for 30 s at first, then 15 s between packets, raises `RtpSessionAlert.MediaTimeout` once until media resumes. The clock is suspended while the map does not receive. A call kind derived from `RtpAudioCall` that passes its `SessionAlertHandler` as `Alert` fails with `AudioCallFailure.MediaTimeout`; `WebRtcAudioCall` sets no `Inactivity` and relies on ICE consent instead.
- **`SendPacketTime`.** Written PCM is regrouped into packets of exactly this duration before the encoder, whatever frame size you write, so an `a=ptime:30` trunk gets 240-byte PCMU packets. Null uses the remote section's `a=ptime`; with neither, each frame goes out as written. The value is clamped to the remote `a=maxptime`, the codec's frame sizes (Opus 10, 20, 40, or 60 ms; G.711 and L16 any multiple of 10 ms), and a 1500-byte datagram.
- **`IdleFill`.** `Silence` sends encoded silence every packet time while you write nothing; `ComfortNoise` sends an RFC 3389 packet when idling starts and every second after, when comfort noise is negotiated.

Mid-call, `UpdateRemote(rtp, rtcp)` applies a new signaled remote, as a re-INVITE that moves the media does; null, an unspecified address, or port 0 suspends sending, as a `c=0.0.0.0` hold does. Latching starts over, the inbound stream and jitter buffer restart, and the media timeout restarts. It returns false, changing nothing, when a path is not an `ILatchingDatagramPath`. `UpdateKeyingAsync(keying)` switches to new SRTP keys: outbound packets use them from the next one, and inbound packets try the new keys first and the previous ones for 2 s, or until a packet authenticates with the new keys.

## Move To A New Path

`ReplacePathAsync` moves the session to another path without new keying: the DTLS association and SRTP keys carry on (RFC 8445 section 2.4). It runs your function to produce the new path, keeps reading the old one meanwhile, then switches and disposes the old path. It returns `false`, still on the old path, when your function throws.

To answer a peer's ICE restart, run the ICE factory's `RestartAsync` inside it. Your answer needs the rotated local credentials, which exist once `RestartAsync` has begun:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class SessionRestart
{
    // Answers a peer's ICE restart: returns the rotated local credentials for your answer at once,
    // and a task that completes with true once the session has moved to the new path.
    public static async Task<(IceCredentials NewLocal, Task<bool> Moved)> RestartAsync(
        RtpAudioSession session,
        IIceDatagramPathFactory ice,
        IceCredentials remote,
        CancellationToken cancellationToken = default)
    {
        var rotated = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool> moved = session.ReplacePathAsync(token =>
        {
            ValueTask<IDatagramPath> next = ice.RestartAsync(
                new IceRestartRequest { RemoteCredentials = remote, RestartId = remote.UsernameFragment }, token);
            rotated.TrySetResult();
            return next;
        }, cancellationToken).AsTask();

        // If the restart could not begin, moved completes (false or faulted) without a rotation.
        await Task.WhenAny(rotated.Task, moved);
        if (!rotated.Task.IsCompleted)
        {
            await moved;
            throw new InvalidOperationException("The ICE restart did not start.");
        }

        return (ice.LocalCredentials, moved);
    }
}
```

With the built-in ICE factories, media keeps flowing on the old pair until the new one is selected. [Restart And Recovery](/guides/restart-and-recovery) describes the same flow inside a call.

## Apply A Renegotiation

A later offer and answer complete a new generation. Build its map from the session's current one and apply it with `UpdateMediaMap`:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.WebRTC;

public static class SessionRenegotiation
{
    // After a later offer and answer completed a new generation.
    public static bool Apply(RtpAudioSession session, WebRtcMediaGeneration generation)
    {
        RtpAudioMediaMap next = MediaMaps.Create(generation, session.MediaMap);

        // False when the new map drops or changes the codec the session sends with:
        // the session is unchanged, and that change needs a new session.
        return session.UpdateMediaMap(next);
    }
}
```

`MediaMaps.Create` is in [SDP Negotiation](/guides/sdp-negotiation#build-the-media-map). Payload maps swap in place, so SSRCs, sequence numbers, timestamps, and SRTP rollover counters carry on, and packets of payload types the new map keeps are accepted throughout. A map with the same `Version` is accepted as is.

## Dispose

Disposing the session sends a final RTCP report with BYE, stops its loops, and completes `InboundAudio`. It does not dispose the path, the ICE factory, or the certificate; those are yours:

```csharp
using System.Security.Cryptography.X509Certificates;
using HPD.Audio.Rtp;
using HPD.Media.WebRTC;

public static class SessionShutdown
{
    public static async Task CloseAsync(RtpAudioSession session, IIceDatagramPathFactory ice, X509Certificate2 certificate)
    {
        await session.DisposeAsync();       // stops the loops, completes InboundAudio
        await session.Path.DisposeAsync();  // the current path; the session does not dispose it
        await ice.DisposeAsync();           // closes the socket and releases any TURN allocation
        certificate.Dispose();
    }
}
```

## Options

`RtpAudioSessionOptions` is in `HPD.Audio.Rtp`.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Path` | `IDatagramPath` | required | The selected path. The session is its only reader from start to dispose. |
| `Keying` | `IRtpKeying` | required | How the session gets its packet protection: `RtpKeying.None` or a `DtlsSrtpKeying`. |
| `MediaMap` | `RtpAudioMediaMap` | required | The negotiated audio of the current media generation. |
| `Codecs` | `IAudioCodecFactory` | required | Creates decoders and encoders for negotiated formats; `RtpAudioCodec.Combine(codecs)` makes one from a codec list. |
| `SendPayloadType` | `byte?` | null | The payload type to send, in `MediaMap.SendFormats` numbering; null sends `MediaMap.PrimarySendPayloadType`. |
| `LocalSsrc` | `uint?` | null | The local RTP SSRC; null picks a random one. |
| `InboundFrameCapacity` | `int` | 50 | Frames `InboundAudio` buffers before dropping. |
| `InboundAudioSink` | `IAudioFrameViewSink?` | null | Receives decoded frames directly on the session's media loop: the receive loop, or the playout loop with `JitterBuffer`. `InboundAudio` is then null. See [Allocation-Free Audio](/guides/allocation-free-audio). |
| `EarlyMediaCapacity` | `int` | 64 | RTP and RTCP datagrams kept and replayed when they arrive before keying completes. |
| `RtcpInterval` | `TimeSpan` | 5 s | The mean report interval, randomized between 0.5 and 1.5 times; the first report comes after half of one (RFC 3550 section 6.3). |
| `JitterBuffer` | `RtpJitterBufferOptions?` | null | Buffers inbound packets and decodes them on a 10 ms playout loop. Null decodes each packet as it arrives. |
| `Pacing` | `RtpPacingOptions?` | null | Queues outbound frames written ahead of real time and sends them one frame duration apart. Null sends each frame as it is written. A call sets it by default; a session does not. |
| `RtcpPath` | `IDatagramPath?` | null | A separate RTCP path; null multiplexes RTCP on `Path`. Must not be `Path`. |
| `Latching` | `RtpLatchingOptions?` | null | Symmetric RTP latching; needs `ILatchingDatagramPath` paths that report every source. |
| `Inactivity` | `RtpInactivityOptions?` | null | The media timeout: `Initial` 30 s, `Ongoing` 15 s when set. |
| `Dtmf` | `RtpDtmfOptions` | `new()` | How DTMF is sent and received. See [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#options). |
| `SendPacketTime` | `TimeSpan?` | null | The outbound packet time, a multiple of 10 ms from 10 to 200 ms; null uses the remote `a=ptime`. |
| `IdleFill` | `RtpIdleFill` | `None` | `Silence` or `ComfortNoise` keeps RTP flowing while you write nothing. |
| `RemoteChanged` | `Action<RtpRemoteChange>?` | null | Each change of the address the session sends to, with `InitialLatch`, `Switch`, `RtcpFollowsRtp`, or `Signaled`. Must not block. |
| `TelephoneEventReceived` | `Action<RtpTelephoneEventObservation>?` | null | Each completed received RFC 4733 event. Must not block or throw. |
| `Alert` | `Action<RtpSessionAlert>?` | null | `MediaTimeout` and `KeyExpired`, each once until it clears. Must not block. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind latching windows, the media timeout, and the RFC 4733 end timeout. |
| `LoggerFactory` | `ILoggerFactory?` | null | The session's logger (`HPD.Audio.Rtp.RtpAudioSession`, events 5200-5399): start and stop, keying, path and remote changes, and alerts, never a packet. Null logs nothing. |

## Pitfalls

### Plain RTP On An Open Network

`RtpKeying.None` sends audio in the clear and accepts any packet that reaches the path. Use it only where you control the network between both ends; anything else needs SRTP.

### Reading The Path Yourself

The session must be the only reader of `Path`. An ICE path answers connectivity checks and keeps consent fresh only while it is read, so start the session as soon as `ConnectAsync` returns. If anything else calls `ReceiveAsync` on the path, the session misses those datagrams.

### Expecting Null From StartAsync

A failed keying throws; it does not return null. Catch `AudioCallException` around `StartAsync` to handle `DtlsFailed`, and dispose the path yourself.

### No Path State From The Session

The session reports media conditions through `Alert`, `RemoteChanged`, and `TelephoneEventReceived`, but not the path's state. Watch `session.Path.ReadStateChangeAsync` for consent (see [ICE Agent](/guides/ice-agent#watch-the-path)), and read `session.Path` again after a restart, because `ReplacePathAsync` replaces it.

## Next

- [SDP Negotiation](/guides/sdp-negotiation): produce the generation and media map a session needs.
- [ICE Agent](/guides/ice-agent): produce the path, and restart it.
- [SRTP](/guides/srtp): the protectors a keying produces.
- [SIP Media](/guides/sip-media): sessions configured from SIP offer/answer.
