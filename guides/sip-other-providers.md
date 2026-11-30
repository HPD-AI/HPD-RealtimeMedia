# Other SIP Providers

This guide configures a trunk by hand for SIP providers without a preset: Plivo, Vonage, Bandwidth, and SignalWire. It lists what each provider's own documentation states, linked, and marks what it leaves open. It is for developers connecting a SIP endpoint to one of these accounts; Twilio and Telnyx have [presets](/guides/sip-trunk-providers).

## When To Use This

Read the section for your provider before you fill in the trunk's keys. These facts were read from the providers' documentation on 2026-11-29. Provider behavior changes; when your provider's console or documentation disagrees with this page, follow the provider.

::: warning
No call through any of these providers has been verified. The endpoint's handling of each behavior below is covered by the test suite against scripted SIP peers, not by calls through the providers' networks.
:::

## Configure A Trunk By Hand

A trunk without a preset takes its parts from the keys you set: an outbound part with `Address`, an inbound part with any inbound key, and a registration with `Registrar`. This Vonage trunk sends calls with digest credentials and accepts calls from its addresses:

```json
{
  "Sip": {
    "Trunks": [
      {
        "Name": "vonage",
        "Address": "example.sip-us.vonage.com",
        "UserName": "acme",
        "Numbers": [ "+15551230000" ],
        "MaxCallsPerSecond": 3,
        "AllowedSources": [ "198.51.100.0/28" ]
      }
    ]
  }
}
```

The address range here is a placeholder: list the ranges your provider publishes. [Configuration Schema](/reference/configuration-schema) lists every trunk key.

## Summary

| Provider | Outbound address | Authenticates you | Authenticates itself to you | Number format | REFER |
| --- | --- | --- | --- | --- | --- |
| Plivo Zentrunk | `{id}.zt.plivo.com` | IP ACL or credentials | Can send digest per origination URI | Not stated | To its own domain only |
| Vonage | `{domain}.sip-{us,eu,ap}.vonage.com` | Digest or IP ACL | Not stated | Not stated | Not supported |
| Bandwidth | Per-account SBC pairs | Not stated | By address (cannot answer a 401) | `+E164` | Undocumented on standard trunks |
| SignalWire | Not stated | Not stated | Not stated | Not stated | Not stated |

## Plivo Zentrunk

Source: [Plivo SIP trunking](https://docs.plivo.com/docs/sip-trunking).

- **Outbound.** Send to `{id}.zt.plivo.com`. Plivo authorizes by IP ACL or credentials and does not support REGISTER.
- **Inbound.** Plivo can send digest credentials to you per origination URI, so `SipInboundTrunk.Authentication` works with it.
- **Codecs.** PCMU and PCMA.
- **Transfers.** REFER only to Plivo's own domain, and the NOTIFY must be answered (the stack answers it).
- **Limits.** One call per second per trunk; calls above it are rejected, not queued. Set `MaxCallsPerSecond` to 1.
- **Not supported.** PRACK and INFO. Do not rely on SIP INFO digits; the endpoint's reliable 183 falls back to an unreliable one when the caller does not support `100rel`.

## Vonage

Source: [Vonage SIP](https://developer.vonage.com/en/sip).

- **Outbound.** Send to `{domain}.sip-us.vonage.com`, `.sip-eu.`, or `.sip-ap.`. Vonage authorizes by digest or IP ACL.
- **Encryption.** AES_CM_128_HMAC_SHA1_80 only. With encryption on, set `Media:CryptoSuites` to `[ "AesCm128HmacSha1_80" ]`.
- **DTMF.** RFC 4733.
- **Session timers.** Supported.
- **Transfers.** No REFER. Connect calls inside your server with [`AudioBridge`](/guides/bridge-calls) instead.
- **Limits.** Three calls per second, with 503 above it. Set `MaxCallsPerSecond` to 3.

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

- **Encryption.** TLS and SRTP are on by default, and encryption can be set to required, optional, or forbidden. With the default, use TLS signaling and `Media:Encryption` set to `Required`, or set SignalWire's encryption to forbidden for plain RTP.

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

- [SIP Trunk Providers](/guides/sip-trunk-providers): presets for Twilio and Telnyx.
- [Place SIP Calls](/guides/sip-outbound-calls): dialing, caller ID, and outcomes.
- [SRTP With SDES](/guides/srtp-sdes): the keys behind media encryption.
