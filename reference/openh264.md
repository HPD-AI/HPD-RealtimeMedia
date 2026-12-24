# OpenH264

The types of `HPD-Video.Codecs.OpenH264` (namespace `HPD.Video.Codecs.OpenH264`), which encodes and decodes H.264 over an OpenH264 library you supply. The package contains no H.264 binary, and HPD ships none: the application supplies the library, because the patent license decision is the application's; read [H.264 Licence And Patents](/guides/video-codecs-and-payload-formats#h-264-licence-and-patents).

| Type | What it is |
| --- | --- |
| `OpenH264CodecFactory` | The `IVideoCodecFactory` of H.264. |
| `OpenH264Options` | Library path, decode limits, frame pool. |
| `OpenH264Encoder`, `OpenH264Decoder` | The codecs. |
| `LibOpenH264ProviderFactory` | Loads the library. |
| `IOpenH264ProviderFactory`, `IOpenH264EncoderProvider`, `IOpenH264DecoderProvider` | The boundary under the codecs. |
| `OpenH264EncoderSettings`, `OpenH264Picture`, `OpenH264DecodingState` | What crosses that boundary. |

## Load The Library

`OpenH264CodecFactory.TryCreate(options, out factory, out error, logger)` returns false with a reason rather than throwing. With `LibraryPath` null, these names are searched: `libopenh264.so.8` and `libopenh264.so`; `libopenh264.8.dylib` and `libopenh264.dylib`; or `openh264.dll` and `openh264-2.7.0-win64.dll`. The library must be version 2.7 or later of 2.x.

`Dispose` releases the library when the factory loaded it; dispose the codecs first.

## OpenH264Options

| Option | Default | Effect |
| --- | --- | --- |
| `LibraryPath` | null | The shared library. |
| `FramePool` | a `RecyclingVideoFramePool` | Where decoded frames come from. |
| `MaxDecodeWidth` | 3840 | Coded width, before cropping. |
| `MaxDecodeHeight` | 3840 | Coded height; admits portrait 4K. |
| `MaxDecodePixels` | 3840 x 2160 | Coded luma pixels. |

## Capabilities

| Profile | Encode | Decode |
| --- | --- | --- |
| `ConstrainedBaseline`, `Baseline`, `Main` | yes, as Constrained Baseline | yes |
| `ConstrainedHigh`, `High` | no | yes |

`PredictiveHigh444` is refused.

## The Encoder

| Aspect | Behavior |
| --- | --- |
| Input | I420 only, even sides from 16 to 4096, at most 36,864 macroblocks. |
| Output | One Annex B access unit a frame, with SPS and PPS before every IDR. |
| Modes | 0 and 1. Mode 0 limits slices to `MaxEncodedUnitSize` (more than 400; 1188 when null). |
| Scalability | `L1T1` only. |
| Rates | Until `SetRates`, a tenth of a bit per pixel per frame. `Info` allows 30,000 to 240,000,000 bit/s. |
| Level | With level asymmetry not allowed, a configuration beyond the level is refused and rates stay within it. |
| Content hint | `Text` uses the screen content tuning. |
| Skips | A skipped frame calls `FrameDropped`. |

## The Decoder

Error concealment is off: a picture is correct or not delivered. It writes I420 frames. Every sequence parameter set is read first; one that cannot be read, is not 8-bit 4:2:0, is beyond the decode limits, or is a subset SPS (SVC) returns `UnsupportedFormat` without reaching the library. After a failure it returns `NeedsKeyFrame` until a keyframe decodes. Damaged input can return `InvalidInput`.

Events 7350 to 7359 go to the `ILogger` you pass.

## Related

- [Video Codecs](/reference/video-codecs): the contracts.
- [Video SDP Rules](/reference/video-sdp): negotiating H.264.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): working code and the licence.
