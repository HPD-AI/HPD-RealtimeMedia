# Restart And Recovery

This guide shows how a call survives a network change: an ICE restart on the same call, and replacing a call the server has lost. It is for app developers who want calls to recover without hanging up.

## When To Use This

Read this when callers switch networks mid-call, or calls drop and should come back without user action. The browser client restarts on its own; your work is choosing its policy and handling what the app sees. There are two kinds of recovery:

| Recovery | When | Server side | DTLS |
| --- | --- | --- | --- |
| ICE restart | The server still has the call | `RenegotiateAsync` on the same `WebRtcAudioCall` | Kept |
| Replacing the call | The server has lost the call (`unknown_call`) | A new `WebRtcAudioCall` under the same `pc_id` | New session |

The browser always starts recovery of a `WebRtcAudioCall`: `RenegotiateAsync` answers a peer's offer, and the call creates no restart offer of its own. A [`WebRtcPeerConnection`](/reference/peer-connection#ice-restart) you drive yourself can restart from either side; see [Restart From The Server](#restart-from-the-server).

## How An ICE Restart Works

The browser calls `pc.restartIce()` and posts the new offer, which carries new ICE credentials, with the call's `pc_id`. The endpoint passes an offer for a live call without `restart_pc` to `RenegotiateAsync` on that call (see [How The Endpoint Routes A POST](/reference/signaling-api#how-the-endpoint-routes-a-post)).

`RenegotiateAsync` hands the offer to the call's peer connection, which compares the offer's ICE username fragment and password with the current ones. When they differ, the restart runs in the connection:

1. `SetRemoteOfferAsync` reports the restart and creates new local ICE credentials. A restart that is still running finishes first.
2. `CreateAnswerAsync` writes the answer with the new credentials and begins the restart: the ICE agent's `RestartAsync` runs with the peer's new credentials, and server-reflexive and relay candidates are gathered again.
3. The call returns the answer. The endpoint sends it back with the same `pc_id`.

Media keeps flowing on the old pair while the new checks run. When the restart selects a new pair, the connection moves media to it without a new DTLS handshake: the DTLS association and SRTP contexts carry on, and the call's media session keeps the same stream. If the restart finds no pair, the call stays on the old one, which works while its ICE consent holds.

```text:no-line-numbers
Browser              Endpoint           WebRtcAudioCall      Peer connection
  |                     |                     |                    |
  | restartIce()        |                     |                    |
  | POST /offer ------->|                     |                    |
  | (new ufrag, pc_id)  |-- RenegotiateAsync->|                    |
  |                     |                     |-- offer, answer -->|
  |                     |                     |   (new local       |
  |                     |                     |   credentials,     |
  |                     |                     |   RestartAsync)    |
  |                     |<----- answer -------|                    |
  |<-- 200 answer ------|                     |                    |
  |    (same pc_id)     |                     |                    |
  |                                                                |
  |============ audio continues on the old pair ==================>|
  |------------ checks with the new credentials ------------------>|
  |                                          new pair selected:    |
  |                                          media moves, old      |
  |                                          path released         |
  |============ audio on the new pair, same DTLS and SRTP ========>|
```

During the restart the server call's `State` moves to `Connecting`, then back to `Connected` when the connection reports `IceRestartCompleted` or `IceRestartFailed`, whether or not the new pair connected.

### What The Handler Sees

A restart does not end the call or the handler. `InboundAudio` keeps producing frames and `OutboundAudio` keeps sending, so a handler written like the [failure-handling handler](/reference/failure-reasons#handle-failures-on-the-server) needs no changes:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    // ICE restarts happen while this loop runs; frames keep arriving.
    await foreach (AudioFrame frame in call.ReadAudioAsync())
    {
        call.OutboundAudio.TryWrite(frame);
    }

    // The call ended: Failed (with a Failure), or RemoteHungUp when the client hung up or a
    // restart_pc offer replaced it.
    Console.WriteLine($"Ended: {call.End} {call.Failure}");
})
.AddWebRtc();

var app = builder.Build();
app.MapAudioCalls();
app.Run();
```

The read loop takes no cancellation token. When the call ends, `InboundAudio` completes and the loop finishes; passing `ct` would stop it with an `OperationCanceledException` instead, because the host cancels the token when the call ends. The call logs each ICE restart at Information (event 5059), its peer connection logs it too (event 5724), and the endpoint logs a call replaced by a `restart_pc` offer (event 5002).

### With Your Own Signaling

Without `WebRtcAudioCallEndpoint`, pass a later offer for the same call to `RenegotiateAsync` and send back the answer it returns:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;

static async Task<string?> AnswerLaterOfferAsync(WebRtcAudioCall call, string offerSdp)
{
    try
    {
        return await call.RenegotiateAsync(offerSdp);
    }
    catch (AudioCallException exception) when (
        exception.Reason is AudioCallFailure.RenegotiationRejected or AudioCallFailure.InvalidState)
    {
        // The call keeps running as before.
        Console.WriteLine($"Refused: {exception.Reason} ({exception.Message})");
        return null;
    }
}
```

An offer whose ICE credentials are unchanged applies its other changes to the running call without a restart.

## Restart From The Server

A [`WebRtcPeerConnection`](/reference/peer-connection) you drive yourself, for example one that signals through a media server, restarts ICE from its own side with `CreateOfferAsync(iceRestart: true)`. The offer carries new ICE credentials; send it, and apply the answer with `SetRemoteAnswerAsync`. Media stays on the current pair until the restart selects a new one. A peer's restart offer is handled as above: `SetRemoteOfferAsync` reports `IceRestart`, and `CreateAnswerAsync` begins it.

Short-lived TURN credentials expire. Before a restart, give the connection fresh ones with `SetIceServers`; the next restart gathers server-reflexive and relay candidates from the new servers and trickles them with the new username fragment:

```csharp
using HPD.Media.WebRTC;

public static class ServerRestart
{
    // Restarts ICE with fresh TURN credentials; returns the offer to send through signaling.
    public static async Task<WebRtcLocalOffer> RestartAsync(
        WebRtcPeerConnection connection,
        string turnUrl,
        string username,
        string credential,
        CancellationToken cancellationToken = default)
    {
        connection.SetIceServers(new[]
        {
            new IceServerOptions { Uri = new Uri(turnUrl), Username = username, Credential = credential }
        });

        return await connection.CreateOfferAsync(iceRestart: true, cancellationToken);
    }
}
```

`SetIceServers` validates the servers at once and throws `ArgumentException` naming the problem; it never logs the credentials. Relays from the replaced servers are released as the restart goes: a UDP relay on a server the restart allocates on again is deleted before the new allocation (one allocation per 5-tuple, RFC 8656 section 7.2) unless the selected pair uses it, and TCP and TLS relays carry media until the restart selects a pair, then are released. Each released relay raises `LocalCandidateRemoved`. Read the restart's outcome from `ReadEventAsync`: `IceRestartStarted`, then `IceRestartCompleted` with the new pair's endpoints, or `IceRestartFailed` with media still on the old pair. [Peer Connection](/reference/peer-connection#ice-restart) has the details.

## Refused Renegotiations

| Reason | HTTP status | Cause |
| --- | --- | --- |
| `invalid_state` | 409 | The call has not connected yet. A restart needs a connected call. |
| `renegotiation_rejected` | 400 | The offer changes the sending codec. The message reads `The offer changes the sending codec, which needs a new call.` |
| `offer_rejected` | 400 | The offer could not be applied, or carries no ICE credentials. |
| `no_common_codec` | 400 | The offer has no codec in `Codecs`. |

The codec check runs after a restart in the same offer has begun, so an offer that both restarts ICE and changes the codec is refused with the restart already under way. To change the codec, start a new call. See [Codecs](/guides/codecs).

## Replacing A Lost Call

The `AudioCallHost` removes a call when its handler returns, when the client hangs up with `DELETE /offer`, or when the call fails or closes. A later offer with that `pc_id` gets `unknown_call` (404). A server call fails with `ice_failed` when ICE consent expires: it shows `Disconnected` after about 8 seconds without a consent response and `Failed` after about 16 seconds, the ICE agent's defaults.

To recover, post an offer from a new `RTCPeerConnection` with `restart_pc: true` and the same `pc_id`. The endpoint ends the old call with `AudioCallEnd.RemoteHungUp` if it still has it: that handler's token is cancelled and its inbound audio completes. Then it answers a new call under that `pc_id`, and the handler runs again for the new call. The new peer connection means a new DTLS session.

```json
{"sdp": "v=0\r\n", "type": "offer", "pc_id": "pc_0123456789abcdef", "restart_pc": true}
```

## In The Browser Client

`@hpd/realtime-media-client` restarts ICE for you. Tune the policy with `reconnect`:

```ts
import { RealtimeAudioCall, RealtimeMediaError } from '@hpd/realtime-media-client';

const call = await RealtimeAudioCall.connect({
  endpoint: '/offer',
  reconnect: { attempts: 5, delayMs: 250, disconnectedGraceMs: 1000 },
});

call.on('state', state => console.log('call', state));
call.on('error', error => console.warn('recovery step failed', error.reason, error.status));

// Restart at once when the browser reports it is back online.
window.addEventListener('online', async () => {
  try {
    await call.restart();
  } catch (error) {
    if (error instanceof RealtimeMediaError) {
      console.warn(error.reason, error.message);
    }
  }
});
```

### The Reconnect Policy

When the peer connection reports `disconnected`, the client shows `disconnected` and waits `disconnectedGraceMs`. If the connection has not come back by then, it counts as a drop. A `failed` connection counts as a drop at once, with no grace period.

For each drop, the client shows `connecting` and makes up to `attempts` restarts. Before attempt *n* (counting from 0) it waits `delayMs * 2^n`: 500, 1000, then 2000 ms with the defaults. Each attempt calls `restartIce()` and posts the new offer with the same `pc_id`. A refused attempt goes to the `error` event and the next attempt follows. When the connection reaches `connected`, the attempt count resets. When every attempt is used up, the state becomes `failed`.

### When The Server Lost The Call

If a restart gets `unknown_call`, the client does not report it. It creates a new peer connection, shows `connecting`, and posts a fresh offer with `restart_pc: true` and the same `pc_id`. The microphone stream carries over; the remote audio arrives as a new track, and the `track` event fires again.

### restart()

`restart()` runs the same restart once, immediately, with the same `pc_id`. It does not change `state` itself; the state follows the peer connection. A refusal rejects the returned promise instead of going to the `error` event, except `unknown_call`, which triggers the replacement above. On a closed call it throws `invalid_state`.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `reconnect` | `ReconnectPolicy` or `false` | enabled | `false` turns off automatic restarts. |
| `reconnect.attempts` | `number` | 3 | Restarts per drop before the call shows `failed`. |
| `reconnect.delayMs` | `number` | 500 | Wait before the first attempt, doubled for each later one. |
| `reconnect.disconnectedGraceMs` | `number` | 2000 | How long `disconnected` may last before it counts as a drop. |

## What Was Verified

- An ICE restart driven by Chrome, through `restart()` with the same `pc_id`, was verified in Chrome: the browser's credentials and candidate pair changed, HPD followed to the new address, and no packets were lost across the restart.
- Automatic recovery and the `restart_pc` replacement were tested against a fake peer connection and server only. Recovery after a real network failure has not been verified in Chrome.
- ICE restart through a TURN relay over TCP was verified in the test suite, between two HPD peers. A restart over a UDP or TLS relay, and over a relay in Chrome, has not been verified.

## Pitfalls

### Recovery Takes Too Long

The server fails a call after about 16 seconds without ICE consent and removes it. A restart that arrives later gets `unknown_call`, and the client replaces the call: the handler ends and runs again for a new call. Keep `disconnectedGraceMs` plus the restart delays well under that if you want the same call to survive.

### The Handler Thinks A Replaced Call Is The Same Call

After `restart_pc`, the old call closes with `End` set to `RemoteHungUp`, and its handler's read loop finishes. The new call gets a new handler invocation. Keep per-call state in the handler, not keyed only by `pc_id`, or reset it when a new call starts under the same id.

## Next

- [Signaling API](/reference/signaling-api): the `POST` bodies for a renegotiation and for `restart_pc`.
- [Failure Reasons](/reference/failure-reasons): `invalid_state`, `renegotiation_rejected`, and `unknown_call` in full.
- [TypeScript Client API](/reference/typescript-client-api): `RealtimeAudioCall`, `ReconnectPolicy`, and the events.
- [Peer Connection](/reference/peer-connection#ice-restart): restarts from either side, and `SetIceServers`.
