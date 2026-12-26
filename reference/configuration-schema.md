# Configuration Schema

Every configuration key `AddSip`, `AddTwilio`, `AddWebRtc`, and `AddLiveKit` read, generated from the settings classes in `HPD.RealtimeMedia.Hosting` and `HPD.RealtimeMedia.AspNetCore`.

| Section | Read by | Settings class | Built into |
| --- | --- | --- | --- |
| `Sip` | `AddSip(section)` | `SipSettings` | `SipEndpointOptions` |
| `Twilio` | `AddTwilio(section)` | `TwilioSettings` | `TwilioCarrierOptions` and the carrier endpoint's settings |
| `WebRtc` | `AddWebRtc(section)` | `WebRtcSettings` | `WebRtcRouteOptions` |
| `LiveKit` | `AddLiveKit(section)` | `LiveKitSettings` | `LiveKitOptions` |

The section names are yours; the tables use the names of the samples. Every scalar is text, written as [Configuration](/guides/configuration#write-values) describes: durations as `hh:mm:ss`, booleans as `true` or `false`, enumerations by name in any case. A key that is not set takes the default in its row, or the option record's default when the row names none. An error names the full key, such as `Sip:Trunks:0:Name`. Keys marked "A secret" never appear in messages or logs.

In the Value column, *text* is one value, *list* is a JSON array (`Key:0`, `Key:1` in other providers), *map* is an object of names to values, and *section* is a nested object described in its own table.

## Sip

`Sip` itself:

| Key | Value | Meaning |
| --- | --- | --- |
| `Name` | text | The endpoint's name in logs, metrics, and health checks. Default `sip`. |
| `Listen` | text | The address and port the listeners bind, such as `0.0.0.0:5060`. Default `0.0.0.0:5060`. |
| `Transports` | list | The transports to listen on: `Udp`, `Tcp`, `Tls`. Default `Udp` and `Tcp`. |
| `TlsPort` | text | The TLS listener's port. Default 5061 when `Listen` is on 5060, else the same port. |
| `Tls` | section | The TLS server certificate, required with the `Tls` transport. |
| `PublicAddress` | text | The endpoint's one public address, an IP address or host name (`SipEndpointOptions.PublicAddress`). |
| `AcceptCallsWithoutTrunk` | text | Whether calls that match no trunk are accepted. Default false. |
| `RingingTimeout` | text | How long a call may ring. Default 00:01:00. |
| `MaxCallDuration` | text | The longest call. |
| `DecisionTimeout` | text | How long the incoming-call and transfer hooks may take. Default 00:00:10. |
| `DigestRealm` | text | The default realm of digest challenges. Default `hpd`. |
| `DigestKey` | text | The base64 key (at least 32 bytes) that signs digest nonces, shared by every server of a farm. A secret. |
| `LogCallerIdentity` | text | Whether Information logs name callers and called parties. Default false. |
| `AuthenticationLimits` | section | The per-source limits on digest challenges and failed credentials. |
| `Media` | section | The media of calls without a trunk and of trunks without their own media. |
| `Trunks` | list | The trunks: providers and PBXs that send calls to the endpoint and carry its calls. |

### Sip:Tls

| Key | Value | Meaning |
| --- | --- | --- |
| `CertificatePath` | text | The path of the certificate: PEM with `KeyPath`, otherwise PKCS#12 (`.pfx`). |
| `KeyPath` | text | The path of the PEM private key; unset for a PKCS#12 certificate. |
| `Password` | text | The password of the PKCS#12 file or of the encrypted PEM key. A secret. |
| `RequireClientCertificate` | text | Whether clients must present a certificate. Default false. |

### Sip:AuthenticationLimits

| Key | Value | Meaning |
| --- | --- | --- |
| `MaxFailures` | text | How many unauthenticated or failed INVITEs a source may send within `Window`. Default 32. |
| `Window` | text | The window failures are counted in. Default 00:00:30. |
| `MaxSources` | text | How many sources are tracked at most. Default 16384. |

### Sip:Media And Sip:Trunks:n:Media

The media keys every RTP call kind shares, which `WebRtc` reads too:

| Key | Value | Meaning |
| --- | --- | --- |
| `Ports` | text | The UDP port range of media sockets, such as `10000-20000`. |
| `BindAddress` | text | The local address media sockets bind. Default `0.0.0.0`. |
| `AdvertisedAddress` | text | The address media is advertised at in SDP. |
| `Codecs` | list | The codecs in preference order: `Opus`, `PCMU`, `PCMA`, `L16`. |
| `RtcpInterval` | text | The RTCP report interval. Default 00:00:05. |
| `TelephoneEvents` | text | Whether RFC 4733 telephone events are negotiated. Default true. |
| `Audio.DetectInBandDtmf` | text | Whether DTMF tones in the audio are detected. Default false. |
| `Audio.InboundFrameCapacity` | text | How many inbound frames a call queues for its handler. Default 50. |
| `ResamplerQuality` | text | The resampler quality: `Standard` or `LowLatency`. |
| `JitterBuffer` | section | The jitter buffer of received audio. |

And the keys only SIP media has:

| Key | Value | Meaning |
| --- | --- | --- |
| `Encryption` | text | SRTP with SDES keys: `Off`, `BestEffort`, or `Required`. Default `Off`. |
| `CryptoSuites` | list | The SDES suites offered, in preference order, such as `AesCm128HmacSha1_80`. |
| `AllowKeysOverInsecureSignaling` | text | Whether keys may travel over signaling that is not TLS. Default false. |
| `PacketTime` | text | The packet time. Default 00:00:00.020. |
| `ComfortNoise` | text | Whether comfort noise is negotiated. Default false. |
| `HoldStyle` | text | How this side holds a call: `SendOnly`, `LegacyZeroAddress`, or `Inactive`. |
| `IdleFill` | text | What is sent when the handler sends nothing: `None`, `Silence`, or `ComfortNoise`. |
| `MaxCallDuration` | text | The longest call of these media options. |
| `ReceiveInfoDtmf` | text | Whether SIP INFO DTMF is received. Default true. |
| `FollowRedirects` | text | Whether 3xx redirects of outbound calls are followed. Default true. |

### Media:JitterBuffer

Present turns the jitter buffer on, unless `Enabled` is `false`.

| Key | Value | Meaning |
| --- | --- | --- |
| `Enabled` | text | Whether received audio goes through a jitter buffer. |
| `MinDelay` | text | The smallest delay. Default 00:00:00.020. |
| `MaxDelay` | text | The largest delay. Default 00:00:00.200. |
| `InitialDelay` | text | The delay to start with. Default 00:00:00.060. |
| `Adaptive` | text | Whether the delay adapts to the measured jitter. Default true. |
| `IdleTimeout` | text | How long without packets resets the buffer. Default 00:00:00.500. |

### Sip:Trunks:n

Each item of `Trunks`. With `Preset`, the preset builds the trunk and every key set here overrides its value. `TerminationName`, `Edge`, and `Secure` belong to the `Twilio` preset, `Region` and `Register` to the `Telnyx` preset; each is refused without its preset. Without a preset, `Address` adds the outbound part, any inbound key adds the inbound part, and `Registrar` adds a registration; a trunk with none of them is refused.

| Key | Value | Meaning |
| --- | --- | --- |
| `Name` | text | The trunk's name, unique among the endpoint's trunks. Required. |
| `Preset` | text | The provider preset: `Twilio` (Elastic SIP Trunking) or `Telnyx`. |
| `TerminationName` | text | The Twilio termination URI's name: `acme` for `acme.pstn.twilio.com` (Twilio preset). |
| `Edge` | text | The Twilio edge, such as `Dublin` (Twilio preset). Default `Default`. |
| `Secure` | text | Whether the trunk uses Twilio Secure Trunking, TLS and SRTP (Twilio preset). Default false. |
| `Region` | text | The Telnyx SIP region, such as `Europe` (Telnyx preset). Default `UnitedStates`. |
| `Register` | text | Whether to register at the Telnyx proxy to receive calls (Telnyx preset). Default false. |
| `Address` | text | Where calls through the trunk go: a host or address with an optional port. |
| `Transport` | text | The transport of calls through the trunk: `Udp`, `Tcp`, or `Tls`. |
| `UserName` | text | The user name of the trunk's digest credentials (outbound calls and registration). |
| `Password` | text | The password of the trunk's digest credentials. A secret. |
| `Realm` | text | The realm of the trunk's digest credentials. Default any realm. |
| `Numbers` | list | The trunk's numbers: the caller IDs of its outbound calls, the first being the default. |
| `NumberFormat` | text | How outbound numbers are written: `E164WithPlus`, `E164`, or `AsDialed`. |
| `FromHost` | text | The host of outbound From URIs. |
| `UserEqualsPhone` | text | Whether outbound URIs carry `user=phone`. Default false. |
| `OutboundProxy` | list | The proxies outbound calls are routed through, as SIP URIs. |
| `Headers` | map | Headers added to outbound INVITEs. |
| `MaxConcurrentCalls` | text | How many calls the trunk carries at once. |
| `MaxCallsPerSecond` | text | How many calls per second the trunk starts. |
| `CallsPerSecondWait` | text | How long an outbound call waits for its calls-per-second start. Default 00:00:10. |
| `AllowedSources` | list | The addresses and CIDR blocks inbound calls may come from. |
| `InboundNumbers` | list | The called numbers inbound calls may be for; empty accepts any. |
| `AllowedCallers` | list | The caller numbers allowed to call; empty allows any. |
| `Authentication` | section | The credentials inbound calls must prove with digest authentication. |
| `TrustIdentity` | text | Whether the trunk's P-Asserted-Identity is trusted. Default false. |
| `Registrar` | text | The registrar to register at, as a SIP URI such as `sip:pbx.example.com`. |
| `AddressOfRecord` | text | The address of record to register, as a SIP URI. Default `sip:{UserName}@{registrar host}`. |
| `RegistrationExpires` | text | The requested registration lifetime. Default 00:10:00. |
| `DefaultCountryCode` | text | The country code of national numbers written without one, such as `1`. |
| `Media` | section | The trunk's own media, over the endpoint's (or the preset's) media. |
| `OptionsPing` | section | OPTIONS pings to the trunk's address, reported by the endpoint's health check. |

### Sip:Trunks:n:Authentication

| Key | Value | Meaning |
| --- | --- | --- |
| `UserName` | text | The user name. |
| `Password` | text | The password. A secret. |
| `Realm` | text | The realm. |

### Sip:Trunks:n:OptionsPing

The pings go to the trunk's `Address` over its `Transport`, with its credentials; a trunk without an `Address` cannot be pinged.

| Key | Value | Meaning |
| --- | --- | --- |
| `Enabled` | text | Whether pings are sent. Default true when the section is present. |
| `Interval` | text | The time between pings. Default 00:00:30. |
| `Timeout` | text | How long a ping waits for its answer. Default 00:00:05. |
| `FailureThreshold` | text | How many failed pings in a row mark the trunk down. Default 3. |
| `RecoveryThreshold` | text | How many answered pings in a row mark it up again. Default 1. |

## Twilio

`AccountSid` and `AuthToken` are required. `PublicBaseUrl`, `TokenKey`, `TokenLifetime`, `LogCallerIdentity`, and `Calls` configure the carrier endpoint every carrier shares; the rest configure the Twilio carrier.

| Key | Value | Meaning |
| --- | --- | --- |
| `AccountSid` | text | The account SID, `AC` and 32 hex digits. Required. |
| `AuthToken` | text | The account auth token. Required. A secret. |
| `PublicBaseUrl` | text | The public base URL Twilio reaches this server at, such as `https://example.ngrok.app`; dialing needs it. |
| `Region` | text | The REST region, such as `ie1`. |
| `Edge` | text | The REST edge, such as `dublin`. |
| `TokenKey` | text | The base64 key (at least 32 bytes) stream tokens are signed with, the same on every instance; without it a random key per process is used and a webhook and its media socket must reach the same instance. A secret. |
| `TokenLifetime` | text | How long a stream token is valid. Default 00:01:00. |
| `CallerId` | text | The caller ID of dialed calls that name none, such as `+15551234567`. |
| `ApiKeySid` | text | The API key SID that authenticates REST requests instead of the auth token. |
| `ApiKeySecret` | text | The API key secret. A secret. |
| `WebhookSharedKeySecret` | text | The SharedKey secret of webhooks signed with HMAC-SHA256. A secret. |
| `ApiBaseUrl` | text | A base URL that replaces Twilio's REST host, such as a local fake. |
| `ValidateWebhookSignatures` | text | Whether webhook signatures are checked. Default true; turn off only for local tests. |
| `MediaSocketSignature` | text | How the media socket's signature is checked: `Required`, `IfPresent`, or `Off`. |
| `RestTimeout` | text | How long one REST request may take. Default 00:00:10. |
| `LogCallerIdentity` | text | Whether Information logs name callers and called numbers. Default false. |
| `Calls` | section | The options of each call. |

### Twilio:Calls

| Key | Value | Meaning |
| --- | --- | --- |
| `SampleRate` | text | The sample rate the handler reads and writes, or the carrier's rate when unset. |
| `FrameDuration` | text | The frame duration. Default 00:00:00.020. |
| `MaxQueuedDuration` | text | How much outbound audio may be queued. Default 00:00:02. |
| `PlayoutLead` | text | How far ahead outbound audio is sent to the carrier. Default 00:00:00.100. |
| `SendDtmfAsTones` | text | Whether DTMF is sent as tones in the audio. Default true. |
| `StartTimeout` | text | How long a media socket may take to start its stream. Default 00:00:10. |
| `MaxMessageBytes` | text | The largest media socket message in bytes. Default 65536. |
| `ConcealTimestampGaps` | text | Whether gaps in the carrier's timestamps are filled. Default true. |
| `MaxConcealedGap` | text | The longest gap filled. Default 00:00:01. |
| `Audio.InboundFrameCapacity` | text | How many inbound frames a call queues for its handler. Default 50. |
| `Audio.DetectInBandDtmf` | text | Whether DTMF tones in the audio are detected. Default false. |
| `ResamplerQuality` | text | The resampler quality: `Standard` or `LowLatency`. |
| `InboundPlayout` | section | Real-time playout of inbound audio; present turns it on. |

### Twilio:Calls:InboundPlayout

Present turns real-time playout on.

| Key | Value | Meaning |
| --- | --- | --- |
| `InitialDelay` | text | The delay to start with. Default 00:00:00.060. |
| `MinDelay` | text | The smallest delay. Default 00:00:00.020. |
| `MaxDelay` | text | The largest delay. Default 00:00:00.300. |

## WebRtc

`WebRtc` reads the media keys of [Sip:Media](#sip-media-and-sip-trunks-n-media) except the SIP-only ones, and these:

| Key | Value | Meaning |
| --- | --- | --- |
| `Pattern` | text | The route pattern, such as `/offer`; default the `webRtcPattern` of `MapCalls`. |
| `OpenApi` | text | Whether the signaling operations are published in the OpenAPI document. Default false. |
| `GatheringTimeout` | text | How long candidate gathering may take before an answer is sent. Default 00:00:05. |
| `IcePolicy` | text | Which local candidates are gathered and paired: `All`, `HostOnly`, or `RelayOnly` (only relay candidates, so the host address is never sent). |
| `IceTcp` | text | Whether ICE also runs over TCP to peers that listen for it (RFC 6544, active side): `Enabled` or `Disabled`. Default `Disabled`; browsers offer nothing to connect to. See [ICE-TCP](/guides/ice-tcp). |
| `IceServers` | list | The STUN and TURN servers. |
| `Video` | section | The video of the route's calls. Without it, video is off. |

### WebRtc:Video

| Key | Value | Meaning |
| --- | --- | --- |
| `Enabled` | text | `true` turns video on with `RealtimeMediaDefaults.Video`, or keeps the options set in code; `false` turns it off. When unset, video is on only if code set it. |
| `MaxFrameRate` | text | The most frames a second sent, 1 to 120, for the camera and the screen. |
| `MaxBitrate` | text | The most the camera and screen send together, in bit/s, from 30000. |

The values are checked even when `Enabled` is false.

### WebRtc:IceServers:n

| Key | Value | Meaning |
| --- | --- | --- |
| `Url` | text | The server's URL: `stun:host[:port]`, `turn:host[:port]` with an optional `?transport=udp` or `?transport=tcp`, or `turns:host[:port]` with an optional `?transport=tcp` (RFC 7064, RFC 7065). An IPv6 address goes in brackets. The port defaults to 3478, or 5349 for `turns:`. Any other form is refused with the reason, such as `WebRtc:IceServers:0:Url: 'turn://turn.example.com' has '//' after the scheme, ...`. |
| `UserName` | text | The TURN user name. |
| `Credential` | text | The TURN credential. A secret. |

## LiveKit

`LiveKit` is validated when the app starts, like `Sip` and `Twilio`: a wrong value fails the start with an `OptionsValidationException` whose message starts with the key, such as `LiveKit:Url: 'livekit.example.com' is not a wss, ws, https or http URL.` A route that needs the API key names it: `LiveKit:ApiKey: rooms joined at start need the API key and secret to mint their tokens.` The options configuration does not hold, such as a participant predicate, are set in the `configure` callback. [LiveKit Rooms And Calls](/reference/livekit#livekitoptions) lists every option.

| Key | Value | Meaning |
| --- | --- | --- |
| `Url` | text | The LiveKit server: `wss`, `ws`, `https`, or `http`, such as `wss://livekit.example.com`. Required. |
| `ApiKey` | text | The API key that signs access tokens and server API requests. Required with `Rooms` or `Sip:TrunkId`. Set it with `ApiSecret` or not at all. |
| `ApiSecret` | text | The API secret. A secret: set it as `LiveKit__ApiSecret`. |
| `RouteName` | text | The calls' route, in logs, metrics, and health checks, and the dialer's route. Default `livekit`. Two `AddLiveKit` need two names. |
| `Identity` | text | A fixed participant identity; unset for `IdentityPrefix` and eight random hex digits per membership. |
| `IdentityPrefix` | text | The prefix of generated identities. Default `hpd-agent`. |
| `Name` | text | This side's display name in rooms. |
| `Kind` | text | The participant kind of this side: `Agent` or `Standard`. Default `Agent`. |
| `Rooms` | list | The rooms joined when the app starts, each kept joined. A name listed twice is refused. |
| `Participants` | section | Which participants become calls. |
| `TrackVisibility` | text | Who may subscribe to the calls' tracks: `Private` (each call's participant and egress participants) or `Room` (everyone). Default `Private`. |
| `LeaveWhenEmpty` | text | Whether a configured room is left when its last call ends. Default false. |
| `ReconnectTimeout` | text | How long a room may take to recover a lost session before its calls fail with `connection_lost`, and how long a configured room may stay unjoined before its health check is Unhealthy. Default 00:01:00. |
| `TokenTimeToLive` | text | The lifetime of minted tokens. Default 06:00:00. |
| `Data` | text | Whether rooms carry LiveKit data channels: data messages, chat, transcriptions, and DTMF with phone participants. Default true; false leaves phone calls without DTMF. |
| `Audio` | section | The calls' Opus encoding. |
| `Network` | section | The peer connections the rooms run on. |
| `Sip` | section | Phone calls through LiveKit SIP: dialing and hanging up phone participants. |

### LiveKit:Participants

| Key | Value | Meaning |
| --- | --- | --- |
| `Kinds` | list | The participant kinds that become calls: `Standard`, `Sip`, `Agent`, `Egress`, `Ingress`, `Connector`, `Bridge`. Default `Standard` and `Sip`. `Unknown` and a kind listed twice are refused. |

### LiveKit:Audio

| Key | Value | Meaning |
| --- | --- | --- |
| `Dtx` | text | Whether subscribers may use Opus DTX on the calls' tracks. Default true. |
| `Bitrate` | text | The Opus encoder bitrate in bits per second, 6000 to 510000. Default 32000. |

### LiveKit:Network

| Key | Value | Meaning |
| --- | --- | --- |
| `ForceRelay` | text | Whether only relay (TURN) candidates are used. Default false; the server can also ask for it. |
| `IceServers` | list | STUN and TURN servers used after the ones the LiveKit server sends, each with `Url`, `UserName`, and `Credential` (a secret), written as in [WebRtc:IceServers:n](#webrtc-iceservers-n). |
| `Ports` | text | The UDP port range of the rooms' peer connections, such as `50000-50100`. |
| `BindAddress` | text | The local address the peer connections bind. Default `0.0.0.0`. |
| `AdvertisedAddress` | text | The public address host candidates advertise. |
| `GatheringTimeout` | text | How long gathering candidates from STUN and TURN servers may take. Default 00:00:05. |
| `IceTcp` | text | Whether the peer connections also run ICE over TCP to the server's `tcp passive` candidates, for networks that block outgoing UDP: `Enabled` or `Disabled`. Default `Enabled`. |

### LiveKit:Sip

| Key | Value | Meaning |
| --- | --- | --- |
| `TrunkId` | text | The LiveKit SIP outbound trunk calls are placed through (`ST_...`). Without it the route does not dial. Needs `ApiKey` and `ApiSecret`. |
| `From` | text | The caller number. Default the trunk's number. |
| `RingingTimeout` | text | How long a call or a transfer target may ring. Default 00:01:00, at most 00:10:00. |
| `DialRoomPrefix` | text | The prefix of the room each dialed call gets, `{prefix}-{call id}`. Default `hpd-call`. |
| `RemoveOnHangUp` | text | Whether a phone participant is removed from the room, hanging up its leg, when its call ends on this side. Default true; needs `ApiKey` and `ApiSecret`. |

`From`, `RingingTimeout`, or `DialRoomPrefix` without `TrunkId` are refused, naming the key.

## Related

- [Configuration](/guides/configuration): a walkthrough of the sections, secrets, and validation.
- [Hosting Extensions](/reference/hosting-extensions): the methods that read these sections.
- [SIP Trunks](/reference/sip-trunks): the trunk options the `Trunks` keys build, and the presets.
- [SipEndpoint](/reference/sip-endpoint): the endpoint options the `Sip` keys build.
- [LiveKit Rooms And Calls](/reference/livekit): the options the `LiveKit` keys build.
