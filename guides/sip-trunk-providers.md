# SIP Trunk Providers

This guide configures a `SipTrunk` for the common SIP trunking providers: Twilio Elastic SIP Trunking, Telnyx, Plivo, Vonage, Bandwidth, and SignalWire. It is for developers connecting `SipEndpoint` to a provider account. It lists what each provider's own documentation states, linked, and marks what the documentation leaves open.

## When To Use This

Read the section for your provider before you fill in `SipInboundTrunk` and `SipOutboundTrunk`. Provider behavior changes; when your provider's console or documentation disagrees with this page, follow the provider.

::: warning
No call through any of these providers has been verified. The endpoint's handling of each behavior below is covered by the test suite against scripted SIP peers, not by calls through the providers' networks.
:::

## Summary

| Provider | Outbound address | Authenticates you | Authenticates itself to you | Number format | REFER |
| --- | --- | --- | --- | --- | --- |
| Twilio Elastic SIP Trunking | `{name}.pstn.twilio.com` | Not stated | Not stated | `+E164` | Off by default, per trunk |
| Telnyx | Regional hosts | Credential (REGISTER), IP, FQDN, or token connections | Not stated | E.164 without `+` by default | Must be enabled |
| Plivo Zentrunk | `{id}.zt.plivo.com` | IP ACL or credentials | Can send digest per origination URI | Not stated | To its own domain only |
| Vonage | `{domain}.sip-{us,eu,ap}.vonage.com` | Digest or IP ACL | Not stated | Not stated | Not supported |
| Bandwidth | Per-account SBC pairs | Not stated | By address (cannot answer a 401) | `+E164` | Undocumented on standard trunks |
| SignalWire | Not stated | Not stated | Not stated | Not stated | Not stated |

## Twilio Elastic SIP Trunking

Sources: [SIP Trunking](https://www.twilio.com/docs/sip-trunking), [IP addresses](https://www.twilio.com/docs/sip-trunking/ip-addresses), [troubleshooting](https://www.twilio.com/docs/sip-trunking/troubleshooting), [call transfer](https://www.twilio.com/docs/sip-trunking/call-transfer), [codecs](https://www.twilio.com/docs/sip-trunking/codecs), [scale and limits](https://www.twilio.com/docs/sip-trunking/scale-and-limits).

- **Outbound (termination).** Send to `{name}.pstn.twilio.com` (per-edge variants exist) on 5060 over UDP or TCP, or 5061 over TLS 1.2 or later. With TLS, send to the host name and do not use `sips:`. Set `Transport = SipTransportProtocol.Tls` and keep `Address` the host name.
- **Request-URI.** It must be `sip:+E164@{name}.pstn.twilio.com`, or Twilio drops the request. Keep `NumberFormat` at `E164WithPlus`.
- **Caller ID.** It must be a number you own or have verified; others get 403. List them in `Numbers`.
- **Codecs.** PCMU and PCMA, the defaults of `RealtimeMediaDefaults.Sip`.
- **Encryption.** Secure Trunking turns on TLS and SRTP together (AES_CM_128 with an 80- or 32-bit tag, no MKI); with it on, unencrypted calls are rejected. Use `Encryption = SipMediaEncryption.Required` with TLS signaling.
- **Session timers.** Twilio does not use them: it strips `timer` from `Supported` and answers 422 when `Session-Expires` is too high, which the endpoint retries.
- **Transfers.** REFER is off by default and enabled per trunk; transfer to the PSTN is a separate setting. Progress arrives as NOTIFY 100, then 200.
- **Redirects.** Twilio follows one 3xx per call.
- **Limits.** One call per second by default; above it Twilio answers `503 Trunk CPS limit exceeded`. Set `MaxCallsPerSecond = 1`.
- **Inbound (origination).** Allow the addresses Twilio publishes on its [IP addresses](https://www.twilio.com/docs/sip-trunking/ip-addresses) page in `AllowedSources`. Twilio fails over to your next origination URI after 4 s, or on any final response except 2xx, 400, 404, 405, 410, 416, 482, 484, 486, and 6xx, so the endpoint's 503 for a full host moves the call on. Every call carries a `Diversion` header. Keep OPTIONS pings to Twilio no more frequent than every 10 to 15 s.

```csharp
using HPD.Audio.Sip;
using HPD.Media.Sip;

public static class TwilioTrunk
{
    public static SipTrunk Create(IReadOnlyList<SipAddressRange> twilioRanges) => new()
    {
        Name = "twilio",
        Inbound = new SipInboundTrunk { AllowedSources = twilioRanges, Numbers = ["+15551230000"] },
        Outbound = new SipOutboundTrunk
        {
            Address = "example.pstn.twilio.com",
            Transport = SipTransportProtocol.Tls,
            Numbers = ["+15551230000"],
            MaxCallsPerSecond = 1
        },
        Media = new SipAudioCallOptions { Encryption = SipMediaEncryption.Required }
    };
}
```

## Telnyx

Sources: [sip.telnyx.com](https://sip.telnyx.com), [Telnyx developer documentation](https://developers.telnyx.com).

- **Connections.** Credential connections register (`SipTrunkRegistration`); IP, FQDN, and token connections do not. Hosts are regional and published with SRV and NAPTR records, so leaving `Transport` null lets RFC 3263 pick.
- **Numbers.** Telnyx sends and expects numbers without `+` by default (configurable). Set `NumberFormat = SipNumberFormat.E164`. Inbound numbers without `+` already match E.164 numbers in `Numbers`.
- **Codecs.** The default order is G.722, G.711 µ-law, G.711 A-law. The library has no G.722 codec; calls negotiate PCMU or PCMA.
- **DTMF.** RFC 2833 by default, with INFO and in-band as options. The endpoint receives INFO digits (`ReceiveInfoDtmf`) and in-band digits with `DetectInBandDtmf`.
- **Encryption.** `encrypted_media` works only with TLS.
- **Headers.** Compact headers are on by default; the stack parses them.
- **Transfers.** REFER must be enabled (otherwise `405` with `D42`) and needs a `Diversion` header. Add it with `SipTransferOptions.Decorate`.
- **Failover and capacity.** Telnyx fails over on 408, 480, 503, and 504. Its capacity rejections are 403 with `D1` to `D24` and 486 with `D5` or `D56`; the endpoint reports those as `unreachable`, not `declined` or `remote_busy`.

## Plivo Zentrunk

Source: [Plivo SIP trunking](https://docs.plivo.com/docs/sip-trunking).

- **Outbound.** Send to `{id}.zt.plivo.com`. Plivo authorizes by IP ACL or credentials and does not support REGISTER.
- **Inbound.** Plivo can send digest credentials to you per origination URI, so `SipInboundTrunk.Authentication` works with it.
- **Codecs.** PCMU and PCMA.
- **Transfers.** REFER only to Plivo's own domain, and the NOTIFY must be answered (the stack answers it).
- **Limits.** One call per second per trunk; calls above it are rejected, not queued. Set `MaxCallsPerSecond = 1`.
- **Not supported.** PRACK and INFO. Do not rely on SIP INFO digits; the endpoint's reliable 183 falls back to an unreliable one when the caller does not support `100rel`.

## Vonage

Source: [Vonage SIP](https://developer.vonage.com/en/sip).

- **Outbound.** Send to `{domain}.sip-us.vonage.com`, `.sip-eu.`, or `.sip-ap.`. Vonage authorizes by digest or IP ACL.
- **Encryption.** AES_CM_128_HMAC_SHA1_80 only. With encryption on, set `CryptoSuites = [SdesCryptoSuite.AesCm128HmacSha1_80]`.
- **DTMF.** RFC 4733.
- **Session timers.** Supported.
- **Transfers.** No REFER. Connect calls inside your server with [`AudioBridge`](/guides/bridge-calls) instead.
- **Limits.** Three calls per second, with 503 above it. Set `MaxCallsPerSecond = 3`.

## Bandwidth

Source: [Bandwidth support](https://www.bandwidth.com/support).

- **Addresses.** Each account has its own pair of SBCs; allow both in `AllowedSources` and send to them.
- **Transport.** Classic trunks take UDP only, with a 1350-byte message limit.
- **Authentication.** No REGISTER, and Bandwidth cannot answer a 401: authorize it by address, never with `Authentication`.
- **Numbers.** E.164 with `+`, the default `NumberFormat`.
- **Capacity.** At its concurrency limit Bandwidth answers 503 or 486. A 486 without a marker reads as `remote_busy`; keep `MaxConcurrentCalls` below your account's limit.
- **Transfers.** REFER is undocumented on standard trunks.

## SignalWire

Source: [SignalWire SIP trunking](https://signalwire.com/docs/platform/voice/sip/trunking).

- **Encryption.** TLS and SRTP are on by default, and encryption can be set to required, optional, or forbidden. With the default, use TLS signaling and `Encryption = SipMediaEncryption.Required`, or set SignalWire's encryption to forbidden for plain RTP.

## What The Documentation Leaves Open

These are not confirmed in the providers' documentation:

- **SRTP key exchange.** Where a provider offers SRTP, this page assumes SDES (`a=crypto`) with `RTP/SAVP`, the only keying `SipAudioCall` supports. Unconfirmed.
- **DTMF payload numbers.** The endpoint offers telephone-event on 101 and accepts the peer's number, so any number works. Which numbers each provider uses is unconfirmed.
- **Q.850 Reason headers.** The endpoint prefers a Q.850 cause in a `Reason` header over the status code when a response carries one. Whether these providers send one is unconfirmed.
- **Header limits.** Limits on the number or size of `X-` headers are unconfirmed.

## Pitfalls

### Calls Arrive From An Address You Did Not List

Providers send from several regions and edges. A missing range gets 403 for every call from it, and the provider may not fail over on 403. Allow every published range.

### Digest Configured For A Provider That Cannot Answer It

A trunk with `Authentication` challenges every call. A provider that cannot answer a 401, such as Bandwidth, never gets through. Authorize such providers with `AllowedSources`.

## Next

- [Answer SIP Calls](/guides/sip-calls): incoming calls and the decision hook.
- [Place SIP Calls](/guides/sip-outbound-calls): dialing, caller ID, and outcomes.
- [SIP Trunks](/reference/sip-trunks): every trunk option.
- [SRTP With SDES](/guides/srtp-sdes): the keys behind `SipMediaEncryption`.
