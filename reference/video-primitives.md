# Video Primitives

The types of decoded video in `HPD-Video.Primitives` (namespace `HPD.Video.Primitives`), and the byte buffer leases of `HPD-Buffers` under them.

| Type | Kind | What it is |
| --- | --- | --- |
| `VideoPixelFormat` | enum | `I420`, `Nv12`: 8-bit 4:2:0. |
| `VideoFrameFormat` | record struct | Pixel format and size. |
| `VideoPlane` | struct | `Data` and `Stride` of one plane. |
| `VideoFrame` | struct | One decoded frame over `Memory<byte>` planes. |
| `VideoFrameView` | ref struct | The same over spans, for synchronous loops. |
| `OwnedVideoFrame` | struct | A frame and the lease that owns its memory. |
| `IVideoFramePool`, `RecyclingVideoFramePool` | interface, class | Rent frames. |
| `IVideoFrameSink` | interface | Borrows a frame for the call. |
| `IOwnedVideoFrameSink` | interface | Takes a frame and its lease. |
| `IVideoSource`, `IVideoSink` | interfaces | A stream of frames, and where frames are written. |
| `BoundedVideoFramePipe` | class | A bounded queue that is both. |
| `VideoFrameTransform` | static class | Scales, converts, and rotates frames. |
| `VideoRotation` | enum | `None`, `Clockwise90`, `Clockwise180`, `Clockwise270`. Degrees to turn the picture for display, clockwise. A [video pipeline](/reference/video-pipeline#sending) sends it, or turns the pixels. |
| `VideoFrameFlags` | flags enum | `None`, `Discontinuity`. |

## VideoFrameFormat

| Member | Description |
| --- | --- |
| `PixelFormat`, `Width`, `Height` | Required. Odd sizes are valid. |
| `ChromaWidth`, `ChromaHeight` | The luma size divided by two, rounded up. |
| `ChromaRowLength` | Bytes of one chroma row: `ChromaWidth`, doubled for NV12. |
| `IsValid` | The format is known and both sides are 1 to `MaxDimension` (16384). |
| `ByteLength` | Bytes of tightly packed planes; throws when not valid. |

## VideoFrame

| Member | Description |
| --- | --- |
| `Format`, `Y`, `U`, `V` | `Format`, `Y`, and `U` are required. NV12 uses `Y` and `UV` (the same plane as `U`); its `V` is empty. |
| `Rotation`, `CaptureTime`, `ObservedAt`, `Flags` | Optional facts. |
| `RtpTimestamp` | `uint?` on the 90 kHz video clock. |
| `CreateContiguous(format, buffer)` | Lays planes over one buffer in the order Y, U, V (or Y, UV). Copies nothing. |
| `TryValidate(out reason)` | Each plane holds all its rows, with a stride of at least one row. |

`VideoFrameView` has the same facts as spans, with `StrideY`, `StrideU`, `StrideV`, a constructor from a `VideoFrame`, and `TryValidate`.

## Ownership And Pools

`IVideoFramePool.Rent(format)` returns an `OwnedVideoFrame` whose samples are whatever the buffer last held. Dispose it exactly once, and do not use the frame afterwards.

`RecyclingVideoFramePool` keeps a buffer and a lease for every frame it hands out, shelved by format, so renting and returning allocate nothing in steady state. It is safe from any thread.

| Constructor argument | Default | Effect |
| --- | --- | --- |
| `buffers` | an `ArrayPoolByteBufferPool` | Where the buffers come from. |
| `maxRetainedPerFormat` | 16 | Returned frames kept of one format. |
| `maxRetainedFormats` | 4 | Formats kept. A further format releases the one rented longest ago. |

`Reserve(format, count)` builds frames ahead of time, up to `maxRetainedPerFormat`. `Dispose` releases what the pool keeps; a frame still rented is released when disposed.

## Sinks

| Interface | `TryWrite` argument | Meaning of the result |
| --- | --- | --- |
| `IVideoFrameSink` | `in VideoFrame` | The memory is valid only until the call returns. False means backpressure. |
| `IOwnedVideoFrameSink` | `in OwnedVideoFrame` | True: the sink took the lease and disposes it. False: the caller keeps it. |

## Sources, Sinks, And The Pipe

`IVideoSource.ReadAsync` returns the next `OwnedVideoFrame`, which the caller disposes, or null at the end. `IVideoSink` is both an `IVideoFrameSink` and an `IOwnedVideoFrameSink`; its `TryWrite` never makes a writer wait.

`new BoundedVideoFramePipe(capacity, pool)` is both, for any number of writers and one reader. A full pipe drops its oldest frame and counts it in `DroppedFrameCount`. An owned frame passes through without a copy; a borrowed one is copied into a pooled frame. `Complete` ends the stream after the queued frames, and `DisposeAsync` returns the unread ones to their pools.

`WriteAsync(frame, cancellationToken)` waits for room instead of dropping, for a producer faster than its reader. It takes an `OwnedVideoFrame` and returns `ValueTask<bool>`. True means the pipe has the frame. False, when the pipe is completed or disposed, and `OperationCanceledException` leave the frame with the caller. Waiting writers are served in order. `TryWrite` into a full pipe does not wait behind them.

## Transforms

`VideoFrameTransform.Scale(source, destination)` takes I420 or NV12 and writes either, at any size; at the same size it only converts. `VideoFrameTransform.Rotate(source, rotation, destination)` turns a frame clockwise. Both take the source as a `VideoFrameView` and write into a frame you provide.

## Byte Buffer Leases

`HPD-Buffers` (namespace `HPD.Buffers`) has `IByteBufferPool.Rent(minimumLength)`, which returns an `IByteBufferLease` with `Memory`. `ArrayPoolByteBufferPool` takes arrays from an `ArrayPool<byte>` (`ArrayPool<byte>.Shared` by default) and optionally clears them on return (`clearOnReturn`).

- It recycles its lease objects, so a rent and return in steady state allocate nothing. Renting and disposing are safe from any thread.
- A disposed lease is poisoned: reading `Memory` or disposing it again throws `ObjectDisposedException`.
- The pool hands the same object out again on a later rent. Drop your reference once you dispose it: a reference kept past that rent is the next owner's lease.

`Memory` can be longer than you asked for. Slice it to your length.

## Related

- [Video Codecs](/reference/video-codecs): the encoders and decoders that use these types.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): working code.
- [Packages](/reference/): where the package sits.
