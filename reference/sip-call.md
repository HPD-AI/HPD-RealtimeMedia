# SipCall

Every public member of `SipCall`, the call kind for phone calls over SIP, and the types it uses: its options, identity, progress, hold state, encryption policy, and transfers. This page is for developers who handle SIP calls and need the exact behavior behind them.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipCall` | sealed class | A phone call over SIP: signaling through a `SipInviteSession`, audio over RTP. |
| `SipCallOptions` | sealed record | The RTP call options plus the SIP media policy. |
| `SipCallInfo` | sealed record | Who the call is from and to, the trunk, and the INVITE. |
| `SipCallProgress` | enum | `None`, `Trying`, `Ringing`, `EarlyMedia`. |
| `SipHoldState` | record struct | `IsOnHold`, `IsRemoteHold`. |
| `SipMediaEncryption` | enum | `Off`, `BestEffort`, `Required`. |
| `SipTransferOptions` | sealed record | How a transfer is sent and how long it waits. |
| `SipTransferOutcome`, `SipTransferOutcomeKind` | sealed record, enum | How a transfer ended. |

All are in the namespace `HPD.Calls.Sip`, package `HPD-Calls.Sip`, which `HPD-RealtimeMedia` brings. A `SipCall` is an `RtpCall` and so a [`Call`](/reference/call): a handler reads its audio, state, failure, and DTMF like any call's. A [`SipEndpoint`](/reference/sip-endpoint) creates every `SipCall`; there is no public constructor.

## SipCall

```csharp
public sealed partial class SipCall : RtpCall
```

| Member | Kind | Summary |
| --- | --- | --- |
| `Info` | property | The call's identity, trunk, and INVITE. |
| `SipSession` | property | The `SipInviteSession` beneath the call. |
| `Progress` | property | How far the call came before it connected. |
| `IsOnHold` | property | Whether this side holds the call. |
| `IsRemoteHold` | property | Whether the peer holds the call. |
| `Termination` | property | How the SIP session ended, or null while it lasts. |
| `Statistics` | property | The round-trip time of the current pipeline; `Audio.Statistics` adds up the packet counters of every pipeline of the call. |
| `ReadProgressAsync` | method | Streams `Progress`. |
| `ReadHoldChangesAsync` | method | Streams the hold state. |
| `AnswerAsync` | method | Answers an incoming call. |
| `RejectAsync` | method | Refuses an incoming call with a final response. |
| `RedirectAsync` | method | Redirects an incoming call with a 3xx. |
| `StartEarlyMediaAsync` | method | Sends 183 with the answer and opens outbound audio. |
| `HoldAsync`, `ResumeAsync` | method | Holds and resumes the call. |
| `TransferAsync(string, ...)` | method | Transfers the call blind. |
| `TransferAsync(SipCall, ...)` | method | Transfers the call attended. |
| `HangUpAsync(SipReason, ...)` | method | Ends the call with a chosen `Reason`. |
| `RouteName(trunkName)` | static method | The route of a call through a trunk: `sip:{trunkName}`, or `sip` without one. |

### States

A SIP call maps onto `CallState` without states of its own:

| SIP | `State` | `Progress` |
| --- | --- | --- |
| Outbound: INVITE sent | `Connecting` | `Trying` |
| Outbound: 180, or 183 without SDP | `Connecting` | `Ringing` |
| Outbound: 183 (or 180) with SDP | `Connecting` | `EarlyMedia` |
| Incoming: before a decision is carried out | `New` | `None` |
| Incoming: ringing | `Connecting` | `Ringing` |
| Incoming: early media started | `Connecting` | `EarlyMedia` |
| 200 OK and ACK | `Connected` | `None` |
| Media timeout | `Failed` (`media_timeout`) | `None` |
| Circuit breaker stop | `Failed` (`media_congested`) | `None` |
| BYE, CANCEL, or a final failure | `Closed` or `Failed` | `None` |

### Audio

Both audio endpoints are created with the call, before any SDP, in the decoding format of the first available configured codec: 8000 Hz mono for G.711. They stay the same object for the whole call: a renegotiation that replaces the audio pipeline (new keys, a new codec, a new path) re-attaches the new pipeline to them, and a codec at another rate is resampled at the call's edge. An `AudioBridge` can therefore start on a SIP call before it connects.

`Audio.Outbound` drops frames until the call connects, or until `StartEarlyMediaAsync` on an incoming call. An outbound call never sends the application's audio before the 200 OK. Early media of an outbound call arrives on `Audio.Inbound` from the first fork that sent SDP; if another fork answers, the media switches to it. While this side holds the call, outbound frames are dropped and the audio pipeline's idle fill keeps RTP flowing.

DTMF arrives as RFC 4733 events (`DtmfSource.Rfc4733`) or in SIP INFO requests with `application/dtmf-relay` or `application/dtmf` bodies (`DtmfSource.SipInfo`). A key that arrives both ways within 150 ms is delivered once. An INFO with another body type gets 415 with `Accept`, an unreadable DTMF body 400, and an INFO without a body 200. `Dtmf.SendAsync` sends RFC 4733 events and needs a connected call.

### Info

```csharp
public SipCallInfo Info { get; }
```

Who the call is from and to, the trunk, and the INVITE. See [SipCallInfo](#sipcallinfo).

### Identity

The call's [`From`, `To`, and `Route`](/guides/call-identity) are computed once from `Info` when the call is created:

| Member | Value |
| --- | --- |
| `Route` | `RouteName(Info.Trunk?.Name)`: `sip:` and the trunk's name, or `sip` for a call without a trunk. |
| `From.Number` | `CallerNumber` in E.164 with the plus, using the trunk's `DefaultCountryCode` for a national number; null when it has no E.164 form. |
| `From.Uri`, `From.DisplayName` | The asserted identity of a trusted trunk (`TrustIdentity`, incoming calls only; a `sip:` identity is preferred), else `CallerUri` and `CallerDisplayName`. |
| `From` when `IsPrivate` | `DisplayName` `Anonymous` and nothing else, so no number or URI of a caller who asked for privacy reaches the common view. |
| `To.Number`, `To.Uri`, `To.DisplayName` | `CalledNumber` in E.164 with the plus, `CalledUri`, and the To display name. |

An outbound call's identity comes from the INVITE it sends: the caller is the From, the called party the Request-URI. A call placed with `Anonymous`, or with a `Privacy` header of `id`, `user`, or `header` from a trunk or the call, has an anonymous `From`. `Info` keeps every detail (asserted identities, privacy, diversion, history) for code that needs more.

### SipSession

```csharp
public SipInviteSession SipSession { get; }
```

The [`SipInviteSession`](/reference/sip-invite-session) of the call, for what the call does not expose: custom in-dialog requests with `SendRequestAsync`, the dialog, and the INVITE as last sent or received. The call reads the session's events and owns its description handler; do not call `ReadEventsAsync` or replace those. `RtpCall.Session` is the call's current `AudioPipeline`, a different object.

### Progress

```csharp
public SipCallProgress Progress { get; }
```

How far the call has come before it connected. See [States](#states).

### IsOnHold, IsRemoteHold

```csharp
public bool IsOnHold { get; }
public bool IsRemoteHold { get; }
```

`IsOnHold` is true after a successful `HoldAsync`. `IsRemoteHold` is true while the peer's description is `sendonly`, `inactive`, or has `c=0.0.0.0`.

### Termination

```csharp
public SipSessionTermination? Termination { get; }
```

How the SIP session ended, or null while it lasts: the cause, the status code, the `Reason` header with its Q.850 cause, the response or request that ended it, and which side ended it. Provider capacity markers such as `X-Twilio-Error` or Telnyx `D` codes are in its `Response`. `Call.Failure` gives the mapped reason; `Termination` gives the precise SIP outcome.

### Statistics

```csharp
public override CallStatistics Statistics { get; }
```

`RoundTripTime` is the current pipeline's. The received, dropped, and lost packet counts, `Audio.Statistics`, add up every audio pipeline of the call, including pipelines a renegotiation replaced.

### ReadProgressAsync, ReadHoldChangesAsync

```csharp
public IAsyncEnumerable<SipCallProgress> ReadProgressAsync(CancellationToken cancellationToken = default);
public IAsyncEnumerable<SipHoldState> ReadHoldChangesAsync(CancellationToken cancellationToken = default);
```

Each starts with the current value, yields every change, and ends when the call closes. Any number of readers may read at once.

### AnswerAsync

```csharp
public ValueTask AnswerAsync(CancellationToken cancellationToken = default);
```

Answers an incoming call that rings, after a `Ring` decision; ringing needs a host whose `HandlerStart` is `Admitted`, since only then does the handler see the call before it connects. The 200 OK carries the answer to the caller's offer (the same answer as early media, if started), or an offer when the INVITE had none. Completes when the ACK arrives and the call is `Connected`. The token abandons the wait for the ACK; the call goes on. A 200 that is never acknowledged ends the call with `unreachable`.

| Exception | When |
| --- | --- |
| `InvalidOperationException` | The call is outbound. |
| `CallException` with `InvalidState` | The call was already answered or has ended; the caller may have hung up. |
| `CallException` with `NotAcceptable` | The caller's offer could not be answered, or the call may send no offer (SRTP required over signaling that may not carry keys); the INVITE is refused with 488. |

### RejectAsync

```csharp
public ValueTask RejectAsync(int statusCode = 486, string? reasonPhrase = null, CancellationToken cancellationToken = default);
```

Refuses an incoming call before it is answered with a final response, 300-699; 486 Busy Here by default. The call ends with `CallEnd.Rejected`. Throws `ArgumentOutOfRangeException` for a status outside 300-699, `ArgumentException` for a reason phrase with CR or LF, `InvalidOperationException` for an outbound call, and `CallException` with `InvalidState` when the call was already answered or ended.

### RedirectAsync

```csharp
public ValueTask RedirectAsync(SipUri target, int statusCode = 302, CancellationToken cancellationToken = default);
```

Redirects an incoming call before it is answered: a 3xx, 302 by default, with `Contact: <target>`. The target is a `sip:`, `sips:`, or `tel:` URI; one with the host 0.0.0.0 or `::` throws `ArgumentException`. The call ends with `CallEnd.Rejected`. It throws like `RejectAsync` otherwise, for a status outside 300-399.

### StartEarlyMediaAsync

```csharp
public ValueTask StartEarlyMediaAsync(CancellationToken cancellationToken = default);
```

Sends 183 Session Progress with the answer, reliably (RFC 3262) when the caller supports `100rel` and otherwise unreliably and repeated in the 200, then opens `Audio.Outbound`. The call stays `Connecting` with `Progress` `EarlyMedia`; `AnswerAsync` later sends the 200 with the same answer. Throws `CallException` with `InvalidState` when the call was answered or ended, or when the INVITE carried no offer and the caller does not support `100rel` (an offer in a provisional response needs it), and with `NotAcceptable` when the offer could not be answered.

### HoldAsync, ResumeAsync

```csharp
public ValueTask HoldAsync(CancellationToken cancellationToken = default);
public ValueTask ResumeAsync(CancellationToken cancellationToken = default);
```

`HoldAsync` sends a re-INVITE (an UPDATE while the dialog is early) offering the hold of `SipCallOptions.HoldStyle`, or `inactive` when the peer already holds this side. `ResumeAsync` offers `sendrecv`. Each does nothing when the call is already in that state, and the token cancels the pending re-INVITE with CANCEL.

| Exception | When |
| --- | --- |
| `CallException` with `RenegotiationRejected` | The peer refused the re-INVITE (488, or 491 after the retries). The call is unchanged. |
| `CallException` with `InvalidState` | The call is not connected (or in an early dialog), or it ended. A 481 or 408 to the re-INVITE ends the call. |

### TransferAsync

```csharp
public ValueTask<SipTransferOutcome> TransferAsync(string target, SipTransferOptions? options = null, CancellationToken cancellationToken = default);
public ValueTask<SipTransferOutcome> TransferAsync(SipCall replaceWith, SipTransferOptions? options = null, CancellationToken cancellationToken = default);
```

The first transfers blind: a REFER asks the peer to call `target`, and the outcome waits for the final NOTIFY up to `SipTransferOptions.Timeout`. A number target becomes `sip:<number>@<trunk address>` in the trunk's number format (`tel:+E164` with `UseTelUri`; the peer's host for a call without an outbound trunk); a `sip:`, `sips:`, or `tel:` URI is used as given. The second transfers attended: the REFER's `Refer-To` is `replaceWith`'s remote target with `Replaces` naming its dialog, and on success both calls end with `Transferred`.

On `Succeeded` and `NoSubscription`, the call waits up to `HangUpWait` for the peer's BYE, sends BYE itself if needed, and ends with `CallEnd.Transferred`. On every other outcome the call goes on. The token abandons the wait; the transfer may still happen.

| Exception | When |
| --- | --- |
| `ArgumentException` | The target is neither a number nor a usable URI, or `replaceWith` is this call. |
| `CallException` with `InvalidState` | The call (or `replaceWith`) is not connected, or another transfer is in progress. |

### HangUpAsync

```csharp
public ValueTask HangUpAsync(SipReason reason, CancellationToken cancellationToken = default);
```

Ends the call with a chosen `Reason` (RFC 3326), such as `new SipReason("Q.850", 16, null)`: on the BYE once connected, on the CANCEL while an outbound call rings. An unanswered incoming call is refused with the status of a `SIP` reason in 300-699, else 603. The call ends with `HungUp`.

`Call.HangUpAsync(CallEnd)` chooses the message from the call's state:

| The call | Message sent |
| --- | --- |
| Connected | BYE with `Reason: Q.850;cause=16` |
| Outbound, not yet answered | CANCEL |
| Incoming, not yet answered | 603 Decline; 503 with `Retry-After` when the end is `HostStopped`; 486 when it is `Rejected` |

The call also ends itself: a media timeout sends BYE with `Reason: Q.850;cause=102` and fails with `media_timeout`; the RFC 8083 circuit breaker's stop sends BYE with `Reason: Q.850;cause=42` (switching equipment congestion) and fails with `media_congested`, also while either side holds the call (a hold suppresses only the media timeout, since it silences RTP, not RTCP); a peer that removes the audio stream (port 0) gets BYE with `Reason: SIP;cause=488` and the call fails with `not_acceptable`; `MaxCallDuration` sends BYE with `Reason: Q.850;cause=16;text="max duration"` and ends `HungUp`. An expired SDES key renews the keys with a re-INVITE; a refused rekey fails the call with `renegotiation_rejected`.

### How A SIP Call Ends

| What happened | `End` | `Failure` |
| --- | --- | --- |
| The peer sent BYE, whatever its `Reason` | `RemoteHungUp` | |
| The caller cancelled an incoming call | `RemoteHungUp` | |
| This side refused or redirected an incoming call | `Rejected` | |
| A transfer succeeded | `Transferred` | |
| An outbound call got a final failure response | `Failed` | per [Place SIP Calls](/guides/sip-outbound-calls#outcomes) |
| Nobody answered in time (either direction) | `Failed` | `NoAnswer` |
| A transaction timed out, the transport failed, or the ACK never came | `Failed` | `Unreachable` |
| A 481 to an in-dialog request | `RemoteHungUp` | |

## SipCallOptions

```csharp
public sealed record SipCallOptions : RtpCallOptions
```

The options of a SIP call. The shared RTP options (`Codecs`, `BindAddress`, `Ports`, `AdvertisedAddress`, `RtcpInterval`, `JitterBuffer`, `Scheduling`, `TelephoneEvents`, `Dtmf`, `ResamplerQuality`) and the shared call options (`Audio.InboundAudioSink`, `Audio.InboundFrameCapacity`, `Audio.DetectInBandDtmf`) come from the base records; see [Call Options](/guides/call-options). The constructor sets `Codecs` to PCMU then PCMA, which is also what `RealtimeMediaDefaults.Sip` returns. The record is immutable and safe to share between calls; the endpoint validates it and throws `ArgumentException` naming the bad option.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Encryption` | `SipMediaEncryption` | `Off` | How media is encrypted; see [SipMediaEncryption](#sipmediaencryption). |
| `AllowKeysOverInsecureSignaling` | `bool` | false | Lets SDES keys travel over UDP or TCP signaling. |
| `CryptoSuites` | `IReadOnlyList<SdesCryptoSuite>` | 128_80, 256_80, 128_32 | Suites offered, one `a=crypto` line each. |
| `AcceptedCryptoSuites` | `IReadOnlyList<SdesCryptoSuite>` | all eight | Suites accepted in a peer's offer. |
| `HoldStyle` | `SipHoldStyle` | `SendOnly` | How `HoldAsync` writes its offer: `SendOnly`, `Inactive`, or `LegacyZeroAddress`. |
| `PacketTime` | `TimeSpan` | 20 ms | `a=ptime`: a multiple of 10 ms from 10 to 200 ms. |
| `MaxPacketTime` | `TimeSpan?` | null | `a=maxptime`, or none. |
| `TelephoneEventPayloadType` | `byte` | 101 | The payload type offered for `telephone-event/8000`, 96-127; a peer's own number is accepted. |
| `ComfortNoise` | `bool` | false | Offers RFC 3389 comfort noise. |
| `AnswerWithSingleCodec` | `bool` | true | An answer keeps one codec plus telephone-event and comfort noise. |
| `PreferRemoteCodecOrder` | `bool` | false | An answer follows the offer's codec order. |
| `OfferRtcpMux` | `bool` | false | Offers `a=rtcp-mux`; SIP equipment expects RTCP on RTP + 1. |
| `AcceptRtcpMux` | `bool` | true | Accepts an offered `a=rtcp-mux`. |
| `Latching` | `RtpLatchingOptions?` | `new()` (`Follow`) | Symmetric RTP latching; null sends to the signaled address only. |
| `Inactivity` | `RtpInactivityOptions?` | `new()` (30 s, 15 s) | The media timeout, suspended while either side holds; null for none. |
| `IdleFill` | `RtpIdleFill` | `Silence` | What is sent while the application writes no audio. |
| `FollowRedirects` | `bool` | true | An outbound call follows up to three `sip:`/`sips:` redirects. |
| `ReceiveInfoDtmf` | `bool` | true | Receives SIP INFO digits; with false, INFO gets 405. |
| `MaxCallDuration` | `TimeSpan?` | null | The longest connected call. `SipEndpointOptions.MaxCallDuration` overrides it, except in a trunk's own `Media` that sets it. |
| `TimeProvider` | `TimeProvider` | `TimeProvider.System` | The clock behind the call's timers, latching, the media timeout, and DTMF timing. |

## SipCallInfo

```csharp
public sealed record SipCallInfo
```

| Property | Type | Meaning |
| --- | --- | --- |
| `Trunk` | `SipTrunk?` | The trunk the call came through or went through; null without one. |
| `Direction` | `CallDirection` | Which side placed the call. |
| `CallerNumber` | `PhoneNumber?` | The caller's number (`HPD.Calls`); null when anonymous or not a number. |
| `CalledNumber` | `PhoneNumber?` | The called number; null when not a number. |
| `CallerUri` | `SipUri` | The From URI (`sip:anonymous@anonymous.invalid` for an anonymous caller). |
| `CalledUri` | `SipUri` | The Request-URI. |
| `ToUri` | `SipUri` | The To URI: what the caller dialed. |
| `CallerDisplayName` | `string?` | The caller's display name; null when none or anonymous. |
| `AssertedIdentities` | `IReadOnlyList<SipNameAddress>` | `P-Asserted-Identity`: from a trunk with `TrustIdentity` for an incoming call (empty otherwise), or what this side asserted for an outbound call. |
| `Privacy` | `SipPrivacy?` | The `Privacy` header (RFC 3323). |
| `IsPrivate` | `bool` | The caller asked not to be identified: Privacy `id`, `user`, `header`, or an anonymous From. |
| `Diversion` | `IReadOnlyList<SipDiversion>` | `Diversion` entries, newest first (RFC 5806). |
| `HistoryInfo` | `IReadOnlyList<SipHistoryInfoEntry>` | `History-Info` entries, oldest first (RFC 7044). |
| `Request` | `SipRequest` | The INVITE as received, for any other header (STIR/SHAKEN `Identity`, `X-` headers); for an outbound call, as built before its first attempt. |
| `Replaces` | `SipCall?` | The call an incoming INVITE with Replaces replaces. |
| `TransferredFrom` | `SipCall?` | The call an accepted REFER transferred to this outbound call. |

For an incoming call, the called number is the Request-URI user, else the To user; the caller is the From, or the asserted identity when the trunk is trusted. When a trusted trunk asserts an identity and the caller asked for privacy, `CallerNumber` still carries the asserted number and `IsPrivate` is true: do not display it. `SipCallInfo.ForIncoming` builds the record of an incoming INVITE from a `SipCallIdentity`.

## SipCallProgress

| Value | Meaning |
| --- | --- |
| `None` | Nothing to report: the INVITE is not sent, or the call connected or ended. |
| `Trying` | Outbound: the INVITE is sent; nothing beyond 100 Trying has arrived. |
| `Ringing` | The called party is alerted: 180, or 183 without SDP (outbound), or 180 was sent (incoming). |
| `EarlyMedia` | Audio flows before the answer: 183 with SDP (outbound), or `StartEarlyMediaAsync` (incoming). |

## SipHoldState

```csharp
public readonly record struct SipHoldState(bool IsOnHold, bool IsRemoteHold);
```

The hold state `ReadHoldChangesAsync` yields.

## SipMediaEncryption

| Value | Offers | Answers |
| --- | --- | --- |
| `Off` (default) | Plain `RTP/AVP`, no `a=crypto`. | An offer that requires SRTP (`RTP/SAVP`) is refused with 488. |
| `BestEffort` | `RTP/AVP` with `a=crypto`; an outbound call retries once without crypto after a 488. | With keys when the offer has them. |
| `Required` | `RTP/SAVP`; never retried without crypto. | An offer without usable keys is refused with 488. |

SDES keys travel in the SDP. Without `AllowKeysOverInsecureSignaling`, `BestEffort` and `Required` use keys only over TLS signaling (a `sips:` URI, `;transport=tls`, or a TLS transport). Over UDP or TCP, `BestEffort` behaves as `Off`, an outbound `Required` call fails with `not_acceptable` before anything is sent, and an incoming offer with keys is answered without them when it is `RTP/AVP` and refused with 488 when it is `RTP/SAVP` only.

## SipTransferOptions

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Timeout` | `TimeSpan` | 30 s | How long to wait for the final NOTIFY after the REFER is accepted. Must be positive. |
| `UseTelUri` | `bool` | false | A number target becomes `tel:+E164`. Not used by an attended transfer. |
| `SendReferredBy` | `bool` | true | The REFER carries `Referred-By` with this side's identity. |
| `ReferredBy` | `SipNameAddress?` | null | The `Referred-By` to send instead. |
| `NoSubscription` | `bool` | false | Asks for no progress reports (`Refer-Sub: false`, RFC 4488). |
| `HangUpWait` | `TimeSpan` | 2 s | How long a successful transfer waits for the peer's BYE. Not negative. |
| `Decorate` | `Action<SipRequest>?` | null | Adds headers to the REFER. |

## SipTransferOutcome

```csharp
public sealed record SipTransferOutcome(SipTransferOutcomeKind Kind, int? StatusCode = null, string? ReasonPhrase = null)
{
    public bool Transferred { get; }
}
```

`Transferred` is true for `Succeeded` and `NoSubscription`. `StatusCode` and `ReasonPhrase` carry the REFER's refusal or the final NOTIFY's status.

| `SipTransferOutcomeKind` | Meaning |
| --- | --- |
| `Succeeded` | The final progress report was a 2xx. The call ended with `Transferred`. |
| `Failed` | The final progress report was 300-699. The call goes on. |
| `Rejected` | The peer refused the REFER (403, 405, 501). The call goes on. |
| `TimedOut` | No final report within `Timeout`. The call goes on. |
| `NoSubscription` | The peer accepted a REFER without a subscription; no outcome follows, so the transfer counts as done. |
| `CallEnded` | The call ended before an outcome; a result within 1 s of the end still wins. |
| `Unknown` | The subscription ended without a final report. The call goes on. |

## Related

- [SipEndpoint](/reference/sip-endpoint): creates every `SipCall`.
- [SIP Transfer And Hold](/guides/sip-transfer-and-hold): hold and transfer in practice.
- [Call](/reference/call): the members every call shares.
- [Call Identity](/guides/call-identity): `From`, `To`, and `Route` on every route.
- [SipInviteSession](/reference/sip-invite-session): the session beneath the call, and `SipSessionTermination`.
