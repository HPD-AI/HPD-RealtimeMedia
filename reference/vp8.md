# VP8

The types of `HPD-Video.Codecs.Vpx` (namespace `HPD.Video.Codecs.Vpx`), which encodes and decodes VP8 over libvpx 1.17, and of `HPD-Video.Codecs.Vpx.Native`, which carries the library. Neither package is published yet.

| Type | What it is |
| --- | --- |
| `LibVpxProviderFactory`, `LibVpxOptions` | Load libvpx. |
| `VpxCodecFactory`, `VpxCodecOptions` | The `IVideoCodecFactory` of VP8. |
| `Vp8Encoder`, `Vp8Decoder` | The codecs. |
| `IVp8ProviderFactory`, `IVp8EncoderProvider`, `IVp8DecoderProvider` | The boundary under the codecs, for other implementations and tests. |
| `Vp8EncoderSettings`, `Vp8EncodedPacket` | What crosses that boundary. |

## Load libvpx

`LibVpxProviderFactory.TryCreate(options, out factory, out error)` returns false with a reason rather than throwing. The order:

1. `LibVpxOptions.LibraryPath`, when set; no other location is then tried.
2. The library `HPD-Video.Codecs.Vpx.Native` bundles.
3. The system's: `libvpx.so.12`, `libvpx.so`, `libvpx.12.dylib`, `libvpx.dylib`, or `vpx.dll`.

Only libvpx 1.17 loads, with encoder ABI 39 and decoder ABI 12. The factory has `Version` and `Implementation`. Dispose it after the codecs made from it.

`HPD-Video.Codecs.Vpx.Native` carries libvpx built from the pinned `v1.17.0` release for `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64` (glibc), and `win-x64`, with the VP8 encoder and decoder only and runtime CPU detection, plus `libvpx-manifest.json` and libvpx's `LICENSE`, `PATENTS`, and `AUTHORS`. libvpx is BSD-3-Clause licensed with a patent grant.

## VpxCodecOptions

| Option | Default | Effect |
| --- | --- | --- |
| `BufferPool` | a recycling pool per encoder | Where encoder output is copied. |
| `FramePool` | a `RecyclingVideoFramePool` per decoder | Where decoded frames come from. A pool you pass stays yours. |
| `StartBitrate` | 300,000 bit/s | The target before `SetRates`. |
| `MaxDecodeWidth` | 3840 | A larger keyframe is `UnsupportedFormat` and never reaches libvpx. |
| `MaxDecodeHeight` | 3840 | The same for height; admits portrait 4K. |
| `MaxDecodePixels` | 3840 x 2160 | The same for area. |
| `LoggerFactory` | null | Events 7300 to 7308. |

`new VpxCodecFactory(providers, options)` serves `VideoEncoding.Vp8`, encode and decode.

## The Encoder

`Vp8Encoder(providers, options)` is configured with `Configure` or through the factory.

| Aspect | Behavior |
| --- | --- |
| Input | I420 or NV12 of the configured size, 1 to 16383 pixels a side. |
| Rate control | Constant bitrate, one pass, no lag; `Info` allows 30,000 to 100,000,000 bit/s. |
| Timing | A synthetic clock advances one frame interval per frame; your timestamps pass through to the output. |
| Keyframes | The first frame, `RequestKeyFrame`, and `KeyFrameInterval`. After a sink refuses a frame, the next is a keyframe. |
| Scalability | `L1T1` only. Error resilience is off. |
| Threads | By size and processor count, 1 to 8, capped by `Threads`. |
| Content hint | `Detail` and `Text` raise the minimum quantizer; `Text` also uses screen content mode. |
| Denoiser | Off, and left out of the bundled build. |

## The Decoder

Decodes to I420. It returns `NeedsKeyFrame` for a delta frame before the first keyframe, for a failed or corrupted frame, and then for every delta frame until a keyframe decodes. Error concealment and postprocessing are off.

## Related

- [Video Codecs](/reference/video-codecs): the contracts.
- [RTP Video Payload Formats](/reference/rtp-video): packetizing the output.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): working code.
