# Ring And Answer SIP Calls

This guide decides each incoming SIP call before it is answered, rings it, plays early media, and answers or refuses it from the handler. It is for developers who screen callers, play announcements before answering, or answer only after a check.

## When To Use This

By default the endpoint answers every call that matches a trunk, and the handler starts once the call is connected; see [Answer SIP Calls](/guides/sip-calls). Use the decision hook to refuse or redirect calls before any call exists. Use a `Ring` decision when the handler itself must answer, refuse, or play audio before answering.

## Decide Each Call

`IncomingCall` runs for every INVITE that passed the trunk match, authentication, the caller filter, the capacity check, and the offer check. It sees the trunk, the numbers, the caller's identity, and the INVITE, and returns a `SipCallDecision`. Set it in the `configure` callback of `AddSip`, which receives the options built from configuration:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddSip(builder.Configuration.GetSection("Sip"), options => options with
    {
        IncomingCall = (incoming, ct) =>
        {
            if (incoming.Info.IsPrivate || incoming.CallerNumber is null)
            {
                return ValueTask.FromResult(SipCallDecision.Reject(603));
            }

            return ValueTask.FromResult(incoming.CallerNumber.Matches(PhoneNumber.Parse("+15557654321"))
                ? SipCallDecision.Answer
                : SipCallDecision.Reject(486));
        }
    });
builder.Build().Run();
```

| Decision | What the caller gets | Handler runs |
| --- | --- | --- |
| `SipCallDecision.Answer` (the default) | 200 OK at once | Yes, once connected |
| `SipCallDecision.Ring` | 180 Ringing; the handler answers, refuses, redirects, or starts early media | Yes, at once; needs `HandlerStart = Admitted` |
| `SipCallDecision.Reject(status, reasonPhrase)` | The final status, 486 Busy Here by default | No |
| `SipCallDecision.Redirect(target, status)` | A 3xx (302 by default) with `Contact: <target>` | No |

`incoming.CallerNumber` and `incoming.CalledNumber` are `PhoneNumber`s, parsed from the INVITE; `Matches` compares them by digits. `incoming.Info` holds the rest: the caller's URI and display name, privacy, and the asserted identity of a trusted trunk.

The hook has `DecisionTimeout` (10 s by default, at most 30 s). When it takes longer or throws, the INVITE is answered `500` and no call is admitted; the endpoint logs `SipIncomingCallDecisionTimedOut` or `SipIncomingCallDecisionFailed`. Its token fires at the deadline, when the caller cancels, or when the endpoint stops.

Refusals are final responses sent before any call exists, and the endpoint replays them for 32 s to a provider that retries the same INVITE (the same Call-ID and From tag).

## Ring And Answer In The Handler

A ringing call is not connected yet, so the handler must start before connect. Set `HandlerStart` to `Admitted` in the `configure` callback of `AddAudioCalls`, and return `Ring` from the hook. The call then reaches the handler in `Connecting`, with `Progress` `SipCallProgress.Ringing`:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    if (call is SipAudioCall sip && sip.Direction == AudioCallDirection.Inbound && sip.State == AudioCallState.Connecting)
    {
        // An announcement before the answer: many trunks bill from the 200, not the 183.
        await sip.StartEarlyMediaAsync(ct);
        await Task.Delay(TimeSpan.FromSeconds(2), ct);

        if (DateTime.Now.Hour is < 8 or >= 18)
        {
            await sip.RejectAsync(480, cancellationToken: ct); // ends with AudioCallEnd.Rejected
            return;
        }

        await sip.AnswerAsync(ct); // returns once the ACK arrives
    }

    await call.WaitForConnectedAsync(ct);
    await call.WaitForEndAsync(ct);
},
options => options with { HandlerStart = AudioCallHandlerStart.Admitted })
.AddSip(builder.Configuration.GetSection("Sip"), options => options with
{
    IncomingCall = (incoming, ct) => ValueTask.FromResult(SipCallDecision.Ring)
});
builder.Build().Run();
```

With `HandlerStart` left at `Connected`, a `Ring` decision has nobody to answer the call: the INVITE is refused with `500` and the endpoint logs `SipRingNeedsAdmittedHandlerStart` at Error.

`Admitted` applies to every call of the host, on every route, so the handler waits with `WaitForConnectedAsync` before it relies on audio. An outbound call reaches it while it rings, and a call that fails before it connects makes `WaitForConnectedAsync` throw `AudioCallException` with the reason.

| Method of `SipAudioCall` | Sends | Then |
| --- | --- | --- |
| `AnswerAsync` | 200 OK with the answer to the caller's offer, or an offer when the INVITE had none | Completes when the ACK arrives and the call is `Connected`. |
| `StartEarlyMediaAsync` | 183 Session Progress with the answer, reliable (RFC 3262) when the caller supports `100rel` | Opens `OutboundAudio`; the call stays `Connecting` with `Progress` `EarlyMedia`. |
| `RejectAsync(statusCode, reasonPhrase)` | A final response, 300-699, 486 Busy Here by default | The call ends with `AudioCallEnd.Rejected`. |
| `RedirectAsync(target, statusCode)` | A 3xx, 302 by default, with `Contact: <target>` | The call ends with `AudioCallEnd.Rejected`. |

A call nobody answers within `RingingTimeout` (60 s by default) is refused with `480 Temporarily Unavailable` and fails with `no_answer`. A caller that hangs up while it rings sends CANCEL; the call ends with `RemoteHungUp` and the handler's token fires. While the call rings, the 180 is repeated every 150 s so proxies keep the transaction. `HangUpAsync` on an unanswered incoming call sends 603.

## Play Early Media

After `StartEarlyMediaAsync`, audio written to the call reaches the caller before the answer, for an announcement or a ringback tone of your own. [Play Audio](/guides/play-audio) plays a file or a tone:

```csharp
await sip.StartEarlyMediaAsync(ct);
await using (var announcement = new WavAudioSource("please-hold.wav"))
{
    await sip.PlayAsync(announcement, ct);
}

await sip.AnswerAsync(ct);
```

Audio written to a call that is neither connected nor in early media is dropped.

## Pitfalls

### Ring Decisions Answer 500

`HandlerStart` is `Connected`. Set it to `Admitted`, or return `Answer`.

### The Hook Times Out

Keep the hook short: it holds the INVITE. Look up callers in a cache, not a slow service, or return `Ring` and decide in the handler, where only `RingingTimeout` applies.

### Billing During Early Media

Many trunks bill from the 200, not the 183, but this is the provider's rule. Check your provider's terms before relying on it.

## Next

- [Answer SIP Calls](/guides/sip-calls): trunks, the endpoint's configuration, and its audio.
- [SIP Transfer And Hold](/guides/sip-transfer-and-hold): hold, resume, and transfer a connected call.
- [Call Identity](/guides/call-identity): `From`, `To`, and privacy on SIP calls.
