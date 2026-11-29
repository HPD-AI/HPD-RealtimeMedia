# Answer SIP Calls

This guide answers phone calls that arrive over SIP, from a trunk provider, a PBX, or a softphone, with `SipEndpoint`, and runs them in the same `AudioCallHost` handler as every other call. It is for developers who connect a server to the phone network through SIP instead of a carrier's media WebSocket.

## When To Use This

Use `SipEndpoint` when your provider or PBX speaks SIP to you: an Elastic SIP trunk, a Telnyx or Plivo connection, an Asterisk or FreeSWITCH dial plan, or a desk phone. The endpoint is a SIP user agent. It listens on UDP, TCP, or TLS, decides each incoming INVITE, and admits answered calls into your host as `SipAudioCall`s, which are `AudioCall`s like any other. The handler reads `InboundAudio`, writes `OutboundAudio`, and reads DTMF exactly as it does for a browser call.

`SipEndpoint`, `SipAudioCall`, and the trunk types are in `HPD.Audio.Sip`. `HPD-RealtimeMedia` brings the package:

```bash
dotnet add package HPD-RealtimeMedia
```

For calls through a carrier's webhook and media WebSocket instead, see [Answer A Phone Call](/getting-started/answer-a-phone-call).

## Answer Every Call

This server answers every call on port 5060, plays the caller's audio back, and prints each key pressed. `AcceptCallsWithoutTrunk` lets any source call it, which suits a softphone on the same machine:

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Primitives;
using HPD.Audio.Sip;
using HPD.Media.Sip;
using HPD.RealtimeMedia;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    var sip = (SipAudioCall)call;
    Console.WriteLine($"Call from {sip.Info.CallerUri} to {sip.Info.CalledUri}");
    await call.WaitForConnectedAsync(ct);

    // Print the keys the caller presses while the audio loop echoes.
    _ = Task.Run(async () =>
    {
        await foreach (DtmfEvent dtmf in call.ReadDtmfAsync(ct))
        {
            Console.WriteLine($"Key {DtmfDigits.ToChar(dtmf.Digit)} ({dtmf.Source})");
        }
    }, ct);

    while (true)
    {
        AudioReadResult result = await call.InboundAudio!.ReadAsync();
        if (!result.HasFrame)
        {
            break;
        }

        await call.OutboundAudio!.WriteAsync(result.Frame, ct);
    }

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
});

await using var sip = new SipEndpoint(calls, new SipEndpointOptions
{
    Listeners =
    [
        new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Loopback, 5060) },
        new SipListenerOptions { Protocol = SipTransportProtocol.Tcp, EndPoint = new IPEndPoint(IPAddress.Loopback, 5060) }
    ],
    Calls = RealtimeMediaDefaults.Sip with { BindAddress = IPAddress.Loopback },
    AcceptCallsWithoutTrunk = true
});
await sip.StartAsync();

Console.WriteLine("Listening for SIP calls on port 5060. Press Enter to stop.");
Console.ReadLine();
```

Dial `sip:echo@127.0.0.1` from a softphone on the same machine. The listeners stay on loopback because `AcceptCallsWithoutTrunk` takes calls from any source; a server that listens on a public address configures trunks instead. The call connects with PCMU or PCMA, you hear yourself, and each key prints once, whether the phone sends it as an RFC 4733 event or in a SIP INFO request (`DtmfSource.SipInfo`).

With the default `IncomingCall` hook (none), the endpoint admits the call into the host and sends 200 OK without waiting, so the handler can see the call before it is connected. Wait with `WaitForConnectedAsync` before you rely on audio. Disposing the endpoint ends its calls with `AudioCallEnd.HostStopped` and refuses new INVITEs with 503.

## Configure A Trunk

Without `AcceptCallsWithoutTrunk`, an INVITE must match a trunk or it is refused: `403 Forbidden` when its source matches no trunk, `404 Not Found` when a trunk accepts the source but not the called number. A trunk says who may call (`SipInboundTrunk`) and how your calls go out (`SipOutboundTrunk`, see [Place SIP Calls](/guides/sip-outbound-calls)):

```csharp
using System.Net;
using HPD.Audio.Calls;
using HPD.Audio.Sip;
using HPD.Media.Sip;
using HPD.RealtimeMedia;

public static class TrunkSetup
{
    public static SipEndpoint Create(AudioCallHost calls) => new(calls, new SipEndpointOptions
    {
        Listeners = [new SipListenerOptions { Protocol = SipTransportProtocol.Udp, EndPoint = new IPEndPoint(IPAddress.Any, 5060) }],
        Calls = RealtimeMediaDefaults.Sip with { AdvertisedAddress = IPAddress.Parse("203.0.113.10") },
        Trunks =
        [
            new SipTrunk
            {
                Name = "provider",
                Inbound = new SipInboundTrunk
                {
                    // The provider's published signaling ranges.
                    AllowedSources = [SipAddressRange.Parse("198.51.100.0/30"), SipAddressRange.Parse("198.51.100.8/30")],
                    Numbers = ["+15551230000"]
                }
            },
            new SipTrunk
            {
                Name = "office-pbx",
                Inbound = new SipInboundTrunk
                {
                    // A PBX that answers a digest challenge.
                    Authentication = new SipCredentials { UserName = "pbx", Password = "secret" }
                }
            }
        ]
    });
}
```

A trunk trusts sources (`AllowedSources`), digest authentication (`Authentication`), or both; with both, a call must pass both. Most providers send from published address ranges and cannot answer a challenge, so allow every range they list. With `Authentication`, the endpoint answers an INVITE without credentials with `401` and `WWW-Authenticate`, a stale nonce with `stale=true`, and wrong credentials with `403`. A source that keeps failing is limited (`AuthenticationLimits`: 32 failures within 30 s by default) and gets `403` without a challenge.

When several trunks could match, the most specific wins: the longest matching source prefix, then a trunk that lists the called number over one that accepts any number. Two trunks that can match the same call with neither more specific are a configuration error, and the `SipEndpoint` constructor throws `ArgumentException`. Numbers compare by digits, so `+15551230000`, `15551230000`, and `tel:+1-555-123-0000` match; [SIP Trunks](/reference/sip-trunks#numbers) covers national numbers and `DefaultCountryCode`.

`AdvertisedAddress` is the address written into the SDP, the one the provider sends RTP to. Set it to your public address when the server sits behind a NAT that forwards the media ports; [Firewalls And Ports](/guides/firewalls-and-ports#sip-media-and-nat) covers the port range.

## Decide Each Call

`IncomingCall` runs for every INVITE that passed the trunk match, authentication, the caller filter, the capacity check, and the offer check. It sees the trunk, the numbers, the caller's identity, and the INVITE, and returns a `SipCallDecision`:

| Decision | What the caller gets | Handler runs |
| --- | --- | --- |
| `SipCallDecision.Answer` (the default) | 200 OK at once | Yes |
| `SipCallDecision.Ring` | 180 Ringing; the handler answers, refuses, redirects, or starts early media | Yes |
| `SipCallDecision.Reject(status, reasonPhrase)` | The final status, 486 Busy Here by default | No |
| `SipCallDecision.Redirect(target, status)` | A 3xx (302 by default) with `Contact: <target>` | No |

The hook has `DecisionTimeout` (10 s by default, at most 30 s). When it takes longer or throws, the INVITE is answered `500` and no call is admitted. Its token fires at the deadline, when the caller cancels, or when the endpoint stops.

This hook answers known callers, rings for everyone else, and refuses anonymous callers:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

public static class Screening
{
    public static SipEndpointOptions Apply(SipEndpointOptions options) => options with
    {
        IncomingCall = (incoming, ct) =>
        {
            if (incoming.Info.IsPrivate || incoming.CallerNumber is null)
            {
                return ValueTask.FromResult(SipCallDecision.Reject(603));
            }

            return ValueTask.FromResult(incoming.CallerNumber.Matches(SipPhoneNumber.Parse("+15557654321"))
                ? SipCallDecision.Answer
                : SipCallDecision.Ring);
        }
    };
}
```

Refusals are final responses sent before any call exists, and the endpoint replays them for 32 s to a provider that retries the same INVITE (the same Call-ID and From tag).

## Ring And Answer In The Handler

After a `Ring` decision the call reaches the handler in `Connecting`, with `Progress` `SipCallProgress.Ringing`. Cast it to `SipAudioCall` and choose:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Sip;

await using var calls = new AudioCallHost(async (call, ct) =>
{
    var sip = (SipAudioCall)call;
    if (sip.Direction == AudioCallDirection.Inbound && sip.State == AudioCallState.Connecting)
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

    await call.WaitForEndAsync(ct);
});
```

| Method | Sends | Then |
| --- | --- | --- |
| `AnswerAsync` | 200 OK with the answer to the caller's offer, or an offer when the INVITE had none | Completes when the ACK arrives and the call is `Connected`. |
| `StartEarlyMediaAsync` | 183 Session Progress with the answer, reliable (RFC 3262) when the caller supports `100rel` | Opens `OutboundAudio`; the call stays `Connecting` with `Progress` `EarlyMedia`. |
| `RejectAsync(statusCode, reasonPhrase)` | A final response, 300-699, 486 Busy Here by default | The call ends with `AudioCallEnd.Rejected`. |
| `RedirectAsync(target, statusCode)` | A 3xx, 302 by default, with `Contact: <target>` | The call ends with `AudioCallEnd.Rejected`. |

A call nobody answers within `RingingTimeout` (60 s by default) is refused with `480 Temporarily Unavailable` and fails with `no_answer`. A caller that hangs up while it rings sends CANCEL; the call ends with `RemoteHungUp` and the handler's token fires. While the call rings, the 180 is repeated every 150 s so proxies keep the transaction.

## The Call's Audio

Both audio endpoints exist from the moment the call is created, in the decoding format of the first configured codec: 8000 Hz mono for G.711. They stay the same through hold, renegotiation, and a codec at another rate, which is resampled at the call's edge. Audio you write before the call connects is dropped, unless you started early media.

The media timeout is on for SIP calls: with no RTP for 30 s at the start or 15 s later, the call ends with BYE `Reason: Q.850;cause=102` and fails with `media_timeout`. It is suspended while either side holds the call. Set `Inactivity = null` in the call options to turn it off.

## Options

| `SipEndpointOptions` | Type | Default | Effect |
| --- | --- | --- | --- |
| `Listeners` | `IReadOnlyList<SipListenerOptions>` | required | Addresses and transports to listen on; at least one. |
| `Trunks` | `IReadOnlyList<SipTrunk>` | empty | Providers and PBXs; see [SIP Trunks](/reference/sip-trunks). |
| `Calls` | `SipAudioCallOptions` | `new()` | Call options of calls without a trunk, and of trunks without `Media`. |
| `IncomingCall` | `Func<SipIncomingCall, CancellationToken, ValueTask<SipCallDecision>>?` | null (answer) | The decision hook. |
| `TransferRequested` | `Func<SipTransferRequest, CancellationToken, ValueTask<bool>>?` | null (refuse) | Whether to accept the peer's REFER; see [SIP Transfer And Hold](/guides/sip-transfer-and-hold). |
| `AcceptCallsWithoutTrunk` | `bool` | false | Accepts calls that match no trunk instead of answering 403 or 404. |
| `RingingTimeout` | `TimeSpan` | 60 s | How long an incoming call rings and an outbound call waits for the answer. |
| `MaxCallDuration` | `TimeSpan?` | null | The longest call; a trunk's own `Media.MaxCallDuration` wins. |
| `DecisionTimeout` | `TimeSpan` | 10 s | How long `IncomingCall` and `TransferRequested` may take; at most 30 s. |

[SipEndpoint](/reference/sip-endpoint) lists the rest: the digest realm and key, the authentication limits, and the stack settings.

## Pitfalls

### Audio Goes One Way, Or Not At All

The provider sends RTP to the address in your SDP. Behind a NAT, set `AdvertisedAddress` to the public address and forward the port range (`Ports`). Symmetric RTP latching (on by default) fixes the other direction, a peer whose own signaled address is wrong.

### Every Call Gets 403

The call's source matches no trunk. Check the address the INVITE comes from against `AllowedSources`; a provider that sends from several regions needs every range. `SipEndpoint.Statistics` counts digest challenges and failures.

### Every Call Gets 503

The host is at `MaxCalls`, the trunk at its `MaxConcurrentCalls`, or no RTP port pair is free in `Ports`. A 503 carries `Retry-After: 5`, so providers fail over to your next server.

### The Handler Writes Audio Too Early

Before `Connected`, frames are dropped. Await `WaitForConnectedAsync` first, or start early media on an incoming call.

## Next

- [Place SIP Calls](/guides/sip-outbound-calls): dial through a trunk and read the outcome.
- [SIP Transfer And Hold](/guides/sip-transfer-and-hold): hold, resume, and blind and attended transfer.
- [SIP Trunk Providers](/guides/sip-trunk-providers): what each provider expects.
- [SipEndpoint](/reference/sip-endpoint): every option and member.
