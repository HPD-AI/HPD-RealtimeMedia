# Choose A Route

This guide compares the three ways a phone call reaches your server: a carrier's media stream, a SIP trunk, and a PBX. It is for developers who want phone calls and need to decide how to connect to the phone network.

## When To Use This

Read it before you sign up with a provider. Whatever the route, your code is the same: one handler for every call, the same `AudioCall`, and one [`IAudioCallDialer`](/getting-started/place-a-phone-call) to place calls. What differs is what you configure, where your server must be reachable, and which telephony features the route carries.

## The Three Routes

```text:no-line-numbers
Carrier media stream                SIP trunk                     PBX
--------------------                ---------                     ---
phone network                       phone network                 phones, queues, trunks
     |                                   |                              |
carrier (Twilio)                    trunk provider                Asterisk, FreeSWITCH,
     | HTTPS webhook                     | SIP over UDP/TCP/TLS        Kamailio
     | WebSocket (audio)                 | RTP over UDP (audio)         | SIP + RTP
     v                                   v                              v
ASP.NET Core server                 your server (any host)        your server as an
route "twilio"                      route "sip:<trunk>"           extension or trunk
```

**Carrier media stream.** The carrier answers the call on its network and posts a webhook to your server. The server replies with instructions that open a WebSocket, and the call's audio travels over it as G.711 µ-law at 8000 Hz. Twilio is the carrier supported. See [Answer A Phone Call](/getting-started/answer-a-phone-call).

**SIP trunk.** The provider sends each call to your server as a SIP INVITE, and the audio travels as RTP over UDP between the provider's media servers and yours. Your server is a SIP user agent that the provider treats as a PBX. Twilio Elastic SIP Trunking and Telnyx have [presets](/guides/sip-trunk-providers); other providers take a trunk you configure. See [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk).

**PBX.** Your server connects to a PBX you or your company runs, as an extension that registers or as a trunk the PBX trusts by address or password. The PBX owns the numbers, the desk phones, the queues, and its own trunks to the phone network. See [Answer SIP Calls](/guides/sip-calls#configure-a-trunk).

## Compare Them

| | Carrier media stream | SIP trunk | PBX |
| --- | --- | --- | --- |
| Numbers | Bought from the carrier, pointed at your webhook | Bought from the trunk provider, assigned to the trunk | Whatever the PBX has |
| What you pay | The carrier's voice pricing per number and call | The trunk provider's pricing per number and call | The PBX's own lines and trunks |
| Your server needs | A public HTTPS address (a tunnel or proxy that ends TLS works) | A public IP address, the SIP port, and a UDP port range for media | To reach the PBX, often on a private network |
| Host | ASP.NET Core | Generic host or ASP.NET Core | Generic host or ASP.NET Core |
| Audio path | G.711 over a WebSocket (TCP) | RTP over UDP, G.711 by default, SRTP optional | RTP over UDP, G.711 by default, SRTP optional |
| Outbound audio | Paced so the carrier holds about 100 ms (`PlayoutLead`) | Paced in 20 ms packets | Paced in 20 ms packets |
| Lost audio | TCP does not lose audio; a stall delays what follows | A lost packet is concealed, not waited for | A lost packet is concealed, not waited for |
| Ring, then answer later | No: the carrier answers first | Yes | Yes |
| Early media | No | Yes, both directions | Yes, both directions |
| Hold and transfer | No | Yes (re-INVITE, REFER) | Yes (re-INVITE, REFER) |
| DTMF in | The carrier's events | RFC 4733 and SIP INFO | RFC 4733 and SIP INFO |
| DTMF out | Tones in the audio | RFC 4733 | RFC 4733 |
| What the caller heard | Confirmed by the carrier, within about 200 ms | Sent to the network; the far end's buffer is not visible | Same as a SIP trunk |
| Calls per second | The carrier's limits | Twilio: 1 per trunk per region by default; Telnyx: 20 | The PBX's limits |

The playback row is explained in [Playback Progress](/guides/playback-progress). The SIP rows come from `SipEndpoint`; [Answer SIP Calls](/guides/sip-calls) and [SIP Transfer And Hold](/guides/sip-transfer-and-hold) cover them.

## What Was Verified

| Route | Verified against |
| --- | --- |
| Carrier media stream | A fake Twilio in the test suite that speaks Twilio's webhook, signature, and Media Streams formats. A real Twilio call is not verified. |
| SIP trunk | The same SIP endpoint as the PBX route. No call through a carrier's SIP trunk is verified. |
| PBX | Asterisk 22.11.0, FreeSWITCH 1.11.3, and Kamailio 6.1.6 in Docker, through trunk configuration: IP and registration trunks, every failure outcome, early media, hold, blind and attended transfer, SRTP over TLS, and INFO DTMF. |

## When You Need Which

- **You want a phone number answered with the least setup.** Use a carrier media stream. It needs only an HTTPS address, which a tunnel gives you on a laptop, and no firewall changes.
- **You run a voice agent or IVR at volume, or without a web server.** Use a SIP trunk. Audio goes over UDP with no WebSocket in between, the service runs on the generic host, and you can ring before answering, play early media, hold, and transfer.
- **The calls come from desk phones or a contact center.** Use the PBX route. The PBX keeps its numbers and routing, and your server is one more extension or trunk.
- **You need several.** Add them to the same builder: `.AddTwilio(...)` and `.AddSip(...)` together. One handler runs every call, and `call.Route` says which route it came on; see [Call Identity](/guides/call-identity).

## Pitfalls

### A Carrier Route Behind A Load Balancer

The webhook and its media socket must reach the same instance, or every instance must share `TokenKey`. A placed call's pending state lives on the instance that dialed. See [Deploy A Phone Service](/guides/deploy-a-phone-service).

### A SIP Trunk Behind NAT Without A Public Address

Calls connect and carry no audio. Set `PublicAddress`; the endpoint warns at startup when it is missing. See [Deploy A Phone Service](/guides/deploy-a-phone-service).

### Expecting Transfer On A Carrier Route

A carrier media stream has no hold or transfer. To connect a caller to someone else there, place a second call and [bridge](/guides/bridge-calls) the two.

## Next

- [Answer A Phone Call](/getting-started/answer-a-phone-call): the carrier route in about 30 lines.
- [Answer A SIP Trunk](/getting-started/answer-a-sip-trunk): the SIP route on the generic host.
- [SIP Trunk Providers](/guides/sip-trunk-providers): what each provider expects and the presets.
