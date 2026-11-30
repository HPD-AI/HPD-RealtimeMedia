# Troubleshooting

Find your symptom below for its likely causes and fixes. This page is for anyone whose first call from a browser or a phone does not work.

On the server, `AudioCall.State` and `AudioCall.Failure` say where a call is and why it failed. In Chrome, open `chrome://webrtc-internals` in another tab before you call: it shows the offer and answer, the ICE candidate pairs, the codec, and packet counts. [Debugging A Call](/guides/debugging-a-call) covers both.

## The Browser Asks For The Microphone And Nothing Else Happens

- **The offer was refused.** Open DevTools, then the Network tab, and find `POST /offer`. A status other than 200 carries a problem body with a `reason`. See [POST /offer Returns 400](#post-offer-returns-400) below.
- **The script stopped.** Check the DevTools console. `getUserMedia` rejects with `NotAllowedError` when the microphone is blocked; allow it from the site settings next to the address bar.
- **The page is not a secure origin.** Chrome offers `navigator.mediaDevices` only to secure origins. `http://localhost` counts as one; `http://192.168.1.20` does not. Use `localhost` on the same machine, or serve the page over HTTPS.
- **The call is still connecting.** If `POST /offer` returned 200, see [The Call Never Connects](#the-call-never-connects).

## POST /offer Returns 400

The server refused the request. The body is a problem whose `reason` says why:

```json
{"type": "urn:hpd:realtime-media:offer_rejected", "title": "offer rejected", "status": 400, "detail": "Refused.", "reason": "offer_rejected"}
```

| Reason | HTTP status | Likely cause and fix |
| --- | --- | --- |
| `invalid_request` | 400 | The body is empty, not JSON, or lacks `sdp`. Send `Content-Type: application/json` and a body of `{sdp, type, pc_id}`. |
| `offer_rejected` | 400 | `type` is not `offer`, or the SDP could not be parsed or answered. Send `pc.localDescription.sdp` after `setLocalDescription`. |
| `no_common_codec` | 400 | The offer has no audio section with a codec the server accepts. Check that the page added an audio track, and that `Codecs` in your options lists a codec the browser offers. |
| `renegotiation_rejected` | 400 | A later offer asked for something a running call cannot change, such as the sending codec. |
| `unknown_call` | 404 | `pc_id` names a call the server does not have, for example after a server restart. Send `pc_id: null` for a new call, or `restart_pc: true` to replace a lost one under the same id. |
| `busy` | 409 | The `AudioCallHost` takes one call at a time (`AudioCallHostOptions.MaxCalls = 1`) and one is running. |
| `invalid_state` | 409 | The request does not fit the call's current state, for example a renegotiation before the call connected. |
| `ice_failed` | 500 | The server gathered no local ICE candidate. With `IceGatheringPolicy.RelayOnly`, check the TURN server. |
| `dtls_failed` | 500 | The DTLS-SRTP handshake or the certificate fingerprint check failed. |

`ice_failed` and `dtls_failed` usually happen after the answer is sent. Then `POST /offer` returns 200, the call fails before it connects, and your handler never runs. The host logs the end with that failure (event 1003) and passes the call to `AudioCallHostOptions.CallEnded`, where `call.Failure` holds it. [Failure Reasons](/reference/failure-reasons) has more causes and fixes.

## The Call Never Connects

`POST /offer` returned 200, but Chrome's connection state stays `connecting` and then turns `failed`. On the server, the handler never runs, and the host logs the call as ended `Failed` with `IceFailed`.

The browser could not reach the address the server advertised in its one host candidate:

- `BindAddress` is `IPAddress.Any` by default, on a UDP port the operating system picks for each call, unless `Ports` sets a range.
- The candidate carries `AdvertisedAddress` when it is set. When it is null and the bind address is a wildcard, the candidate carries `127.0.0.1`.

Chrome hides its own host candidates behind mDNS names. The server learns the browser's address from the browser's connectivity checks instead, as a peer-reflexive candidate. Those checks have to reach the advertised address first.

- **The macOS firewall.** The first run of a new app can ask "Do you want the application to accept incoming network connections?". Until you click **Allow**, the browser's checks never reach the call's UDP port. If you missed the prompt, allow the app under System Settings, Network, Firewall, Options.
- **The advertised address.** In `chrome://webrtc-internals`, open the remote description and find the `a=candidate` line. The browser must be able to reach its address. `127.0.0.1` works only when Chrome runs on the same machine; otherwise set `AdvertisedAddress` to an address the browser can reach.
- **VPNs and virtual adapters.** When you set `AdvertisedAddress` from code that picks "the first LAN address", it can pick a VPN tunnel or a virtual network adapter. Set the address by hand.
- **Containers.** Inside a container, the server's own address is the container's. Advertise an address the browser can reach. See [Network Scenarios](/guides/network-scenarios).
- **Firewalls.** A firewall that blocks inbound UDP to the server blocks the call.
- **Different networks.** A browser on another network needs a public address, STUN, or TURN.

## Connected But Silent

Chrome shows `connected` and the server's call is `Connected`, but you hear nothing.

- **The page does not play the remote audio.** Chrome plays remote WebRTC audio only through a media element. Attach the remote stream to an `<audio autoplay>` element in `ontrack`. Start the call from a click, so Chrome allows playback.
- **Nothing reaches the server.** Check `Statistics.ReceivedPackets` on the server's call, and `outbound-rtp` `packetsSent` in `chrome://webrtc-internals`. A muted or wrong input device sends silence. Pick the device in Chrome's site settings.
- **Nothing comes back.** Check `inbound-rtp` `packetsReceived` in `chrome://webrtc-internals`. Frames written to `OutboundAudio` before the call connects are dropped, not queued; the handler starts once the call connects, so this matters only with `HandlerStart` set to `Admitted`. When the negotiated direction does not send, `CanSendAudio` is false and writes are dropped.

## Opus Is Not Offered

`chrome://webrtc-internals` shows PCMU as the codec instead of Opus, and `RealtimeMediaDefaults.OpusVersion` is null.

`RealtimeMediaDefaults.Codecs` lists Opus, then PCMU, and loads libopus when a call first writes its description. Where libopus does not load, calls offer and accept PCMU alone. The packages bundle libopus 1.5.2 for `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64`, and `win-x64`; on any other platform calls fall back to PCMU. The call still works; G.711 carries 8 kHz audio.

To use another libopus build, load it with `LibOpusOptions.LibraryPath` and offer PCMU alone when it does not load:

```csharp
using HPD.Audio.Codecs.Opus;
using HPD.Audio.Rtp;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia;

LibOpusCodecProviderFactory.TryCreate(new LibOpusOptions { LibraryPath = "/path/to/libopus" }, out LibOpusCodecProviderFactory? opus, out string? error);
WebRtcAudioCallOptions options = RealtimeMediaDefaults.WebRtc with
{
    Codecs = opus is null ? [RtpAudioCodec.Pcmu()] : [RtpAudioCodec.Opus(new OpusCodecFactory(opus)), RtpAudioCodec.Pcmu()]
};
Console.WriteLine(opus?.Version ?? $"libopus unavailable ({error}); offering PCMU only.");
```

With the defaults, print `RealtimeMediaDefaults.OpusVersion` at startup to see which libopus loaded, such as `libopus 1.5.2`.

## Port Already In Use

`dotnet run` stops with an error that the address is already in use. That is the HTTP port, not the call's media port: another process, often an earlier run of the same app, holds it. Stop that process, or run on another port:

```bash
dotnet run --urls http://localhost:5199
```

Calls do not need fixed UDP ports. Each call binds a port the operating system picks.

## Phone Webhooks Get 403

The carrier's webhook reaches the server and gets 403 with an empty body. The signature did not match. The carrier signs the exact URL it called, and the server checks the signature against the URL it believes was called.

- **`PublicBaseUrl` is not set, or differs.** Behind a tunnel or a TLS-terminating proxy, the server receives `http://localhost:...` while the carrier called `https://...`. Set `PublicBaseUrl` to the public address, exactly: scheme, host, and any port or path prefix.
- **The tunnel's address changed.** Update both `PublicBaseUrl` and the number's webhook URL.
- **The webhook URL and the route differ.** The number's webhook must be `PublicBaseUrl` followed by the mapped path, such as `/phone/twilio`.
- **Forwarded headers instead of `PublicBaseUrl`.** Without `PublicBaseUrl`, the URL is rebuilt from the request. A proxy's `X-Forwarded-Proto` and `X-Forwarded-Host` count only with `app.UseForwardedHeaders()` configured for them, and only from proxies it trusts.
- **The wrong secret.** Check `AuthToken`. If the account signs webhooks with a SharedKey, set `WebhookSharedKeySecret`.

Each refusal is logged at Warning with its reason (event 4010), under `HPD.Audio.Carriers.CarrierCallEndpoint`. See [Carrier Security](/guides/carrier-security#empty-403s).

## The Phone Call Drops Right After It Connects

The webhook succeeds, then the call ends within a second or two, and the handler never runs or the carrier reports a stream error.

- **No WebSocket middleware.** Call `app.UseWebSockets()` before `MapAudioCalls`. Without it, the media request gets a 400 problem naming `UseWebSockets`, logged once at Error (event 6100).
- **The token was refused.** More than `TokenLifetime` (60 s) passed, or the media socket reached another instance, which signs with its own random key. Set the same `TokenKey` on every instance.
- **The upgrade's signature was refused.** If the refusal log reports `InvalidMediaSignature` while webhooks pass, set `MediaSocketSignature = CarrierSignatureMode.IfPresent`.
- **The proxy drops WebSocket upgrades.** The tunnel or proxy must forward the upgrade on the same address.

## Next

- [Failure Reasons](/reference/failure-reasons): every reason, its HTTP status, and its fixes.
- [Network Scenarios](/guides/network-scenarios): what the same machine, a LAN, other networks, and containers each need.
- [Debugging A Call](/guides/debugging-a-call): server call state, `chrome://webrtc-internals`, and RTCP numbers in depth.
- [Carrier Security](/guides/carrier-security): the checks behind a phone webhook's 403.
