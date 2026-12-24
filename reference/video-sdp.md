# Video SDP Rules

The types of `HPD-Media.Rtp.Video.Sdp` (namespace `HPD.Media.Rtp.Video.Sdp`): the SDP formats and fmtp rules of VP8 and H.264, and the pieces of `HPD-Media.Sdp` they use.

| Type | What it is |
| --- | --- |
| `VideoSdpCapabilities` | SDP formats of video codec capabilities. |
| `VideoSdpFormatRules` | The `SdpFormatRules` of VP8 and H.264. |
| `VideoSdpParameters` | Reads fmtp into codec parameters and limits. |

## VideoSdpCapabilities

| Member | Description |
| --- | --- |
| `H264` | The H.264 capabilities in preference order: `Baseline`, `ConstrainedBaseline`, `Main` (encode and decode), `ConstrainedHigh`, `High` (decode only). |
| `RtcpFeedback` | `nack`, `nack pli`, `ccm fir`, `transport-cc`. |
| `CreateFormats(capabilities, firstPayloadType)` | One VP8 format, or an H.264 profile's two (mode 1, then mode 0). Payload types step by 2, leaving one for RTX; no RTX format is created. |
| `CreateFormat(capability, payloadType, mode)` | One format. |

Every format has a 90000 Hz clock. An H.264 fmtp is `level-asymmetry-allowed=1;packetization-mode=<0 or 1>;profile-level-id=<bytes>1f` (level 3.1), with the profile bytes `4200` (Baseline), `42e0` (Constrained Baseline), `4d00` (Main), `640c` (Constrained High), or `6400` (High). `goog-remb` is not offered.

## Rules

`VideoSdpFormatRules.Default` holds no RTX and no static payload types.

| Format | Match | Answer fmtp |
| --- | --- | --- |
| VP8 | Name and clock rate. Other keys are ignored. | The local fmtp. `max-fs` and `max-fr` state what each side receives and are never combined (RFC 7741 section 6.1). |
| H264 | Name, clock rate, the profile class of `profile-level-id`, and an equal `packetization-mode` (RFC 6184 section 8.2.2). | The local parameters, with the offer's `profile_idc` and constraint bytes and the negotiated level. `packetization-mode` and `level-asymmetry-allowed=1` are always written; `sprop-parameter-sets` never. |

The level is the local level when both sides allow asymmetry, and the lower of the two otherwise. `constraint_set3_flag` follows the level only between levels 1b and 1.1 of Baseline, Main, and Extended.

### Parsing Defaults

| Parameter | When absent |
| --- | --- |
| `profile-level-id` | Baseline level 1 (`42000a`). If both sides omit it, the answer omits it. |
| `packetization-mode` | 0. |
| `level-asymmetry-allowed` | Not allowed; only `1` allows it. |

A `profile-level-id` that is not six hexadecimal digits or names no known class or level, or a mode other than 0 or 1, is no match. `red`, `ulpfec`, and `flexfec-03`, and an `rtx` whose `apt` names one, are left unanswered.

## VideoSdpParameters

| Method | Result |
| --- | --- |
| `TryReadH264Parameters(fmtp, out parameters)` | `H264Parameters`. |
| `ReadVp8EncoderLimits(peerFmtp)` | `VideoEncoderLimits` from `max-fs` and `max-fr`. |
| `TryReadH264EncoderLimits(peerFmtp, localFmtp, out limits)` | Limits of the negotiated level, with the peer's `max-fs`, `max-mbps`, `max-br`. |
| `RequiresSpsPpsIdrInKeyFrame(fmtp)` | Whether `sps-pps-idr-in-keyframe` is present. |
| `TryReadParameterSets(peerFmtp, localFmtp, out sets)` | The peer's `sprop-parameter-sets` of the negotiated profile and level (RFC 6184 section 8.2.2). False for a broken list. |

## Composing With Audio

`SdpFormatRules.With(SdpFormatRules)` in `HPD-Media.Sdp` merges two rule sets: `AudioSdpFormatRules.WithRtx.With(VideoSdpFormatRules.Default)`. An encoding in both sets must have the same `ISdpFormatRules` instance, static payload type tables are united, and a conflict throws `ArgumentException`. `With(encodingName, rules)` adds or replaces one entry.

`SdpFormatText` in `HPD-Media.Sdp` has the helpers a rule needs:

| Method | Description |
| --- | --- |
| `SameEncoding(offered, local)` | Same name (any case), clock rate, and channels. |
| `NullIfEmpty(text)` | Null for an empty fmtp. |
| `TryGetParameter(fmtp, name, out value)` | A `name=value` item; names ignore case, the first counts. |
| `TryGetApt(fmtp, out apt)` | The `apt` of an RTX fmtp. |

## Related

- [SDP Negotiation](/guides/sdp-negotiation): `SdpMediaNegotiator`.
- [Video Codecs](/reference/video-codecs): the parameters and limits.
- [Video Codecs And Payload Formats](/guides/video-codecs-and-payload-formats): working code.
