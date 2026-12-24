# RTP Video Payload Formats

The types of `HPD-Media.Rtp.Video` (namespace `HPD.Media.Rtp.Video`): VP8 (RFC 7741) and H.264 (RFC 6184, packetization modes 0 and 1).

| Type | What it is |
| --- | --- |
| `RtpVideoPayloadFormats` | `Create(format)` returns the pair for a format. |
| `RtpVideoPayloadFormat` | `Packetizer` and `Depacketizer`. |
| `IRtpVideoPacketizer` | `Vp8RtpPacketizer`, `H264RtpPacketizer`. |
| `IRtpVideoDepacketizer` | `Vp8RtpDepacketizer`, `H264RtpDepacketizer`. |
| `RtpVideoPayloadLimits` | How long each payload may be. |
| `RtpVideoPacketInfo` | The facts of one packet. |
| `Vp8RtpDescriptor` | The VP8 payload descriptor. |
| `H264RtpNalUnit`, `H264RtpNalUnitEnumerator` | NAL units of an H.264 packet. |

Neither half allocates per packet.

## RtpVideoPayloadLimits

| Member | Description |
| --- | --- |
| `MaxPayloadLength` | Required. Longest payload of a middle packet, descriptor or payload header included. |
| `FirstPacketReduction` | Bytes less in the first of several packets. |
| `LastPacketReduction` | Bytes less in the last of several. |
| `SinglePacketReduction` | Bytes less in the only packet. |

Derive them from the packet capacity (1,200 bytes is usual) less the RTP header and each position's header extensions.

## The Packetizer

One instance serves one sending stream and is not safe for concurrent use.

- `Begin(in frame, in limits)` returns `Success`, `UnsupportedFormat` (another encoding), `InvalidInput` (data that cannot be sent), or `UnsupportedConfiguration` (limits the frame cannot be split under). A failure leaves the stream's state unchanged.
- `TryNext(payload, out length, out marker)` writes the next payload; false when there are no more. It throws `ArgumentException` for a destination shorter than the payload, consuming nothing.

The frame's data is read by `TryNext`, so keep it unchanged until the last payload. Send a begun frame whole.

## The Depacketizer

`TryParse(payload, marker, out info)` is stateless: packets may be parsed in any order, more than once. It returns false for truncated or disallowed payloads. Frame boundaries and loss are for whoever orders the packets.

## RtpVideoPacketInfo

A ref struct over the payload. To keep the facts, keep the payload and parse it again.

| Member | Description |
| --- | --- |
| `Encoding`, `Marker` | `Marker` must not be relied on for H.264 (RFC 6184 section 5.1). |
| `FrameStartCandidate` | A frame may begin here. |
| `IsKeyFrameStart` | The start of a VP8 keyframe. False for H.264. |
| `HasIdr`, `HasSps`, `HasPps` | H.264 units present, or fragments of them. |
| `IsFragment`, `FuStart`, `FuEnd`, `NalUnitCount` | H.264 fragmentation and count. |
| `Width`, `Height` | From a VP8 keyframe header or an H.264 SPS; 0 otherwise. |
| `Vp8` | The `Vp8RtpDescriptor`; null for H.264. |
| `FrameDataLength` | Bytes the packet adds to the encoded frame. |
| `TryWriteFrameData(destination, out written)` | VP8 bytes after the descriptor, or Annex B NAL units with start codes. Concatenated in sequence order they are the frame. |
| `EnumerateNalUnits()` | `H264RtpNalUnit`: `Header`, `Type`, `Data`, `IsStart`, `IsEnd`. |

An H.264 keyframe is one that holds an IDR, and it decodes only if an SPS and PPS have been seen on the stream.

## VP8

`Vp8RtpPacketizer()` starts the PictureID at a random value; `Vp8RtpPacketizer(firstPictureId)` sets it.

- Every packet has a descriptor with a 15-bit PictureID, which goes up by one for each frame begun with success and wraps from `0x7FFF` to 0.
- Frames are split about equally, without regard to partitions. TL0PICIDX and the temporal layer are written when `Vp8Info` has them; the key index is never written.
- The depacketizer ignores reserved bits and rejects only truncation: a descriptor or VP8 payload header the payload does not hold, an empty VP8 payload, or a keyframe without its start code.

`Vp8RtpDescriptor` has `NonReference`, `StartOfPartition`, `PartitionId`, `PictureId`, `HasLongPictureId`, `Tl0PicIdx`, `TemporalId`, `LayerSync`, `KeyIndex`, `Length`, `TryParse`, and `TryWrite`.

## H.264

`H264RtpPacketizer(mode)` and `H264RtpDepacketizer(mode)` take the negotiated mode.

| | Mode 0 | Mode 1 |
| --- | --- | --- |
| Packets | One NAL unit each. A larger unit is `InvalidInput`. | STAP-A aggregates units that fit; FU-A splits one that does not. |
| Depacketizer rejects | STAP-A and FU-A, and the rejections below. | The rejections below. |

Rejected: types 0, 25 to 27, and 29 to 31; a STAP-A whose lengths do not fill it exactly, with a zero length, or holding anything but types 1 to 23; an FU-A shorter than two bytes, with S and E both set, or of another type than 1 to 23. Types 1 to 23 pass, unknown ones included. A STAP-A's NRI is the highest of its units, and its F bit their OR. The interleaved mode is not supported.

Ordering packets, finding frame boundaries, and loss handling are not in this package; [`VideoPipeline`](/reference/video-pipeline#receiving) does them.

## Related

- [Video Codecs](/reference/video-codecs): `EncodedVideoFrame`.
- [Video SDP Rules](/reference/video-sdp): negotiating the mode.
- [RtpTransport](/reference/rtp-transport): the transport of RTP packets.
