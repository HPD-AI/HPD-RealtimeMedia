# Send And Receive Video

How to send video frames as VP8 over an `RtpTransport` and receive them as decoded frames with `VideoPipeline`. This guide is for developers who run their own RTP path.

## When To Use This

Use it when your application owns both ends of an RTP path, or negotiates one itself, and needs video on it: a server that looks at a camera, or a service that sends rendered frames.

Calls carry no video. Browser calls, LiveKit calls, and SIP calls refuse it, and there is no `call.Video`. A [`WebRtcPeerConnection`](/reference/peer-connection) refuses video too. There is no simulcast, scalable video coding, or receive-side bandwidth estimation. Video with browsers and LiveKit is not verified.

## Add The Packages

```bash
dotnet add package HPD-Video.Pipeline
dotnet add package HPD-Video.Codecs.Vpx
dotnet add package HPD-Video.Codecs.Vpx.Native
```

`HPD-Video.Codecs.Vpx.Native` carries libvpx. Without it, install libvpx 1.17 or set `LibVpxOptions.LibraryPath`. For H.264, see [OpenH264](/reference/openh264).

## Send And Receive

This program runs two transports on loopback UDP. One sends a gray picture, the other decodes it and reports what arrived:

```csharp
using System.Net;
using System.Net.Sockets;
using HPD.Media.RtpTransport;
using HPD.Media.Sdp;
using HPD.Media.Transport;
using HPD.Video.Codecs;
using HPD.Video.Codecs.Vpx;
using HPD.Video.Pipeline;
using HPD.Video.Primitives;

if (!LibVpxProviderFactory.TryCreate(new LibVpxOptions(), out LibVpxProviderFactory? library, out string? error))
{
    throw new InvalidOperationException(error);
}

using LibVpxProviderFactory libvpx = library;
var codecs = new VpxCodecFactory(libvpx);

var left = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
var right = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
left.Bind(new IPEndPoint(IPAddress.Loopback, 0));
right.Bind(new IPEndPoint(IPAddress.Loopback, 0));
await using var leftPath = new UdpDatagramPath(left, (IPEndPoint)right.LocalEndPoint!);
await using var rightPath = new UdpDatagramPath(right, (IPEndPoint)left.LocalEndPoint!);

// What both sides negotiated. Both use the same list here, so it serves as the local and the remote one.
var side = new RtpVideoMediaMapSide
{
    Codecs =
    [
        new RtpCodecParameters
        {
            PayloadType = 96,
            MimeType = "video/VP8",
            ClockRate = 90000,
            RtcpFeedback = [RtpRtcpFeedback.Nack, RtpRtcpFeedback.PictureLossIndication, RtpRtcpFeedback.TransportCc]
        }
    ]
};
if (RtpVideoMediaMap.TryCreate(side, side, RtpVideoNegotiationRole.Offerer, SdpMediaDirection.SendRecv, mid: null,
        mediaGeneration: 1, previous: null, out RtpVideoMediaMap? map, out string? reason) != RtpVideoMediaMapStatus.Success)
{
    throw new InvalidOperationException(reason);
}

await using RtpTransport sending = RtpTransport.Create(new RtpTransportOptions { Path = leftPath, Keying = RtpKeying.None });
await using RtpTransport receiving = RtpTransport.Create(new RtpTransportOptions { Path = rightPath, Keying = RtpKeying.None });

// The transport-wide sequence number that transport-cc feedback reports on.
RtpHeaderExtension[] extensions =
[
    new RtpHeaderExtension { Id = 1, Uri = RtpHeaderExtension.TransportSequenceNumberUri }
];

RtpSender sender = sending.AddSender(new RtpSenderInit { Kind = RtpMediaKind.Video });
sending.Apply(map!.CreateTransportParameters(sender, receiver: null) with { HeaderExtensions = extensions });
RtpReceiver receiver = receiving.AddReceiver(new RtpReceiverInit { Kind = RtpMediaKind.Video });
receiving.Apply(map.CreateTransportParameters(sender: null, receiver) with { HeaderExtensions = extensions });

await using VideoPipeline send = VideoPipeline.Start(new VideoPipelineOptions { Sender = sender, MediaMap = map, Codecs = codecs });
await using VideoPipeline receive = VideoPipeline.Start(new VideoPipelineOptions { Receiver = receiver, MediaMap = map, Codecs = codecs });

// A grey 320 x 180 I420 picture. The sink copies it, so one buffer serves every write.
var format = new VideoFrameFormat { PixelFormat = VideoPixelFormat.I420, Width = 320, Height = 180 };
var pixels = new byte[format.ByteLength];
pixels.AsSpan().Fill(128);
VideoFrame picture = VideoFrame.CreateContiguous(format, pixels);

using var done = new CancellationTokenSource(TimeSpan.FromSeconds(10));
Task camera = Task.Run(async () =>
{
    while (!done.IsCancellationRequested)
    {
        send.OutboundVideo!.TryWrite(picture);
        await Task.Delay(33);
    }
});

if (await receive.InboundVideo!.ReadAsync(done.Token) is { } received)
{
    using (received)
    {
        Console.WriteLine($"received {received.Frame.Format.Width}x{received.Frame.Format.Height}");
    }
}

await Task.Delay(1000, done.Token);
Console.WriteLine($"feedback {sending.Statistics.FeedbackPacketsReceived > 0}, {sending.Bandwidth.FeedbackMechanism}");
Console.WriteLine($"encoded {send.Statistics.Send!.FramesEncoded}, decoded {receive.Statistics.Receive!.FramesDecoded}");
done.Cancel();
await camera;
```

The steps are:

1. **Load a codec.** `VpxCodecFactory` is an `IVideoCodecFactory`.
2. **Build the media map** from what both sides negotiated. `RtpVideoMediaMap` turns it into transport parameters.
3. **Add a video sender or receiver** to a transport and `Apply` the parameters, with the header extensions you negotiated.
4. **Start a pipeline** for the directions you need. Write frames to `OutboundVideo`; read them from `InboundVideo`.

Dispose a pipeline before its transport. A frame read from `InboundVideo` is yours to dispose.

To do both on one side, give one pipeline both `Sender` and `Receiver`.

## Show The Video Or Analyze It

The default, `VideoPlayout.Immediate`, delivers a frame as soon as it can, which suits code that analyzes pictures. To show the video, use `Playout = VideoPlayout.Smoothed`, which holds frames for up to 500 ms to even out jitter.

For a screen or slides, set `Send = new VideoSendOptions { ContentHint = VideoContentHint.Detail }`. The size is then kept and the frame rate falls when the bitrate is low.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Send.MaxFrameRate` | `double` | 30 | The most frames a second the encoder is given. |
| `Send.ContentHint` | `VideoContentHint` | `Motion` | Tunes the encoder and what gives way at a low rate. |
| `Playout` | `VideoPlayout` | `Immediate` | When received frames are delivered. |
| `InboundSink` | `IOwnedVideoFrameSink?` | null | Takes frames on the decode thread instead of `InboundVideo`. |
| `LoggerFactory` | `ILoggerFactory?` | null | Logs events 7200 to 7299. |

[Video Pipeline](/reference/video-pipeline) lists every option.

## Pitfalls

- **The rate stays near 300 kbit/s.** The estimate needs congestion feedback. Negotiate `transport-cc` on the codec and the transport-wide sequence number extension on both sides; `RtpTransport.Bandwidth.FeedbackMechanism` says whether it is in use.
- **Nothing is received.** Both sides need the same payload types, and the receiving map needs a direction that receives. `Statistics.Receive` says how far the frames got.
- **A picture is slow to come back.** A peer without `nack pli` cannot be asked for a keyframe, so only retransmission or its next keyframe recovers the stream.
- **A smaller picture than you wrote.** At a low rate the pipeline scales it down. `Statistics.Send.QualityLimitationReason` says why.
- **Plain RTP.** `RtpKeying.None` sends in the clear. Use SRTP keys for anything that leaves a trusted network.

## Next

- [Video Pipeline](/reference/video-pipeline): options, behavior, and statistics.
- [RtpTransport](/reference/rtp-transport): paths, keying, and congestion control.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): the codecs without the pipeline.
