# Signaling

This page explains how the two sides of a call agree on it before any audio moves: the offer and answer, what HPD-RealtimeMedia's answer contains, how candidates and renegotiation travel, and how to carry signaling yourself. It is for developers who want to know what crosses the wire, or who need a transport other than HTTP.

## What Needs Solving

Two peers cannot connect until each knows what the other supports and where to reach it: the codecs, the network addresses, the credentials for connectivity checks, and the certificate to expect. They exchange that as a pair of session descriptions. One side writes an offer, the other replies with an answer.

WebRTC defines what the descriptions contain, but not how they travel. Before the call exists there is no connection to send them over, so the application carries them: over HTTP, a WebSocket, a message queue, or anything else both sides can reach.

## How HPD-RealtimeMedia Solves It

The descriptions are SDP text. `WebRtcCall` reads the remote one and writes the local one, and leaves the transport to you. `WebRtcCallEndpoint`, added with `AddWebRtc` and mapped with `MapCalls`, supplies one transport, HTTP, for the common case of a browser calling a server. The endpoint admits each new call to a `CallHost`, which runs your handler for it:

```text:no-line-numbers
Browser                        Endpoint              WebRtcCall
-------                        --------              ---------------
POST /offer {sdp, pc_id:null}  new call -----------> AnswerAsync(offer)
          <- 200 {sdp, pc_id}  <-------------------- LocalDescription
PATCH /offer {pc_id, cands}    same pc_id ---------> AddRemoteCandidateAsync
POST /offer {sdp, pc_id}       same pc_id ---------> RenegotiateAsync(offer)
          <- 200 {sdp, pc_id}  <-------------------- the answer
DELETE /offer {pc_id}          same pc_id ---------> ends: RemoteHungUp
          <- 204
```

### What The Answer Contains

`AnswerAsync` parses the offer and writes an answer with these parts:

- **The media sections.** The answer keeps the offer's order. It accepts the first audio m-line whose DTLS setup and codecs it can negotiate. With video on, it also accepts the first video m-line as the camera and the second as the screen. A second audio m-line, and any further video m-line, is answered `inactive`. A section the call cannot take, such as video when video is off, is rejected (port 0). An offer with no section the call can take is refused with `no_common_codec`.
- **The codecs.** The answer lists the codecs from `WebRtcCallOptions.Codecs` that the offer also has, in your order. Codecs match by encoding name, clock rate, and channel count, and the answer uses the offer's payload type numbers. The call sends with the first one. RFC 4733 telephone events follow the codecs: `telephone-event/48000` beside Opus and `telephone-event/8000` beside PCMU, kept only at a chosen codec's clock rate, with events `0-15`, so DTMF works both ways ([DTMF](/guides/dtmf)).
- **ICE credentials.** A fresh `a=ice-ufrag` and `a=ice-pwd`, which the browser uses to sign its connectivity checks.
- **The fingerprint.** `a=fingerprint:sha-256` of the call's DTLS certificate. The browser checks that the certificate in the DTLS handshake matches it.
- **`a=setup`.** The answer's DTLS role. Against a browser's `actpass` it answers `active`, so HPD is the DTLS client. It answers `passive` to `active`, and `active` to `passive`.
- **The candidates.** The call gathers its local candidates before it writes the description, for up to `GatheringTimeout` (5 seconds), so the answer carries every candidate and then `a=end-of-candidates`.
- **Transport lines.** `UDP/TLS/RTP/SAVPF`, the connection line `c=IN IP4 0.0.0.0` in each m= section (JSEP's placeholder; the candidates carry the real addresses), `a=rtcp-mux`, `a=rtcp-rsize`, the offer's `a=mid`, and a `BUNDLE` group when the offer had one.

An answer from the default options to Chrome's offer, with the fingerprint shortened, looks like this:

```text:no-line-numbers
v=0
o=- 0 0 IN IP4 127.0.0.1
s=-
t=0 0
a=group:BUNDLE 0
a=fingerprint:sha-256 0E:76:43:F1:DC:0C:D3:91:60:BB:...:5A:47
a=ice-ufrag:BLGK5CEM6Z8
a=ice-pwd:z0a4yHbnz67Fq6rMWOHRLNF1f16UPtv3
m=audio 9 UDP/TLS/RTP/SAVPF 111 0 110 126
c=IN IP4 0.0.0.0
a=mid:0
a=sendrecv
a=rtpmap:111 opus/48000/2
a=rtpmap:0 PCMU/8000
a=rtpmap:110 telephone-event/48000
a=rtpmap:126 telephone-event/8000
a=fmtp:111 minptime=10;useinbandfec=1
a=fmtp:110 0-15
a=fmtp:126 0-15
a=setup:active
a=rtcp-mux
a=rtcp-rsize
a=candidate:1 1 udp 2126430207 127.0.0.1 63861 typ host
a=end-of-candidates
```

The candidate's address follows `BindAddress` and `AdvertisedAddress`, as [Network Scenarios](/guides/network-scenarios) explains.

### Candidates And Trickle

HPD does not trickle its own candidates. They are all in the description it writes, and no later message carries more.

Remote candidates can arrive either way. The ones in the offer apply when the call answers. Later ones go to `AddRemoteCandidateAsync`, which the endpoint calls for each candidate in a `PATCH /offer`. An empty candidate marks the end of the browser's candidates (RFC 8838), as `a=end-of-candidates` does in a description. After it, the call fails with `ice_failed` as soon as every candidate pair has failed, rather than waiting the full 16 seconds. A candidate the call cannot use, one that does not parse or whose transport is not UDP, is ignored, and the rest of the batch applies (RFC 8839 section 5.1). Chrome's mDNS `.local` candidates are not resolved, which [Connecting](/concepts/connecting) covers.

### Renegotiation And ICE Restart

A later offer for a running call goes to `RenegotiateAsync`, which returns the answer. The call must be connected first, or the offer is refused with `invalid_state`.

When the offer carries a new `a=ice-ufrag`, the call restarts ICE. It moves to a new path while audio keeps flowing on the old one, and the DTLS association and SRTP keys carry over without a new handshake. The answer carries HPD's new ICE credentials. This is what the browser's `pc.restartIce()` produces, and what the browser client sends when it reconnects. See [Restart And Recovery](/guides/restart-and-recovery).

Other changes apply to the running call. An offer that changes the codec the call sends with is refused with `renegotiation_rejected`, because that needs a new call. Over HTTP, `restart_pc: true` ends the existing call with `RemoteHungUp` and answers a new one under the same `pc_id`.

### The pc_id And The Endpoint

The endpoint names each call it answers with a `pc_id` from `WebRtcCall.NewId()`, such as `pc_0123456789abcdef`, and returns it with the answer. The client sends it with every later offer and candidate, and with `DELETE /offer` to hang up. A null `pc_id` starts a new call, a live one renegotiates, and an unknown one gets `unknown_call`. The full routing, the JSON bodies, and every refusal are in [Signaling API](/reference/signaling-api).

### HPD As The Offerer

HPD can also write the offer. `OfferAsync` writes an offer with `a=setup:actpass` and the same parts as an answer, and the call stays `New`. Send `LocalDescription` to the peer, then pass its answer to `AcceptAnswerAsync`, which starts connecting. If the peer answers `active`, HPD is the DTLS server. The endpoint only answers, so placing a call always uses your own signaling. See [Place A Call](/guides/place-a-call).

`WebRtcCall` has no method that writes a later offer. A call HPD offered cannot start a renegotiation or an ICE restart; only the peer can send a new offer. A peer-driven ICE restart on a call HPD offered has not been verified.

## Bring Your Own Signaling

Any transport that carries strings both ways works. The answering side passes the offer to `AnswerAsync` and sends `LocalDescription` back, then forwards later candidates and offers:

```csharp
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

public static class MySignaling
{
    // Called when your transport delivers an offer; send the returned answer back the same way.
    public static async Task<(WebRtcCall Call, string Answer)> AnswerAsync(string offerSdp)
    {
        WebRtcCall call = await WebRtcCall.AnswerAsync(offerSdp, RealtimeMediaDefaults.WebRtc);
        return (call, call.LocalDescription);
    }

    // Called for each candidate your transport delivers after the offer.
    public static Task AddCandidateAsync(WebRtcCall call, string candidate, string? sdpMid) =>
        call.AddRemoteCandidateAsync(candidate, sdpMid);

    // Called when the peer sends a later offer for the same call.
    public static Task<string> RenegotiateAsync(WebRtcCall call, string offerSdp) =>
        call.RenegotiateAsync(offerSdp);
}
```

The offering side does the reverse:

```csharp
using HPD.Calls.WebRTC;
using HPD.RealtimeMedia;

public static class Placing
{
    // exchange sends the offer over your signaling and returns the peer's answer.
    public static async Task<WebRtcCall> PlaceAsync(Func<string, Task<string>> exchange)
    {
        WebRtcCall call = await WebRtcCall.OfferAsync(RealtimeMediaDefaults.WebRtc);
        try
        {
            string answerSdp = await exchange(call.LocalDescription);
            await call.AcceptAnswerAsync(answerSdp);
            await call.WaitForConnectedAsync();
            return call;
        }
        catch
        {
            await call.DisposeAsync();
            throw;
        }
    }
}
```

You own each call you create this way, and no handler runs for it: dispose it to hang up. To have a `CallHost` run its handler for such a call, create it inside `AdmitAsync`, as [CallHost](/reference/call-host#admitasync) shows. To keep HTTP but use another web framework, call `HandleOfferAsync`, `HandleCandidatesAsync`, and `HandleHangUpAsync` instead. See [Other Web Frameworks](/guides/other-web-frameworks).

## Where To Learn More

- [RFC 8866](https://www.rfc-editor.org/rfc/rfc8866): SDP, the format of the offer and answer.
- [RFC 3264](https://www.rfc-editor.org/rfc/rfc3264): the offer/answer model, including rejected m-lines.
- [RFC 9429](https://www.rfc-editor.org/rfc/rfc9429): JSEP, how browsers create and apply offers and answers.
- [RFC 8838](https://www.rfc-editor.org/rfc/rfc8838): trickle ICE, candidates sent after the description.
- [RFC 5763](https://www.rfc-editor.org/rfc/rfc5763): `a=setup` and `a=fingerprint` for DTLS-SRTP.

## Next

- [Signaling API](/reference/signaling-api): the HTTP bodies, routing, and refusals.
- [Connecting](/concepts/connecting): what the candidates and ICE credentials are for.
- [Place A Call](/guides/place-a-call): HPD as the offering side.
- [Restart And Recovery](/guides/restart-and-recovery): ICE restart, renegotiation, and lost calls.
