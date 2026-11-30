# SIP Trunk Providers

This guide connects a SIP endpoint to Twilio Elastic SIP Trunking or Telnyx with a trunk preset, lists every value a preset sets and the provider page it comes from, and shows how to override them. It is for developers connecting to a provider account; [Other SIP Providers](/guides/sip-other-providers) covers Plivo, Vonage, Bandwidth, and SignalWire.

## When To Use This

Use a preset when your provider is Twilio Elastic SIP Trunking or Telnyx. A preset builds the trunk from facts in the provider's own documentation: its addresses, transports, the addresses it sends calls from, number format, limits, and media requirements. Every value can be overridden. Providers change their documentation; when your provider's console or documentation disagrees with this page, follow the provider.

::: warning
No call through either provider has been verified. The presets are pinned by tests, and the endpoint's handling of each behavior is covered by the test suite against scripted SIP peers, not by calls through the providers' networks.
:::

## Use A Preset From Configuration

Set `Preset` on a trunk. Every other key you set overrides the preset's value:

```json
{
  "Sip": {
    "PublicAddress": "198.51.100.7",
    "Media": { "Ports": "10000-20000" },
    "Trunks": [
      { "Name": "twilio", "Preset": "Twilio", "TerminationName": "acme", "Edge": "Dublin", "Numbers": [ "+15551230000" ] },
      { "Name": "telnyx", "Preset": "Telnyx", "Region": "Europe", "Register": true, "UserName": "acme", "Numbers": [ "+15557654321" ] }
    ]
  }
}
```

| Key | Preset | Effect |
| --- | --- | --- |
| `TerminationName` | Twilio | The name of the trunk's termination URI: `acme` for `acme.pstn.twilio.com`. Required. |
| `Edge` | Twilio | `Default`, `Ashburn`, `Umatilla`, `Dublin`, `Frankfurt`, `Singapore`, `Tokyo`, `SaoPaulo`, or `Sydney`. |
| `Secure` | Twilio | Twilio Secure Trunking: TLS and SRTP. Default false. |
| `Region` | Telnyx | `UnitedStates` (default), `Europe`, `Australia`, `Canada`, `MiddleEast`, or `Asia`. |
| `Register` | Telnyx | Registers the credential connection at the region's proxy. Default false. |

A key that belongs to the other preset stops the app at startup with a message naming it.

## Use A Preset From Code

`SipTrunkPresets` in `HPD.Audio.Sip` builds the same trunks:

```csharp
using HPD.Audio.Sip;

public static class Trunks
{
    public static SipTrunk Twilio(SipEndpointOptions endpoint) =>
        SipTrunkPresets.TwilioElasticSipTrunking(
            "twilio",
            terminationName: "acme",
            credentials: null, // Twilio authorizes this endpoint by its IP address
            numbers: ["+15551230000"],
            edge: TwilioSipEdge.Dublin,
            secure: true,
            media: endpoint.Calls);

    public static SipTrunk WithMoreSources(SipTrunk trunk) =>
        trunk with { Inbound = trunk.Inbound! with { AllowedSources = [.. trunk.Inbound.AllowedSources, SipAddressRange.Parse("203.0.113.0/30")] } };
}
```

Pass the endpoint's call options as `media`, so a Secure Trunking trunk keeps their ports, bind address, and timers. Add a trunk to configured ones in the `configure` callback of `AddSip`:

```csharp
using HPD.Audio.Sip;
using HPD.Media.Sip;

var builder = Host.CreateApplicationBuilder(args);
string password = builder.Configuration["Telnyx:Password"]!;
builder.Services.AddAudioCalls(async (HPD.Audio.Calls.AudioCall call, CancellationToken ct) => await call.WaitForEndAsync(ct))
    .AddSip(builder.Configuration.GetSection("Sip"), options =>
    {
        SipTrunk telnyx = SipTrunkPresets.Telnyx(
            "telnyx",
            new SipCredentials { UserName = "acme", Password = password },
            numbers: ["+15557654321"],
            region: TelnyxRegion.Europe,
            register: true);
        return options with { Trunks = [.. options.Trunks, telnyx] };
    });
builder.Build().Run();
```

## Twilio Elastic SIP Trunking

Facts fetched 2026-11-29 from [SIP Trunking](https://www.twilio.com/docs/sip-trunking), [IP addresses](https://www.twilio.com/docs/sip-trunking/ip-addresses) (page modified 2026-03-09), [codecs](https://www.twilio.com/docs/sip-trunking/codecs), [CPS for termination](https://www.twilio.com/docs/sip-trunking/cps-trunk-termination), and [edge locations](https://www.twilio.com/docs/global-infrastructure/edge-locations).

| What | The preset sets |
| --- | --- |
| Outbound address | `{TerminationName}.pstn.twilio.com`, or `{TerminationName}.pstn.{edge}.twilio.com` for an edge (`ashburn`, `umatilla`, `dublin`, `frankfurt`, `singapore`, `tokyo`, `sao-paulo`, `sydney`). `roaming` is not available for Elastic SIP Trunking. |
| Numbers | E.164 with `+` (`E164WithPlus`); Twilio answers other numbers with 400. |
| Caller IDs | Your `Numbers`, at least one: Twilio accepts only numbers of the account or verified caller IDs. |
| Calls per second | 1, Twilio's default per trunk per region; Twilio can raise it to 5. |
| Inbound sources | `54.172.60.0/30` (Virginia), `54.244.51.0/30` (Oregon), `54.171.127.192/30` (Ireland), `35.156.191.128/30` (Frankfurt), `54.65.63.192/30` (Tokyo), `54.169.127.128/30` (Singapore), `54.252.254.64/30` (Sydney), `177.71.206.192/30` (São Paulo), on 5060 UDP/TCP and 5061 TLS. Twilio says not every address hosts an active gateway at a given time. |
| Codecs | PCMU, then PCMA, Twilio's defaults. |
| With `Secure` | Port 5061 over TLS 1.2 or later, as `sip:` with `transport=tls` (`sips:` is not supported); SRTP required with `AES_CM_128_HMAC_SHA1_80` then `AES_CM_128_HMAC_SHA1_32`, no MKI. With Secure Trunking on, Twilio rejects unencrypted calls. |

Not set by the preset: Twilio's media addresses (UDP to `168.86.128.0/18`, ports 10000-60000, the same on every edge), which belong in your firewall. REFER is a Twilio trunk setting, not fetched for the preset. These come from an earlier read of the same pages and are not reconfirmed: REFER is off by default and enabled per trunk; Twilio answers calls over the CPS limit with `503 Trunk CPS limit exceeded`; it does not use session timers; it fails over to your next origination URI after 4 s; and OPTIONS pings to it should be no more frequent than every 10 to 15 s.

## Telnyx

Facts fetched 2026-11-29 from [sip.telnyx.com](https://sip.telnyx.com/) ("Telnyx SIP Regions"; `voice.json` version 2026-05-25) and [credential types](https://developers.telnyx.com/docs/voice/sip-trunking/authentication/credential-types.md).

| What | The preset sets |
| --- | --- |
| Outbound address | The region's proxy: `sip.telnyx.com`, `sip.telnyx.eu`, `sip.telnyx.com.au`, `sip.telnyx.ca`, `sip.telnyx.me`, or `sip.telnyx.asia` (beta), with no port or transport, so RFC 3263 picks from NAPTR and SRV. UDP and TCP are on 5060, TLS 1.2 and 1.3 on 5061. |
| Credentials | Your user name and password, for digest authentication, and an `X-Telnyx-Username` header, which Telnyx reads when the Contact does not carry the user name. |
| Registration | With `Register`: `sip:{user}@{proxy}` at the region's proxy. Credential connections register before they receive calls. |
| Numbers | E.164 with `+`, which Telnyx supports by default; other formats depend on connection settings. |
| Calls per second | 20, Telnyx's limit per source address or SIP user name. |
| Inbound sources | The region's two signaling addresses, such as `192.76.120.10` and `64.16.250.10` for the United States; Middle East adds `185.246.43.0/24`. |
| Media | None: Telnyx states no codec order, so the endpoint's media applies. |

Not set by the preset: Telnyx's media ports (RTP 16384-32768 UDP) and media subnets, which belong in your firewall; whether SRTP is mandatory, which the page does not state. These come from an earlier read and are not reconfirmed: REFER must be enabled (otherwise `405` with `D42`) and needs a `Diversion` header, which `SipTransferOptions.Decorate` can add; Telnyx fails over on 408, 480, 503, and 504; its capacity rejections are 403 with `D1` to `D24` and 486 with `D5` or `D56`, which the endpoint reports as `Unreachable`.

## Override A Preset

Providers change their address ranges and hosts. When a provider publishes new ranges before the library follows, override them. In configuration, list `AllowedSources` on the trunk; it replaces the preset's list. In code, use `with`, as `WithMoreSources` above shows.

## Pitfalls

### Calls Arrive From An Address You Did Not List

A missing range gets 403 for every call from it, and the provider may not fail over on 403. Compare the source in the log with the provider's current list.

### Twilio Answers 400

The number is not in E.164 with `+`. Keep the preset's `NumberFormat`.

### A Telnyx Trunk Gets No Calls

A credential connection delivers calls to a registered contact. Set `Register`, and check the log for `trunk telnyx registered`.

## Next

- [Other SIP Providers](/guides/sip-other-providers): Plivo, Vonage, Bandwidth, and SignalWire.
- [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk): a complete service on a Telnyx trunk.
- [Configuration Schema](/reference/configuration-schema): every trunk key.
