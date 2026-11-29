# SIP Transfer And Hold

This guide holds and resumes a SIP call, transfers it blind or attended, and decides what happens when the far end transfers a call to you. It is for developers building call routing on `SipAudioCall`: receptionists, agents that hand over to people, and queues.

## When To Use This

Hold and transfer are SIP operations, so they are on `SipAudioCall`, not on `AudioCall`. Cast the handler's call when you need them. Each needs a connected call (hold also works in an early dialog that allows UPDATE); called at another time, it throws `AudioCallException` with `InvalidState`.

## Hold And Resume

`HoldAsync` sends a re-INVITE offering `sendonly`; `ResumeAsync` offers `sendrecv` again. Each completes when the peer accepted the offer:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

public static class Holding
{
    public static async Task HoldForAsync(SipAudioCall call, TimeSpan duration, CancellationToken ct)
    {
        try
        {
            await call.HoldAsync(ct);
            Console.WriteLine($"Held: {call.IsOnHold}");
            await Task.Delay(duration, ct);
            await call.ResumeAsync(ct);
        }
        catch (AudioCallException ex) when (ex.Reason == AudioCallFailure.RenegotiationRejected)
        {
            Console.WriteLine("The peer refused the re-INVITE; the call is unchanged.");
        }
    }
}
```

While this side holds, the application's outbound audio is dropped, and the media session keeps sending encoded silence (`IdleFill`) so NAT bindings and PBX RTP timers stay alive. Holding a held call, or resuming one that is not held, does nothing. In an early dialog the offer goes out as UPDATE instead of re-INVITE.

| `SipHoldStyle` | The hold offer |
| --- | --- |
| `SendOnly` (default) | `a=sendonly` with the real connection address (RFC 3264). |
| `Inactive` | `a=inactive`: neither side sends. |
| `LegacyZeroAddress` | `a=sendonly` with `c=IN IP4 0.0.0.0`, for peers that only understand the RFC 2543 form. |

When the peer already holds this side, the hold offer is `inactive` whatever the style. A peer that refuses the re-INVITE (488, or 491 after the retries) leaves the call as it was and the method throws `RenegotiationRejected`; a 481 or 408 means the peer lost the call, and the call ends. Cancelling the token sends CANCEL for the pending re-INVITE.

### When The Peer Holds

A peer holds this side with `sendonly`, `inactive`, or `c=0.0.0.0`. `IsRemoteHold` turns true, and `ReadHoldChangesAsync` streams `SipHoldState` values, starting with the current one:

```csharp
using HPD.Audio.Sip;

public static class HoldWatch
{
    public static async Task PrintAsync(SipAudioCall call)
    {
        await foreach (SipHoldState state in call.ReadHoldChangesAsync())
        {
            Console.WriteLine($"on hold here: {state.IsOnHold}, held by the peer: {state.IsRemoteHold}");
        }
    }
}
```

While either side holds, the media timeout is suspended; it restarts when the hold ends. Inbound audio pauses while the peer sends nothing, and `InboundAudio` stays the same object throughout.

## Blind Transfer

`TransferAsync(string target)` asks the peer to call someone else with a REFER (RFC 3515), then waits for the peer's final progress report:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    var sip = (SipAudioCall)call;
    await call.WaitForConnectedAsync(ct);

    // Press 0 for an operator.
    await foreach (DtmfEvent dtmf in call.ReadDtmfAsync(ct))
    {
        if (dtmf.Digit != DtmfDigit.Zero)
        {
            continue;
        }

        SipTransferOutcome outcome = await sip.TransferAsync("+15557650000", cancellationToken: ct);
        Console.WriteLine($"Transfer: {outcome.Kind} {outcome.StatusCode}");
        if (outcome.Transferred)
        {
            break; // the call ended with AudioCallEnd.Transferred
        }
    }
});
```

A number becomes `sip:<number>@<trunk address>`, written in the call's trunk's number format; with `UseTelUri` it becomes `tel:+15557650000`; on a call without an outbound trunk it goes to the peer's host. A `sip:`, `sips:`, or `tel:` URI is used as given. The REFER carries `Referred-By` with this side's identity unless `SendReferredBy` is false.

| `SipTransferOutcomeKind` | Meaning | The call |
| --- | --- | --- |
| `Succeeded` | The target answered: the final report was a 2xx. | Ends with `Transferred`. |
| `NoSubscription` | The peer accepted a REFER sent with `NoSubscription` (`Refer-Sub: false`); no report follows. | Ends with `Transferred`. |
| `Failed` | The final report was 300-699; `StatusCode` holds it. | Goes on. |
| `Rejected` | The peer refused the REFER (403, 405, 501): transfers are off or not supported. | Goes on. |
| `TimedOut` | No final report within `Timeout` (30 s by default). | Goes on. |
| `CallEnded` | The call ended first. A result that arrives within 1 s of the end still wins. | Has ended. |
| `Unknown` | The subscription ended without a final report. | Goes on. |

After a success the call waits up to `HangUpWait` (2 s by default) for the peer's BYE, then sends BYE itself. One transfer runs at a time; a second throws `InvalidState`.

| `SipTransferOptions` | Default | Effect |
| --- | --- | --- |
| `Timeout` | 30 s | How long to wait for the final report after the REFER is accepted. |
| `UseTelUri` | false | Sends a number as a `tel:` URI. |
| `SendReferredBy` | true | Adds `Referred-By` (RFC 3892). |
| `ReferredBy` | null | The `Referred-By` address to send instead of this side's identity. |
| `NoSubscription` | false | Asks for no progress reports (RFC 4488). |
| `HangUpWait` | 2 s | How long a successful transfer waits for the peer's BYE. |
| `Decorate` | null | Adds headers to the REFER, such as a `Diversion` a provider requires. |

## Attended Transfer

An attended transfer joins two of your calls: you talk to the target first on a second call, then connect the two remote parties and leave. `TransferAsync(SipAudioCall replaceWith)` sends the REFER on the first call with `Replaces` naming the second call's dialog (RFC 3891):

```csharp
using HPD.Audio.Sip;

public static class Consult
{
    public static async Task<bool> HandOverAsync(SipEndpoint sip, SipAudioCall customer, CancellationToken ct)
    {
        await customer.HoldAsync(ct);
        SipAudioCall agent = await sip.PlaceCallAsync(new SipDialRequest { To = "sip:agent@pbx.example.com" }, ct);
        await agent.WaitForConnectedAsync(ct);

        // Introduce the customer to the agent here, then connect them.
        SipTransferOutcome outcome = await customer.TransferAsync(agent, cancellationToken: ct);
        if (!outcome.Transferred)
        {
            await agent.HangUpAsync();
            await customer.ResumeAsync(ct);
        }

        return outcome.Transferred;
    }
}
```

Both calls must be connected. On success both end with `Transferred`; on any other outcome both go on.

## When The Peer Transfers A Call To You

A PBX or provider transfers your call by sending you a REFER. `SipEndpointOptions.TransferRequested` decides; without it, every REFER is refused with 603 Decline:

```csharp
using HPD.Audio.Sip;

public static class AcceptTransfers
{
    public static SipEndpointOptions Apply(SipEndpointOptions options) => options with
    {
        TransferRequested = (request, ct) =>
        {
            Console.WriteLine($"{request.Call.Id}: transfer to {request.Target} by {request.ReferredBy}");
            return ValueTask.FromResult(request.Target.Host == "pbx.example.com");
        }
    };
}
```

Accepting answers 202 and places a new outbound call to the target through the same trunk. That call runs in your handler like any outbound call, with `Info.TransferredFrom` set to the original call. The endpoint reports its progress to the peer by NOTIFY (100 Trying, 180, 183, then the final status), and once it connects the original call ends with `Transferred`. When the new call fails, the original goes on. The hook has `DecisionTimeout`; when it is late or throws, the REFER gets 500. A second REFER on a call whose transfer is running gets 491.

An INVITE with `Replaces` for one of your calls, the other half of an attended transfer done by the far end, is answered at once without running `IncomingCall`. The new call has `Info.Replaces` set to the old one, and the old call ends with `Transferred` once the new one connects.

## Pitfalls

### Rejected From A Provider

Many trunks turn transfers off by default or do not support REFER at all; the outcome is `Rejected` with the provider's status. [SIP Trunk Providers](/guides/sip-trunk-providers) lists what each provider documents.

### The Call Ends During A Transfer

A peer that hangs up as soon as it accepts the REFER ends the call before the report arrives. The outcome is `CallEnded`, unless the report arrives within 1 s, in which case it wins.

### Hold Fails With InvalidState

The call is not connected yet, or has ended. Hold an incoming call after `AnswerAsync`, and an outbound call after `WaitForConnectedAsync`.

## Next

- [Answer SIP Calls](/guides/sip-calls): the endpoint, trunks, and the decision hook.
- [Place SIP Calls](/guides/sip-outbound-calls): dialing the second leg of an attended transfer.
- [SipAudioCall](/reference/sip-audio-call): every member of the call.
- [Bridge Calls](/guides/bridge-calls): connecting two calls inside your server instead of transferring.
