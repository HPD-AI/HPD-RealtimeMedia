# SIP Signaling And STUN

On 2026-11-29 HPD-RealtimeMedia added a SIP signaling stack (`HPD-Media.Sip`) and moved the STUN codec into a package of its own (`HPD-Media.Stun`), which ICE, TURN, and SIP now share. This entry lists what changed, what was added, and how to move code across. It is for developers upgrading code written against the [DTMF, SIP Media, And SDES](/changelog/2026-11-28-dtmf-sip-media-and-sdes) release.

## Why It Changed

**SIP signaling was left to each app.** `HPD-Audio.Sip` negotiates SDP and runs the media of a SIP call, but registering with a PBX, placing and answering INVITEs, authenticating, and keeping a trunk healthy needed a SIP stack from elsewhere. `HPD-Media.Sip` is that stack: messages, UDP, TCP, and TLS transports, RFC 3263 DNS, transactions, dialogs, INVITE sessions with offer/answer over opaque bodies, digest authentication in both directions, registration, and OPTIONS. It knows nothing about audio, so it pairs with `SipSdpNegotiator` or any other description handler.

**Two protocols needed one STUN codec.** STUN lived inside `HPD-Media.WebRTC`, written for ICE. SIP answers STUN Binding requests on its UDP ports and sends them as RFC 5626 keep-alives, and must not depend on WebRTC. The codec moved to `HPD-Media.Stun`, gained a general reader and writer, and is used by both.

## Breaking Changes

| Before | After |
| --- | --- |
| `StunBindingMessage`, `StunSaslPrep`, and `StunTransactionId` in `HPD.Media.WebRTC` (package `HPD-Media.WebRTC`) | The same names in `HPD.Media.Stun` (package `HPD-Media.Stun`), which `HPD-Media.WebRTC` references. |
| `IceStunMessageClass` | `StunMessageClass`, with the same values. `IceStunMessageView.Class` is a `StunMessageClass`. |
| `IceStunMessage.BindingMethod` | `StunMessage.BindingMethod`. |
| `StunBindingMessage.HeaderLength` and `StunBindingMessage.TransactionIdLength` | `StunMessage.HeaderLength` and `StunMessage.TransactionIdLength`. |
| `StunBindingMessage.CreateLongTermCredentialKey` | `StunMessage.CreateLongTermCredentialKey`. |

`StunBindingMessage` keeps `CreateTransactionId`, `TryWriteBindingRequest`, `TryParseBindingRequest`, `TryWriteBindingSuccessResponse`, `TryWriteBindingSuccessResponseForRequest`, and `TryParseBindingSuccessResponse` with the same signatures. ICE, TURN, and WebRTC calls behave as before.

## Added

| Added | Package | What it does |
| --- | --- | --- |
| `SipStack`, `SipStackOptions`, `SipLimits`, `SipListenerOptions`, `SipListener`, `SipTransportProtocol`, `SipTlsServerOptions`, `SipTlsClientOptions`, `SipTimerOptions` | `HPD-Media.Sip` | A SIP user agent over UDP, TCP, and TLS, with connection reuse, keep-alives, STUN on the SIP port, resource limits, and per-source rate limits. See [SipStack](/reference/sip-stack). |
| `SipIncomingRequest`, `SipRequestHandler`, `SipOutgoingRequest`, `SipSendOptions` | `HPD-Media.Sip` | Out-of-dialog requests in both directions. |
| `SipInviteSession`, `ISipSessionDescriptionHandler`, `SipInviteOptions`, `SipUasOptions`, `SipIncomingInvite`, `SipSessionEvent`, `SipSessionTermination`, `SipModifyOptions` and their result types | `HPD-Media.Sip` | INVITE sessions with offer/answer over opaque bodies, forking, CANCEL, re-INVITE and UPDATE, glare, reliable provisional responses, session timers, and REFER. See [SipInviteSession](/reference/sip-invite-session). |
| `SipRegistration`, `SipRegistrationOptions`, `SipContactRewrite`, `SipKeepAliveMode`, `SipOptionsPinger`, `SipOptionsPingerOptions`, `SipPeerHealth` | `HPD-Media.Sip` | Registration with refresh, backoff, NAT Contact rewrite, and RFC 5626 outbound; peer health by OPTIONS. See [SIP Registration](/reference/sip-registration). |
| `ISipResolver`, `SipDnsResolver`, `SipDnsResolverOptions`, `SipTarget`, `SipResolveRequest` | `HPD-Media.Sip` | RFC 3263 server location with NAPTR, SRV, and A/AAAA, caching, and failover. See [SIP DNS](/reference/sip-dns). |
| `SipCredentials`, `SipDigestServer`, `SipDigestServerOptions`, `SipInboundAuthenticationOptions` and the verification types | `HPD-Media.Sip` | Digest authentication with MD5, SHA-256, and SHA-512-256, client and server. See [SIP Digest](/reference/sip-digest). |
| `SipMessageParser`, `SipMessageWriter`, `SipRequest`, `SipResponse`, `SipUri`, `SipNameAddress`, `SipHeaders` and the typed header values | `HPD-Media.Sip` | SIP messages, verified against the RFC 4475 and RFC 5118 torture tests. |
| `SipTraceEntry`, `SipRedaction`, `SipStackStatistics` | `HPD-Media.Sip` | A message trace that hides credentials and SDES keys by default, and counters. |
| `SipTelemetry.CreateEmitters`, `SipTelemetryEmitters`, and six samples with their enums | `HPD-Media.Diagnostics` | Telemetry for transaction timeouts, rejected messages, transport failures, authentication, retransmissions, and session ends. |
| `StunMessage`, `StunMessageWriter`, `StunMessageHeader`, `StunAttributeType` | `HPD-Media.Stun` | STUN framing, attributes, XOR-MAPPED-ADDRESS, MESSAGE-INTEGRITY, FINGERPRINT, and ERROR-CODE, verified against the RFC 5769 vectors. |

`HPD-Media.Sip` references `HPD-Buffers`, `HPD-Media.Diagnostics`, and `HPD-Media.Stun`; nothing references it, so add it when you need it:

```bash
dotnet add package HPD-Media.Sip
```

## Move Code Across

**Code that uses the STUN types.** Replace `using HPD.Media.WebRTC;` with `using HPD.Media.Stun;` for them, rename `IceStunMessageClass` to `StunMessageClass`, and take the constants and the long-term key from `StunMessage`. A project that references `HPD-Media.WebRTC` gets `HPD-Media.Stun` with it; a project that needs only STUN references `HPD-Media.Stun` alone.

```csharp
using HPD.Media.Stun;

public static class StunUpgrade
{
    public static byte[] CreateBindingRequest(out byte[] transactionId)
    {
        transactionId = new byte[StunMessage.TransactionIdLength];
        StunBindingMessage.CreateTransactionId(transactionId);
        byte[] request = new byte[StunMessage.HeaderLength];
        StunBindingMessage.TryWriteBindingRequest(request, transactionId, out _);
        return request;
    }

    public static byte[] CreateKey(string userName, string realm, string password) =>
        StunMessage.CreateLongTermCredentialKey(userName, realm, password);
}
```

**SIP signaling from another stack.** Keep `SipSdpNegotiator` and `SipRtpMedia` for the media. Put the negotiator behind an `ISipSessionDescriptionHandler` and let `SipInviteSession` carry its offers and answers.

## Next

- [SipStack](/reference/sip-stack): start a stack and send the first request.
- [SipInviteSession](/reference/sip-invite-session): place and answer calls.
- [SIP Registration](/reference/sip-registration): register with a PBX or trunk.
- [Changelog](/changelog/): every release.
