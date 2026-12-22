# Video Codecs And Payload Formats

On 2026-12-22 HPD-RealtimeMedia gained video primitives, VP8 and H.264 codecs, their RTP payload formats, and their SDP rules. Calls do not carry video. One change breaks code: the byte buffer leases of `HPD-Buffers` are recycled. This entry is for developers upgrading from [Feedback And Congestion Control](/changelog/2026-12-20-feedback-and-congestion-control).

## Breaking

`ArrayPoolByteBufferPool` recycles its lease objects, so that a rent and return allocate nothing.

| Before | After |
| --- | --- |
| Reading `Memory` of a disposed lease returned an empty memory | It throws `ObjectDisposedException` |
| Disposing a lease twice did nothing the second time | The second `Dispose` throws `ObjectDisposedException` |
| Every rent made a new lease object | A later rent can return the same object, so a reference kept after `Dispose` is another owner's lease |

## Changed API

These additions to `HPD-Media.Sdp` break no existing code.

| Change | What it does |
| --- | --- |
| `SdpFormatText` is public, with `TryGetParameter` | One fmtp parser for every rule set |
| `SdpFormatRules.With(SdpFormatRules)` | Merges two rule sets; different rules for one encoding, or different formats for one static payload type, throw |

## Added

The video packages are not published yet.

| Package | What it has |
| --- | --- |
| `HPD-Video.Primitives` | I420 and NV12 frames, a recycling frame pool, borrowing and owning sinks |
| `HPD-Video.Codecs` | Encoder and decoder contracts, `VideoCodecSet`, encoder limits, H.264 NAL, SPS, and PPS helpers |
| `HPD-Video.Codecs.Vpx`, `.Vpx.Native` | VP8 over libvpx 1.17.0, built from source for five runtime identifiers |
| `HPD-Video.Codecs.OpenH264` | H.264 over a library you supply; HPD ships no H.264 binary |
| `HPD-Media.Rtp.Video` | VP8 (RFC 7741) and H.264 (RFC 6184 modes 0 and 1) packetizers and depacketizers |
| `HPD-Media.Rtp.Video.Sdp` | VP8 and H.264 SDP rules and capabilities |

Event ids 7300 to 7359 report the codecs.

## Move Code Across

Dispose each lease exactly once, and drop your reference when you do. Code that disposed a lease from two places must pick one owner. Code that read `Memory` after `Dispose` must copy the bytes before.

## Next

- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): the guide.
- [Video Primitives](/reference/video-primitives#byte-buffer-leases): the lease rules.
- [Changelog](/changelog/): earlier changes.
