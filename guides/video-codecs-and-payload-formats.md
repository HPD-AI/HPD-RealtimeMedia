# Video Codecs And Payload Formats

How to encode and decode VP8 and H.264, split the encoded frames into RTP payloads, and negotiate the two formats in SDP. This guide is for developers who work with video frames and RTP themselves.

## When To Use This

You can use these packages to:

- encode and decode VP8 (libvpx) and H.264 (an OpenH264 you supply) through one set of contracts;
- packetize and depacketize both, as RFC 7741 and RFC 6184 describe;
- write and answer the SDP of both.

Calls do not carry video. A WebRTC, SIP, carrier, or LiveKit call refuses or rejects video, as [Call](/reference/call#callmediakinds) and [Peer Connection](/reference/peer-connection#audio-only) describe. Capture, rendering, simulcast, VP9, and AV1 are not supported. To send and receive video over an `RtpTransport`, with frame assembly, a jitter buffer, and loss recovery, use [`VideoPipeline`](/guides/send-and-receive-video). Use the pieces below when you work with frames and RTP yourself.

The packages are:

| Package | What it has |
| --- | --- |
| `HPD-Video.Primitives` | [Decoded frames, the frame pool, and frame sinks](/reference/video-primitives) |
| `HPD-Video.Codecs` | [Codec contracts and H.264 bitstream helpers](/reference/video-codecs) |
| `HPD-Video.Codecs.Vpx`, `.Vpx.Native` | [VP8 over libvpx](/reference/vp8), and libvpx built from source |
| `HPD-Video.Codecs.OpenH264` | [H.264 over OpenH264](/reference/openh264), binding only |
| `HPD-Media.Rtp.Video` | [RTP payload formats](/reference/rtp-video) |
| `HPD-Media.Rtp.Video.Sdp` | [SDP rules](/reference/video-sdp) |

## Load The Codecs

VP8 is the default video codec. H.264 is opt-in, and needs a library you supply; read [H.264 Licence And Patents](#h-264-licence-and-patents) first.

```csharp
using HPD.Video.Codecs;
using HPD.Video.Codecs.OpenH264;
using HPD.Video.Codecs.Vpx;

public sealed class VideoCodecs : IDisposable
{
    private readonly LibVpxProviderFactory vpx;
    private readonly OpenH264CodecFactory? h264;

    public VideoCodecs(string? openH264Path)
    {
        if (!LibVpxProviderFactory.TryCreate(new LibVpxOptions(), out LibVpxProviderFactory? library, out string? error))
        {
            throw new InvalidOperationException(error);
        }

        vpx = library;
        var factories = new List<IVideoCodecFactory> { new VpxCodecFactory(vpx) };
        if (openH264Path is not null)
        {
            if (OpenH264CodecFactory.TryCreate(new OpenH264Options { LibraryPath = openH264Path }, out h264, out string? refusal))
            {
                factories.Add(h264);
            }
            else
            {
                Console.WriteLine(refusal);
            }
        }

        All = new VideoCodecSet(factories);
    }

    public VideoCodecSet All { get; }

    public void Dispose()
    {
        h264?.Dispose();
        vpx.Dispose();
    }
}
```

Dispose every encoder and decoder before the factory that made it: disposing the factory unloads the library. In a `VideoCodecSet`, the first factory that can create a codec for a format provides it.

## Encode, Packetize, And Decode

This loop encodes frames, splits each into payloads, parses the payloads back, and decodes. It works only because the packets arrive in order with none lost: ordering packets and finding frame boundaries is yours to do, or the [video pipeline's](/guides/send-and-receive-video).

```csharp
using HPD.Media.Rtp.Video;
using HPD.Video.Codecs;
using HPD.Video.Primitives;

public sealed class Loopback(
    RtpVideoPayloadFormat format,
    IVideoDecoder decoder,
    IOwnedVideoFrameSink output) : IEncodedVideoFrameSink
{
    // 1,200-byte packets less a 12-byte RTP header.
    public const int MaxPayload = 1188;

    private readonly byte[] payload = new byte[MaxPayload];
    private readonly byte[] received = new byte[1 << 20];

    public bool TryWrite(in EncodedVideoFrame frame)
    {
        var limits = new RtpVideoPayloadLimits { MaxPayloadLength = MaxPayload };
        if (format.Packetizer.Begin(frame, limits) != VideoCodecStatus.Success)
        {
            return false;
        }

        int length = 0;
        int width = 0;
        int height = 0;
        bool keyFrame = false;
        while (format.Packetizer.TryNext(payload, out int payloadLength, out bool marker))
        {
            if (!format.Depacketizer.TryParse(payload.AsSpan(0, payloadLength), marker, out RtpVideoPacketInfo info) ||
                !info.TryWriteFrameData(received.AsSpan(length), out int written))
            {
                return false;
            }

            length += written;
            keyFrame |= info.IsKeyFrameStart || info.HasIdr;
            if (info.Width > 0)
            {
                (width, height) = (info.Width, info.Height);
            }
        }

        var assembled = new EncodedVideoFrame
        {
            Format = frame.Format,
            Data = received.AsMemory(0, length),
            IsKeyFrame = keyFrame,
            Width = width,
            Height = height,
            RtpTimestamp = frame.RtpTimestamp,
        };
        VideoCodecStatus status = decoder.Decode(assembled, output);
        if (status != VideoCodecStatus.Success)
        {
            Console.WriteLine($"decode: {status}");
        }

        return true;
    }

    public void FrameDropped(uint rtpTimestamp)
    {
    }
}

public sealed class FrameCounter : IOwnedVideoFrameSink
{
    public int Count { get; private set; }

    public bool TryWrite(in OwnedVideoFrame frame)
    {
        using (frame)
        {
            Count++;
        }

        return true;
    }
}
```

Returning true from an owning sink transfers the frame's memory to you, so dispose it when you are done.

Create the codecs and feed them frames from a pool:

```csharp
using HPD.Media.Rtp.Video;
using HPD.Video.Codecs;
using HPD.Video.Primitives;

public static class VideoLoop
{
    public static async Task<int> RunAsync(IVideoCodecFactory codecs, EncodedVideoFormat format)
    {
        var configuration = new VideoEncoderConfiguration
        {
            Format = format,
            Width = 640,
            Height = 360,
            MaxFrameRate = 30,
            // Used by H.264 mode 0 only: no NAL unit larger than one payload.
            MaxEncodedUnitSize = Loopback.MaxPayload,
        };
        if (!codecs.TryCreateEncoder(format, configuration, out IVideoEncoder? encoder, out string? reason))
        {
            throw new InvalidOperationException(reason);
        }

        await using IVideoEncoder ownedEncoder = encoder;
        if (!codecs.TryCreateDecoder(format, out IVideoDecoder? decoder, out reason))
        {
            throw new InvalidOperationException(reason);
        }

        await using IVideoDecoder ownedDecoder = decoder;
        encoder.SetRates(VideoEncoderRates.SingleLayer(500_000, 30));

        var counter = new FrameCounter();
        var loopback = new Loopback(RtpVideoPayloadFormats.Create(format), decoder, counter);
        using var pool = new RecyclingVideoFramePool();
        var size = new VideoFrameFormat { PixelFormat = VideoPixelFormat.I420, Width = 640, Height = 360 };
        for (int i = 0; i < 30; i++)
        {
            using OwnedVideoFrame rented = pool.Rent(size);
            rented.Frame.Y.Data.Span.Fill((byte)(i * 8));
            rented.Frame.U.Data.Span.Fill(128);
            rented.Frame.V.Data.Span.Fill(128);
            var input = new VideoFrame
            {
                Format = size,
                Y = rented.Frame.Y,
                U = rented.Frame.U,
                V = rented.Frame.V,
                RtpTimestamp = (uint)(i * 3000),
            };
            VideoCodecStatus status = encoder.Encode(input, loopback);
            if (status != VideoCodecStatus.Success)
            {
                throw new InvalidOperationException($"encode: {status}");
            }
        }

        return counter.Count;
    }
}
```

The two formats to pass in:

```csharp
using HPD.Video.Codecs;

public static class VideoFormats
{
    public static EncodedVideoFormat Vp8 { get; } = new() { Encoding = VideoEncoding.Vp8 };

    public static EncodedVideoFormat H264 { get; } = new()
    {
        Encoding = VideoEncoding.H264,
        H264 = new H264Parameters
        {
            Profile = H264Profile.ConstrainedBaseline,
            Level = H264Level.Level3_1,
            Mode = H264PacketizationMode.NonInterleaved,
            LevelAsymmetryAllowed = true,
        },
    };
}
```

## Control The Encoder

| Call | Effect |
| --- | --- |
| `Configure` | Sets the format and size, or changes them. The next frame is a keyframe. |
| `SetRates` | Sets the target bitrate and frame rate from any thread. They apply before the next `Encode`. |
| `RequestKeyFrame` | Makes the next emitted frame a keyframe, from any thread. |
| `Encode` | Writes at most one encoded frame to the sink. A frame dropped to hold the rate calls `FrameDropped` and returns `Success`. |

Only the `L1T1` scalability mode is supported. H.264 needs even width and height, and the OpenH264 encoder takes I420 only.

## Negotiate In SDP

`VideoSdpCapabilities` turns codec capabilities into SDP formats, and `VideoSdpFormatRules.Default` matches and answers them with [`SdpMediaNegotiator`](/guides/sdp-negotiation).

```csharp
using HPD.Media.Rtp.Video.Sdp;
using HPD.Media.Sdp;
using HPD.Video.Codecs;

public static class VideoSdp
{
    public static SdpMediaOfferOptions Local()
    {
        var capabilities = new List<VideoCodecCapability>
        {
            new() { Encoding = VideoEncoding.Vp8, CanEncode = true, CanDecode = true },
        };
        capabilities.AddRange(VideoSdpCapabilities.H264);
        return new SdpMediaOfferOptions
        {
            Kind = SdpMediaKind.Video,
            Mid = "1",
            Formats = VideoSdpCapabilities.CreateFormats(capabilities, firstPayloadType: 96),
        };
    }

    public static bool TryAnswer(in SdpMediaSection offer, out SdpMediaSection answer) =>
        SdpMediaNegotiator.TryAnswer(
            offer,
            Local(),
            "UDP/TLS/RTP/SAVPF",
            SdpAnswerPolicy.Default,
            VideoSdpFormatRules.Default,
            out answer);
}
```

Drop the H.264 capabilities from the list if you did not load OpenH264. What the peer's fmtp limits goes into the encoder's `PeerLimits`, and `Configure` refuses a size or frame rate beyond it:

```csharp
using HPD.Media.Rtp.Video.Sdp;
using HPD.Video.Codecs;

public static class PeerFmtp
{
    // answerFmtp is what was negotiated, peerFmtp what the peer declared, localFmtp what you declared.
    public static bool TryConfigure(
        VideoEncoding encoding,
        string? answerFmtp,
        string? peerFmtp,
        string? localFmtp,
        out VideoEncoderConfiguration configuration)
    {
        configuration = default;
        var format = new EncodedVideoFormat { Encoding = encoding };
        VideoEncoderLimits limits;
        if (encoding == VideoEncoding.H264)
        {
            if (!VideoSdpParameters.TryReadH264Parameters(answerFmtp, out H264Parameters parameters) ||
                !VideoSdpParameters.TryReadH264EncoderLimits(peerFmtp, localFmtp, out limits))
            {
                return false;
            }

            format = format with { H264 = parameters };
        }
        else
        {
            limits = VideoSdpParameters.ReadVp8EncoderLimits(peerFmtp);
        }

        configuration = new VideoEncoderConfiguration
        {
            Format = format,
            Width = 640,
            Height = 360,
            MaxFrameRate = 30,
            PeerLimits = limits,
        };
        return true;
    }
}
```

To negotiate audio and video with one rule set, compose it with the audio rules of `HPD-Media.Rtp.Audio.Sdp`: `AudioSdpFormatRules.WithRtx.With(VideoSdpFormatRules.Default)`. The RTX rules then serve both. [Video SDP Rules](/reference/video-sdp) lists how each parameter is matched and answered.

## Decode Limits

A stream from the network states its own picture size, and a decoder allocates for it. Both decoders check the size before the library sees it and return `UnsupportedFormat` beyond the limits.

| Option (`VpxCodecOptions`, `OpenH264Options`) | Default |
| --- | --- |
| `MaxDecodeWidth` | 3840 |
| `MaxDecodeHeight` | 3840 |
| `MaxDecodePixels` | 3840 x 2160 |

The height default admits portrait 4K; the pixel limit bounds the area. For H.264 the limits apply to the coded picture, before cropping: 1080p is coded as 1920 x 1088. Lower them when you know your peers send small pictures.

## H.264 Licence And Patents

HPD ships no H.264 binary. `HPD-Video.Codecs.OpenH264` is a binding to a library you supply.

The OpenH264 source code is BSD-2-Clause licensed (Copyright (c) 2013, Cisco Systems). The copyright license does not cover patents, and H.264 is covered by patents.

Cisco's MPEG LA patent cover applies only to Cisco's own binary, and only if:

1. it is "separately downloaded to an end user's device, and not integrated into or combined with third party software prior to being downloaded";
2. the end user can enable and disable it;
3. the app shows "OpenH264 Video Codec provided by Cisco Systems, Inc."

Your application must also reproduce Cisco's binary license text, with these conditions, in its EULA or wherever it presents licensing information. The cover also applies only to the personal use of a consumer and other uses "in which it does not receive remuneration". A paid, server-side agent service is therefore likely outside it. Read Cisco's full terms at <http://www.openh264.org/BINARY_LICENSE.txt>.

**The patent license decision belongs to your application.** It takes one of two routes:

- on a consumer device, download Cisco's binary on first use and meet the conditions above; or
- anywhere else, obtain your own AVC patent license.

This is not legal advice; get legal review before a release. VP8 avoids the question: libvpx's BSD license comes with a patent grant.

## Pitfalls

- A decoder that returns `NeedsKeyFrame` keeps returning it for delta frames until a keyframe decodes. Ask the sender for one.
- A packetized frame must be sent whole. Drop a frame before `Begin`, never partway: a gap in the VP8 PictureID stalls a receiver that follows it, until the next keyframe.
- In H.264 mode 0, set `MaxEncodedUnitSize` to the payload limit. Otherwise `Begin` returns `InvalidInput` for a NAL unit that does not fit.
- Frames passed to `IVideoFrameSink` and `IEncodedVideoFrameSink` are valid only during the call. Copy what you keep.

## Next

- [Send And Receive Video](/guides/send-and-receive-video): the pipeline that does all of this over a transport.
- [Video Codecs](/reference/video-codecs): every contract, status, and limit.
- [RTP Video Payload Formats](/reference/rtp-video): what each packet says.
- [Video SDP Rules](/reference/video-sdp): the fmtp rules.
