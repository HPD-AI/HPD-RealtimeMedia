# Video Codecs

The codec contracts, encoded frames, encoder limits, and H.264 bitstream helpers of `HPD-Video.Codecs` (namespace `HPD.Video.Codecs`). The codecs are in [VP8](/reference/vp8) and [OpenH264](/reference/openh264).

| Type | What it is |
| --- | --- |
| `IVideoEncoder`, `IVideoDecoder` | Encode and decode. |
| `IVideoCodecFactory`, `VideoCodecSet` | Create codecs. |
| `VideoCodecCapability` | An encoding, and for H.264 a profile, with `CanEncode` and `CanDecode`. |
| `VideoCodecStatus` | The result of every codec operation. |
| `VideoEncoderConfiguration`, `VideoEncoderRates` | What an encoder is asked to do. |
| `VideoEncoderInfo`, `VideoDecoderInfo` | What a codec is. |
| `VideoEncoderLimits` | What a receiving peer accepts. |
| `EncodedVideoFormat`, `H264Parameters` | The negotiated format. |
| `EncodedVideoFrame`, `OwnedEncodedVideoFrame`, `EncodedVideoFrameView` | Encoded frames. |
| `IEncodedVideoFrameSink` | Receives an encoder's output. |
| `H264Nal`, `H264Sps`, `H264Pps`, `H264Profiles`, `H264Levels` | H.264 helpers. |

## IVideoEncoder

`IVideoEncoder` is `IAsyncDisposable`. `Configure` and `Encode` belong to the encoding thread; `SetRates` and `RequestKeyFrame` are safe from any thread.

| Member | Description |
| --- | --- |
| `Info` | `Encoding`, `Implementation`, `ScalabilityModes`, `MinWidth`, `MinHeight`, `MaxWidth`, `MaxHeight`, `MinBitrate`, `MaxBitrate`. |
| `Configure(in VideoEncoderConfiguration)` | Configures or reconfigures; the next emitted frame is a keyframe. |
| `SetRates(in VideoEncoderRates)` | Records the targets; applied before the next encode, clamped to `Info`'s range. |
| `RequestKeyFrame()` | The next emitted frame is a keyframe. Several requests are one. |
| `Encode(in VideoFrame, IEncodedVideoFrameSink)` | A dropped frame returns `Success`, writes nothing, and calls `FrameDropped`. |

## VideoEncoderConfiguration

| Member | Default | Description |
| --- | --- | --- |
| `Format` | required | The `EncodedVideoFormat` to encode to. |
| `Width`, `Height` | required | Pixels. |
| `MaxFrameRate` | required | Frames per second. |
| `ScalabilityMode` | `L1T1` | `VideoScalabilityMode`: `L1T1`, `L1T2`, `L1T3`. The codecs here support `L1T1` only. |
| `ContentHint` | `Motion` | `Motion`, `Detail`, or `Text`. |
| `Threads` | 0 | Most threads; 0 lets the encoder choose. |
| `KeyFrameInterval` | null | Frames between periodic keyframes; null is on demand. |
| `MaxEncodedUnitSize` | null | Largest independently packetizable unit, in bytes. Used by H.264 mode 0. |
| `PeerLimits` | none | `VideoEncoderLimits`; `Configure` refuses a configuration beyond them. |

`VideoEncoderRates(layerBitrates, frameRate)` holds one bitrate a layer in bit/s, `FrameRate`, and `TotalBitrate`. `VideoEncoderRates.SingleLayer(bitrate, frameRate)` makes a one-layer value.

## IVideoDecoder

`IVideoDecoder` is `IAsyncDisposable`, with `Info` (`Encoding`, `Implementation`) and two overloads of `Decode(in EncodedVideoFrame, sink)`:

- with an `IOwnedVideoFrameSink`, the sink takes the decoded frame without a copy;
- with an `IVideoFrameSink`, each decoded frame is lent for the call.

## VideoCodecStatus

No exception is thrown in normal flow.

| Status | Meaning |
| --- | --- |
| `Success` | Done. A decoder may have no picture to write yet. |
| `NeedsKeyFrame` | The decoder cannot continue without a keyframe. Sticky: every delta frame returns it until a keyframe decodes. |
| `UnsupportedFormat` | A format the codec does not handle, or a picture beyond its decode limits. |
| `UnsupportedConfiguration` | Something the codec cannot do, or the peer cannot receive. |
| `InvalidInput` | Malformed input. |
| `DestinationTooSmall` | The destination is too small. |
| `SinkBackpressure` | The sink did not accept the output. |
| `NotConfigured` | The encoder has not been configured. |
| `Disposed` | The codec was disposed. |

## Factories

| Member | Description |
| --- | --- |
| `Capabilities` | What the factory encodes and decodes. |
| `TryCreateEncoder(in format, in configuration, out encoder, out reason)` | A configured encoder. The configuration's `Format` must equal `format`. |
| `TryCreateDecoder(in format, out decoder, out reason)` | A decoder. |

`new VideoCodecSet(factories)` is one factory over several: the first that creates a codec for a format provides it, and `Capabilities` merges theirs. When all refuse, `reason` joins their reasons. Disposing a codec is the caller's job; the set disposes nothing.

## Formats

| Type | Members |
| --- | --- |
| `EncodedVideoFormat` | `Encoding` (`Vp8`, `H264`), `H264` (`H264Parameters?`). |
| `H264Parameters` | `Profile`, `Level`, `Mode`, `LevelAsymmetryAllowed`. |
| `H264Profile` | `Baseline`, `ConstrainedBaseline`, `Main`, `High`, `ConstrainedHigh`, `PredictiveHigh444`. |
| `H264Level` | `Level1`, `Level1b`, `Level1_1` to `Level6_2`, ascending. |
| `H264PacketizationMode` | `SingleNal` (0), `NonInterleaved` (1). |

## Encoded Frames

`EncodedVideoFrame` has `Format`, `Data` (`ReadOnlyMemory<byte>`), `IsKeyFrame`, `Width`, and `Height` (all required; a received delta frame may say 0 for the size), and `RtpTimestamp`, `CaptureTime`, `Layers` (`VideoLayerIds`: `SpatialId`, `TemporalId`, `LayerSync`), and `CodecInfo`. For H.264, `Data` is one Annex B access unit.

`VideoCodecInfo` holds `Vp8` (`Vp8Info`: `NonReference`, `Tl0PicIdx`, `TemporalId`, `LayerSync`, `KeyIndex`) or `H264` (`H264Info`: `NalCount`, `HasIdr`, `HasSps`, `HasPps`).

`OwnedEncodedVideoFrame` is a frame and its lease; `EncodedVideoFrameView` is a ref struct over a span.

`IEncodedVideoFrameSink.TryWrite(in EncodedVideoFrame)` borrows the data for the call, and `FrameDropped(rtpTimestamp)` reports a frame the encoder dropped.

## VideoEncoderLimits

A null member, and the default value, limit nothing.

| Member | From |
| --- | --- |
| `MaxFrameSize` | `max-fs` or MaxFS, in macroblocks. |
| `MaxDimension` | The most macroblocks of a side: the floor of the square root of 8 times the frame size. |
| `MaxFrameRate` | `max-fr`. |
| `MaxMacroblocksPerSecond` | `max-mbps` or MaxMBPS. |
| `MaxBitrate` | `max-br` or MaxBR, in bit/s. Bounds rates, not a configuration. |

| Method | Description |
| --- | --- |
| `FromVp8(maxFs, maxFr)` | A VP8 receiver's limits. The frame size bounds the area, at 256 pixels a macroblock. |
| `FromH264(profile, level, maxFs, maxMbps, maxBr)` | The level's limits (ITU-T H.264 Table A-1), with the given fmtp values in their place. |
| `Validate(in configuration, out reason)` | Checks size and frame rate. |

## H.264 Helpers

They read without allocating and follow ITU-T H.264 section 7.

| Member | Description |
| --- | --- |
| `H264Nal.EnumerateAnnexB(data)` | The NAL units of an Annex B stream as spans; 3 and 4 byte start codes. |
| `H264Nal.TryRemoveEmulationPrevention(source, destination, out written)` | Removes each `03` after two zero bytes. |
| `H264NalHeader.Parse(byte)`, `ToByte()` | `ForbiddenZeroBit`, `ReferenceIdc`, `Type` (`H264NalUnitType`). |
| `H264Sps.TryParse(nal, out sps)` | `ProfileIdc`, `ProfileIop`, `LevelIdc`, `Id`, `Profile`, `Level`, `ChromaFormatIdc`, `SeparateColourPlane`, `BitDepthLuma`, `BitDepthChroma`, `PictureOrderCountType`, `MaxReferenceFrames`, `FrameMacroblocksOnly`, `CodedWidth`, `CodedHeight`, `Width`, `Height`, `IsSupportedFormat` (8-bit 4:2:0). False for malformed input or a picture beyond level 5.2. |
| `H264Pps.TryParse(nal, out pps)` | `Id` and `SpsId`. |
| `H264SliceHeader.TryParse(nal, out header)` | `first_mb_in_slice`, the slice type, and the PPS id of a slice. A leading part of the unit is enough. |
| `H264Profiles.TryClassify(profileIdc, profileIop, out profile)` | The class of RFC 6184 Table 5, with Constrained High. |
| `H264Levels.TryRead(profileIdc, profileIop, levelIdc, out level)` | The level, including 1b. |

## Related

- [VP8](/reference/vp8) and [OpenH264](/reference/openh264): the codecs.
- [Video Primitives](/reference/video-primitives): decoded frames.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): working code.
