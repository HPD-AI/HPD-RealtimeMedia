# Failures And Errors

This guide shows where a failed call reaches your code, on the server and in the browser, and how to respond: logging, retrying, telling the user, and returning problem bodies from your own host. It is for app developers; [Failure Reasons](/reference/failure-reasons) is the catalog of what each reason means.

## When To Use This

Read this before a deployment, so calls that fail leave a trace and callers see a useful message. Every failed operation carries an `AudioCallFailure` reason, written on the wire in snake case, such as `busy`. Branch on the reason, not on message text.

## Where Errors Surface

| Where | What you get | Reasons |
| --- | --- | --- |
| A `WebRtcAudioCall`, `WebRtcAudioCallEndpoint`, or `AudioCallHost` method | `AudioCallException`, with `Reason` and `Message` | Depends on the method; see the table in [Failure Reasons](/reference/failure-reasons#where-each-reason-appears). |
| A call that fails before it connects | The handler never runs; the host logs the end (event 1003) and passes the call to `AudioCallHostOptions.CallEnded` with `End` and `Failure` set | `ice_failed` or `dtls_failed`; on a placed call, the call outcomes such as `remote_busy` and `no_answer`. |
| `WaitForConnectedAsync`, where your code waits for a call itself | `AudioCallException` | As above; `invalid_state` when the call was hung up first. |
| The inbound read loop on a connected call | `ReadAsync` returns a result with `HasFrame` false; then `call.End` and `call.Failure` | `End` is `Failed` and `Failure` is `IceFailed` when ICE consent expired, `MediaTimeout` on a call kind that sets a media timeout, or `ConnectionLost` on a LiveKit call whose room membership ended; `Failure` is null when the call ended any other way. |
| Your handler throws | `AudioCallHostOptions.HandlerFailed` receives the call and the exception; without it, the host logs it at Error (event 1004) | The call ends with `HandlerFaulted`. |
| An HTTP response from a WebRTC route `MapAudioCalls` maps | An `application/problem+json` body, an `AudioCallProblem`, with `reason` | Every reason except `answer_rejected`, `dtls_failed`, `media_timeout`, and `connection_lost`. |
| `@hpd/realtime-media-client` | A `RealtimeMediaError` thrown from `connect()` or `restart()`, or sent to the `error` event | The server's reasons, plus `network`, `unexpected_response`, and `media_unavailable`; `sendDtmf()` throws `dtmf_unavailable`. |

A few failures are ordinary .NET exceptions rather than reasons. `AddRemoteCandidateAsync` ignores a candidate it cannot use instead of throwing. `OfferAsync` and `AnswerAsync` throw `ArgumentException` when no codec in `Codecs` is available, an empty list included. `AcceptAnswerAsync`, `RenegotiateAsync`, and `AddRemoteCandidateAsync` throw `ObjectDisposedException` on a call that has been hung up.

## How A Call Ends

Once a call has ended, `call.End` says why. It is an `AudioCallEnd`, and it stays null while the call runs:

| `AudioCallEnd` | Meaning |
| --- | --- |
| `HungUp` | This side hung up: the handler returned, or the call was hung up with `HangUpAsync` or disposed. |
| `RemoteHungUp` | The peer hung up: the client sent `DELETE /offer`, or a `restart_pc` offer replaced the call. |
| `Failed` | The call failed. `call.Failure` says why, such as `IceFailed`. |
| `HandlerFaulted` | The handler threw before the call ended. |
| `HostStopped` | The `AudioCallHost` or the `WebRtcAudioCallEndpoint` was disposed. |
| `Rejected` | This side refused an incoming call before answering it. |
| `Transferred` | The call left this side through a transfer. |

The first reason sticks: a call that failed and is then hung up keeps `Failed`. Every ending leads to the `Closed` state, and `InboundAudio` completes.

## Log Failures In A Handler

The host logs every call through the app's `ILogger`, under `HPD.Audio.Calls.AudioCallHost`: each end at Information with its `End` and `Failure` (events 1002 and 1003), and a handler that throws at Error (event 1004). Calls that fail before they connect are logged too, though the handler never runs for them. [Observability](/guides/observability) covers the logs, the `hpd.calls.ended` counter tagged with the failure, and the setup span.

When the handler throws before its call ends, the host passes the call and the exception to `AudioCallHostOptions.HandlerFailed` if you set it, logs it otherwise, and ends the call with `HandlerFaulted`. An exception thrown after the call already ended is not reported. That includes an `OperationCanceledException` from the handler's token, which the host cancels when the call ends.

To act on outcomes yourself, log from the handler for connected calls, and set `CallEnded`, which runs once for every admitted call, whether or not its handler ran:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAudioCalls<EchoHandler>(options => options with
{
    CallEnded = call =>
    {
        if (call.End == AudioCallEnd.Failed)
        {
            Console.WriteLine($"Call {call.Id} on {call.Route} failed: {call.Failure}");
        }
    }
})
.AddWebRtc();

var app = builder.Build();
app.MapAudioCalls();
app.Run();

sealed class EchoHandler(ILogger<EchoHandler> log) : IAudioCallHandler
{
    public async Task HandleAsync(AudioCall call, CancellationToken ct)
    {
        log.LogInformation("Call {CallId} connected", call.Id);
        await foreach (AudioFrame frame in call.ReadAudioAsync())
        {
            call.OutboundAudio.TryWrite(frame);
        }

        log.LogInformation("Call {CallId} ended: {End} {Failure}", call.Id, call.End, call.Failure);
    }
}
```

The handler learns that a connected call ended when the read loop finishes. A handler can also read `ReadStateChangesAsync` or await `WaitForEndAsync`: any number of readers may read the state changes, and each sees every change.

Refusals the endpoint sends over HTTP, such as `busy` or `unknown_call`, never reach the handler, because no call starts. The endpoint logs each refused offer at Debug (event 5004, `HPD.Audio.WebRTC.WebRtcAudioCallEndpoint`), the host logs a call refused for `MaxCalls` at Warning (event 1005), and `hpd.calls.refused` counts them.

## Tell Users What Happened

In the browser, `connect()` throws a `RealtimeMediaError`. Turn its `reason` into a sentence for the caller:

```ts
import { RealtimeMediaError } from '@hpd/realtime-media-client';

// Turns a failed connect() or restart() into a sentence for the caller.
export function describeCallError(error: unknown): string {
  if (!(error instanceof RealtimeMediaError)) {
    return 'The call could not start.';
  }
  switch (error.reason) {
    case 'busy':
      return 'The line is busy. Try again in a moment.';
    case 'media_unavailable':
      return 'Allow the microphone to make a call.';
    case 'network':
      return 'The server could not be reached. Check your connection.';
    case 'no_common_codec':
      return 'This browser and the server share no audio format.';
    case 'ice_failed':
      return 'The server could not set up a network path for the call.';
    case 'unexpected_response':
      return `The server sent an unexpected response (HTTP ${error.status ?? 'none'}).`;
    default:
      return `The call could not start (${error.reason}).`;
  }
}
```

`ice_failed` on `connect()` means the server gathered no local candidate, which is a server configuration problem such as an unreachable TURN server. A path that fails after the answer does not throw. The client tries to recover, and its `state` becomes `failed` when the restarts run out.

## Retry A Busy Endpoint

A host created with `AudioCallHostOptions.MaxCalls = 1` refuses a second call with `busy` (409). Retry that reason with backoff and throw every other one at once. `connect()` closes the half-made call itself before it throws, so a retry calls `connect()` again:

```ts
import { RealtimeAudioCall, RealtimeMediaError } from '@hpd/realtime-media-client';

// Retries a busy endpoint with exponential backoff; any other refusal is thrown at once.
async function connectWhenFree(microphone: MediaStream, attempts = 5): Promise<RealtimeAudioCall> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await RealtimeAudioCall.connect({ endpoint: '/offer', microphone });
    } catch (error) {
      const busy = error instanceof RealtimeMediaError && error.reason === 'busy';
      if (!busy || attempt + 1 >= attempts) {
        throw error;
      }
      const delayMs = 1000 * 2 ** attempt + Math.random() * 250;
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
}

// Open the microphone once, so retries do not ask again.
const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
const call = await connectWhenFree(microphone);
call.on('error', error => console.warn('recovery step failed', error.reason, error.message));
call.on('state', state => {
  if (state === 'failed' || state === 'closed') {
    microphone.getTracks().forEach(track => track.stop());
  }
});
```

Passing a `MediaStream` as `microphone` keeps the stream across attempts. The client does not stop a stream you passed, so stop its tracks yourself when the call ends.

Do not retry other refusals blindly. `invalid_request`, `offer_rejected`, and `no_common_codec` repeat on every attempt with the same browser and server.

## Return Problems From Another Host

Outside ASP.NET Core, call `HandleOfferAsync` and `HandleCandidatesAsync` yourself and turn each `AudioCallException` into the same problem body. `AudioCallProblem.From(exception)` builds it, with the status from `AudioCallProblem.StatusCodeFor`. Both are in the `HPD-RealtimeMedia.AspNetCore` package. A body that is not signaling JSON is yours to refuse; refuse it with `invalid_request`, as `MapAudioCalls` does:

```csharp
using System.Text.Json;
using HPD.Audio.Calls;
using HPD.Audio.WebRTC;
using HPD.RealtimeMedia.AspNetCore;

public static class OfferRoute
{
    // Turns one POST body into the status, content type, and body to send back.
    public static async Task<(int Status, string ContentType, string Body)> PostAsync(WebRtcAudioCallEndpoint calls, string json)
    {
        try
        {
            WebRtcOfferResponse answer = await calls.HandleOfferAsync(Parse(json));
            return (200, "application/json", JsonSerializer.Serialize(answer, WebRtcAudioCallJsonContext.Default.WebRtcOfferResponse));
        }
        catch (AudioCallException exception)
        {
            AudioCallProblem problem = AudioCallProblem.From(exception);
            string body = JsonSerializer.Serialize(problem, AudioCallProblemJsonContext.Default.AudioCallProblem);
            return (problem.Status, "application/problem+json", body);
        }
    }

    private static WebRtcOfferRequest Parse(string json)
    {
        try
        {
            return JsonSerializer.Deserialize(json, WebRtcAudioCallJsonContext.Default.WebRtcOfferRequest)
                ?? throw new AudioCallException(AudioCallFailure.InvalidRequest, "The request body is null.");
        }
        catch (JsonException exception)
        {
            throw new AudioCallException(AudioCallFailure.InvalidRequest, exception.Message);
        }
    }
}
```

A body of `{not json` returns 400 with `"reason":"invalid_request"`, and so does a body without `sdp`. The source-generated contexts serialize the reason as its wire name. [Other Web Frameworks](/guides/other-web-frameworks) covers hosting the endpoint without ASP.NET Core.

## Pitfalls

### Hang-Ups That Log ice_failed

The browser client's `close()` sends `DELETE /offer`, so an ordinary hang-up ends the server's call at once with `End` set to `RemoteHungUp`. A client that never sends it ends differently: a crashed or killed tab, a page with its own `RTCPeerConnection` code that sends no hang-up, a pipecat client, or a hang-up a proxy dropped. The server's call then shows `Disconnected` about 8 seconds later and fails with `ice_failed` about 16 seconds later: `End` is `Failed`, and its inbound audio completes. Expect some `ice_failed` after ordinary use, and do not alert on it alone.

### invalid_state From WaitForConnectedAsync After A Hang-Up

Code that waits for a call itself, such as the code that placed it or a handler under `HandlerStart` `Admitted`, can see the call hung up before it connects, by you, the host, or the endpoint. `WaitForConnectedAsync` then throws `invalid_state`, `State` is `Closed`, and `Failure` stays null. `End` says who ended it, such as `HostStopped`. Treat it as a normal end.

### A Proxy Answers Instead Of The Endpoint

A refusal that is not a problem body, such as a proxy's HTML error page or a 404 from a path nothing is mapped at, reaches the client as `unexpected_response` with the HTTP status. Check the client's `endpoint` option against the server's mapping.

## Next

- [Failure Reasons](/reference/failure-reasons): every reason, its status, causes, and fixes.
- [Debugging A Call](/guides/debugging-a-call): finding why a call failed.
- [Restart And Recovery](/guides/restart-and-recovery): what the client does before it reports `failed`.
- [Multiple Endpoints](/guides/multiple-endpoints): one host, several endpoints, and the `busy` refusal.
