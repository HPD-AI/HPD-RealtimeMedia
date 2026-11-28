# Codecs

This guide chooses the audio codecs a call negotiates: Opus from the bundled libopus, G.711, L16, or several, in your order of preference, and explains how each decoder recovers lost packets. It is for server developers who need to change the defaults or load their own libopus.

## When To Use This

The defaults suit most browser calls, so read this when you need G.711 only, want different Opus encoder settings, run on a platform without the bundled libopus, want to load a libopus build of your own, or talk to a plain RTP peer that sends linear PCM (L16).

## The Presets

Each codec a call may negotiate is an `RtpAudioCodec`, in the `HPD.Audio.Rtp` namespace: an SDP rtpmap (`RtpMap`), optional fmtp parameters (`FmtpParameters`), the factory that encodes and decodes it (`Factory`), and whether it can run (`IsAvailable`). Three presets cover browser calls:

| Preset | Payload type | rtpmap | fmtp | Frames |
| --- | --- | --- | --- | --- |
| `RtpAudioCodec.Opus(factory)` | 111 | `opus/48000/2` | `minptime=10;useinbandfec=1` | 48000 Hz, 2 channels |
| `RtpAudioCodec.Pcmu()` | 0 | `PCMU/8000` | none | 8000 Hz, 1 channel |
| `RtpAudioCodec.Pcma()` | 8 | `PCMA/8000` | none | 8000 Hz, 1 channel |

Frames are always 16-bit little-endian PCM, and outbound frames are 20 ms. See [Audio Frames](/concepts/audio-frames).

`Opus` takes an `IAudioCodecFactory`, usually `new OpusCodecFactory(libOpusFactory)`. `Pcmu` and `Pcma` use the managed `G711CodecFactory` and need nothing native. A fourth preset, `RtpAudioCodec.L16`, carries uncompressed PCM for plain RTP peers; see [L16](#l16).

`RtpAudioCodec` is a record, so you adjust a preset with `with { ... }`. `IsAvailable` is a `Func<bool>`, true by default, that a call checks when it writes its description. A codec that returns false is left out of the offer or answer, as if it were not in the list. A codec backed by a native library uses it to load the library on first use instead of when the options are built.

`RtpAudioCodec.Combine(codecs)` turns a list into one `IAudioCodecFactory`, where the first available codec that can make a format wins. You need it only when you run an [`RtpAudioSession`](/guides/rtp-audio-session) yourself, whose `Codecs` option takes a single factory; calls take the list.

## Order Is Preference

The `Codecs` option lists codecs in preference order. It is declared on `RtpAudioCallOptions`, so `WebRtcAudioCallOptions` has it. When answering, the call walks your list in order and keeps each codec the offer also has, matched by encoding name, clock rate, and channel count. The answer lists the matches in your order, using the payload types the offer assigned, and the first match is the codec the call sends. The payload types in the presets matter when HPD makes the offer.

If no codec matches, the offer is refused with `no_common_codec`.

## The Defaults

`RealtimeMediaDefaults.Codecs`, which `RealtimeMediaDefaults.WebRtc` uses, is always Opus, then PCMU. The Opus entry loads libopus lazily, through its `IsAvailable`:

- Reading `RealtimeMediaDefaults.WebRtc` or `RealtimeMediaDefaults.Codecs` loads nothing.
- libopus loads, once per process and with default `LibOpusOptions`, when a call that lists the defaults' Opus first writes its description.
- Where libopus does not load, the Opus entry is unavailable, so calls offer and accept PCMU alone.

Options you build without the defaults start from `[RtpAudioCodec.Pcmu()]`, the default of `Codecs` itself. Options that replace `Codecs` with a list that leaves out the defaults' Opus never load libopus.

`RealtimeMediaDefaults.OpusVersion` holds the loaded version, such as `libopus 1.5.2`, or null when Opus is unavailable. Reading it loads libopus:

```csharp
using HPD.RealtimeMedia;

Console.WriteLine(RealtimeMediaDefaults.OpusVersion ?? "Opus unavailable; offering PCMU only");
```

## The Bundled libopus

`HPD-Audio.Codecs.Opus.Native` carries libopus 1.5.2, built from the pinned upstream source, for these runtime identifiers:

| RID | Platform |
| --- | --- |
| `osx-arm64` | macOS on Apple silicon |
| `osx-x64` | macOS on Intel |
| `linux-x64` | Linux x64 (glibc) |
| `linux-arm64` | Linux arm64 (glibc) |
| `win-x64` | Windows x64 |

`HPD-RealtimeMedia` references it, so nothing needs installing. On any other platform, calls with the defaults offer and accept PCMU alone. See [Native libopus](/reference/native-libopus) for the build script, the manifest, and licensing.

### How The Library Is Found

`LibOpusCodecProviderFactory.TryCreate` loads libopus in this order:

1. `LibOpusOptions.LibraryPath`, when set. If that file does not load, creation fails; no other location is tried.
2. The bundled build: `runtimes/<rid>/native/` under the application's base directory, or wherever the application's native probing puts the package's native assets, such as beside a Native AOT executable.
3. A system libopus, by the names `opus`, `libopus.so.0`, `libopus.0.dylib`, `libopus.dylib`, and `opus.dll`.

`TryCreate` returns false with an error message when nothing loads, instead of throwing. The library is bound through unmanaged function pointers, so it stays Native AOT compatible. See [Native AOT](/guides/native-aot).

## Change The Opus Settings

Create the libopus factory yourself to change the encoder settings:

```csharp
using HPD.Audio.Codecs.Opus;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

var settings = new LibOpusOptions { Bitrate = 24_000, ExpectedPacketLossPercent = 20 };
if (!LibOpusCodecProviderFactory.TryCreate(settings, out LibOpusCodecProviderFactory? opus, out string? error))
{
    Console.WriteLine($"libopus unavailable ({error}); offering PCMU only.");
}

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Codecs = opus is null
        ? [RtpAudioCodec.Pcmu()]
        : [RtpAudioCodec.Opus(new OpusCodecFactory(opus)), RtpAudioCodec.Pcmu()]
};
```

The encoder runs in libopus's VoIP mode. In-band FEC is on when the negotiated fmtp has `useinbandfec=1`, which the `Opus` preset writes.

## Use Another libopus Build

Point `LibraryPath` at the shared library:

```csharp
using HPD.Audio.Codecs.Opus;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

if (!LibOpusCodecProviderFactory.TryCreate(
        new LibOpusOptions { LibraryPath = "/opt/opus/lib/libopus.so.0" },
        out LibOpusCodecProviderFactory? opus,
        out string? error))
{
    throw new InvalidOperationException(error);
}

Console.WriteLine(opus!.Version); // the loaded library's version string

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Codecs = [RtpAudioCodec.Opus(new OpusCodecFactory(opus)), RtpAudioCodec.Pcmu()]
};
```

A library that loads but lacks the libopus entry points is refused with `The loaded library is not libopus`.

## G.711 Only

List only the G.711 presets. G.711 runs in managed code:

```csharp
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Codecs = [RtpAudioCodec.Pcmu(), RtpAudioCodec.Pcma()]
};
```

## L16

`RtpAudioCodec.L16(sampleRate, channelCount, payloadType)` is linear 16-bit PCM in network byte order, as RFC 3551 section 4.5.11 defines it. It uses the managed `L16CodecFactory` and needs nothing native. `sampleRate` is 8000 or more and doubles as the RTP clock rate; `channelCount` is 1 or 2:

| Call | rtpmap | Payload type |
| --- | --- | --- |
| `RtpAudioCodec.L16()` | `L16/16000` | 96 |
| `RtpAudioCodec.L16(44100, 2)` | `L16/44100/2` | 10 (static) |
| `RtpAudioCodec.L16(44100)` | `L16/44100` | 11 (static) |
| `RtpAudioCodec.L16(48000, 1, 97)` | `L16/48000` | 97 |

Without `payloadType`, 44.1 kHz uses its static payload type and every other rate 96. An explicit payload type must be dynamic (96 to 127) or the matching static one; anything else throws `ArgumentOutOfRangeException`. As with every codec, an answer takes the offer's payload type. L16 is not in `RealtimeMediaDefaults.Codecs`; list it yourself, for example in the `Codecs` of an [`RtpAudioSession`](/guides/rtp-audio-session) that talks to a plain RTP peer.

Uncompressed PCM is large: 20 ms at 48 kHz mono is 1920 bytes. The encoder splits a frame larger than 1200 bytes into several equal packets, each with its own duration, so every datagram fits in 1500 bytes with room for the RTP header, an SRTP tag, and TURN overhead. A 20 ms frame at 48 kHz goes out as two packets in mono and four in stereo; at 16 kHz mono it is one 640-byte packet. `new L16CodecFactory(maxPayloadBytes)` changes the 1200-byte limit.

Byte order is part of the encoding. `AudioEncoding.L16` is network (big-endian) order, the RTP format; `AudioEncoding.L16LittleEndian` is little-endian, as some carrier media WebSockets send it. Frames are always little-endian PCM16. `L16Codec`, in `HPD.Audio.Codecs`, converts a buffer either way:

```csharp
using HPD.Audio.Codecs;
using HPD.Audio.Rtp;

RtpAudioCodec wideband = RtpAudioCodec.L16();
RtpAudioCodec stereo = RtpAudioCodec.L16(44100, 2);
Console.WriteLine($"{wideband.RtpMap.EncodingName}/{wideband.RtpMap.ClockRate} on {wideband.RtpMap.PayloadType}");
Console.WriteLine($"{stereo.RtpMap.EncodingName}/{stereo.RtpMap.ClockRate}/{stereo.RtpMap.ChannelCount} on {stereo.RtpMap.PayloadType}");

byte[] pcm = [0x02, 0x01, 0xFE, 0xFF]; // 0x0102 and -2, little-endian
byte[] payload = new byte[pcm.Length];
if (L16Codec.Encode(pcm, AudioEncoding.L16, payload, out int written) == AudioCodecStatus.Success)
{
    Console.WriteLine(Convert.ToHexString(payload, 0, written)); // 0102FFFE
}
```

This prints `L16/16000 on 96`, `L16/44100/2 on 10`, and `0102FFFE`. `Encode` and `Decode` return `InvalidInput` for an odd byte count.

A remote description may list a static payload type without an `a=rtpmap` line. The media map then resolves it through its RFC 3551 assignment: 0 is PCMU, 8 is PCMA, 9 is G.722 (for which no codec ships), and 10 and 11 are L16 at 44.1 kHz, stereo and mono.

## Loss Recovery In The Decoders

Each decoder declares what it can do for a lost packet through `Capabilities`, an `AudioDecoderCapabilities` flags value on `IRealtimeAudioDecoder`:

| Decoder | `Capabilities` | What it does for a lost packet |
| --- | --- | --- |
| Opus | `ConcealLoss`, `ForwardErrorCorrection` | Rebuilds the packet from the next packet's in-band FEC data when `useinbandfec=1` was negotiated and the next packet is at hand, or runs Opus packet loss concealment. |
| G.711 (PCMU, PCMA) | `ConcealLoss` | Repeats the last pitch periods with `PcmLossConcealer`, in the style of ITU-T G.711 Appendix I without its 3.75 ms delay, and crossfades the first good frame after the loss. |
| L16 | `ConcealLoss` | The same `PcmLossConcealer`. |

`PcmLossConcealer`, in `HPD.Audio.Codecs`, finds the pitch of the last good audio, loops the last period (two periods after 10 ms, three after 20 ms), and fades by 20% per 10 ms after the first 10 ms, reaching silence at 60 ms. The crossfade into the next good frame lasts 4 ms per 10 ms lost, at most 10 ms. It needs a sample rate of 8 kHz or more and one or two channels; a G.711 decoder for any other format reports `None`.

A call uses these only with a jitter buffer, which knows a packet is missing when its playout time comes. Without one, packets decode as they arrive and a lost packet leaves a gap. See [Call Quality](/guides/call-quality#smooth-playout).

## Choosing Between Them

| | Opus | G.711 (PCMU, PCMA) | L16 |
| --- | --- | --- | --- |
| Frames your code handles | 48000 Hz, 2 channels | 8000 Hz, 1 channel | The rate and channels you choose |
| Native dependency | libopus | None | None |
| In-band FEC | Yes, when negotiated | No | No |
| Loss concealment (with a jitter buffer) | Opus concealment | `PcmLossConcealer` | `PcmLossConcealer` |
| Encoder settings | `LibOpusOptions` | None | `L16CodecFactory(maxPayloadBytes)` |

Opus carries 48 kHz stereo and can repair some loss with FEC. G.711 carries 8 kHz mono, needs no native library, and is offered by browsers, which makes PCMU the fallback in the defaults. L16 carries any rate uncompressed, at the cost of bandwidth: 256 kbit/s of payload at 16 kHz mono.

## Options

`LibOpusOptions`, passed to `LibOpusCodecProviderFactory.TryCreate`:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `LibraryPath` | `string?` | `null` | The libopus file to load. Null tries the bundled build, then a system libopus. |
| `Bitrate` | `int` | `32_000` | Encoder bitrate in bits per second. |
| `Complexity` | `int` | 9 | Encoder complexity, 0 (fastest) to 10 (best). |
| `ExpectedPacketLossPercent` | `int` | 10 | The loss the encoder plans for when in-band FEC is negotiated. libopus adds FEC data only when this is above zero. |

## Pitfalls

### The Codec Cannot Change Mid-Call

A renegotiation that changes the sending codec is refused with `renegotiation_rejected`, and the call keeps its codec. To switch codecs, start a new call. See [Restart And Recovery](/guides/restart-and-recovery).

### Opus Missing On A Platform

On a platform without a bundled build and no system libopus, calls with the defaults offer and accept PCMU alone, and your frames are 8000 Hz mono. Check `RealtimeMediaDefaults.OpusVersion` at startup, and write frame code that reads the format from `InboundAudio` rather than assuming 48000 Hz.

### No Common Codec

A `Codecs` list the browser does not share, such as PCMA alone when the browser offers only Opus, fails with `no_common_codec` (HTTP 400). Keep PCMU or Opus in the list.

## Next

- [Native libopus](/reference/native-libopus): the bundled RIDs, the build script, and licensing.
- [Audio Frames](/concepts/audio-frames): the PCM format each codec produces.
- [Resample Audio](/guides/resample-audio): convert a codec's rate to the rate your model needs.
- [Call Options](/guides/call-options): every other call option.
