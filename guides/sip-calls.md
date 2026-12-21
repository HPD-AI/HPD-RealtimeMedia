# Answer SIP Calls

This guide answers calls that arrive over SIP, from a trunk provider, a PBX, or a softphone, and runs them in the same handler as every other call. It is for developers who connect a server to the phone network through SIP instead of a carrier's media WebSocket.

## When To Use This

Use a SIP endpoint when your provider or PBX speaks SIP to you: an Elastic SIP trunk, a Telnyx or Plivo connection, an Asterisk or FreeSWITCH dial plan, or a desk phone. The endpoint is a SIP user agent. It listens on UDP, TCP, or TLS, checks each incoming INVITE against your trunks, and admits answered calls into your handler as `SipCall`s, which are `Call`s like any other. [Choose A Route](/guides/choose-a-route) compares SIP with a carrier's media stream.

`AddSip` adds an endpoint from configuration, on the generic host or in ASP.NET Core. Both packages bring it:

```bash
dotnet add package HPD-RealtimeMedia.Hosting
```

[Answer A SIP Trunk](/getting-started/answer-a-sip-trunk) builds a complete service. This guide covers the configuration in more depth.

## Answer Every Call

A handler that echoes the caller and prints each key, for any call the endpoint admits:

```csharp
using HPD.Calls;
using HPD.Audio.Primitives;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddCalls(async (Call call, CancellationToken ct) =>
{
    Console.WriteLine($"Call from {call.From} to {call.To} via {call.Route}");
    _ = Task.Run(async () =>
    {
        await foreach (DtmfEvent dtmf in call.Dtmf.ReadAsync(ct))
            Console.WriteLine($"Key {DtmfDigits.ToChar(dtmf.Digit)} ({dtmf.Source})");
    }, ct);

    await foreach (AudioFrame frame in call.Audio.ReadAsync())
        call.Audio.Outbound.TryWrite(frame);

    Console.WriteLine($"Call ended: {call.End} {call.Failure}");
})
.AddSip(builder.Configuration.GetSection("Sip"));
builder.Build().Run();
```

With this configuration it takes calls from any source on loopback, which suits a softphone on the same machine:

```json
{
  "Sip": {
    "Listen": "127.0.0.1:5060",
    "AcceptCallsWithoutTrunk": true,
    "Media": { "BindAddress": "127.0.0.1" }
  }
}
```

Dial `sip:echo@127.0.0.1`. The call connects with PCMU or PCMA, you hear yourself, and each key prints once, whether the phone sends it as an RFC 4733 event or in a SIP INFO request (`DtmfSource.SipInfo`). `Transports` defaults to UDP and TCP on the `Listen` port.

The endpoint answers with 200 OK and the handler starts once the ACK arrives, so the call is connected in the handler. At shutdown the endpoint refuses new INVITEs with 503 and ends its calls with `CallEnd.HostStopped`. `AcceptCallsWithoutTrunk` on an address other than loopback logs `SipOpenToAnyCaller` at startup: anyone who reaches the port can call.

## Configure A Trunk

Without `AcceptCallsWithoutTrunk`, an INVITE must match a trunk or it is refused: `403 Forbidden` when its source matches no trunk, `404 Not Found` when a trunk accepts the source but not the called number. A trunk's inbound keys say who may call:

```json
{
  "Sip": {
    "Listen": "0.0.0.0:5060",
    "PublicAddress": "203.0.113.10",
    "Media": { "Ports": "10000-20000" },
    "Trunks": [
      {
        "Name": "provider",
        "AllowedSources": [ "198.51.100.0/30", "198.51.100.8/30" ],
        "InboundNumbers": [ "+15551230000" ]
      },
      {
        "Name": "office-pbx",
        "Authentication": { "UserName": "pbx" }
      }
    ]
  }
}
```

The `office-pbx` password goes in `Sip:Trunks:1:Authentication:Password`, from an environment variable or a secret store.

A trunk trusts sources (`AllowedSources`), digest authentication (`Authentication`), or both; with both, a call must pass both. Most providers send from published address ranges and cannot answer a challenge, so allow every range they list; for Twilio and Telnyx, a [preset](/guides/sip-trunk-providers) lists them. With `Authentication`, the endpoint answers an INVITE without credentials with `401` and `WWW-Authenticate`, a stale nonce with `stale=true`, and wrong credentials with `403`. A source that keeps failing is limited (`AuthenticationLimits`: 32 failures within 30 s by default) and gets `403` without a challenge.

When several trunks could match, the most specific wins: the longest matching source prefix, then a trunk that lists the called number over one that accepts any number. Two trunks that can match the same call with neither more specific are a configuration error that stops the app at startup. Numbers compare by digits, so `+15551230000`, `15551230000`, and `tel:+1-555-123-0000` match; [SIP Trunks](/reference/sip-trunks#numbers) covers national numbers and `DefaultCountryCode`.

`PublicAddress` is the server's public IP address. It goes into SIP signaling and into the SDP, the address the provider sends RTP to. `Media.Ports` fixes the UDP range for audio. [Deploy A Phone Service](/guides/deploy-a-phone-service) covers NAT, ports, and TLS.

A trunk can also place calls: see [Place SIP Calls](/guides/sip-outbound-calls). [Configuration Schema](/reference/configuration-schema) lists every trunk key.

## Decide Each Call

To refuse, redirect, or ring a call before it is answered, set `IncomingCall` in the `configure` callback of `AddSip`. [Ring And Answer SIP Calls](/guides/sip-ring-and-answer) covers the hook, ringing, and early media.

## The Call's Audio

Both audio endpoints exist from the moment the call is created, in the decoding format of the first configured codec: 8000 Hz mono for G.711. They stay the same through hold, renegotiation, and a codec at another rate, which is resampled at the call's edge.

The media timeout is on for SIP calls: with no RTP for 30 s at the start or 15 s later, the call ends with BYE `Reason: Q.850;cause=102` and fails with `media_timeout`. It is suspended while either side holds the call. The circuit breaker (RFC 8083) is on too, and arms on the first RTCP report about the call's audio, because many SIP endpoints send no RTCP: when it stops the media, the call ends with BYE `Reason: Q.850;cause=42` and fails with `media_congested`. See [Feedback And Congestion Control](/guides/feedback-and-congestion-control#the-circuit-breaker).

## Options

| Key under `Sip` | Default | Effect |
| --- | --- | --- |
| `Name` | `sip` | The endpoint's name in logs, metrics, and health checks; distinct per `AddSip`. |
| `Listen` | `0.0.0.0:5060` | The address and port the listeners bind. |
| `Transports` | `Udp`, `Tcp` | `Udp`, `Tcp`, `Tls`; TLS needs `Tls` and listens on 5061 when `Listen` is on 5060. |
| `PublicAddress` | none | The one public IP address or host name for signaling and media. |
| `AcceptCallsWithoutTrunk` | `false` | Accepts calls that match no trunk instead of answering 403 or 404. |
| `RingingTimeout` | `00:01:00` | How long an incoming call rings and an outbound call waits for the answer. |
| `MaxCallDuration` | none | The longest call; a trunk's own `Media:MaxCallDuration` wins. |
| `DecisionTimeout` | `00:00:10` | How long the incoming-call and transfer hooks may take. |
| `Media` | PCMU, then PCMA | The media of calls without a trunk, and of trunks without their own `Media`. |
| `Trunks` | none | Providers and PBXs; see [SIP Trunks](/reference/sip-trunks). |

## Pitfalls

### Audio Goes One Way, Or Not At All

The provider sends RTP to the address in your SDP. Behind a NAT, set `PublicAddress` and forward the port range. The endpoint logs `SipNoPublicAddress` or `SipPrivateAdvertisedAddress` at startup when it sees the problem. Symmetric RTP latching (on by default) fixes the other direction, a peer whose own signaled address is wrong.

### Every Call Gets 403

The call's source matches no trunk. Check the address the INVITE comes from against `AllowedSources`; a provider that sends from several regions needs every range. Refusals are logged at Debug with the status code.

### Every Call Gets 503

The host is at `MaxCalls`, the trunk at its `MaxConcurrentCalls`, or no RTP port is free in `Media:Ports`. A 503 carries `Retry-After: 5`, so providers fail over to your next server.

## Next

- [Ring And Answer SIP Calls](/guides/sip-ring-and-answer): decide each call, ring, and early media.
- [Place SIP Calls](/guides/sip-outbound-calls): dial through a trunk and read the outcome.
- [SIP Trunk Providers](/guides/sip-trunk-providers): presets and what each provider expects.
- [SipEndpoint](/reference/sip-endpoint): every option and member.
