# Audio Pipeline

This guide runs RTP audio yourself, by starting an `AudioPipeline` on the sender and receiver of an `RtpTransport`: with plain RTP, with SDES keys, or on a transceiver of a `WebRtcPeerConnection`, which applies DTLS-SRTP for it. It is for engineers who need a layer below `WebRtcCall`: their own transport, their own keying, several audio streams on one connection, or control over a step the call fixes.

## When To Use This

An `AudioPipeline` carries one audio stream. It does not negotiate and does not find a path. The [`RtpTransport`](/reference/rtp-transport) owns the path, the keys, the SSRCs and sequence numbers, RTCP, NACK, and the pacer; the pipeline owns what is audio: the decoders and encoders, the jitter buffer, concealment, comfort noise, DTMF, idle fill, packet-time regrouping, and the send schedule. It turns the packets of an `RtpReceiver` into `InboundAudio` and the frames you write to `OutboundAudio` into packets of an `RtpSender`. Every RTP call kind runs one, and `WebRtcCall` composes it with the WebRTC layers like this:

```text:no-line-numbers
WebRtcPeerConnection                    offer/answer, ICE, DTLS
  AddTransceiver -> WebRtcTransceiver   Sender and Receiver of the
        |                               connection's RtpTransport
        |  Negotiation (local and remote m-line)
        v
RtpAudioMediaMap.TryCreate              negotiated audio
        |
        v
AudioPipeline.Start                     codecs, jitter buffer, DTMF
  Sender   = transceiver.Sender
  Receivers = [transceiver.Receiver]
        |
        +--> InboundAudio, OutboundAudio, counters, RTCP figures
```

Start a pipeline yourself when:

- You have your own `IDatagramPath`: another ICE implementation, a TURN path you allocated, a plain UDP socket pair, or a test transport. Create an `RtpTransport` on it.
- You run several audio streams on one [`WebRtcPeerConnection`](/reference/peer-connection): one pipeline per transceiver.
- You need plain RTP, with no protection, on a network where you control both ends. `RtpKeying.None` does that.
- You want something the call fixes: the send payload type, the local SSRC, or the ICE timeouts on the factory.

A running call already exposes its pipeline as `Pipeline` and its transport as `Transport` on `RtpCall`, so read those instead when you only need their properties. [SDP Negotiation](/guides/sdp-negotiation) and [ICE Agent](/guides/ice-agent) cover the layers above the pipeline.

## Choose The Keying

`RtpTransportOptions.Keying` decides how packets are protected:

| Keying | Packets | Use it for |
| --- | --- | --- |
| `RtpKeying.None` | Plain RTP and RTCP, unprotected | Trusted networks, tests, and peers that speak plain RTP. |
| `RtpKeying.Sdes(material)` | SRTP and SRTCP with keys exchanged in signaling (SDES, RFC 4568); no handshake | SIP peers that send `a=crypto`. See [SRTP With SDES](/guides/srtp-sdes). |
| `RtpKeying.Srtp(factory)` | SRTP and SRTCP from an `IPacketProtectorFactory` you built | Keys from your own handshake. A `WebRtcPeerConnection` hands its transport this keying once DTLS completes (RFC 5764), and again on every DTLS re-handshake. |

`UpdateKeyingAsync(keying)` on the transport switches to new keys: outbound packets use them from the next one, and inbound packets try the new keys first and the previous ones for 2 s, or until a packet authenticates with the new keys.

## Run Plain RTP

With `RtpKeying.None`, a transport needs a path. The pipeline needs a sender, a receiver, a media map, and a codec factory. This program runs two transports on loopback UDP, each sending to the other, with a media map built from a plain `RTP/AVP` section:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Calls.Rtp;
using HPD.Media.RtpTransport;
using HPD.Media.Sdp;
using HPD.Media.Transport;

RtpAudioCodec codec = RtpAudioCodec.Pcmu();
var left = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
var right = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
left.Bind(new IPEndPoint(IPAddress.Loopback, 0));
right.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var leftPath = new UdpDatagramPath(left, (IPEndPoint)right.LocalEndPoint!);
await using var rightPath = new UdpDatagramPath(right, (IPEndPoint)left.LocalEndPoint!);

SdpMediaSection section = SdpMediaNegotiator.CreateOffer(
    new SdpMediaOfferOptions
    {
        Kind = SdpMediaKind.Audio,
        Formats = new[] { new SdpMediaFormat { RtpMap = codec.RtpMap } }
    },
    "RTP/AVP");

// Both peers use the same section here, so it serves as the local and the remote one.
RtpAudioMediaMapSide side = RtpAudioMediaMapSide.FromSdp(section);
if (RtpAudioMediaMap.TryCreate(side, side, RtpAudioNegotiationRole.Offerer, SdpMediaDirection.SendRecv, section.Mid,
        mediaGeneration: 1, previous: null, out RtpAudioMediaMap? map) != RtpAudioMediaMapStatus.Success)
{
    throw new InvalidOperationException("The section is not an RTP audio map.");
}

(RtpTransport Transport, AudioPipeline Pipeline) Start(IDatagramPath path)
{
    RtpTransport transport = RtpTransport.Create(new RtpTransportOptions { Path = path, Keying = RtpKeying.None });
    RtpSender sender = transport.AddSender(new RtpSenderInit { Kind = RtpMediaKind.Audio });
    RtpReceiver receiver = transport.AddReceiver(new RtpReceiverInit { Kind = RtpMediaKind.Audio });
    transport.Apply(map!.CreateTransportParameters(sender, receiver));
    AudioPipeline pipeline = AudioPipeline.Start(new AudioPipelineOptions
    {
        Sender = sender,
        Receivers = [receiver],
        MediaMap = map!,
        Codecs = codec.Factory
    });
    return (transport, pipeline);
}

(RtpTransport aTransport, AudioPipeline a) = Start(leftPath);
(RtpTransport bTransport, AudioPipeline b) = Start(rightPath);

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

// Dispose a pipeline before its transport; the paths are disposed last, by their declarations above.
await a.DisposeAsync();
await b.DisposeAsync();
await aTransport.DisposeAsync();
await bTransport.DisposeAsync();
```

`SdpMediaNegotiator` and `RtpAudioMediaMap.TryCreate` are in [SDP Negotiation](/guides/sdp-negotiation). `RtpTransport.Create` reads the path from then on, and plain RTP has no handshake, so `AudioPipeline.Start` returns at once. `CreateTransportParameters` turns the map into what `RtpTransport.Apply` takes: the negotiated codec of the sender and the payload types the receiver accepts. `RtpTransport` is in `HPD.Media.RtpTransport`.

## Run On A Peer Connection Transceiver

For WebRTC, the pipeline runs on a transceiver's sender and receiver. The [`WebRtcPeerConnection`](/reference/peer-connection) negotiates, connects ICE, runs the DTLS handshake, checks the peer's fingerprint, applies the negotiated parameters to its transport, and keys the transport with SRTP. The pipeline needs only the transceiver's sender and receiver and a media map built from the transceiver's negotiation. The sender's SSRC is the one the description announces in `a=ssrc`, and the transport's CNAME is the connection's, so RTCP SDES matches the description. This is the pipeline `WebRtcCall` starts once its connection is keyed:

```csharp
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.Sdp;
using HPD.Media.WebRTC;

public static class TransceiverPipeline
{
    // Starts the audio pipeline of one negotiated transceiver once DTLS has keyed the connection.
    public static async Task<AudioPipeline> StartAsync(
        WebRtcPeerConnection connection,
        WebRtcTransceiver transceiver,
        IAudioCodecFactory codecs,
        CancellationToken cancellationToken = default)
    {
        await connection.WaitForConnectedAsync(cancellationToken);

        WebRtcTransceiverNegotiation negotiated = transceiver.Negotiation
            ?? throw new InvalidOperationException("No exchange has covered the transceiver.");

        // RFC 3264 section 6.1: receive with the local m-line, send with the remote one.
        if (RtpAudioMediaMap.TryCreate(
                RtpAudioMediaMapSide.FromSdp(negotiated.LocalSection),
                RtpAudioMediaMapSide.FromSdp(negotiated.RemoteSection),
                negotiated.LocalRole == WebRtcNegotiationRole.Answerer ? RtpAudioNegotiationRole.Answerer : RtpAudioNegotiationRole.Offerer,
                negotiated.Direction,
                transceiver.Mid,
                negotiated.Generation,
                previous: null,
                out RtpAudioMediaMap? map) != RtpAudioMediaMapStatus.Success)
        {
            throw new InvalidOperationException("The negotiated audio has no usable codec.");
        }

        return AudioPipeline.Start(new AudioPipelineOptions
        {
            Sender = transceiver.Sender,
            Receivers = [transceiver.Receiver],
            MediaMap = map!,
            Codecs = codecs
        });
    }
}
```

The transport treats every packet it hands the receiver as authenticated, because it unprotected it with the connection's keys. When the transport negotiated the `ssrc-audio-level` extension, the pipeline measures the level of each frame before encoding it and hands it to the sender with the packet; see [Header Extensions](/reference/peer-connection#header-extensions). [Peer Connection](/reference/peer-connection#create-a-connection) shows how to create the connection and negotiate the transceiver.

`Codecs` must create a decoder and an encoder for whichever codec was negotiated. To support every codec your description offered, pass `RtpAudioCodec.Combine(codecs)`, one factory over the list; `RtpAudioCodec.Combine(RealtimeMediaDefaults.Codecs)` gives the same codecs as the defaults. `Combine` skips a codec whose `IsAvailable` returns false, so the defaults' Opus loads libopus when the pipeline first creates a codec. `RtpAudioCodec` is in `HPD.Calls.Rtp`.

### What Start Does

`AudioPipeline.Start` is synchronous. It validates the options, starts reading each receiver in a loop, and, when the map sends, creates the outbound sink on the sender. It never returns null, and it does not own the transport: dispose the pipeline first, then the transport.

It throws `ArgumentException` naming the option for a value it cannot use, `ArgumentOutOfRangeException` when `InboundFrameCapacity` or `Scheduling.MaxQueuedDuration` is not positive or `JitterBuffer`, `Dtmf`, or `SendPacketTime` is out of range, and `InvalidOperationException` when the map sends and the sender has no negotiated codec, or one on another payload type than the pipeline sends. A keying failure is not the pipeline's: it surfaces on the transport, and on a peer connection as `WebRtcPeerConnectionFailure.DtlsFailed` before you start the pipeline.

## Use The Pipeline

`InboundAudio` and `OutboundAudio` behave as on a call (see [Audio Frames](/concepts/audio-frames)):

```csharp
using HPD.Audio.Rtp;

public static class PipelineAudio
{
    public static async Task EchoAsync(AudioPipeline pipeline, CancellationToken cancellationToken = default)
    {
        // InboundAudio completes when the pipeline is disposed.
        while (await pipeline.InboundAudio!.ReadAsync(cancellationToken) is { HasFrame: true } read)
        {
            pipeline.OutboundAudio!.TryWrite(read.Frame);
        }
    }

    public static void Report(AudioPipeline pipeline)
    {
        Console.WriteLine(
            $"rtp in {pipeline.ReceivedRtpPackets}, dropped {pipeline.DroppedRtpPackets}, lost {pipeline.LostRtpPackets}; " +
            $"rtt {pipeline.RoundTripTime?.TotalMilliseconds.ToString() ?? "-"} ms; " +
            $"peer saw {pipeline.RemoteReceptionReport?.CumulativePacketsLost.ToString() ?? "-"} lost");
    }
}
```

| Property | What it holds |
| --- | --- |
| `InboundAudio` | Decoded 16-bit PCM frames. Null when the map does not receive, or when `InboundAudioSink` is set. |
| `OutboundAudio` | The `IClearableAudioSink` for frames to send. Null when the map does not send, or the codec factory has no encoder for the sending payload type. |
| `Sender`, `Receivers` | The sender the pipeline sends on, or null, and the receivers it reads. |
| `ReceivedRtpPackets`, `DroppedRtpPackets`, `LostRtpPackets` | RTP packets accepted on arrival (audio, telephone events, and comfort noise); dropped for format, unknown payload types, or backpressure, plus, with a jitter buffer, duplicates, packets that arrived after their playout time, and stray packets outside the sequence window that no packet continued; and lost on the network, as the sequence numbers of the received sources show. |
| `UnknownPayloadPackets` | Authenticated packets of a payload type the map does not receive, such as RED or stray video. They are dropped without concealment and without restarting the stream. |
| `CanSendDtmf`, `SuppressedOutboundFrames` | Whether `SendDtmfAsync` can send now; frames dropped, without scheduling, because a digit owned their slots. See [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#send-digits-from-an-rtp-pipeline). |
| `SendPacketTime` | The packet time outbound audio is regrouped to, or null when frames go out as written. |
| `JitterBufferStatistics` | The jitter buffer's delay and counters, or null without `JitterBuffer`. Counters start afresh when the remote stream's RTP clock rate changes. |
| `RoundTripTime`, `RemoteReceptionReport` | From the peer's reports about the sender's stream; null until one arrives, which needs the pipeline to have sent RTP. |
| `MediaMap` | The media map in force. |

What the transport knows is on the transport, not the pipeline: RTCP packet counts, rejected SRTP packets, the remote address, and latching switches are on `transport.Statistics` and `transport.RemoteEndPoint` (see [RtpTransport](/reference/rtp-transport#statistics)). From a call handler, `(call as RtpCall)?.Transport` is the transport, and what DTLS negotiated is on the call's connection: `(call as WebRtcCall)?.PeerConnection.Handshake` gives `NegotiatedSrtpProfile` and `LocalRole`.

The transport unprotects packets once per remote SSRC and routes them to the receiver; the pipeline classifies them by payload type (`MediaMap.Classify`): audio goes to a decoder chosen by codec, RFC 4733 telephone events to `TelephoneEventReceived`, RFC 3389 comfort noise to a noise generator, and anything else is counted in `UnknownPayloadPackets` and dropped. A payload type switch on the same SSRC swaps decoders without restarting the stream; one remote SSRC plays at a time, and a new SSRC restarts the inbound stream. Outbound frames must match `OutboundAudio.PreferredFormat`; [RTP And RTCP](/guides/rtp-and-rtcp) covers the reports the transport sends every `Rtcp.Interval`, and [Realtime Networking](/concepts/realtime-networking) the figures they produce.

## Schedule Sending And Smooth Playout

A pipeline has two options that a call sets for you but a pipeline leaves off:

- `Scheduling` (`AudioSendScheduling`) queues frames written ahead of real time and sends them one frame duration apart. Without it, each frame goes out as it is written, so a burst leaves as a burst. This is media timing, which sets the RTP timestamps; the transport's own pacer is separate and is what spreads packets on the network (see [RTP And RTCP](/guides/rtp-and-rtcp#the-pacer)).
- `JitterBuffer` (`RtpJitterBufferOptions`, from `HPD.Media.Rtp`) buffers inbound packets and decodes them on a 10 ms playout loop, in order, concealing lost ones. Without it, each packet decodes on arrival.

This program sends one second of a 440 Hz tone over L16 at 16 kHz in a single burst. The sender schedules it; the receiver plays it out through a jitter buffer:

```csharp
using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Primitives;
using HPD.Audio.Rtp;
using HPD.Calls.Rtp;
using HPD.Media.Rtp;
using HPD.Media.RtpTransport;
using HPD.Media.Sdp;
using HPD.Media.Transport;

RtpAudioCodec codec = RtpAudioCodec.L16(16000);
var left = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
var right = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
left.Bind(new IPEndPoint(IPAddress.Loopback, 0));
right.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var leftPath = new UdpDatagramPath(left, (IPEndPoint)right.LocalEndPoint!);
await using var rightPath = new UdpDatagramPath(right, (IPEndPoint)left.LocalEndPoint!);

SdpMediaSection section = SdpMediaNegotiator.CreateOffer(
    new SdpMediaOfferOptions
    {
        Kind = SdpMediaKind.Audio,
        Formats = new[] { new SdpMediaFormat { RtpMap = codec.RtpMap } }
    },
    "RTP/AVP");
RtpAudioMediaMapSide side = RtpAudioMediaMapSide.FromSdp(section);
if (RtpAudioMediaMap.TryCreate(side, side, RtpAudioNegotiationRole.Offerer, SdpMediaDirection.SendRecv, section.Mid,
        mediaGeneration: 1, previous: null, out RtpAudioMediaMap? map) != RtpAudioMediaMapStatus.Success)
{
    throw new InvalidOperationException("The section is not an RTP audio map.");
}

AudioPipeline Start(IDatagramPath path, AudioSendScheduling? scheduling, RtpJitterBufferOptions? jitterBuffer, out RtpTransport transport)
{
    transport = RtpTransport.Create(new RtpTransportOptions { Path = path, Keying = RtpKeying.None });
    RtpSender sender = transport.AddSender(new RtpSenderInit { Kind = RtpMediaKind.Audio });
    RtpReceiver receiver = transport.AddReceiver(new RtpReceiverInit { Kind = RtpMediaKind.Audio });
    transport.Apply(map!.CreateTransportParameters(sender, receiver));
    return AudioPipeline.Start(new AudioPipelineOptions
    {
        Sender = sender,
        Receivers = [receiver],
        MediaMap = map!,
        Codecs = codec.Factory,
        Scheduling = scheduling,
        JitterBuffer = jitterBuffer
    });
}

AudioPipeline sender = Start(leftPath, new AudioSendScheduling(), null, out RtpTransport senderTransport);
AudioPipeline receiver = Start(rightPath, null, new RtpJitterBufferOptions(), out RtpTransport receiverTransport);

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

// Pipelines first, then their transports.
await sender.DisposeAsync();
await receiver.DisposeAsync();
await senderTransport.DisposeAsync();
await receiverTransport.DisposeAsync();
```

On loopback it prints lines like these; your numbers differ:

```text:no-line-numbers
written after 1 ms, 980 ms queued
sent after 981 ms
received 50, played 50, concealed 0, delay 60 ms
```

`WriteAsync` returns as soon as each frame is queued, so all fifty are written at once and the queue holds the audio not yet sent. `FlushAsync` waits until the last one is sent. With `AudioSendScheduling.MaxQueuedDuration` lower than the burst, `TryWrite` would return false and `WriteAsync` would wait for room. `OutboundAudio.ClearAsync` drops the queue, and the next frame starts a new talkspurt with the marker bit set.

With `JitterBuffer`, the inbound sink, whether `InboundAudio`'s copy or your `InboundAudioSink`, runs on the playout loop. A frame the decoder made up for a lost packet carries `RecoveryKind` `PacketLossConcealment` or `ForwardErrorCorrection`, and the first frame after the remote stream changes or restarts carries `AudioFrameFlags.Discontinuity`. [Call Quality](/guides/call-quality#smooth-playout) lists the buffer's options and statistics.

## Run SIP-Style Media

A SIP peer expects RTCP on its own port, sends media from an address its SDP may not name, and sends RTP continuously. The transport covers the first three with options, and the pipeline the audio side; [SIP Media](/guides/sip-media) sets all of them for you through `SipRtpMedia`. This method starts one on an RTP/RTCP port pair:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;
using HPD.Media.RtpTransport;
using HPD.Media.Transport;

public static class SipStylePipeline
{
    public static (RtpTransport Transport, AudioPipeline Pipeline, IDatagramPath[] Paths) Start(
        IPEndPoint remoteRtp,
        IPEndPoint remoteRtcp,
        RtpAudioMediaMap map,
        IAudioCodecFactory codecs,
        RtpKeying keying)
    {
        // RTP on an even port, RTCP on the next (RFC 3550 section 11).
        (Socket rtp, Socket rtcp) = new UdpPortRange(40000, 40099).BindUdpSocketPair(IPAddress.Any);

        // Latching needs paths that report every source.
        var anySource = new UdpDatagramPathOptions { AcceptAnySource = true };
        var rtpPath = new UdpDatagramPath(rtp, remoteRtp, anySource, ownsSocket: true);
        var rtcpPath = new UdpDatagramPath(rtcp, remoteRtcp, anySource, ownsSocket: true);

        RtpTransport transport = RtpTransport.Create(new RtpTransportOptions
        {
            Path = rtpPath,
            RtcpPath = rtcpPath,
            Keying = keying,
            Latching = new RtpLatchingOptions(),
            Inactivity = new RtpInactivityOptions(),
            RemoteChanged = change => Console.WriteLine($"{(change.IsRtcp ? "RTCP" : "RTP")} now goes to {change.New} ({change.Reason})"),
            Alert = alert => Console.WriteLine($"alert: {alert}")
        });
        RtpSender sender = transport.AddSender(new RtpSenderInit { Kind = RtpMediaKind.Audio });
        RtpReceiver receiver = transport.AddReceiver(new RtpReceiverInit { Kind = RtpMediaKind.Audio });
        transport.Apply(map.CreateTransportParameters(sender, receiver, rtcpMux: false));

        AudioPipeline pipeline = AudioPipeline.Start(new AudioPipelineOptions
        {
            Sender = sender,
            Receivers = [receiver],
            MediaMap = map,
            Codecs = codecs,
            Scheduling = new AudioSendScheduling(),
            SendPacketTime = TimeSpan.FromMilliseconds(20),
            IdleFill = RtpIdleFill.Silence
        });
        return (transport, pipeline, [rtpPath, rtcpPath]);
    }
}
```

The transport does not dispose its paths; dispose the pipeline, then the transport, then the paths.

- **`RtcpPath`.** RTCP reads and sends on its own path, including the final report with BYE the transport sends when disposed; the transport does not dispose it. Null multiplexes RTCP on `Path` (RFC 5761). Pass `rtcpMux: false` to `CreateTransportParameters` for a separate path.
- **`Latching`.** The transport sends to the address the peer's valid packets come from. [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) explains the probation rules and the security trade-off.
- **`Inactivity`.** No inbound RTP for 30 s at first, then 15 s between packets, raises `RtpTransportAlert.MediaTimeout` once until media resumes. The clock is suspended while the map does not receive. A call kind derived from `RtpCall` that passes its `TransportAlertHandler` as `Alert` fails with `CallFailure.MediaTimeout`. Only SIP sets it: `WebRtcCall` and `LiveKitCall` set no `Inactivity` and rely on ICE consent (see [Liveness](/reference/peer-connection#liveness)).
- **`SendPacketTime`.** Written PCM is regrouped into packets of exactly this duration before the encoder, whatever frame size you write, so an `a=ptime:30` trunk gets 240-byte PCMU packets. Null uses the remote section's `a=ptime`; with neither, each frame goes out as written. The value is clamped to the remote `a=maxptime`, the codec's frame sizes (Opus 10, 20, 40, or 60 ms; G.711 and L16 any multiple of 10 ms), and the sender's payload budget, which comes from the transport's `MaxPacketSize` (1200 by default).
- **`IdleFill`.** `Silence` sends encoded silence every packet time while you write nothing; `ComfortNoise` sends an RFC 3389 packet when idling starts and every second after, when comfort noise is negotiated.

Mid-call, `transport.UpdateRemote(rtp, rtcp)` applies a new signaled remote, as a re-INVITE that moves the media does; null, an unspecified address, or port 0 suspends sending, as a `c=0.0.0.0` hold does. Latching starts over and the media timeout restarts. Call `pipeline.ResetInbound()` after it: the inbound stream and jitter buffer restart. `UpdateRemote` returns false, changing nothing, when a path is not an `ILatchingDatagramPath`.

## Move To A New Path

`transport.ReplacePathAsync` moves the transport to another path without new keying: the SRTP keys carry on (RFC 8445 section 2.4). A transport on a peer connection never needs it: the connection restarts ICE itself and the transport stays the same (see [ICE Restart](/reference/peer-connection#ice-restart)). Use it for a path you own. It runs your function to produce the new path, keeps reading the old one meanwhile, then switches and disposes the old path. A transport created with `ReadPath` false does not read the path itself: its owner reads both and gives the transport the SRTP datagrams. It returns `false`, still on the old path, when your function throws.

To answer a peer's ICE restart, run the ICE factory's `RestartAsync` inside it. Your answer needs the rotated local credentials, which exist once `RestartAsync` has begun:

```csharp
using HPD.Media.RtpTransport;
using HPD.Media.Transport;
using HPD.Media.WebRTC;

public static class TransportRestart
{
    // Answers a peer's ICE restart: returns the rotated local credentials for your answer at once,
    // and a task that completes with true once the transport has moved to the new path.
    public static async Task<(IceCredentials NewLocal, Task<bool> Moved)> RestartAsync(
        RtpTransport transport,
        IIceDatagramPathFactory ice,
        IceCredentials remote,
        CancellationToken cancellationToken = default)
    {
        var rotated = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool> moved = transport.ReplacePathAsync(token =>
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

With the built-in ICE factories, media keeps flowing on the old pair until the new one is selected. [Restart And Recovery](/guides/restart-and-recovery) describes the same flow inside a call. Your code reads the path the transport owns: when you create the transport yourself with `ReadPath` true (the default), nothing else may read the path.

## Apply A Renegotiation

A later offer and answer complete a new generation. Build its map from the pipeline's current one, apply the transport parameters, and give the map to the pipeline with `UpdateMediaMap`:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.RtpTransport;
using HPD.Media.WebRTC;

public static class PipelineRenegotiation
{
    // After a later offer and answer completed a new generation. A peer connection applies the transport
    // parameters of its own transceivers; a transport you created yourself needs them applied here.
    public static bool Apply(
        RtpTransport transport,
        RtpSender sender,
        RtpReceiver receiver,
        AudioPipeline pipeline,
        RtpAudioMediaMap next)
    {
        // Apply the transport's parameters before the map when it begins to send, and after it when it stops sending,
        // so a digit in progress ends through a sender that still sends.
        bool begins = !pipeline.MediaMap.CanSend && next.CanSend;
        if (begins)
        {
            transport.Apply(next.CreateTransportParameters(sender, receiver));
        }

        // False when the new map drops or changes the codec the pipeline sends with:
        // the pipeline is unchanged, and that change needs a new pipeline.
        bool accepted = pipeline.UpdateMediaMap(next);
        if (accepted && !begins)
        {
            transport.Apply(next.CreateTransportParameters(sender, receiver));
        }

        return accepted;
    }
}
```

Payload maps swap in place, so SSRCs, sequence numbers, timestamps, and SRTP rollover counters carry on, and packets of payload types the new map keeps are accepted throughout. A map with the same `Version` is accepted as is. When the new map stops sending, the digit in progress ends with its end packets before the sender stops. Build the next map with `RtpAudioMediaMap.TryCreate`, passing the current map as `previous`, as [SDP Negotiation](/guides/sdp-negotiation#build-the-media-map) shows.

## Dispose

Disposing the pipeline ends a digit in progress with its end packets, stops its loops, and completes `InboundAudio`. It does not dispose the sender, the receivers, or the transport; those are yours. Disposing the transport sends a final RTCP report with BYE for every SSRC (within 250 ms, and only when something was sent, RFC 3550 section 6.3.7). It does not dispose the paths:

```csharp
using HPD.Audio.Rtp;
using HPD.Media.RtpTransport;

public static class PipelineShutdown
{
    public static async Task CloseAsync(AudioPipeline pipeline, RtpTransport transport)
    {
        await pipeline.DisposeAsync();   // stops the loops, completes InboundAudio
        await transport.DisposeAsync();  // BYE, then the loops; the path is yours to dispose
    }
}
```

## Options

`AudioPipelineOptions` is in `HPD.Audio.Rtp`.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Sender` | `RtpSender?` | null | The sender to send on, or null for a pipeline that only receives. It needs a negotiated codec: the one of `MediaMap`'s sending payload type. |
| `Receivers` | `IReadOnlyList<RtpReceiver>` | empty | The receivers to read, or none for a pipeline that only sends. One remote SSRC plays at a time, whichever receiver it arrives on. |
| `MediaMap` | `RtpAudioMediaMap` | required | The negotiated audio of the current media generation. |
| `Codecs` | `IAudioCodecFactory` | required | Creates decoders and encoders for negotiated formats; `RtpAudioCodec.Combine(codecs)` makes one from a codec list. |
| `SendPayloadType` | `byte?` | null | The payload type to send, in `MediaMap.SendFormats` numbering; null sends `MediaMap.PrimarySendPayloadType`. It must be the sender's negotiated codec. |
| `InboundFrameCapacity` | `int` | 50 | Frames `InboundAudio` buffers before dropping. |
| `InboundAudioSink` | `IAudioFrameViewSink?` | null | Receives decoded frames directly on the pipeline's media loop: the receive loop, or the playout loop with `JitterBuffer`. `InboundAudio` is then null. See [Allocation-Free Audio](/guides/allocation-free-audio). |
| `JitterBuffer` | `RtpJitterBufferOptions?` | null | Buffers inbound packets and decodes them on a 10 ms playout loop. Null decodes each packet as it arrives. |
| `Scheduling` | `AudioSendScheduling?` | null | Queues outbound frames written ahead of real time and sends them one frame duration apart; its `MaxQueuedDuration` is 2 s by default. Null sends each frame as it is written. A call sets it by default; a pipeline does not. |
| `Dtmf` | `RtpDtmfOptions` | `new()` | How DTMF is sent and received. See [DTMF Tones And RTP Events](/guides/dtmf-tones-and-rtp#options). |
| `SendPacketTime` | `TimeSpan?` | null | The outbound packet time, a multiple of 10 ms from 10 to 200 ms; null uses the remote `a=ptime`. |
| `IdleFill` | `RtpIdleFill` | `None` | `Silence` or `ComfortNoise` keeps RTP flowing while you write nothing. |
| `TelephoneEventReceived` | `Action<RtpTelephoneEventObservation>?` | null | Each completed received RFC 4733 event. Must not block or throw. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind the send schedule, the jitter buffer, and the RFC 4733 end timeout. |
| `LoggerFactory` | `ILoggerFactory?` | null | The pipeline's logger (`HPD.Audio.Rtp.AudioPipeline`, events 5200-5399): start and stop, renegotiated media, and stream resynchronization, never a packet. Null logs nothing. |

The path, the keying, latching, the media timeout, RTCP, the packet size, and the CNAME are options of the transport: see [RtpTransport](/reference/rtp-transport#options).

## Pitfalls

### Plain RTP On An Open Network

`RtpKeying.None` sends audio in the clear and accepts any packet that reaches the path. Use it only where you control the network between both ends; anything else needs SRTP.

### Reading The Path Yourself

The transport is the only reader of its path when `ReadPath` is true, as it is by default. An ICE path answers connectivity checks and keeps consent fresh only while it is read, so create the transport as soon as `ConnectAsync` returns. If anything else calls `ReceiveAsync` on the path, the transport misses those datagrams. A transport created with `ReadPath = false` takes its datagrams from your calls to `ProcessDatagram`; a peer connection does that.

### Starting A Pipeline Before The Parameters

The pipeline needs the sender's negotiated codec. Call `RtpTransport.Apply` with the map's parameters before `AudioPipeline.Start`, or `Start` throws `InvalidOperationException`. A peer connection applies them when an exchange completes.

### Disposing In The Wrong Order

Dispose the pipeline before the transport. The transport's BYE and path disposal come last, so a digit in progress still ends through a sender that sends.

### No Path State From The Pipeline

The transport reports media conditions through `Alert` and `RemoteChanged`, and the pipeline through `TelephoneEventReceived`, but neither reports the path's state. Watch `transport.Path.ReadStateChangeAsync` for consent (see [ICE Agent](/guides/ice-agent#watch-the-path)), and read `transport.Path` again after a restart, because `ReplacePathAsync` replaces it.

## Next

- [SDP Negotiation](/guides/sdp-negotiation): produce the generation and media map a pipeline needs.
- [RtpTransport](/reference/rtp-transport): the transport the pipeline runs on.
- [ICE Agent](/guides/ice-agent): produce the path, and restart it.
- [SRTP](/guides/srtp): the protectors a keying produces.
- [SIP Media](/guides/sip-media): pipelines configured from SIP offer/answer.
