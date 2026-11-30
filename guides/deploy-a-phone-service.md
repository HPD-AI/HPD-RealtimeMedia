# Deploy A Phone Service

This guide takes a call server to a public host: the public address SIP needs, the ports to open, TLS, several instances, and the startup warnings and their fixes.

## When To Use This

Use it before the first real call reaches a server built with [Generic Host](/guides/generic-host) or [ASP.NET Core](/guides/aspnet-core). The common production fault is a call that connects without audio; the endpoints check for its causes at startup.

## Give SIP One Public Address

A SIP endpoint writes its own address into every message and every SDP body. Behind a one-to-one NAT or a cloud load balancer, the address it binds (`0.0.0.0` or a private address) is not the one the provider must reach. Set `PublicAddress`:

```json
{
  "Sip": {
    "Listen": "0.0.0.0:5060",
    "PublicAddress": "198.51.100.7",
    "Media": { "Ports": "10000-20000" }
  }
}
```

`PublicAddress` fills each listener's public host and, when it is an IP address, the media's advertised address. A host name reaches signaling only, because SDP needs an IP address: with a host name, also set `Media:AdvertisedAddress` or bind media to a specific address, or the endpoint refuses to start. An explicit public host or advertised address that disagrees with `PublicAddress` also stops the start.

The endpoint does not discover its public address: its checks read configuration only.

## Open The Ports

| Traffic | Port | Protocol | Inbound from |
| --- | --- | --- | --- |
| SIP signaling | 5060 | UDP and TCP | The trunk's addresses (`AllowedSources`) |
| SIP over TLS | 5061 | TCP | The trunk's addresses |
| SIP media | The `Media:Ports` range | UDP | The provider's media addresses |
| Carrier webhooks and media sockets | 443 | TCP (HTTPS and WebSockets) | The carrier |
| WebRTC signaling | 443 | TCP (HTTPS) | Browsers |
| WebRTC media | The `WebRtc:Ports` range | UDP | Browsers, or your TURN server |

Set a media port range on every endpoint that binds a wildcard address, so the firewall can allow exactly that range. Each SIP call binds an even and odd pair for RTP and RTCP, so a range of 10,000 ports carries up to 5,000 SIP calls. [SIP Trunk Providers](/guides/sip-trunk-providers) lists what providers publish, and [Firewalls And Ports](/guides/firewalls-and-ports) covers WebRTC.

## Use TLS

**SIP.** Add `Tls` to `Transports` and give the endpoint a certificate:

```json
{
  "Sip": {
    "Transports": [ "Udp", "Tcp", "Tls" ],
    "Tls": { "CertificatePath": "/etc/sip/cert.pem", "KeyPath": "/etc/sip/key.pem" },
    "Trunks": [
      { "Name": "twilio", "Preset": "Twilio", "TerminationName": "acme", "Secure": "true", "Numbers": [ "+15551234567" ] }
    ]
  }
}
```

With `Secure`, the Twilio preset sends calls over TLS on 5061 and requires SRTP with SDES keys, as Twilio Secure Trunking does. SDES keys travel in the SDP, so they are protected only over TLS. See [SRTP With SDES](/guides/srtp-sdes).

**HTTP.** Carriers and browsers need HTTPS, from Kestrel or a proxy. Carriers sign the public URL they call, so behind a proxy set `Twilio:PublicBaseUrl`, or forward both `X-Forwarded-Host` and `X-Forwarded-Proto` with `UseForwardedHeaders`; then request URLs count as public. [Carrier Security](/guides/carrier-security#the-public-url) explains the check.

## Run Several Instances

Calls live in the process that admitted them. Plan for that on each route:

| Route | What must reach the same instance | Shared setting |
| --- | --- | --- |
| Carrier calls | A webhook and the media socket it starts | `Twilio:TokenKey`, the same on every instance |
| Carrier calls you dial | The dial, its webhook, and its media socket | `TokenKey`, plus affinity or a handler that accepts outbound calls it did not dial |
| SIP | Every request of a call, which follows the address the instance advertised | `Sip:DigestKey` when inbound trunks use digest authentication |
| WebRTC | An offer and its `PATCH`, `DELETE`, and renegotiations | Session affinity on the load balancer |

**Carrier stream tokens.** Without `TokenKey`, each process signs stream tokens with a random key, so a media socket that lands on another instance than its webhook is refused. Generate one key with `openssl rand -base64 32` for every instance.

**Dialed carrier calls.** A dialed call lives in the process that placed it. When its webhook or stream reaches another instance, that instance admits it as a new outbound call, and the dialing instance's call fails with `NoAnswer` after its ringing timeout plus 30 seconds. Keep the dial and the media on one instance, or share `TokenKey` and accept outbound calls the handler did not dial.

## Fix The Startup Warnings

Each endpoint logs a summary when it starts (event 3000), then one warning per problem it finds:

| Event | Name | Cause | Fix |
| --- | --- | --- | --- |
| 3050 | `SipNoPublicAddress` | A listener or media bind is a wildcard or private address, a trunk is on the public internet, and no public address is set | Set `PublicAddress` |
| 3051 | `SipPrivateAdvertisedAddress` | The advertised media address is private, carrier-grade NAT, or link-local while a trunk is public | Set `PublicAddress`, or `Media:AdvertisedAddress` to the public IP |
| 3052 | `SipOpenToAnyCaller` | `AcceptCallsWithoutTrunk` on a listener that is not loopback | Turn it off and add a trunk with `AllowedSources` |
| 3053 | `SipNoMediaPortRange` | Media binds a wildcard address with no port range | Set `Media:Ports` |
| 3054 | `SipTrunkTransportNotListening` | A trunk uses TCP or TLS and no listener of that transport exists | Add the transport to `Transports` |
| 4001 | `CarrierNoTokenKey` | Carriers without `TokenKey` | Set the same `TokenKey` on every instance |
| 4002 | `CarrierNoPublicBaseUrl` | Carriers without `PublicBaseUrl` and without forwarded headers | Set `PublicBaseUrl`, or forward the host and scheme |

At run time, event 6100 reports a missing `app.UseWebSockets()`, and event 3060 a `Ring` decision under the default `HandlerStart`.

## Pitfalls

- **Calls connect with no audio.** Check the `advertised` value in the 3000 summary against the public IP.
- **A NAT that rewrites ports.** `PublicAddress` is for a one-to-one NAT or a cloud load balancer; it cannot predict ports a NAT changes.
- **Webhooks fail with 403 behind a tunnel.** The signature covers the public URL; set `PublicBaseUrl` to the tunnel's address.
- **Untested providers.** No call through a carrier's SIP trunk and no real Twilio call is verified; test with your provider first.

## Next

- [Observability](/guides/observability): logs, metrics, and health checks for the running service.
- [Configuration](/guides/configuration): every section and how to keep secrets out of files.
- [Containers](/guides/containers): running the server in Docker.
