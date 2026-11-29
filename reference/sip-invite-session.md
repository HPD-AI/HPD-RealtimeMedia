# SipInviteSession

`SipInviteSession` and the types around it: the offer/answer handler, placing and answering INVITEs, session events, modifications, reliable provisional responses, session timers, and REFER. This page is for developers who run calls over [`SipStack`](/reference/sip-stack) and supply the session descriptions themselves.

| Type | Kind | Summary |
| --- | --- | --- |
| `SipInviteSession` | sealed class | One INVITE dialog set: the caller's side across forks, or the callee's dialog. |
| `ISipSessionDescriptionHandler` | interface | Creates offers, answers remote offers, applies remote answers. |
| `SipOfferKind`, `SipOfferContext`, `SipAnswerContext` | enum, sealed records | Why an offer or answer is exchanged, and where. |
| `SipAnswerResult`, `SipApplyResult` | record structs | The handler's verdict on an offer or an answer. |
| `SipInviteOptions`, `SipUasOptions` | sealed records | How a session places or answers its INVITE. |
| `SipIncomingInvite`, `SipIncomingInviteHandler` | sealed class, delegate | A new INVITE, before it becomes a session. |
| `SipInviteOutcome`, `SipInviteOutcomeKind` | sealed record, enum | How an INVITE attempt ended. |
| `SipSessionEvent` | abstract record | `Provisional`, `Connected`, `RemoteModified`, `SessionRefreshed`, `Terminated`. |
| `SipSessionTermination`, `SipSessionEndCause`, `SipSessionEndedBy` | sealed record, enums | Why and how a session ended. |
| `SipModifyOptions`, `SipModifyMethod`, `SipModifyOutcome`, `SipModifyOutcomeKind` | sealed records, enums | re-INVITE and UPDATE. |
| `SipSessionRequest` | sealed class | An INFO request in the session's dialog. |
| `SipReliableProvisionals` | enum | When provisional responses are sent reliably (RFC 3262). |
| `SipSessionTimerOptions`, `SipSessionTimerMode`, `SipSessionRefresher` | sealed record, enums | Session timers (RFC 4028). |
| `SipReferOptions`, `SipReferProgress`, `SipReferResult`, `SipReferOutcome`, `SipReferNotification`, `SipReferRequest` | records, classes, enum | Transfers (RFC 3515). |
| `SipInviteSessionState`, `SipRole`, `SipDialog`, `SipDialogState` | enums, sealed class | Session and dialog state. |
| `SipSessionException` | sealed class | An operation on a session that has ended. |

All are in the namespace `HPD.Media.Sip`, package `HPD-Media.Sip`.

## The Offer/Answer Handler

The session carries session descriptions as opaque bodies (RFC 3264). It never looks inside one: it asks an `ISipSessionDescriptionHandler` for offers and answers and hands it what the peer sends. An SDP negotiator, such as [`SipSdpNegotiator`](/reference/sip-sdp-negotiator), sits behind the handler.

```csharp
public interface ISipSessionDescriptionHandler
{
    IReadOnlyList<string> ContentTypes { get; }
    ValueTask<SipBody> CreateOfferAsync(SipOfferContext context, CancellationToken cancellationToken);
    ValueTask<SipAnswerResult> AnswerAsync(SipBody offer, SipOfferContext context, CancellationToken cancellationToken);
    ValueTask<SipApplyResult> ApplyAnswerAsync(SipBody answer, SipAnswerContext context, CancellationToken cancellationToken);
    void OfferFailed(SipOfferContext context, SipResponse? response);
    void AnswerDiscarded(SipOfferContext context);
}
```

One handler serves one session. Its methods run on the session's serial executor, one at a time, so an implementation needs no locking. They should not wait on the network: a slow handler delays every message of the session. They must not await operations of the same session.

| Member | Called |
| --- | --- |
| `ContentTypes` | The body types the handler understands, in preference order, normally `["application/sdp"]`. A request whose session body has another type is answered 415 with these in `Accept`. From a `multipart/mixed` body, the first part of one of these types is used (RFC 5621). |
| `CreateOfferAsync` | For the initial INVITE (unless it goes without an offer), a re-INVITE or UPDATE with an offer, a 2xx to an INVITE or re-INVITE that carried no offer, a reliable provisional to an offer-less INVITE, and session refreshes. Each offer ends in exactly one `ApplyAnswerAsync` with `Provisional` false, or one `OfferFailed`. |
| `AnswerAsync` | For a remote offer in an INVITE, re-INVITE, UPDATE, 2xx, reliable provisional, or PRACK. Return `SipAnswerResult.Accept(answer)`, or `SipAnswerResult.Reject()` for 488 with an optional `Warning`; a rejected offer leaves the session as it was. |
| `ApplyAnswerAsync` | For the peer's answer to an outstanding offer: in a provisional (a preview when unreliable), a 2xx, an ACK, or a PRACK. An answer repeated byte for byte from the same dialog is not passed again; answers from different forks are passed with their fork's tag. Rejecting a final answer is a protocol failure: the session acknowledges the 2xx and ends with BYE carrying `Reason: SIP;cause=488`. |
| `OfferFailed` | The outstanding offer will not be answered: a rejected re-INVITE or UPDATE, 491, a timeout, a cancelled INVITE, a failed initial INVITE, an ACK without the answer. Roll back to the session as it was before the offer. `response` is the response that ended it, or null. |
| `AnswerDiscarded` | An answer the handler produced will never reach the peer: the INVITE or re-INVITE was cancelled after the handler returned, a BYE arrived in the early dialog before the 2xx, or the session ended before the answer went out. Release what the answer reserved (ports, codecs, keys). Called exactly once per such answer. |

An answer counts as delivered once a 2xx or a reliable provisional carrying it has been sent; `AnswerDiscarded` is then never called for it, and releasing its resources is the work of the session's end. An answer sent only in an unreliable provisional is a preview (RFC 6337 section 3.1), not yet delivered. An answer in an ACK, a PRACK, or the 2xx of a PRACK or UPDATE is delivered once sent. A rejected offer is not an answer and is never discarded.

The cancellation token passed to `CreateOfferAsync` and `AnswerAsync` fires when the session stops, or when the peer cancels the INVITE or re-INVITE that carries the offer or its response: a cancelled INVITE ends the session, a cancelled re-INVITE leaves it as it was.

```csharp
public enum SipOfferKind
{
    InitialInvite, OfferInFinalResponse, OfferInReliableProvisional, Reinvite, Update, SessionRefresh, Prack
}

public sealed record SipOfferContext(SipOfferKind Kind, SipDialog? Dialog, SipRequest? Request);
public sealed record SipAnswerContext(SipOfferKind OfferKind, SipResponse? Response, SipRequest? Request, bool Provisional, bool Reliable, string? RemoteTag);
```

`SipOfferContext.Dialog` is null for the initial INVITE before any dialog exists; `Request` is the request that carries the offer, or the one the offer answers. `SipAnswerContext.Provisional` marks a preview that a later answer from the same dialog may replace; `Reliable` is true for a 2xx, ACK, reliable provisional, or PRACK; `RemoteTag` is the To tag of the fork that answered. A `SessionRefresh` offer is normally the unchanged current description.

```csharp
public readonly record struct SipAnswerResult(SipBody? Answer, int RejectStatus, string? Warning)
{
    public bool Accepted { get; }
    public static SipAnswerResult Accept(SipBody answer);
    public static SipAnswerResult Reject(int status = 488, string? warning = null);
}

public readonly record struct SipApplyResult(bool Accepted, string? Warning)
{
    public static SipApplyResult Accept();
    public static SipApplyResult Reject(string? warning = null);
}
```

`Reject` takes a status from 300 to 699 and a `Warning` value without line breaks, such as `305 example.com "Incompatible media format"`. A `SipApplyResult` warning goes into diagnostics and the BYE's `Reason` text.

This handler keeps one description per side and releases a reserved answer when it is discarded:

```csharp
using System.Text;
using HPD.Media.Sip;

public sealed class TextDescriptions(string local) : ISipSessionDescriptionHandler
{
    private string? reserved;

    public IReadOnlyList<string> ContentTypes { get; } = ["application/sdp"];

    public string? Remote { get; private set; }

    public ValueTask<SipBody> CreateOfferAsync(SipOfferContext context, CancellationToken cancellationToken) =>
        ValueTask.FromResult(SipBody.Sdp(local));

    public ValueTask<SipAnswerResult> AnswerAsync(SipBody offer, SipOfferContext context, CancellationToken cancellationToken)
    {
        string text = offer.GetText();
        if (!text.Contains("m=audio", StringComparison.Ordinal))
        {
            return ValueTask.FromResult(SipAnswerResult.Reject(488, "304 example.com \"Media type not available\""));
        }

        reserved = text;
        return ValueTask.FromResult(SipAnswerResult.Accept(SipBody.Sdp(local)));
    }

    public ValueTask<SipApplyResult> ApplyAnswerAsync(SipBody answer, SipAnswerContext context, CancellationToken cancellationToken)
    {
        Remote = Encoding.UTF8.GetString(answer.Content.Span);
        return ValueTask.FromResult(SipApplyResult.Accept());
    }

    public void OfferFailed(SipOfferContext context, SipResponse? response)
    {
    }

    public void AnswerDiscarded(SipOfferContext context) => reserved = null;
}
```

## Place A Call

```csharp
using HPD.Media.Sip;

public static class PlaceCall
{
    public static async Task RunAsync(SipStack stack, CancellationToken cancellationToken)
    {
        SipInviteSession session = stack.CreateInvite(
            new SipInviteOptions
            {
                Target = SipUri.Parse("sip:+15551234567@trunk.example.com"),
                From = SipNameAddress.Parse("\"Front Desk\" <sip:frontdesk@example.com>"),
                Credentials = [new SipCredentials { UserName = "frontdesk", Password = "secret" }]
            },
            new TextDescriptions("v=0\r\n..."));

        SipInviteOutcome outcome = await session.InviteAsync(cancellationToken);
        if (outcome.Kind != SipInviteOutcomeKind.Connected)
        {
            Console.WriteLine($"Not connected: {outcome.Kind} {outcome.StatusCode}");
            await session.DisposeAsync();
            return;
        }

        _ = Task.Run(async () =>
        {
            await foreach (SipSessionEvent item in session.ReadEventsAsync())
            {
                if (item is SipSessionEvent.Terminated ended)
                {
                    Console.WriteLine($"Ended: {ended.Termination.Cause}");
                }
            }
        });

        await Task.Delay(TimeSpan.FromSeconds(30), cancellationToken);
        await session.EndAsync();
    }
}
```

`CreateInvite` throws `ArgumentException` for invalid options and `ObjectDisposedException` after the stack is disposed. The stack preloads its outbound proxy unless `Route` is set, and ends the session when it is disposed.

### SipInviteOptions

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `Target` | `SipUri` | required | The Request-URI: the callee. |
| `From` | `SipNameAddress` | required | The caller; a tag is added. |
| `To` | `SipNameAddress?` | null | The To address; null uses `Target`. |
| `Credentials` | `IReadOnlyList<SipCredentials>?` | null | Answer 401 and 407 to the INVITE and to requests in its dialog. |
| `OfferInInvite` | `bool` | true | False sends the INVITE without an offer: the offer comes in the 2xx (or a reliable provisional) and the answer in the ACK (or PRACK). |
| `Route` | `IReadOnlyList<SipUri>?` | null | The route to preload; null uses the stack's outbound proxy. |
| `Transport` | `SipTransportProtocol?` | null | The transport; null selects by RFC 3263. |
| `ConnectionId` | `string?` | null | An open connection to send on, such as a registration's flow. |
| `Contact` | `SipNameAddress?` | null | The Contact; null uses the address advertised toward the target. |
| `CallId` | `string?` | null | The Call-ID; null creates a random one. |
| `Decorate` | `Action<SipRequest>?` | null | Adds headers (`P-Asserted-Identity`, `Replaces`, `Subject`) to each INVITE attempt. |

### SipInviteOutcome

```csharp
public sealed record SipInviteOutcome(SipInviteOutcomeKind Kind, SipResponse? Response)
{
    public int StatusCode { get; }
    public SipDialog? Dialog { get; init; }
    public IReadOnlyList<SipContact> Contacts { get; init; } = [];
    public SipSessionTermination? Termination { get; init; }
    public bool CanRetry { get; init; }
}
```

| `SipInviteOutcomeKind` | Meaning |
| --- | --- |
| `Connected` | A 2xx arrived and was acknowledged; `Dialog` is the confirmed dialog. |
| `Rejected` | The peer answered 400 to 699 (other than 487 to a CANCEL). `RetryAsync` may try again. |
| `Redirected` | The peer answered 3xx; `Contacts` holds its Contacts in order. Redirects are not followed; `RetryAsync` may try again. |
| `Cancelled` | The INVITE was cancelled. |
| `Failed` | A timeout, transport failure, authentication failure, or offer/answer failure. |

`InviteAsync` answers digest challenges, a 422 (raising the session interval), and a 491 within the attempt limit before it returns. Cancelling its token sends CANCEL; the method still returns the outcome. After `Rejected` or `Redirected`, `RetryAsync(adjust)` sends another INVITE with the same Call-ID and From tag, CSeq + 1, a new branch, and a new offer from the handler, which may have changed in between (for example plain RTP after a 488 to an SDES offer). A session whose attempt was rejected or redirected waits 64·T1 for `RetryAsync` (or `EndAsync`, or `DisposeAsync`) before it writes its `Terminated` event.

## Answer An INVITE

```csharp
using HPD.Media.Sip;

public static class AnswerCalls
{
    public static void Map(SipStack stack)
    {
        stack.IncomingInvite = async (invite, cancellationToken) =>
        {
            if (invite.Request.From.Uri.User == "blocked")
            {
                await invite.RejectAsync(603);
                return;
            }

            SipInviteSession session = invite.Accept(new TextDescriptions("v=0\r\n..."));
            await session.SendProvisionalAsync(180, cancellationToken: cancellationToken);
            await Task.Delay(TimeSpan.FromSeconds(2), cancellationToken);
            await session.AcceptAsync(cancellationToken);
        };
    }
}
```

```csharp
public delegate ValueTask SipIncomingInviteHandler(SipIncomingInvite invite, CancellationToken cancellationToken);

public sealed class SipIncomingInvite
{
    public SipRequest Request { get; }
    public SipTransportInfo Source { get; }
    public CancellationToken Cancelled { get; }
    public SipRequest? CancelRequest { get; }

    public SipInviteSession Accept(ISipSessionDescriptionHandler descriptions, SipUasOptions? options = null);
    public ValueTask RejectAsync(int statusCode, string? reasonPhrase = null, Action<SipResponse>? decorate = null);
}
```

The handler runs after 100 Trying went out and the stack's checks passed (420 for an unsupported `Require`, 422 for a too small `Session-Expires`). Its token fires when the peer cancels or the stack is disposed. A handler that throws before accepting or rejecting gets a 500 sent for it.

| Member | Summary |
| --- | --- |
| `Cancelled` | Fires when the peer cancels; the stack has answered 487. |
| `CancelRequest` | The peer's CANCEL, with its `Reason` (RFC 3326), set before `Cancelled` fires. |
| `Accept` | Creates the callee's session; sends nothing. A body the handler cannot use is answered 415 (with `Accept`), and an `Accept` that admits none of the handler's types 406; the session then starts terminated. Throws `InvalidOperationException` when already accepted or rejected, and `SipSessionException` when the INVITE cannot create a dialog (400 for a missing or non-SIP Contact or a malformed Record-Route, 503 at the dialog limit; the response is already sent). |
| `RejectAsync` | Rejects without a session, with 300 to 699 and optional headers (`Retry-After`, `Warning`, a Contact for 3xx). Throws `ArgumentOutOfRangeException` for another status and `InvalidOperationException` when already accepted or rejected. Does nothing after the peer cancelled. |

`SipUasOptions` sets `Credentials` (for challenges to requests the session sends, such as a challenged BYE), `Contact` (null uses the address of the listener the INVITE arrived on), and `Decorate` (headers on the session's provisional and final responses).

Use `SipStack.TryFindDialogForReplaces` to act on an INVITE with `Replaces` (RFC 3891): reject with the status it returns, or accept the INVITE and end the dialog it found.

## SipInviteSession

```csharp
public sealed partial class SipInviteSession : IAsyncDisposable
{
    public SipInviteSessionState State { get; }
    public SipRole Role { get; }
    public string CallId { get; }
    public SipNameAddress LocalParty { get; }
    public SipNameAddress RemoteParty { get; }
    public SipNameAddress LocalContact { get; }
    public SipDialog? Dialog { get; }
    public IReadOnlyList<SipDialog> EarlyDialogs { get; }
    public SipSessionTermination? Termination { get; }
    public SipRequest Request { get; }
    public Func<SipSessionRequest, CancellationToken, ValueTask>? InfoHandler { get; set; }
    public Func<SipReferRequest, CancellationToken, ValueTask>? ReferHandler { get; set; }

    public IAsyncEnumerable<SipSessionEvent> ReadEventsAsync(CancellationToken cancellationToken = default);

    // caller
    public ValueTask<SipInviteOutcome> InviteAsync(CancellationToken cancellationToken = default);
    public ValueTask<SipInviteOutcome> RetryAsync(Action<SipRequest>? adjust = null, CancellationToken cancellationToken = default);
    public ValueTask CancelAsync(SipReason? reason = null);
    public ValueTask ByeEarlyDialogAsync(string remoteTag, SipReason? reason = null);

    // callee
    public ValueTask SendProvisionalAsync(int statusCode = 180, bool includeBody = false, bool reliable = false, CancellationToken cancellationToken = default);
    public ValueTask AcceptAsync(CancellationToken cancellationToken = default);
    public ValueTask RejectAsync(int statusCode, string? reasonPhrase = null, CancellationToken cancellationToken = default);

    // both
    public ValueTask<SipModifyOutcome> ModifyAsync(SipModifyOptions? options = null, CancellationToken cancellationToken = default);
    public ValueTask CancelModifyAsync();
    public ValueTask<SipReferProgress> ReferAsync(SipUri target, SipReferOptions? options = null, CancellationToken cancellationToken = default);
    public ValueTask<SipResponse> SendRequestAsync(SipMethod method, SipBody? body = null, Action<SipRequest>? decorate = null, CancellationToken cancellationToken = default);
    public ValueTask EndAsync(SipReason? reason = null, CancellationToken cancellationToken = default);
    public ValueTask DisposeAsync();
}
```

Every state change happens on the session's serial executor; the methods may be called from any thread. Tokens cancel waiting, not protocol obligations: the token of `InviteAsync` sends CANCEL, the token of `ModifyAsync` cancels a re-INVITE, and the others abandon the wait while the protocol finishes.

| Member | Summary |
| --- | --- |
| `State` | `Calling`, `Incoming`, `Early`, `Connecting` (the callee's 2xx is out and its ACK has not arrived), `Confirmed`, or `Terminated`. |
| `Role` | `Uac` when the local side sent the INVITE, `Uas` when it received it. |
| `LocalParty`, `RemoteParty` | The local party with its tag; the remote party (without tag for the caller, with tag for the callee). |
| `Dialog` | The callee's dialog, or the caller's confirmed dialog; null before. |
| `EarlyDialogs` | The caller's early dialogs, one per fork that sent a provisional with a To tag and no 2xx yet. |
| `Request` | The INVITE as last sent, or as received. |
| `InfoHandler` | Handles INFO in the dialog (RFC 6086). When it returns without answering, the session answers 200. Without a handler, INFO gets 405 and `Allow` does not list it. |
| `ReferHandler` | Handles REFER in the dialog. See [REFER](#refer). |
| `ReadEventsAsync` | The session's events in order until `Terminated`. Single reader; a second throws `InvalidOperationException`. The buffer is bounded and drops the oldest events for a reader that falls far behind, never `Terminated`. |
| `InviteAsync` | Sends the INVITE and returns when it ends. Throws `InvalidOperationException` for a callee's session or a second call. |
| `RetryAsync` | Another attempt after `Rejected` or `Redirected`. Throws `InvalidOperationException` when the last outcome does not allow it, the attempt limit is reached, or the session ended. |
| `CancelAsync` | Cancels the INVITE on every fork (RFC 3261 section 9.1). The CANCEL waits for a provisional response, is never sent after a final one, carries `reason`, and is never authenticated. A 2xx that crosses it is acknowledged and ended with BYE (`Reason: SIP;cause=487`). |
| `ByeEarlyDialogAsync` | Sends BYE in one early dialog without cancelling the other forks. Throws `InvalidOperationException` when no early dialog has that tag. |
| `SendProvisionalAsync` | Sends a provisional response, 101 to 199. With `includeBody`, it carries the answer to the INVITE's offer (repeated byte for byte in the 2xx when unreliable: an early media preview), or for an offer-less INVITE an offer (reliable only). `reliable` asks for RFC 3262 delivery. Throws `SipSessionException` when the session ended. |
| `AcceptAsync` | Answers 2xx with the answer (the cached preview when one went out), or an offer for an offer-less INVITE. The 2xx is retransmitted from T1, doubling to T2, over every transport until the ACK. Completes when the ACK arrives. Throws `SipSessionException` when the peer cancelled, no ACK came within 64·T1 (BYE is sent; `AckTimeout`), the ACK lacked the answer to an offer, or the handler rejected the offer. |
| `RejectAsync` | Answers 300 to 699. |
| `ModifyAsync` | See [Modify A Session](#modify-a-session). |
| `CancelModifyAsync` | Cancels the pending re-INVITE. Its offer rolls back on the 487 and `ModifyAsync` returns `Rejected`. Does nothing when no re-INVITE is pending. |
| `ReferAsync` | Sends REFER. See [REFER](#refer). |
| `SendRequestAsync` | Sends a non-INVITE request in the dialog (INFO, OPTIONS, MESSAGE) and returns its final response, answering challenges with the session's credentials. Throws `ArgumentException` for INVITE, ACK, CANCEL, BYE, UPDATE, and PRACK, and `InvalidOperationException` without a dialog. |
| `EndAsync` | Ends the session the way its state requires: a calling caller cancels every fork; an unanswered callee rejects (603, or the status of a SIP `reason` from 300 to 699); a callee whose 2xx is not acknowledged holds the BYE until the ACK arrives or retransmission gives up; a confirmed session sends BYE with `reason` and ends even when the BYE fails. Completes when the session has terminated. |
| `DisposeAsync` | `EndAsync`, then releases the session. |

A 408 or transport failure of a request in the INVITE usage (re-INVITE, UPDATE, INFO, PRACK) ends the session with one BYE. One of a subscription request (REFER, NOTIFY, SUBSCRIBE) ends only that subscription. A BYE ends the INVITE usage of the dialog (RFC 5057): while a REFER subscription remains, the dialog outlives the session so transfer progress still flows.

## Events

```csharp
public abstract record SipSessionEvent
{
    public sealed record Provisional(SipResponse Response, string? RemoteTag, bool HasBody) : SipSessionEvent;
    public sealed record Connected(SipDialog Dialog) : SipSessionEvent;
    public sealed record RemoteModified(SipOfferKind Kind, bool BodyChanged) : SipSessionEvent;
    public sealed record SessionRefreshed(TimeSpan Interval) : SipSessionEvent;
    public sealed record Terminated(SipSessionTermination Termination) : SipSessionEvent;
}
```

| Event | When |
| --- | --- |
| `Provisional` | Caller only: a provisional response other than 100. With a body, its answer has already gone to the handler. |
| `Connected` | The 2xx was acknowledged (caller) or its ACK arrived (callee). |
| `RemoteModified` | The peer's re-INVITE or UPDATE was answered with a 2xx. `Kind` is `Reinvite`, `Update`, or `OfferInFinalResponse` for an offer-less re-INVITE; `BodyChanged` is false for a refresh with the same description or none. |
| `SessionRefreshed` | The session timer was refreshed, with the negotiated interval. |
| `Terminated` | The session ended. Always the last event. |

```csharp
public sealed record SipSessionTermination(SipSessionEndCause Cause, SipSessionEndedBy EndedBy)
{
    public int? StatusCode { get; init; }
    public SipReason? Reason { get; init; }
    public SipResponse? Response { get; init; }
    public SipRequest? Request { get; init; }
}
```

`EndedBy` is `Local` or `Remote`. `StatusCode` is the final response to the INVITE (received or sent), the dialog-ending response, or a synthesized 408 or 503; null for BYE and local timers. `Reason` is the `Reason` of the BYE or CANCEL that ended it; `Request` is the peer's BYE or CANCEL.

| `SipSessionEndCause` | Meaning |
| --- | --- |
| `LocalBye`, `RemoteBye` | A BYE was sent or received. |
| `LocalCancel` | The local side cancelled the INVITE (a 487, or a 2xx that crossed the CANCEL and was ended). |
| `RemoteCancel` | The peer cancelled the INVITE; the stack answered 487. |
| `LocalReject`, `RemoteReject` | The INVITE was rejected with a final response, by this side (300 to 699) or by the peer (400 to 699). |
| `Redirected` | The peer answered 3xx. |
| `AckTimeout` | No ACK for the 2xx within 64·T1; BYE was sent. |
| `SessionExpired` | The session timer expired without a refresh; BYE was sent. |
| `PrackTimeout` | A reliable provisional was never acknowledged; 504 was sent. |
| `Timeout` | A request got no response: the INVITE never connected, or in a dialog BYE was sent. |
| `TransportFailed` | A synthesized 503, a lost connection, or no resolvable target. |
| `AuthenticationFailed` | A challenge could not be answered: no matching credentials, rejected credentials, or the round limit. |
| `OfferAnswerFailed` | An answer the handler rejected or that was missing in a 2xx or ACK, or an offer in a 2xx it could not answer; the 2xx was acknowledged and BYE sent with `Reason: SIP;cause=488`. |
| `DialogTerminated` | A request in the dialog got a dialog-ending response, such as 481. |
| `Disposed` | The session or its stack was disposed. |

`SipSessionException` carries the `Termination` (and its `Cause`) of the session an operation could not run on.

## Modify A Session

```csharp
public sealed record SipModifyOptions
{
    public SipModifyMethod Method { get; init; } = SipModifyMethod.Reinvite;
    public bool WithOffer { get; init; } = true;
    public SipReason? Reason { get; init; }
    public Action<SipRequest>? Decorate { get; init; }
}
```

`ModifyAsync` sends a re-INVITE (default) or an UPDATE (RFC 3311). The new offer comes from the handler: to hold, have the handler return a `sendonly` description, then call `ModifyAsync`. `WithOffer` false sends a re-INVITE without an offer, which asks the peer for one in its 2xx, or an UPDATE without body. UPDATE is allowed in confirmed dialogs, and in early dialogs after a reliable offer/answer exchange.

Local modifications run one at a time in call order. A modification waits for the ACK of the initial 2xx and for incoming INVITE transactions to finish. A 491 is retried after the RFC 3261 section 14.1 random delay (2.1 to 4 s when the local side owns the Call-ID, else 0 to 2 s) with a new offer, up to three times; a 500 with `Retry-After` of at most 10 s is retried after that delay. A rejection rolls the offer back through `OfferFailed` and leaves the session unchanged. Throws `InvalidOperationException` when no dialog allows the modification yet.

| `SipModifyOutcomeKind` | Meaning |
| --- | --- |
| `Accepted` | The peer answered 2xx, and the answer, if any, was usable. |
| `Rejected` | 488, 491 after the retries, 500, or 487 after `CancelModifyAsync`; the session is unchanged. |
| `Terminated` | The session ended during or because of it (481, 408, a transport failure, BYE, an unusable answer), or had already ended. |

```csharp
using HPD.Media.Sip;

public static class Reoffer
{
    public static async Task<bool> SendUpdateAsync(SipInviteSession session, CancellationToken cancellationToken)
    {
        SipModifyOutcome outcome = await session.ModifyAsync(new SipModifyOptions { Method = SipModifyMethod.Update }, cancellationToken);
        return outcome.Kind == SipModifyOutcomeKind.Accepted;
    }
}
```

## Reliable Provisional Responses

```csharp
public enum SipReliableProvisionals { Never, WhenRequired, WhenSupported }
```

`SipStackOptions.ReliableProvisionals` decides when the callee sends provisional responses reliably (RFC 3262):

| Value | Behavior |
| --- | --- |
| `Never` | Provisional responses go unreliably, and an INVITE with `Require: 100rel` is rejected with 420 and `Unsupported: 100rel`. |
| `WhenRequired` | The default. Reliably only when the INVITE carries `Require: 100rel`. |
| `WhenSupported` | Reliably whenever the INVITE carries `Supported: 100rel` or `Require: 100rel`. |

`SendProvisionalAsync(reliable: true)` also asks for reliable delivery when the peer supports it. A reliable provisional is retransmitted every T1, doubling, until its PRACK; only one is unacknowledged at a time, later ones queue with RSeq + 1. Without a PRACK within 64·T1 the INVITE is rejected with 504 and the session ends with `PrackTimeout`. A 2xx waits until every reliable provisional with a body is acknowledged. Offers and answers may travel in PRACK (RFC 3262 section 5).

As caller, the stack sends `Supported: 100rel` while `OfferReliableProvisionals` is true, and sends one PRACK per new in-order reliable provisional, carrying the answer when the provisional carried an offer.

## Session Timers

```csharp
public sealed record SipSessionTimerOptions
{
    public static readonly TimeSpan AbsoluteMinimum = TimeSpan.FromSeconds(90);
    public SipSessionTimerMode Mode { get; init; } = SipSessionTimerMode.Supported;
    public TimeSpan SessionExpires { get; init; } = TimeSpan.FromSeconds(1800);
    public TimeSpan MinSE { get; init; } = AbsoluteMinimum;
    public SipSessionRefresher PreferredRefresher { get; init; } = SipSessionRefresher.Uac;
    public TimeSpan BlockedRefreshRetryDelay { get; init; } = TimeSpan.FromSeconds(1);
    public TimeSpan ServiceUnavailableRetryDelay { get; init; } = TimeSpan.FromSeconds(10);
    public void Validate();
}
```

| `SipSessionTimerMode` | Behavior |
| --- | --- |
| `Off` | `timer` is not advertised, `Session-Expires` is ignored, and a request with `Require: timer` gets 420. |
| `Supported` | The default. `Supported: timer` is advertised and the peer's (or a proxy's) `Session-Expires` is honored in both roles, but no timer is requested. |
| `Request` | INVITEs carry `Session-Expires` and `Min-SE`; as callee, a 2xx carries `Session-Expires` even when the peer asked for none. |
| `Required` | As `Request`, with `Require: timer` on refresh requests. A request from a peer without timer support gets 421, and a 2xx without `Session-Expires` leaves the local side refreshing with its own interval. |

| Option | Effect |
| --- | --- |
| `SessionExpires` | The interval requested in `Request` and `Required`, whole seconds, at least `MinSE`. |
| `MinSE` | The smallest interval accepted, whole seconds, at least 90. A request with a smaller `Session-Expires` from a peer that supports timers gets 422 with this `Min-SE`. |
| `PreferredRefresher` | Who refreshes when the local callee picks: `Uac` (the caller) or `Uas` (the local side). |
| `BlockedRefreshRetryDelay` | How long a refresh blocked by another offer/answer exchange waits before it tries again; 491 and 500 retry after it too. |
| `ServiceUnavailableRetryDelay` | How long the refresher waits before retrying a refresh answered 503, once. |

The refresher refreshes at half the interval: an UPDATE without body when the peer allows UPDATE, else a re-INVITE with the unchanged description (`SipOfferKind.SessionRefresh`). An UPDATE refresh rejected otherwise falls back to re-INVITE. Only a 2xx extends the session; when the interval passes without one, the session sends BYE and ends with `SessionExpired`. The other side sends BYE before expiry, at the interval minus the smaller of 32 s and a third of it. A 422 to the INVITE is retried with the raised interval.

## REFER

```csharp
public sealed record SipReferOptions
{
    public SipNameAddress? ReferredBy { get; init; }
    public bool NoSubscription { get; init; }
    public SipReplaces? Replaces { get; init; }
    public TimeSpan NotifyTimeout { get; init; } = TimeSpan.FromSeconds(60);
    public Action<SipRequest>? Decorate { get; init; }
}
```

`ReferAsync(target, options)` sends REFER in the session's dialog (RFC 3515) and returns once it has a final response. `Replaces` embeds the dialog to replace in the `Refer-To` URI for an attended transfer (RFC 3891 section 6.2); without it the transfer is blind. `NoSubscription` sends `Refer-Sub: false` and `Supported: norefersub` (RFC 4488); the peer's 2xx says whether it agreed. `NotifyTimeout` ends the subscription with `Unknown` when no final NOTIFY arrives, counted from the 2xx and moved by each NOTIFY's `expires`. `ReferAsync` throws `InvalidOperationException` when the session has no dialog or has ended, or when called on the session's executor, and `SipAuthenticationFailedException` when a challenge to the REFER could not be answered.

```csharp
public sealed class SipReferProgress
{
    public SipRequest Request { get; }
    public SipResponse Response { get; }
    public bool HasSubscription { get; }
    public Task<SipReferResult> Completion { get; }
    public SipReferNotification? LastNotification { get; }
    public IAsyncEnumerable<SipReferNotification> ReadNotificationsAsync(CancellationToken cancellationToken = default);
    public ValueTask UnsubscribeAsync(CancellationToken cancellationToken = default);
}

public sealed record SipReferNotification(int StatusCode, string? ReasonPhrase, SipSubscriptionState State, SipRequest Request)
{
    public bool IsFinal { get; }
}

public sealed record SipReferResult(SipReferOutcome Outcome, int? FinalStatus, string? FinalReason, SipResponse? ReferResponse, string? SubscriptionReason);
```

`ReadNotificationsAsync` returns each NOTIFY's `message/sipfrag` status once, in arrival order, including one that arrived before the REFER's 2xx; single reader. `UnsubscribeAsync` ends the subscription early with a SUBSCRIBE carrying `Expires: 0`; the referred request is not withdrawn.

| `SipReferOutcome` | Meaning |
| --- | --- |
| `Succeeded` | The final NOTIFY reported a 2xx for the referred request. |
| `Failed` | The final NOTIFY reported 300 to 699. |
| `Unknown` | The subscription ended without a final status: only 1xx reports, no final NOTIFY in time, unsubscribed, or the dialog ended. |
| `Rejected` | The REFER got 300 to 699, or a synthesized 408 or 503. |
| `NoSubscription` | The REFER was accepted without a subscription (`Refer-Sub: false` in its 2xx). |

```csharp
using HPD.Media.Sip;

public static class Transfer
{
    public static async Task<SipReferOutcome> BlindAsync(SipInviteSession session, CancellationToken cancellationToken)
    {
        SipReferProgress progress = await session.ReferAsync(SipUri.Parse("sip:reception@example.com"), cancellationToken: cancellationToken);
        await foreach (SipReferNotification report in progress.ReadNotificationsAsync(cancellationToken))
        {
            Console.WriteLine($"Transfer: {report.StatusCode} {report.ReasonPhrase}");
        }

        SipReferResult result = await progress.Completion;
        if (result.Outcome == SipReferOutcome.Succeeded)
        {
            await session.EndAsync(cancellationToken: cancellationToken);
        }

        return result.Outcome;
    }

    public static void AcceptTransfers(SipInviteSession session) =>
        session.ReferHandler = async (refer, cancellationToken) =>
        {
            await refer.AcceptAsync(cancellationToken);
            await refer.NotifyAsync(100, cancellationToken: cancellationToken);
            // Call refer.Target, then report its final status.
            await refer.NotifyAsync(200, cancellationToken: cancellationToken);
        };
}
```

`SipReferRequest` is a REFER received in the dialog. It exposes `Dialog`, `Request`, `ReferTo`, `Target` (the `Refer-To` URI), `Replaces` (for an attended transfer, else null), `ReferredBy`, `NoSubscription`, `IsAccepted`, and `IsSubscriptionTerminated`. What a transfer does is the application's.

| Member | Summary |
| --- | --- |
| `AcceptAsync` | Answers 202. With a subscription, an immediate NOTIFY (`SIP/2.0 100 Trying`, `Subscription-State: active`) follows; with `Refer-Sub: false` from the referrer, the 202 carries `Refer-Sub: false` and no subscription is created. |
| `RejectAsync` | Answers 300 to 699, 603 by default. |
| `NotifyAsync` | Reports the referred request's progress in a `message/sipfrag` NOTIFY. A 1xx keeps the subscription active; 200 to 699 terminates it (`terminated;reason=noresource`). NOTIFYs go one at a time, in call order. Does nothing without a subscription. |

Methods may be called from any thread, inside or outside the handler. Without a `ReferHandler`, REFER is answered 405. A REFER neither accepted nor rejected gets the stack's 500 when the handler deadline passes.

## Dialogs

```csharp
public sealed class SipDialog
{
    public SipDialogId Id { get; }
    public SipRole Role { get; }
    public SipDialogState State { get; }
    public SipNameAddress LocalParty { get; }
    public SipNameAddress RemoteParty { get; }
    public SipUri RemoteTarget { get; }
    public IReadOnlyList<SipNameAddress> RouteSet { get; }
    public uint LocalCSeq { get; }
    public uint? RemoteCSeq { get; }
    public bool Secure { get; }
    public SipRequest CreateRequest(SipMethod method);
    public ValueTask<SipResponse> SendRequestAsync(SipRequest request, CancellationToken cancellationToken = default);
}
```

`State` is `Early` (created by a provisional with a To tag), `Confirmed` (by a 2xx), or `Terminated`. `RemoteTarget` follows target refreshes. `Id` holds the Call-ID and the local and remote tags. Prefer the session's methods for requests in a session's dialog.

## Related

- [SipStack](/reference/sip-stack): the stack sessions run on.
- [SipSdpNegotiator](/reference/sip-sdp-negotiator): SDP offer/answer and RTP media for the handler.
- [SIP Digest](/reference/sip-digest): the credentials `SipInviteOptions` takes.
- [SIP Registration](/reference/sip-registration): placing calls through a registration's flow.
